import { describe, expect, it } from "vitest";
import { createSseClient } from "./sse-client";

const ok = (state: string, id: string, extra: Record<string, unknown> = {}) => ({
  id,
  runId: "r1",
  state,
  at: "2026-11-23T12:00:00.000Z",
  ...extra,
});

describe("createSseClient", () => {
  it("stops on terminal event and does not reconnect", async () => {
    const calls: string[] = [];
    const received: string[] = [];
    const client = createSseClient({
      url: "/runs/r1/events",
      connect: async (_u, lastId) => {
        calls.push(lastId ?? "none");
        return {
          status: 200,
          closed: true,
          events: [ok("generating", "1"), ok("preview_ready", "2", { previewUrl: "https://p.example/a" })],
        };
      },
      onEvent: (e) => received.push(e.id),
      onStop: (r) => calls.push("stop:" + r),
      sleep: async () => {},
    });
    await client.start();
    expect(received).toEqual(["1", "2"]);
    expect(calls).toEqual(["none", "stop:terminal"]);
  });

  it("reconnects with last id after a non-terminal close, then stops at max", async () => {
    const seen: (string | null)[] = [];
    let n = 0;
    const client = createSseClient({
      url: "/runs/r1/events",
      maxAttempts: 3,
      connect: async (_u, lastId) => {
        seen.push(lastId);
        n += 1;
        return { status: 200, closed: true, events: n === 1 ? [ok("generating", "7")] : [] };
      },
      onEvent: () => {},
      onStop: () => {},
      sleep: async () => {},
    });
    await client.start();
    expect(seen).toEqual([null, "7", "7"]);
    expect(client.lastEvent?.id).toBe("7");
  });

  it("stops immediately on 401 without further connects", async () => {
    let connects = 0;
    let reason = "";
    const client = createSseClient({
      url: "/runs/r1/events",
      connect: async () => {
        connects += 1;
        return { status: 401, events: [], closed: true };
      },
      onEvent: () => {},
      onStop: (r) => { reason = r; },
      sleep: async () => {},
    });
    await client.start();
    expect(connects).toBe(1);
    expect(reason).toBe("auth");
  });

  it("cancel during sleep stops with cancelled", async () => {
    let reason = "";
    const client = createSseClient({
      url: "/runs/r1/events",
      connect: async () => ({ status: 200, events: [ok("planning", "1")], closed: true }),
      onEvent: () => {},
      onStop: (r) => { reason = r; },
      sleep: async (_ms, signal) => {
        client.cancel();
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
      },
    });
    await client.start();
    expect(reason).toBe("cancelled");
  });

  it("skips duplicate event ids", async () => {
    const ids: string[] = [];
    const client = createSseClient({
      url: "/runs/r1/events",
      connect: async () => ({
        status: 200,
        closed: true,
        events: [ok("generating", "5"), ok("generating", "5"), ok("failed", "6")],
      }),
      onEvent: (e) => ids.push(e.id),
      onStop: () => {},
      sleep: async () => {},
    });
    await client.start();
    expect(ids).toEqual(["5", "6"]);
  });

  it("max_retries is a connection stop, not a run failure", async () => {
    let reason = "";
    const client = createSseClient({
      url: "/runs/r1/events",
      maxAttempts: 2,
      connect: async () => ({ status: 503, events: [], closed: true }),
      onEvent: () => {},
      onStop: (r) => { reason = r; },
      sleep: async () => {},
    });
    await client.start();
    expect(reason).toBe("max_retries");
    expect(client.lastEvent).toBeNull();
  });

  it("skips invalid events and continues", async () => {
    const ids: string[] = [];
    const client = createSseClient({
      url: "/runs/r1/events",
      connect: async () => ({
        status: 200,
        closed: true,
        events: [{ bad: true }, ok("failed", "9")],
      }),
      onEvent: (e) => ids.push(e.id),
      onStop: () => {},
      sleep: async () => {},
    });
    await client.start();
    expect(ids).toEqual(["9"]);
  });
});
