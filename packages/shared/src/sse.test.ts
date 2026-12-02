import { describe, expect, it } from "vitest";
import { decideSseAction, parseRunEvent, eventsAfter } from "./sse";

const base = {
  id: "1",
  runId: "r1",
  state: "generating" as const,
  at: "2026-11-23T12:00:00.000Z",
};

describe("decideSseAction", () => {
  it("stops on user cancel", () => {
    const a = decideSseAction({ attempt: 1, maxAttempts: 5, lastEvent: null, userCancelled: true });
    expect(a).toEqual({ kind: "stop", reason: "cancelled" });
  });

  it("stops on terminal state even if connection dropped", () => {
    const a = decideSseAction({
      attempt: 1,
      maxAttempts: 5,
      userCancelled: false,
      lastEvent: { ...base, id: "9", state: "preview_ready", previewUrl: "https://preview.example/p" },
    });
    expect(a).toEqual({ kind: "stop", reason: "terminal" });
  });

  it("stops on 409 gap without reconnect", () => {
    const a = decideSseAction({
      status: 409,
      attempt: 1,
      maxAttempts: 5,
      lastEvent: { ...base, id: "2" },
      userCancelled: false,
    });
    expect(a).toEqual({ kind: "stop", reason: "gap" });
  });

  it("stops on auth and not-found without reconnect", () => {
    expect(decideSseAction({ status: 401, attempt: 1, maxAttempts: 5, lastEvent: null, userCancelled: false }).kind).toBe("stop");
    expect(decideSseAction({ status: 404, attempt: 1, maxAttempts: 5, lastEvent: null, userCancelled: false })).toEqual({
      kind: "stop",
      reason: "not_found",
    });
  });

  it("reconnects with backoff and last id on network drop", () => {
    const a = decideSseAction({
      attempt: 2,
      maxAttempts: 5,
      userCancelled: false,
      lastEvent: { ...base, id: "42" },
    });
    expect(a.kind).toBe("reconnect");
    if (a.kind === "reconnect") {
      expect(a.afterId).toBe("42");
      expect(a.delayMs).toBe(2000);
    }
  });

  it("stops after max attempts", () => {
    const a = decideSseAction({ attempt: 5, maxAttempts: 5, lastEvent: { ...base }, userCancelled: false });
    expect(a).toEqual({ kind: "stop", reason: "max_retries" });
  });
});

describe("eventsAfter", () => {
  const h = [
    { ...base, id: "1" },
    { ...base, id: "2" },
    { ...base, id: "3" },
  ];
  it("returns all when lastId is empty", () => {
    const r = eventsAfter(h, null);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.events.map((e) => e.id)).toEqual(["1", "2", "3"]);
  });
  it("returns events strictly after a known id", () => {
    const r = eventsAfter(h, "2");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.events.map((e) => e.id)).toEqual(["3"]);
  });
  it("returns gap when id is unknown instead of silent full replay", () => {
    expect(eventsAfter(h, "missing")).toEqual({ ok: false, reason: "gap" });
  });
});

describe("parseRunEvent", () => {
  it("accepts a valid non-terminal event", () => {
    const r = parseRunEvent(base);
    expect(r.ok).toBe(true);
  });

  it("rejects preview_ready without previewUrl", () => {
    const r = parseRunEvent({ ...base, state: "preview_ready" });
    expect(r).toEqual({ ok: false, error: "invalid" });
  });

  it("rejects unknown fields and bad state", () => {
    expect(parseRunEvent({ ...base, extra: 1 }).ok).toBe(false);
    expect(parseRunEvent({ ...base, state: "done" }).ok).toBe(false);
  });
});
