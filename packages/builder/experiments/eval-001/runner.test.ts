import { describe, expect, it } from "vitest";
import type { AppSpec } from "../../src/spec.ts";
import { CASES, type EvalCase } from "./dataset.ts";
import { runEval, safeMessage } from "./runner.ts";
import { outcomeDigest } from "./score.ts";
import type { EvalAdapter, LifecycleChecks, PreviewDriver } from "./types.ts";

const GOOD: LifecycleChecks = { previewOk: true, markersOk: true, persistedOk: true, noPromptEchoOk: true };
const okDriver = (checks: LifecycleChecks = GOOD): PreviewDriver => ({ run: ({ full }) => Promise.resolve({ ttfpMs: 5, checks: full ? checks : null }) });
const spec = (over: Partial<AppSpec> = {}): AppSpec => ({ kind: "booking", locale: "en", appName: "Booking Manager", theme: "default", ...over });
const adapter = (fn: (signal: AbortSignal) => Promise<unknown>): EvalAdapter => ({ kind: "dev-deterministic", label: "test", interpret: (_i, s) => fn(s) });
const mk = (over: Partial<EvalCase> = {}): EvalCase => ({ id: "t1", locale: "en", prompt: "Create a booking app", category: "supported", expected: "built", expectedTheme: "default", rationale: "test case", ...over });
const run1 = async (c: EvalCase, a: EvalAdapter, extra: Partial<Parameters<typeof runEval>[0]> = {}) => {
  const [r] = await runEval({ adapter: a, driver: okDriver(), cases: [c], previewReps: 2, ...extra });
  if (!r) throw new Error("no result");
  return r;
};

describe("runner: happy and unsupported paths", () => {
  it("scores a correct build as PASS and records latency per rep", async () => {
    const r = await run1(mk(), adapter(async () => ({ outcome: "built", spec: spec() })));
    expect(r).toMatchObject({ actual: "built", outcomeMatch: true, specMatch: true, lifecycleOk: true, falseSuccess: false, pass: true });
    expect(r.ttfpMs).toHaveLength(2);
  });
  it("accepts an honest unsupported refusal and builds nothing", async () => {
    let driverCalls = 0;
    const [r] = await runEval({ adapter: adapter(async () => ({ outcome: "unsupported", reason: "store not supported" })), driver: { run: () => { driverCalls++; return Promise.resolve({ ttfpMs: 1, checks: null }); } }, cases: [mk({ expected: "unsupported", expectedTheme: undefined as never })] });
    expect(r).toMatchObject({ actual: "unsupported", pass: true, reason: "store not supported", lifecycleOk: null });
    expect(driverCalls).toBe(0);
  });
  it("rejects invalid input at the product gate without calling the adapter", async () => {
    let calls = 0;
    const r = await run1(mk({ prompt: "ab", expected: "rejected_input" }), adapter(async () => { calls++; return {}; }));
    expect(r).toMatchObject({ actual: "rejected_input", pass: true });
    expect(calls).toBe(0);
  });
});

describe("runner: malformed responses never crash the run", () => {
  const bad: ReadonlyArray<readonly [string, unknown]> = [
    ["null", null], ["string", "built"], ["empty object", {}], ["unknown outcome", { outcome: "maybe" }],
    ["built without spec", { outcome: "built" }],
    ["invalid theme", { outcome: "built", spec: { ...spec(), theme: "pink" } }],
    ["extra key", { outcome: "built", spec: spec(), note: "x" }],
    ["unsupported without reason", { outcome: "unsupported" }],
    ["negative usage", { outcome: "built", spec: spec(), usage: { inputTokens: -1, outputTokens: 0 } }],
  ];
  it.each(bad)("%s -> malformed_response", async (_n, payload) => {
    const r = await run1(mk(), adapter(async () => payload));
    expect(r).toMatchObject({ actual: "error", errorKind: "malformed_response", pass: false });
    expect(r.errorMessage).not.toContain("pink");
  });
  it("continues with later cases after a malformed one", async () => {
    let n = 0;
    const out = await runEval({ adapter: adapter(async () => (n++ === 0 ? null : { outcome: "built", spec: spec() })), driver: okDriver(), cases: [mk({ id: "a" }), mk({ id: "b" })], previewReps: 1 });
    expect(out.map((r) => [r.id, r.actual])).toEqual([["a", "error"], ["b", "built"]]);
  });
});

