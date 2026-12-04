import { describe, expect, it, vi } from "vitest";
import { GenerationService } from "@jericho/builder";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";
import { createAuth } from "./auth";
import { createServerApp } from "./local-app";
import { RunStore } from "./run-store";

const post = (body: unknown) =>
  createApp().request("/projects/validate", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

async function localApp() {
  const store = await RunStore.open();
  return createApp({ principal: { userId: "alice" }, store, pollForMs: 80 });
}

async function authenticatedApp() {
  const auth = createAuth({
    BETTER_AUTH_SECRET: "jericho-test-secret-01234567890123456789",
    JERICHO_AUTH_DB_PATH: ":memory:",
    NODE_ENV: "test",
  });
  const store = await RunStore.open();
  return { auth, app: createApp({ auth, store }) };
}

describe("api", () => {
  it("health", async () => { expect((await createApp().request("/health")).status).toBe(200); });
  it("accepts valid input", async () => { expect((await post({ prompt: "booking app", locale: "en" })).status).toBe(200); });
  it("rejects injected workspace_id", async () => { expect((await post({ prompt: "booking app", locale: "en", workspace_id: "w" })).status).toBe(400); });
  it("rejects malformed JSON", async () => {
    const r = await createApp().request("/projects/validate", { method: "POST", body: "{", headers: { "content-type": "application/json" } });
    expect(r.status).toBe(400);
  });

  it("SSE replays events after Last-Event-ID", async () => {
    const full = await createApp().request("/runs/demo/events");
    const text = await full.text();
    expect(text).toContain("id: 1");
    expect(text).toContain("id: 3");

    const replay = await createApp().request("/runs/demo/events", { headers: { "last-event-id": "2" } });
    const body = await replay.text();
    expect(body).not.toContain("id: 1");
    expect(body).not.toContain("id: 2");
    expect(body).toContain("id: 3");
    expect(body).toContain("previewUrl");
  });

  it("SSE returns 409 on unknown Last-Event-ID instead of silent replay", async () => {
    const r = await createApp().request("/runs/demo/events", { headers: { "last-event-id": "expired" } });
    expect(r.status).toBe(409);
    const j = await r.json();
    expect(j).toEqual({ ok: false, error: "event_log_gap" });
  });

  it("rejects /runs without a server principal", async () => {
    const r = await createApp().request("/runs", { method: "POST", body: JSON.stringify({ prompt: "abc", locale: "en" }), headers: { "content-type": "application/json" } });
    expect(r.status).toBe(401);
  });

  it("rejects a client-supplied user_id", async () => {
    const app = await localApp();
    const r = await app.request("/runs", { method: "POST", body: JSON.stringify({ prompt: "abc", locale: "en", user_id: "bob" }), headers: { "content-type": "application/json" } });
    expect(r.status).toBe(400);
  });

  it("creates a run under the injected principal and replays events", async () => {
    const app = await localApp();
    const created = await app.request("/runs", { method: "POST", body: JSON.stringify({ prompt: "booking", locale: "ar" }), headers: { "content-type": "application/json" } });
    expect(created.status).toBe(201);
    const body = await created.json() as { run: { id: string; userId: string } };
    expect(body.run.userId).toBe("alice");
    const events = await app.request(`/runs/${body.run.id}/events`);
    expect(events.status).toBe(200);
    expect(await events.text()).toContain("\"state\":\"created\"");
  });

  it("hides another user's run as not_found", async () => {
    const store = await RunStore.open();
    const alice = createApp({ principal: { userId: "alice" }, store });
    const bob = createApp({ principal: { userId: "bob" }, store });
    const created = await alice.request("/runs", { method: "POST", body: JSON.stringify({ prompt: "abc", locale: "en" }), headers: { "content-type": "application/json" } });
    const id = ((await created.json()) as { run: { id: string } }).run.id;
    const hidden = await bob.request(`/runs/${id}/events`);
    expect(hidden.status).toBe(404);
    expect(await hidden.json()).toEqual({ ok: false, error: "not_found" });
  });

  it("replays after Last-Event-ID and streams a later terminal event", async () => {
    const store = await RunStore.open();
    const app = createApp({ principal: { userId: "alice" }, store });
    const created = await app.request("/runs", { method: "POST", body: JSON.stringify({ prompt: "abc", locale: "en" }), headers: { "content-type": "application/json" } });
    const id = ((await created.json()) as { run: { id: string } }).run.id;
    const pending = app.request(`/runs/${id}/events`, { headers: { "last-event-id": "1" } });
    await new Promise((r) => setTimeout(r, 40));
    store.append({ userId: "alice" }, id, "understanding", 1);
    store.append({ userId: "alice" }, id, "planning", 2);
    store.append({ userId: "alice" }, id, "generating", 3);
    store.append({ userId: "alice" }, id, "preparing", 4);
    store.append({ userId: "alice" }, id, "running", 5);
    store.append({ userId: "alice" }, id, "testing", 6);
    store.append({ userId: "alice" }, id, "preview_ready", 7);
    const body = await (await pending).text();
    expect(body).not.toContain("\"state\":\"created\"");
    expect(body).toContain("\"state\":\"understanding\"");
    expect(body).toContain("\"state\":\"preview_ready\"");
    expect(store.get({ userId: "alice" }, id).state).toBe("preview_ready");
  });

  it("returns 409 on an unknown Last-Event-ID for a real run", async () => {
    const store = await RunStore.open();
    const app = createApp({ principal: { userId: "alice" }, store });
    const created = await app.request("/runs", { method: "POST", body: JSON.stringify({ prompt: "abc", locale: "en" }), headers: { "content-type": "application/json" } });
    const id = ((await created.json()) as { run: { id: string } }).run.id;
    const gap = await app.request(`/runs/${id}/events`, { headers: { "last-event-id": "99" } });
    expect(gap.status).toBe(409);
    expect(store.get({ userId: "alice" }, id).state).toBe("created");
  });

  it("refuses runs unless a test principal is configured", async () => {
    const closed = await createServerApp({ BETTER_AUTH_SECRET: "jericho-test-secret-01234567890123456789", JERICHO_AUTH_DB_PATH: ":memory:", JERICHO_RUN_DB_PATH: ":memory:" });
    const denied = await closed.request("/runs", { method: "POST", body: JSON.stringify({ prompt: "abc", locale: "en" }), headers: { "content-type": "application/json" } });
    expect(denied.status).toBe(401);
    const open = await createServerApp({ BETTER_AUTH_SECRET: "jericho-test-secret-01234567890123456789", JERICHO_TEST_PRINCIPAL: "local-test", JERICHO_AUTH_DB_PATH: ":memory:", JERICHO_RUN_DB_PATH: ":memory:", NODE_ENV: "test" });
    const created = await open.request("/runs", { method: "POST", body: JSON.stringify({ prompt: "abc", locale: "en", user_id: "bob" }), headers: { "content-type": "application/json" } });
    expect(created.status).toBe(400);
  });

  it.each(["production", "staging", undefined])("rejects test principal outside explicit test/development mode (%s)", async (mode) => {
    await expect(createServerApp({
      BETTER_AUTH_SECRET: "jericho-test-secret-01234567890123456789",
      JERICHO_TEST_PRINCIPAL: "local-test",
      JERICHO_AUTH_DB_PATH: ":memory:", JERICHO_RUN_DB_PATH: ":memory:",
      ...(mode === undefined ? {} : { NODE_ENV: mode }),
    })).rejects.toThrow("JERICHO_TEST_PRINCIPAL is allowed only in explicit test or development environments");
  });

  it("permits an explicit development test principal", async () => {
    const app = await createServerApp({
      BETTER_AUTH_SECRET: "jericho-test-secret-01234567890123456789",
      JERICHO_TEST_PRINCIPAL: "local-test",
      JERICHO_AUTH_DB_PATH: ":memory:", JERICHO_RUN_DB_PATH: ":memory:",
      NODE_ENV: "development",
    });
    const response = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: "abc", locale: "en" }),
    });
    expect(response.status).toBe(201);
    expect((await response.json() as { run: { userId: string } }).run.userId).toBe("local-test");
  });

  it("creates a Better Auth session and uses it as the run owner", async () => {
    const { app } = await authenticatedApp();
    const email = `d8-${Date.now()}@example.com`;
    const signup = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "D8 User", email, password: "StrongPassword123!" }),
    });
    expect(signup.status).toBe(200);
    const cookie = signup.headers.get("set-cookie")?.split(";", 1)[0];
    expect(cookie).toBeTruthy();

    const session = await app.request("/api/auth/get-session", { headers: { cookie: cookie! } });
    expect(session.status).toBe(200);
    const sessionBody = await session.json() as { user: { id: string } };

    const run = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookie! },
      body: JSON.stringify({ prompt: "abc", locale: "en", user_id: "attacker" }),
    });
    expect(run.status).toBe(400);

    const validRun = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookie! },
      body: JSON.stringify({ prompt: "abc", locale: "en" }),
    });
    expect(validRun.status).toBe(201);
    const body = await validRun.json() as { run: { userId: string } };
    expect(body.run.userId).toBe(sessionBody.user.id);
  });

  it.each([
    { workspace_id: "foreign" }, { tenantId: "foreign" }, { userId: "foreign" },
    { projectId: "" }, { projectId: "x".repeat(129) },
    { prompt: " " }, { prompt: "a" }, { projectId: "local" }, { prompt: "x".repeat(4001) },
    { idempotencyKey: "" }, { idempotencyKey: 123 }, { idempotencyKey: "x".repeat(129) },
  ])("rejects invalid run fields %j", async (extra) => {
    const app = await localApp();
    const response = await app.request("/runs", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: "booking", locale: "en", ...extra }),
    });
    expect(response.status).toBe(400);
  });

  it("isolates run reads, SSE and idempotency across two real auth sessions", async () => {
    const { auth, app } = await authenticatedApp();
    const signup = async (name: string) => {
      const response = await app.request("/api/auth/sign-up/email", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, email: name + "@example.com", password: "StrongPassword123!" }),
      });
      expect(response.status).toBe(200);
      const cookie = response.headers.get("set-cookie")?.split(";", 1)[0];
      expect(cookie).toBeTruthy();
      const session = await auth.api.getSession({ headers: new Headers({ cookie: cookie! }) });
      expect(session?.user.id).toBeTruthy();
      return { cookie: cookie!, userId: session!.user.id };
    };
    const alice = await signup("alice");
    const bob = await signup("bob");
    expect(alice.userId).not.toBe(bob.userId);
    const create = async (cookie: string) => {
      const response = await app.request("/runs", {
        method: "POST", headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ prompt: "booking", locale: "en", idempotencyKey: "same-key" }),
      });
      expect(response.status).toBe(201);
      return (await response.json() as { run: { id: string; userId: string; projectId: string } }).run;
    };
    const first = await create(alice.cookie);
    const second = await create(bob.cookie);
    expect(first.userId).toBe(alice.userId);
    expect(second.userId).toBe(bob.userId);
    expect(first.id).not.toBe(second.id);
    expect(first.projectId).not.toBe(second.projectId);
    const projects = await app.request("/projects", { headers: { cookie: alice.cookie } });
    expect((await projects.json() as { projects: { id: string }[] }).projects.map(p => p.id)).toEqual([first.projectId]);
    for (const path of ["/projects/" + first.projectId, "/projects/" + first.projectId + "/runs", "/projects/" + crypto.randomUUID()]) {
      const denied = await app.request(path, { headers: { cookie: bob.cookie } });
      expect(denied.status).toBe(404);
      expect(await denied.json()).toEqual({ ok: false, error: "not_found" });
    }
    const foreignCreate = await app.request("/runs", { method: "POST", headers: { cookie: bob.cookie, "content-type": "application/json" }, body: JSON.stringify({ projectId: first.projectId, prompt: "foreign", locale: "en" }) });
    expect(foreignCreate.status).toBe(404);
    const history = await app.request("/projects/" + first.projectId + "/runs", { headers: { cookie: alice.cookie } });
    expect(await history.json()).toMatchObject({ ok: true, runs: [{ id: first.id, prompt: "booking" }] });
    expect((await app.request("/projects")).status).toBe(401);
    expect((await create(alice.cookie)).id).toBe(first.id);
    expect((await app.request("/runs/" + first.id, { headers: { cookie: alice.cookie } })).status).toBe(200);
    for (const path of ["/runs/" + first.id, "/runs/" + first.id + "/events", "/runs/missing/events"]) {
      const denied = await app.request(path, { headers: { cookie: bob.cookie, "last-event-id": "invalid" } });
      expect(denied.status).toBe(404);
      expect(await denied.json()).toEqual({ ok: false, error: "not_found" });
    }
    const gap = await app.request("/runs/" + first.id + "/events", { headers: { cookie: alice.cookie, "last-event-id": "invalid" } });
    expect(gap.status).toBe(409);
    const guest = await app.request("/runs/" + first.id + "/events");
    expect(guest.status).toBe(401);
  }, 15000);

  it("reopens a server-owned project after normal shutdown", async () => {
    const root = await mkdtemp(join(tmpdir(), "jericho-server-project-"));
    const env = {
      NODE_ENV: "test",
      JERICHO_TEST_PRINCIPAL: "local-test",
      BETTER_AUTH_SECRET: "jericho-test-secret-01234567890123456789",
      JERICHO_AUTH_DB_PATH: ":memory:",
      JERICHO_RUN_DB_PATH: join(root, "runs.sqlite"),
    };
    try {
      const first = await createServerApp(env);
      let projectId: string;
      try {
        const res = await first.request("/runs", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ prompt: "booking", locale: "en" }),
        });
        expect(res.status).toBe(201);
        projectId = (await res.json() as { run: { projectId: string } }).run.projectId;
      } finally { first.closeStore(); }
      const second = await createServerApp(env);
      try {
        const res = await second.request("/projects/" + projectId + "/runs");
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ ok: true, runs: [{ projectId, prompt: "booking" }] });
      } finally { second.closeStore(); }
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it("signs in again, signs out, and revokes the old session for owned projects", async () => {
    const { app } = await authenticatedApp();
    const email = "workspace-auth@example.com";
    const password = "StrongPassword123!";
    const request = (path: string, body: unknown, cookie?: string) => app.request(path, {
      method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });
    const signup = await request("/api/auth/sign-up/email", { name: "Workspace User", email, password });
    expect(signup.status).toBe(200);
    const initial = signup.headers.get("set-cookie")?.split(";", 1)[0];
    expect(initial).toBeTruthy();
    expect((await request("/api/auth/sign-out", {}, initial)).status).toBe(200);
    expect((await app.request("/projects", { headers: { cookie: initial! } })).status).toBe(401);
    const signin = await request("/api/auth/sign-in/email", { email, password });
    expect(signin.status).toBe(200);
    const cookie = signin.headers.get("set-cookie")?.split(";", 1)[0];
    expect(cookie).toBeTruthy();
    expect((await app.request("/projects", { headers: { cookie: cookie! } })).status).toBe(200);
    const created = await request("/runs", { prompt: "booking app", locale: "en" }, cookie);
    expect(created.status).toBe(201);
    const projectId = (await created.json() as { run: { projectId: string } }).run.projectId;
    expect((await request("/api/auth/sign-out", {}, cookie)).status).toBe(200);
    expect((await app.request("/projects/" + projectId + "/runs", { headers: { cookie: cookie! } })).status).toBe(401);
    const session = await app.request("/api/auth/get-session", { headers: { cookie: cookie! } });
    expect(session.status).toBe(200);
    expect(await session.json()).toBeNull();
  }, 15000);

  it("rejects an unauthenticated request even when auth is configured", async () => {
    const { app } = await authenticatedApp();
    const response = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: "abc", locale: "en" }),
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ ok: false, error: "unauthenticated" });
  });
});

