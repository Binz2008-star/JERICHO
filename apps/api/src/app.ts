import { Hono } from "hono";
import { GenerationService, ProviderError } from "@jericho/builder";
import { bodyLimit } from "hono/body-limit";
import { DevPreview, PreviewError, parseBooking } from "./dev-preview.ts";
import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import { CreateProjectInputSchema, CreateRunInputSchema, eventsAfter, isTerminal, type RunEvent } from "@jericho/shared";
import type { Auth } from "./auth.ts";
import { RunStore, RunStoreError, type Principal, type StoredEvent } from "./run-store.ts";

export interface AppOptions {
  /** Server-injected identity. Required for /runs. Never read from the body. */
  readonly principal?: Principal;
  readonly auth?: Auth;
  readonly store?: RunStore;
  readonly pollForMs?: number;
  readonly preview?: DevPreview;
  readonly generation?: GenerationService;
  readonly generationOrigin?: string;
}

/** In-memory demo log for SSE retry verification. Not a real run store. */
const demoLog: RunEvent[] = [
  { id: "1", runId: "demo", state: "created", at: "2026-11-23T12:00:00.000Z" },
  { id: "2", runId: "demo", state: "generating", at: "2026-11-23T12:00:01.000Z" },
  { id: "3", runId: "demo", state: "preview_ready", at: "2026-11-23T12:00:02.000Z", previewUrl: "https://preview.example/demo" },
];

function hidden(e: unknown): Response | null {
  if (e instanceof RunStoreError && (e.code === "not_found" || e.code === "forbidden")) {
    return Response.json({ ok: false, error: "not_found" }, { status: 404 });
  }
  return null;
}

function toWire(e: StoredEvent): RunEvent {
  return {
    id: String(e.seq),
    runId: e.runId,
    state: e.state,
    at: e.at,
    ...(e.messageKey ? { messageKey: e.messageKey } : {}),
    ...(e.previewUrl ? { previewUrl: e.previewUrl } : {}),
  };
}

async function getPrincipal(c: Context, options: AppOptions): Promise<Principal | null> {
  if (options.principal) return options.principal;
  if (!options.auth) return null;
  const session = await options.auth.api.getSession({ headers: c.req.raw.headers });
  return session ? { userId: session.user.id } : null;
}

