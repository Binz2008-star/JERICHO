import { describe, expect, it } from "vitest";
import { createWorkspaceApi, ApiError } from "./workspace-api";
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
const user = { id: "u1", email: "a@example.com", name: "A" };

describe("workspace API", () => {
  it("confirms sign-in through a server session and keeps tokens out of the return value", async () => {
    const calls: string[] = [];
    const api = createWorkspaceApi(async (path, init) => {
      calls.push(String(path));
      expect(init?.credentials).toBe("same-origin");
      expect(init?.cache).toBe("no-store");
      if (calls.length === 1) return json({ token: "fixture" });
      return json({ user, session: { token: "fixture" } });
    });
    expect(await api.signIn("a@example.com", "password")).toEqual(user);
    expect(calls).toEqual(["/api/auth/sign-in/email", "/api/auth/get-session"]);
  });
  it("does not claim authentication when session is absent", async () => {
    let n = 0;
    const api = createWorkspaceApi(async () => json(++n === 1 ? {} : null));
    await expect(api.signUp("A", "a@example.com", "password")).rejects.toMatchObject({ status: 401 });
  });
  it("confirms sign-out; refuses stale sessions", async () => {
    const api = createWorkspaceApi(async () => json({ user }));
    await expect(api.signOut()).rejects.toMatchObject({ status: 409 });
    const signedOut = createWorkspaceApi(async (path) => json(String(path).endsWith("get-session") ? null : { success: true }));
    await expect(signedOut.signOut()).resolves.toBeUndefined();
  });
  it("uses the server-generated ID and submits no identity fields", async () => {
    const api = createWorkspaceApi(async (path, init) => {
      expect(path).toBe("/runs");
      expect(JSON.parse(String(init?.body))).toEqual({ prompt: "booking", locale: "en" });
      return json({ run: { id: "r1", projectId: "p1", state: "created" } }, 201);
    });
    expect(await api.createRun("booking", "en")).toEqual({ id: "r1", projectId: "p1", state: "created", prompt: "booking" });
  });
  it("uses the selected project for later requests", async () => {
    const api = createWorkspaceApi(async (_path, init) => {
      expect(JSON.parse(String(init?.body))).toEqual({ prompt: "change theme", locale: "ar", projectId: "p1" });
      return json({ run: { id: "r2", projectId: "p1", state: "created" } }, 201);
    });
    expect((await api.createRun("change theme", "ar", "p1")).id).toBe("r2");
  });
  it("rejects cross-project responses and malformed states", async () => {
    const api = createWorkspaceApi(async () => json({ runs: [{ id: "r1", projectId: "foreign", prompt: "booking", state: "created" }] }));
    await expect(api.history("p1")).rejects.toBeInstanceOf(ApiError);
    const invalid = createWorkspaceApi(async () => json({ run: { id: "r1", projectId: "p1", state: "invented" } }));
    await expect(invalid.createRun("booking", "en")).rejects.toMatchObject({ status: 502 });
  });
  it("does not convert authorization or network errors into empty projects", async () => {
    const denied = createWorkspaceApi(async () => json({ error: "unauthenticated" }, 401));
    await expect(denied.projects()).rejects.toMatchObject({ status: 401 });
    const offline = createWorkspaceApi(async () => { throw new Error("offline"); });
    await expect(offline.projects()).rejects.toMatchObject({ status: 0 });
  });
  it("rejects contradictory or duplicate preview decisions", async () => {
    const ready = { status: "ready", source: "dev-deterministic", spec: { kind: "booking", locale: "en", appName: "Booking", theme: "default" }, rejectedLatest: true, bookings: [], decisions: [{ runId: "r1", supported: true }, { runId: "r2", supported: false }] };
    const api = createWorkspaceApi(async () => json({ preview: ready }));
    expect((await api.preview("p1")).decisions).toEqual(ready.decisions);
    const contradictory = createWorkspaceApi(async () => json({ preview: { ...ready, rejectedLatest: false } }));
    await expect(contradictory.preview("p1")).rejects.toMatchObject({ status: 502 });
    const duplicate = createWorkspaceApi(async () => json({ preview: { ...ready, decisions: [{ runId: "r1", supported: true }, { runId: "r1", supported: false }] } }));
    await expect(duplicate.preview("p1")).rejects.toMatchObject({ status: 502 });
  });
  it("reads actual server project metadata", async () => {
    const row = { id: "p1", locale: "ar", createdAt: "2026-12-04T00:00:00.000Z", title: "Booking app" };
    const api = createWorkspaceApi(async () => json({ projects: [row] }));
    expect(await api.projects()).toEqual([row]);
  });
});
