import { describe, expect, it } from "vitest";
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
    const r = await createApp().request("/runs", { method: "POST", body: JSON.stringify({ projectId: "p", prompt: "a", locale: "en" }), headers: { "content-type": "application/json" } });
    expect(r.status).toBe(401);
  });

  it("rejects a client-supplied user_id", async () => {
    const app = await localApp();
    const r = await app.request("/runs", { method: "POST", body: JSON.stringify({ projectId: "p", prompt: "a", locale: "en", user_id: "bob" }), headers: { "content-type": "application/json" } });
    expect(r.status).toBe(400);
  });

  it("creates a run under the injected principal and replays events", async () => {
    const app = await localApp();
    const created = await app.request("/runs", { method: "POST", body: JSON.stringify({ projectId: "p", prompt: "booking", locale: "ar" }), headers: { "content-type": "application/json" } });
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
    const created = await alice.request("/runs", { method: "POST", body: JSON.stringify({ projectId: "p", prompt: "a", locale: "en" }), headers: { "content-type": "application/json" } });
    const id = ((await created.json()) as { run: { id: string } }).run.id;
    const hidden = await bob.request(`/runs/${id}/events`);
    expect(hidden.status).toBe(404);
    expect(await hidden.json()).toEqual({ ok: false, error: "not_found" });
  });

  it("replays after Last-Event-ID and streams a later terminal event", async () => {
    const store = await RunStore.open();
    const app = createApp({ principal: { userId: "alice" }, store });
    const created = await app.request("/runs", { method: "POST", body: JSON.stringify({ projectId: "p", prompt: "a", locale: "en" }), headers: { "content-type": "application/json" } });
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
    const created = await app.request("/runs", { method: "POST", body: JSON.stringify({ projectId: "p", prompt: "a", locale: "en" }), headers: { "content-type": "application/json" } });
    const id = ((await created.json()) as { run: { id: string } }).run.id;
    const gap = await app.request(`/runs/${id}/events`, { headers: { "last-event-id": "99" } });
    expect(gap.status).toBe(409);
    expect(store.get({ userId: "alice" }, id).state).toBe("created");
  });

  it("refuses runs unless a test principal is configured", async () => {
    const closed = await createServerApp({ BETTER_AUTH_SECRET: "jericho-test-secret-01234567890123456789", JERICHO_AUTH_DB_PATH: ":memory:" });
    const denied = await closed.request("/runs", { method: "POST", body: JSON.stringify({ projectId: "p", prompt: "a", locale: "en" }), headers: { "content-type": "application/json" } });
    expect(denied.status).toBe(401);
    const open = await createServerApp({ BETTER_AUTH_SECRET: "jericho-test-secret-01234567890123456789", JERICHO_TEST_PRINCIPAL: "local-test", JERICHO_AUTH_DB_PATH: ":memory:", NODE_ENV: "test" });
    const created = await open.request("/runs", { method: "POST", body: JSON.stringify({ projectId: "p", prompt: "a", locale: "en", user_id: "bob" }), headers: { "content-type": "application/json" } });
    expect(created.status).toBe(400);
  });

  it.each(["production", "staging", undefined])("rejects test principal outside explicit test/development mode (%s)", async (mode) => {
    await expect(createServerApp({
      BETTER_AUTH_SECRET: "jericho-test-secret-01234567890123456789",
      JERICHO_TEST_PRINCIPAL: "local-test",
      JERICHO_AUTH_DB_PATH: ":memory:",
      ...(mode === undefined ? {} : { NODE_ENV: mode }),
    })).rejects.toThrow("JERICHO_TEST_PRINCIPAL is allowed only in explicit test or development environments");
  });

  it("permits an explicit development test principal", async () => {
    const app = await createServerApp({
      BETTER_AUTH_SECRET: "jericho-test-secret-01234567890123456789",
      JERICHO_TEST_PRINCIPAL: "local-test",
      JERICHO_AUTH_DB_PATH: ":memory:",
      NODE_ENV: "development",
    });
    const response = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId: "p", prompt: "a", locale: "en" }),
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
      body: JSON.stringify({ projectId: "p", prompt: "a", locale: "en", user_id: "attacker" }),
    });
    expect(run.status).toBe(400);

    const validRun = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookie! },
      body: JSON.stringify({ projectId: "p", prompt: "a", locale: "en" }),
    });
    expect(validRun.status).toBe(201);
    const body = await validRun.json() as { run: { userId: string } };
    expect(body.run.userId).toBe(sessionBody.user.id);
  });

  it("rejects an unauthenticated request even when auth is configured", async () => {
    const { app } = await authenticatedApp();
    const response = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId: "p", prompt: "a", locale: "en" }),
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ ok: false, error: "unauthenticated" });
  });
});