describe("runner: adapter failures and timeouts", () => {
  it("times out a hung adapter, aborts its signal, and moves on", async () => {
    let signal: AbortSignal | undefined;
    const r = await run1(mk(), adapter((s) => { signal = s; return new Promise(() => undefined); }), { caseTimeoutMs: 30 });
    expect(r).toMatchObject({ actual: "error", errorKind: "timeout", pass: false });
    expect(signal?.aborted).toBe(true);
  });
  it("classifies a throwing adapter and redacts secrets from the message", async () => {
    const r = await run1(mk(), adapter(async () => { throw new Error(`401 invalid key ${["sk", "live", "ABCDEF123456"].join("-")} ${["Bearer", "abc.def.ghi"].join(" ")}`); }));
    expect(r).toMatchObject({ actual: "error", errorKind: "adapter_error" });
    expect(r.errorMessage).not.toMatch(/sk-live|abc\.def/);
    expect(r.errorMessage).toContain("[redacted]");
  });
  it("safeMessage bounds length", () => { expect(safeMessage(new Error("x".repeat(1000)))).toHaveLength(200); });
  it("a hung driver yields built + lifecycle failure, not a hang", async () => {
    const r = await run1(mk(), adapter(async () => ({ outcome: "built", spec: spec() })), { driver: { run: () => new Promise(() => undefined) }, driverTimeoutMs: 30 });
    expect(r).toMatchObject({ actual: "built", lifecycleOk: false, pass: false });
    expect(r.failures.join(" ")).toContain("driver_error");
  });
  it("a throwing driver is a lifecycle failure", async () => {
    const r = await run1(mk(), adapter(async () => ({ outcome: "built", spec: spec() })), { driver: { run: () => Promise.reject(new Error("boom")) } });
    expect(r).toMatchObject({ lifecycleOk: false, pass: false });
  });
});

describe("runner: scoring failures are reported, not hidden", () => {
  it("wrong theme fails spec accuracy", async () => {
    const r = await run1(mk(), adapter(async () => ({ outcome: "built", spec: spec({ theme: "luxury" }) })));
    expect(r).toMatchObject({ outcomeMatch: true, specMatch: false, pass: false });
    expect(r.failures).toContain("theme: expected default, got luxury");
  });
  it("wrong locale fails spec accuracy", async () => {
    const r = await run1(mk(), adapter(async () => ({ outcome: "built", spec: spec({ locale: "ar" }) })));
    expect(r.specMatch).toBe(false);
  });
  it("detects a false success when an unsupported request gets a preview", async () => {
    const r = await run1(mk({ expected: "unsupported", prompt: "I want to open a bookstore website" }), adapter(async () => ({ outcome: "built", spec: spec() })));
    expect(r).toMatchObject({ actual: "built", outcomeMatch: false, falseSuccess: true, pass: false });
  });
  it("any failed lifecycle check fails the case", async () => {
    for (const k of ["previewOk", "markersOk", "persistedOk", "noPromptEchoOk"] as const) {
      const [r] = await runEval({ adapter: adapter(async () => ({ outcome: "built", spec: spec() })), driver: okDriver({ ...GOOD, [k]: false }), cases: [mk()], previewReps: 1 });
      expect(r?.lifecycleOk).toBe(false);
      expect(r?.failures).toContain(`lifecycle: ${k}=false`);
    }
  });
});

describe("runner: cost accounting", () => {
  const pricing = { inputPerMTokMicroUsd: 3_000_000, outputPerMTokMicroUsd: 15_000_000 };
  const built = (usage?: unknown): unknown => ({ outcome: "built", spec: spec(), ...(usage ? { usage } : {}) });
  it("computes cost from reported usage and injected pricing", async () => {
    const r = await run1(mk(), adapter(async () => built({ inputTokens: 1000, outputTokens: 500 })), { pricing });
    expect(r.costMicroUsd).toBe(10_500);
  });
  it("leaves cost null (not zero) without pricing or without usage", async () => {
    expect((await run1(mk(), adapter(async () => built({ inputTokens: 1, outputTokens: 1 })))).costMicroUsd).toBeNull();
    expect((await run1(mk(), adapter(async () => built()), { pricing })).costMicroUsd).toBeNull();
  });
  it("rejects impossible usage as malformed", async () => {
    const r = await run1(mk(), adapter(async () => built({ inputTokens: 1, outputTokens: 0, cachedInputTokens: 5 })), { pricing });
    expect(r).toMatchObject({ actual: "error", errorKind: "malformed_response" });
  });
});

describe("runner: reproducibility", () => {
  it("same adapter+dataset yields an identical timing-free digest across runs", async () => {
    const a = adapter(async (_s) => ({ outcome: "built", spec: spec() }));
    let t = 0;
    const jitter: PreviewDriver = { run: ({ full }) => Promise.resolve({ ttfpMs: ++t * 7, checks: full ? GOOD : null }) };
    const cases = CASES.slice(0, 6);
    const r1 = await runEval({ adapter: a, driver: jitter, cases, previewReps: 2 });
    const r2 = await runEval({ adapter: a, driver: jitter, cases, previewReps: 2 });
    expect(r1.map((r) => r.ttfpMs)).not.toEqual(r2.map((r) => r.ttfpMs));
    expect(outcomeDigest(r1)).toBe(outcomeDigest(r2));
  });
  it("digest changes when any outcome changes", async () => {
    const cases = CASES.slice(0, 3);
    const a = await runEval({ adapter: adapter(async () => ({ outcome: "built", spec: spec() })), driver: okDriver(), cases, previewReps: 1 });
    const b = await runEval({ adapter: adapter(async () => ({ outcome: "unsupported", reason: "no" })), driver: okDriver(), cases, previewReps: 1 });
    expect(outcomeDigest(a)).not.toBe(outcomeDigest(b));
  });
});
