import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { CreateProjectInputSchema, eventsAfter, isTerminal, type RunEvent } from "@jericho/shared";
import { RunStore, RunStoreError, type Principal, type StoredEvent } from "./run-store.ts";

export interface AppOptions {
  /** Server-injected identity. Required for /runs. Never read from the body. */
  readonly principal?: Principal;
  readonly store?: RunStore;
  readonly pollForMs?: number;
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
export function createApp(options: AppOptions = {}): Hono {
  const app = new Hono();
  app.get("/health", (c) => c.json({ ok: true, service: "jericho-api" }));
  // Foundation stub: validation only. No persistence/auth yet (Milestone 2).
  app.post("/projects/validate", async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const parsed = CreateProjectInputSchema.safeParse(body);
    if (!parsed.success) return c.json({ ok: false, error: "invalid_input" }, 400);
    return c.json({ ok: true });
  });

  app.post("/runs", async (c) => {
    if (!options.principal || !options.store) return c.json({ ok: false, error: "auth_unconfigured" }, 401);
    const body: unknown = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") return c.json({ ok: false, error: "invalid_input" }, 400);
    const rec = body as Record<string, unknown>;
    if ("user_id" in rec || "userId" in rec) return c.json({ ok: false, error: "invalid_input" }, 400);
    if (typeof rec.projectId !== "string" || typeof rec.prompt !== "string" || (rec.locale !== "ar" && rec.locale !== "en")) {
      return c.json({ ok: false, error: "invalid_input" }, 400);
    }
    const run = options.store.create({
      principal: options.principal,
      projectId: rec.projectId,
      prompt: rec.prompt,
      locale: rec.locale,
      ...(typeof rec.idempotencyKey === "string" ? { idempotencyKey: rec.idempotencyKey } : {}),
    });
    return c.json({ ok: true, run }, 201);
  });

  app.get("/runs/:id", (c) => {
    if (!options.principal || !options.store) return c.json({ ok: false, error: "auth_unconfigured" }, 401);
    try {
      return c.json({ ok: true, run: options.store.get(options.principal, c.req.param("id")) });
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

  app.get("/runs/:id/events", (c) => {
    if (!options.principal || !options.store) return c.json({ ok: false, error: "auth_unconfigured" }, 401);
    const store = options.store;
    const principal = options.principal;
    const runId = c.req.param("id");
    const raw = c.req.header("last-event-id");
    const last = raw == null ? null : Number(raw);
    if (raw != null && !Number.isInteger(last)) return c.json({ ok: false, error: "event_log_gap" }, 409);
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