describe("local generation route (injected provider only)", () => {
  it("authorizes owned original prompts before generation, never executes or advances the run", async () => {
    const store = await RunStore.open();
    try {
      const auth = createAuth({ BETTER_AUTH_SECRET: "jericho-test-secret-01234567890123456789", JERICHO_AUTH_DB_PATH: ":memory:", NODE_ENV: "test" });
      const output = { outcome: "generated", title: "Tasks", locale: "en", files: { "index.html": "<html>Tasks</html>", "styles.css": "body{}", "app.js": "document.body.dataset.test='1'" } };
      const generate = vi.fn(async () => ({ output, usage: null }));
      const generation = new GenerationService({ kind: "fixture", model: "fixture", generate });
      const app = createApp({ auth, store, generation, generationOrigin: "http://localhost:5173" });
      async function signup(name: string) {
        const res = await app.request("/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, email: name + "@example.test", password: "StrongPassword123!" }) });
        expect(res.status).toBe(200);
        const cookie = res.headers.get("set-cookie")?.split(";")[0];
        expect(cookie).toBeTruthy();
        return cookie!;
      }
      const alice = await signup("artifact-alice"), bob = await signup("artifact-bob");
      const post = (path: string, body: unknown, cookie?: string, extra?: Record<string, string>) => app.request(path, { method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...extra }, body: JSON.stringify(body) });
      const created = await post("/runs", { prompt: "Create a task manager", locale: "en" }, alice);
      expect(created.status).toBe(201);
      const { run } = await created.json() as { run: { id: string; projectId: string; userId: string } };
      const path = "/projects/" + run.projectId + "/runs/" + run.id + "/artifact";
      expect((await post(path, { confirm: true })).status).toBe(401);
      expect((await post(path, { confirm: true }, bob)).status).toBe(404);
      expect((await post(path, { confirm: true }, alice, { origin: "https://foreign.example" })).status).toBe(403);
      expect((await post(path, { confirm: true }, alice)).status).toBe(403);
      expect((await post(path, { confirm: true, model: "cloud" }, alice, { origin: "http://localhost:5173" })).status).toBe(400);
      expect((await post(path, { confirm: true, prompt: "override" }, alice, { origin: "http://localhost:5173" })).status).toBe(400);
      expect(generate).not.toHaveBeenCalled();
      const ok = await post(path, { confirm: true }, alice, { origin: "http://localhost:5173" });
      expect(ok.status).toBe(200);
      expect(ok.headers.get("cache-control")).toBe("no-store");
      expect(await ok.json()).toMatchObject({ ok: true, runId: run.id, projectId: run.projectId, generation: { artifact: output, execution: "not_executed" } });
      expect(generate).toHaveBeenCalledWith({ prompt: "Create a task manager", locale: "en" }, expect.anything());
      expect(store.get({ userId: run.userId }, run.id).state).toBe("created");
      expect((await post(path, { confirm: true }, alice, { origin: "http://localhost:5173" })).status).toBe(429);
      const followup = await post("/runs", { projectId: run.projectId, prompt: "change color", locale: "en" }, alice);
      const next = (await followup.json() as { run: { id: string } }).run;
      expect((await post("/projects/" + run.projectId + "/runs/" + next.id + "/artifact", { confirm: true }, alice, { origin: "http://localhost:5173" })).status).toBe(409);
      expect(generate).toHaveBeenCalledTimes(1);
    } finally { store.close(); }
  }, 15000);
  it("returns disabled for an owner unless explicitly configured", async () => {
    const store = await RunStore.open();
    try {
      const principal = { userId: "alice" };
      const run = store.create({ principal, prompt: "Create a task manager", locale: "en" });
      const app = createApp({ principal, store });
      const res = await app.request("/projects/" + run.projectId + "/runs/" + run.id + "/artifact", { method: "POST", headers: { "content-type": "application/json" }, body: '{"confirm":true}' });
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ ok: false, error: "generation_disabled" });
    } finally { store.close(); }
  });
});

