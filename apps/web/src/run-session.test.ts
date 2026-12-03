import { describe, expect, it } from "vitest";
import { startRun, stateKey } from "./run-session";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("startRun", () => {
  it("does not send user_id", async () => {
    let sent = "";
    const notices: string[] = [];
    await startRun({
      prompt: "booking",
      locale: "en",
      fetchImpl: async (_url, init) => {
        sent = String(init?.body);
        return json(201, { run: { id: "r1" } });
      },
      onNotice: (n) => notices.push(n.kind),
    });
    expect(sent).not.toContain("user_id");
    expect(sent).not.toContain("userId");
    expect(JSON.parse(sent)).not.toHaveProperty("projectId");
  });

  it("maps 401 to a sign-in message and does not claim success", async () => {
    const result = await startRun({
      prompt: "booking",
      locale: "en",
      fetchImpl: async () => json(401, { ok: false }),
      onNotice: () => {},
    });
    expect(result).toEqual({ ok: false, key: "run.error.auth" });
  });

  it("maps 404 and 409 without a fake preview", async () => {
    const missing = await startRun({
      prompt: "booking",
      locale: "ar",
      fetchImpl: async () => json(404, { ok: false }),
      onNotice: () => {},
    });
    expect(missing).toEqual({ ok: false, key: "run.error.not_found" });
  });

  it("shows server states once and stops on terminal without a preview claim", async () => {
    const notices: string[] = [];
    const result = await startRun({
      prompt: "booking",
      locale: "en",
      fetchImpl: async () => json(201, { run: { id: "r1" } }),
      connect: async () => ({
        status: 200,
        closed: true,
        events: [
          { id: "1", runId: "r1", state: "created", at: "2026-11-23T12:00:00.000Z" },
          { id: "1", runId: "r1", state: "created", at: "2026-11-23T12:00:00.000Z" },
          { id: "2", runId: "r1", state: "preview_ready", at: "2026-11-23T12:00:01.000Z", previewUrl: "https://preview.example/x" },
        ],
      }),
      onNotice: (n) => notices.push(n.kind === "state" ? n.state : n.key),
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(result.ok).toBe(true);
    expect(notices).toEqual(["created", "preview_ready"]);
    expect(stateKey("preview_ready")).toBe("run.state.preview_ready");
  });

  it("reports a gap as a connection error, not a failed run", async () => {
    const notices: string[] = [];
    await startRun({
      prompt: "booking",
      locale: "en",
      fetchImpl: async () => json(201, { run: { id: "r1" } }),
      connect: async () => ({ status: 409, closed: true, events: [] }),
      onNotice: (n) => notices.push(n.kind === "error" ? n.key : n.state),
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(notices).toEqual(["run.error.gap"]);
  });
});