export function createApp(options: AppOptions = {}): Hono {
  const app = new Hono();
  app.get("/health", (c) => c.json({ ok: true, service: "jericho-api" }));
  if (options.auth) app.all("/api/auth/*", (c) => options.auth!.handler(c.req.raw));

  // Foundation stub: validation only.
  app.post("/projects/validate", async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const parsed = CreateProjectInputSchema.safeParse(body);
    if (!parsed.success) return c.json({ ok: false, error: "invalid_input" }, 400);
    return c.json({ ok: true });
  });

  app.post("/runs", async (c) => {
    const principal = await getPrincipal(c, options);
    if (!principal || !options.store) return c.json({ ok: false, error: principal ? "auth_unconfigured" : "unauthenticated" }, 401);
    const body: unknown = await c.req.json().catch(() => null);
    const parsed = CreateRunInputSchema.safeParse(body);
    if (!parsed.success) return c.json({ ok: false, error: "invalid_input" }, 400);
    const rec = parsed.data;
    try {
      const run = options.store.create({
        principal,
        ...(rec.projectId !== undefined ? { projectId: rec.projectId } : {}),
        prompt: rec.prompt,
        locale: rec.locale,
        ...(rec.idempotencyKey !== undefined ? { idempotencyKey: rec.idempotencyKey } : {}),
      });
      return c.json({ ok: true, run }, 201);
    } catch (e) {
      const hid = hidden(e);
      if (hid) return hid;
      if (e instanceof RunStoreError && e.code === "conflict") return c.json({ ok: false, error: "conflict" }, 409);
      throw e;
    }
  });

  app.get("/projects", async (c) => {
    const principal = await getPrincipal(c, options);
    if (!principal || !options.store) return c.json({ ok: false, error: "unauthenticated" }, 401);
    return c.json({ ok: true, projects: options.store.listProjects(principal) });
  });

  app.get("/projects/:id", async (c) => {
    const principal = await getPrincipal(c, options);
    if (!principal || !options.store) return c.json({ ok: false, error: "unauthenticated" }, 401);
    try { return c.json({ ok: true, project: options.store.getProject(principal, c.req.param("id")) }); }
    catch (e) { const hid = hidden(e); if (hid) return hid; throw e; }
  });

  app.get("/projects/:id/runs", async (c) => {
    const principal = await getPrincipal(c, options);
    if (!principal || !options.store) return c.json({ ok: false, error: "unauthenticated" }, 401);
    try { return c.json({ ok: true, runs: options.store.listProjectRuns(principal, c.req.param("id")) }); }
    catch (e) { const hid = hidden(e); if (hid) return hid; throw e; }
  });

  // Explicit local source generation only. No execution, preview, run transition or artifact persistence.
  app.post("/projects/:id/runs/:runId/artifact", bodyLimit({ maxSize: 1024 }), async c => {
    c.header("Cache-Control", "no-store");
    c.header("X-Content-Type-Options", "nosniff");
    const principal = await getPrincipal(c, options);
    if (!principal || !options.store) return c.json({ ok: false, error: "unauthenticated" }, 401);
    try {
      const projectId = c.req.param("id");
      const runId = c.req.param("runId");
      const runs = options.store.listProjectRuns(principal, projectId);
      const run = runs.find(r => r.id === runId);
      if (!run) return c.json({ ok: false, error: "not_found" }, 404);
      // Require an explicit owner action and never accept a model, prompt, or owner from the request.
      if (!options.generation || options.principal || !options.auth || !options.generationOrigin) return c.json({ ok: false, error: "generation_disabled" }, 503);
      if (c.req.header("sec-fetch-site") === "cross-site" ||
          c.req.header("origin") !== options.generationOrigin)
        return c.json({ ok: false, error: "invalid_origin" }, 403);
      if (c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
        return c.json({ ok: false, error: "invalid_input" }, 400);
      const body: unknown = await c.req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 1 || !("confirm" in body) || body.confirm !== true)
        return c.json({ ok: false, error: "invalid_input" }, 400);
      // This first stage generates from an original prompt, not a multi-turn edit.
      if (runs[0]?.id !== runId) return c.json({ ok: false, error: "edit_not_supported" }, 409);
      const generation = await options.generation.generate({ prompt: run.prompt, locale: run.locale }, c.req.raw.signal);
      // Revalidate the real session after the long-running provider call. Never return source to a revoked session.
      const current = await getPrincipal(c, options);
      if (!current || current.userId !== principal.userId) return c.json({ ok: false, error: "unauthenticated" }, 401);
      options.store.getProject(current, projectId);
      return c.json({ ok: true, runId, projectId, generation });
    } catch (e) {
      const hid = hidden(e);
      if (hid) return hid;
      if (e instanceof ProviderError) {
        if (e.code === "rate_limited") c.header("Retry-After", "10");
        const status = e.code === "rate_limited" ? 429 : e.code === "busy" ? 409 : e.code === "timeout" ? 504 : e.code === "invalid_input" ? 400 : e.code === "cancelled" ? 409 : e.code === "unavailable" ? 503 : 502;
        return c.json({ ok: false, error: e.code }, status);
      }
      throw e;
    }
  });

  // Explicit DEV preview: authenticate and authorize before any child is started.
  async function preview(c: Context, mutate: boolean): Promise<Response> {
    c.header("Cache-Control", "no-store");
    const principal = await getPrincipal(c, options);
    if (!principal || !options.store) return c.json({ ok: false, error: "unauthenticated" }, 401);
    const id = c.req.param("id");
    if (!id) return c.json({ ok: false, error: "not_found" }, 404);
    try {
      const runs = options.store.listProjectRuns(principal, id);
      if (!options.preview) return c.json({ ok: false, error: "preview_disabled" }, 503);
      const booking = mutate ? parseBooking(await c.req.json().catch(() => null)) : undefined;
      return c.json({ ok: true, preview: await options.preview.run(id, runs, booking) });
    } catch (e) {
      const hid = hidden(e);
      if (hid) return hid;
      if (e instanceof PreviewError) return c.json({ ok: false, error: "preview_unavailable" }, e.status);
      throw e;
    }
  }
  app.get("/projects/:id/preview", c => preview(c, false));
  app.post("/projects/:id/preview/bookings", bodyLimit({ maxSize: 2048 }), c => preview(c, true));

  app.get("/runs/:id", async (c) => {
    const principal = await getPrincipal(c, options);
    if (!principal || !options.store) return c.json({ ok: false, error: principal ? "auth_unconfigured" : "unauthenticated" }, 401);
    try {
      return c.json({ ok: true, run: options.store.get(principal, c.req.param("id")) });
    } catch (e) {
      const hid = hidden(e);
      if (hid) return hid;
      throw e;
    }
  });

  // Demo SSE with Last-Event-ID replay. Not a real run orchestrator.
  app.get("/runs/demo/events", (c) => {
    const last = c.req.header("last-event-id") ?? null;
    const replay = eventsAfter(demoLog, last);
    if (!replay.ok) return c.json({ ok: false, error: "event_log_gap" }, 409);
    return streamSSE(c, async (stream) => {
      for (const ev of replay.events) {
        await stream.writeSSE({ id: ev.id, data: JSON.stringify(ev) });
      }
    });
  });

  app.get("/runs/:id/events", async (c) => {
    const principal = await getPrincipal(c, options);
    if (!principal || !options.store) return c.json({ ok: false, error: principal ? "auth_unconfigured" : "unauthenticated" }, 401);
    const store = options.store;
    const runId = c.req.param("id");
    // Authorize before interpreting the cursor; foreign and absent runs always return 404.
    try {
      store.get(principal, runId);
    } catch (e) {
      const hid = hidden(e);
      if (hid) return hid;
      throw e;
    }
    const raw = c.req.header("last-event-id");
    const last = raw == null ? null : Number(raw);
    if (raw != null && (!/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(last))) return c.json({ ok: false, error: "event_log_gap" }, 409);
    let cursor = last;
    try {
      const first = store.eventsAfter(principal, runId, cursor);
      if (first === "gap") return c.json({ ok: false, error: "event_log_gap" }, 409);
    } catch (e) {
      const hid = hidden(e);
      if (hid) return hid;
      throw e;
    }
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ data: "{}", event: "open", retry: 2000 });
      const write = async (events: StoredEvent[]) => {
        for (const ev of events) {
          await stream.writeSSE({ id: String(ev.seq), data: JSON.stringify(toWire(ev)) });
          cursor = ev.seq;
          if (isTerminal(ev.state)) return true;
        }
        return false;
      };
      const replay = store.eventsAfter(principal, runId, cursor);
      if (replay !== "gap" && await write(replay)) return;
      const started = Date.now();
      const budget = options.pollForMs ?? 0;
      let idle = 0;
      while (!stream.closed && !stream.aborted) {
        const live = store.eventsAfter(principal, runId, cursor);
        if (live === "gap") return;
        if (await write(live)) return;
        await stream.sleep(20);
        idle += 20;
        if (budget > 0 && Date.now() - started >= budget) return;
        if (idle >= 15_000) {
          await stream.write(": keepalive\n\n");
          idle = 0;
        }
      }
    });
  });

  return app;
}