describe("generation security review", () => {
  it("refuses to enable Ollama with a test principal before opening storage", async () => {
    await expect(createServerApp({ NODE_ENV: "development", JERICHO_TEST_PRINCIPAL: "alice", JERICHO_AI_PROVIDER: "ollama", JERICHO_OLLAMA_MODEL: "test:local", JERICHO_OLLAMA_MODEL_DIGEST: "a".repeat(64), JERICHO_OLLAMA_OFFLINE_CONFIRMED: "1" })).rejects.toThrow("Local generation cannot use JERICHO_TEST_PRINCIPAL");
  });
  it("discards generated source when the originating real session is revoked mid-generation", async () => {
    const store = await RunStore.open();
    try {
      const auth = createAuth({ BETTER_AUTH_SECRET: "jericho-test-secret-01234567890123456789", JERICHO_AUTH_DB_PATH: ":memory:", NODE_ENV: "test" });
      let started!: () => void, release!: () => void;
      const entered = new Promise<void>(r => { started = r; });
      const pending = new Promise<void>(r => { release = r; });
      const generation = new GenerationService({ kind: "fixture", model: "fixture", generate: async () => {
        started(); await pending;
        return { output: { outcome: "generated", title: "Tasks", locale: "en", files: { "index.html": "<html>Private</html>", "styles.css": "body{}", "app.js": "void 0" } }, usage: null };
      } });
      const app = createApp({ auth, store, generation, generationOrigin: "http://localhost:5173" });
      const signup = await app.request("/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Revoked", email: "revoked@example.test", password: "StrongPassword123!" }) });
      expect(signup.status).toBe(200);
      const cookie = signup.headers.get("set-cookie")!.split(";")[0]!;
      const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { cookie, "content-type": "application/json", origin: "http://localhost:5173" }, body: JSON.stringify(body) });
      const created = await post("/runs", { prompt: "Create a task app", locale: "en" });
      const { run } = await created.json() as { run: { id: string; projectId: string } };
      const request = post("/projects/" + run.projectId + "/runs/" + run.id + "/artifact", { confirm: true });
      // Ensure the test cannot hang indefinitely if the provider was never entered.
      await Promise.race([entered, Promise.resolve(request).then(() => { throw new Error("provider not entered"); })]);
      try { expect((await post("/api/auth/sign-out", {})).status).toBe(200); }
      finally { release(); }
      const denied = await request;
      expect(denied.status).toBe(401);
      expect(await denied.json()).toEqual({ ok: false, error: "unauthenticated" });
    } finally { store.close(); }
  }, 15000);
});
