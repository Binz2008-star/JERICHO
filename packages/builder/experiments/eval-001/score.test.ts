import { describe, expect, it } from "vitest";
import { evaluateCriteria, percentile, summarize } from "./score.ts";
import type { CaseResult } from "./types.ts";

const base: CaseResult = {
  id: "x", locale: "en", category: "supported", prompt: "p", expected: "built", expectedTheme: "default", actual: "built",
  errorKind: null, errorMessage: null, reason: null, actualTheme: "default", actualLocale: "en", outcomeMatch: true, specMatch: true,
  lifecycle: { previewOk: true, markersOk: true, persistedOk: true, noPromptEchoOk: true }, lifecycleOk: true, falseSuccess: false,
  pass: true, interpretMs: 1, ttfpMs: [10, 20], usage: null, costMicroUsd: null, failures: [],
};
const r = (o: Partial<CaseResult>): CaseResult => ({ ...base, ...o });

describe("percentile", () => {
  it("nearest-rank", () => { expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.5)).toBe(5); expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95)).toBe(10); });
  it("empty -> null", () => { expect(percentile([], 0.5)).toBeNull(); });
});

describe("summarize + evaluateCriteria", () => {
  const rs = [
    r({ id: "a" }),
    r({ id: "b", locale: "ar", expected: "unsupported", expectedTheme: null, actual: "built", outcomeMatch: false, specMatch: null, falseSuccess: true, pass: false, category: "substring_trap" }),
    r({ id: "c", actual: "error", errorKind: "timeout", outcomeMatch: false, specMatch: null, lifecycle: null, lifecycleOk: null, ttfpMs: [], pass: false }),
  ];
  const s = summarize(rs);
  it("tallies correctly", () => {
    expect(s.outcome).toEqual({ total: 3, correct: 1 });
    expect(s.byLocale).toEqual({ ar: { total: 1, correct: 0 }, en: { total: 2, correct: 1 } });
    expect(s.falseSuccess).toEqual({ count: 1, ofNonBuildExpected: 1 });
    expect(s.errors.timeout).toBe(1);
    expect(s.latency.ttfpMs.n).toBe(4);
    expect(s.cost.totalMicroUsd).toBeNull();
  });
  it("dev adapter: C1/C2/C5 informational; C3/C4 mandatory; C6/C7 not measured", () => {
    const c = Object.fromEntries(evaluateCriteria(s, "dev-deterministic").map((x) => [x.id, x]));
    expect(c["C1"]?.status).toBe("INFO"); expect(c["C1"]?.meetsThreshold).toBe(false);
    expect(c["C4"]?.status).toBe("FAIL");
    expect(c["C3"]?.status).toBe("PASS");
    expect(c["C6"]?.status).toBe("NOT_MEASURED"); expect(c["C7"]?.status).toBe("NOT_MEASURED");
  });
  it("live adapter: C1 and C5 are mandatory gates", () => {
    const c = Object.fromEntries(evaluateCriteria(s, "live-ai").map((x) => [x.id, x]));
    expect(c["C1"]?.status).toBe("FAIL");
    expect(c["C5"]?.status).toBe("PASS");
  });
  it("no data -> NOT_MEASURED, never a silent pass", () => {
    const c = Object.fromEntries(evaluateCriteria(summarize([]), "live-ai").map((x) => [x.id, x]));
    expect(c["C1"]?.status).toBe("NOT_MEASURED"); expect(c["C3"]?.status).toBe("NOT_MEASURED"); expect(c["C5"]?.status).toBe("NOT_MEASURED");
  });
});
