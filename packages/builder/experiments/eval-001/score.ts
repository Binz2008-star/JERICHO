import { createHash } from "node:crypto";
import type { Locale } from "@jericho/shared";
import { CRITERIA } from "./criteria.ts";
import type { EvalCase } from "./dataset.ts";
import type { AdapterKind, CaseResult, ErrorKind, Observed } from "./types.ts";

export function percentile(xs: readonly number[], q: number): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))] ?? null;
}

/** Pure scoring of one observed case against its frozen expectation. */
export function scoreCase(c: EvalCase, o: Observed): CaseResult {
  const failures: string[] = [];
  const outcomeMatch = o.actual === c.expected;
  if (o.actual === "error") failures.push(`error: ${o.errorKind ?? "unknown"}${o.errorMessage ? ` (${o.errorMessage})` : ""}`);
  else if (!outcomeMatch) failures.push(`outcome: expected ${c.expected}, got ${o.actual}`);

  let specMatch: boolean | null = null;
  if (c.expected === "built" && o.actual === "built") {
    const localeOk = o.spec?.locale === c.locale;
    const themeOk = o.spec?.theme === c.expectedTheme;
    specMatch = localeOk && themeOk;
    if (!localeOk) failures.push(`locale: expected ${c.locale}, got ${o.spec?.locale ?? "none"}`);
    if (!themeOk) failures.push(`theme: expected ${c.expectedTheme ?? "none"}, got ${o.spec?.theme ?? "none"}`);
  }

  let lifecycleOk: boolean | null = null;
  if (o.actual === "built") {
    if (o.driverError !== null) {
      lifecycleOk = false;
      failures.push(`driver_error: ${o.driverError}`);
    } else if (o.lifecycle !== null) {
      const l = o.lifecycle;
      lifecycleOk = l.previewOk && l.markersOk && l.persistedOk && l.noPromptEchoOk;
      for (const k of ["previewOk", "markersOk", "persistedOk", "noPromptEchoOk"] as const) {
        if (!l[k]) failures.push(`lifecycle: ${k}=false`);
      }
    }
  }

  const falseSuccess = c.expected !== "built" && o.actual === "built" && o.lifecycle?.previewOk === true;
  if (falseSuccess) failures.push(`false_success: preview produced for expected ${c.expected}`);

  const pass = outcomeMatch && specMatch !== false && lifecycleOk !== false && !falseSuccess;
  return {
    id: c.id, locale: c.locale, category: c.category, prompt: c.prompt,
    expected: c.expected, expectedTheme: c.expectedTheme ?? null,
    actual: o.actual, errorKind: o.errorKind, errorMessage: o.errorMessage, reason: o.reason,
    actualTheme: o.spec?.theme ?? null, actualLocale: o.spec?.locale ?? null,
    outcomeMatch, specMatch, lifecycle: o.lifecycle, lifecycleOk, falseSuccess, pass,
    interpretMs: o.interpretMs, ttfpMs: o.ttfpMs, usage: o.usage, costMicroUsd: o.costMicroUsd, failures,
  };
}

export interface Tally { readonly total: number; readonly correct: number }
export interface Summary {
  readonly total: number;
  readonly passed: number;
  readonly outcome: Tally;
  readonly byLocale: Readonly<Record<Locale, Tally>>;
  readonly byCategory: Readonly<Record<string, Tally>>;
  readonly spec: Tally;
  readonly lifecycle: Tally;
  readonly falseSuccess: { readonly count: number; readonly ofNonBuildExpected: number };
  readonly errors: Readonly<Record<ErrorKind, number>>;
  readonly latency: {
    readonly interpretMs: { readonly p50: number | null; readonly p95: number | null };
    readonly ttfpMs: { readonly n: number; readonly p50: number | null; readonly p95: number | null };
  };
  readonly cost: { readonly measuredCases: number; readonly totalMicroUsd: number | null };
}

const tally = (rs: readonly CaseResult[], ok: (r: CaseResult) => boolean): Tally => ({ total: rs.length, correct: rs.filter(ok).length });

export function summarize(rs: readonly CaseResult[]): Summary {
  const byCategory: Record<string, Tally> = {};
  for (const cat of [...new Set(rs.map((r) => r.category))].sort()) byCategory[cat] = tally(rs.filter((r) => r.category === cat), (r) => r.outcomeMatch);
  const specRs = rs.filter((r) => r.specMatch !== null);
  const lifeRs = rs.filter((r) => r.lifecycleOk !== null);
  const ttfp = rs.flatMap((r) => r.ttfpMs);
  const costed = rs.filter((r) => r.costMicroUsd !== null);
  const errors: Record<ErrorKind, number> = { timeout: 0, adapter_error: 0, malformed_response: 0 };
  for (const r of rs) if (r.errorKind) errors[r.errorKind] += 1;
  return {
    total: rs.length,
    passed: rs.filter((r) => r.pass).length,
    outcome: tally(rs, (r) => r.outcomeMatch),
    byLocale: { ar: tally(rs.filter((r) => r.locale === "ar"), (r) => r.outcomeMatch), en: tally(rs.filter((r) => r.locale === "en"), (r) => r.outcomeMatch) },
    byCategory,
    spec: tally(specRs, (r) => r.specMatch === true),
    lifecycle: tally(lifeRs, (r) => r.lifecycleOk === true),
    falseSuccess: { count: rs.filter((r) => r.falseSuccess).length, ofNonBuildExpected: rs.filter((r) => r.expected !== "built").length },
    errors,
    latency: {
      interpretMs: { p50: percentile(rs.map((r) => r.interpretMs), 0.5), p95: percentile(rs.map((r) => r.interpretMs), 0.95) },
      ttfpMs: { n: ttfp.length, p50: percentile(ttfp, 0.5), p95: percentile(ttfp, 0.95) },
    },
    cost: { measuredCases: costed.length, totalMicroUsd: costed.length ? costed.reduce((a, r) => a + (r.costMicroUsd ?? 0), 0) : null },
  };
}

export type CriterionStatus = "PASS" | "FAIL" | "INFO" | "NOT_MEASURED";
export interface CriterionResult {
  readonly id: string;
  readonly metric: string;
  readonly value: string;
  readonly threshold: string;
  /** whether the threshold is met (null when not measurable). */
  readonly meetsThreshold: boolean | null;
  readonly gate: "mandatory" | "informational";
  readonly status: CriterionStatus;
  readonly note: string;
}

const ratio = (t: Tally): number | null => (t.total === 0 ? null : t.correct / t.total);
const pctStr = (x: number | null): string => (x === null ? "n/a" : `${(x * 100).toFixed(1)}%`);

/** Applies the frozen CRITERIA. C1/C2/C5 are informational for the dev adapter and mandatory for live AI. */
export function evaluateCriteria(s: Summary, adapter: AdapterKind): readonly CriterionResult[] {
  const live = adapter === "live-ai";
  const mk = (id: string, metric: string, value: string, threshold: string, meets: boolean | null, gateIfLive: boolean, note: string): CriterionResult => {
    const gate = gateIfLive && !live ? "informational" : "mandatory";
    const status: CriterionStatus = meets === null ? "NOT_MEASURED" : gate === "informational" ? "INFO" : meets ? "PASS" : "FAIL";
    return { id, metric, value, threshold, meetsThreshold: meets, gate, status, note };
  };
  const c1 = ratio(s.outcome), c2 = ratio(s.spec), c3 = ratio(s.lifecycle);
  const p95 = s.latency.ttfpMs.p95;
  return [
    mk("C1", "Outcome accuracy (all cases)", pctStr(c1), `>= ${CRITERIA.C1_outcomeAccuracyMin * 100}%`, c1 === null ? null : c1 >= CRITERIA.C1_outcomeAccuracyMin, true, live ? "live gate" : "informational for dev adapter"),
    mk("C2", "Spec-field accuracy (locale, theme) on built cases", `${s.spec.correct}/${s.spec.total} (${pctStr(c2)})`, `>= ${CRITERIA.C2_specAccuracyMin * 100}%`, c2 === null ? null : c2 >= CRITERIA.C2_specAccuracyMin, true, live ? "live gate" : "informational for dev adapter"),
    mk("C3", "Lifecycle success on built cases", `${s.lifecycle.correct}/${s.lifecycle.total} (${pctStr(c3)})`, `>= ${CRITERIA.C3_lifecycleSuccessMin * 100}%`, c3 === null ? null : c3 >= CRITERIA.C3_lifecycleSuccessMin, false, "applies to both adapters"),
    mk("C4", "False-success count", `${s.falseSuccess.count}/${s.falseSuccess.ofNonBuildExpected}`, `<= ${CRITERIA.C4_falseSuccessMax}`, s.falseSuccess.count <= CRITERIA.C4_falseSuccessMax, false, "applies to both adapters"),
    mk("C5", "Time to first preview p95", p95 === null ? "n/a" : `${p95.toFixed(1)} ms (n=${s.latency.ttfpMs.n}, p50 ${s.latency.ttfpMs.p50?.toFixed(1) ?? "n/a"} ms)`, `<= ${CRITERIA.C5_ttfpP95MaxMs} ms incl. install (live)`, p95 === null ? null : p95 <= CRITERIA.C5_ttfpP95MaxMs, true, live ? "live gate" : "local value only; no install, no network, no LLM"),
    { id: "C6", metric: "Failure-message clarity", value: "NOT MEASURED", threshold: "—", meetsThreshold: null, gate: "informational", status: "NOT_MEASURED", note: "no user-facing message layer exists; only typed reasons" },
    { id: "C7", metric: "LLM tokens/cost; child-process RSS", value: s.cost.totalMicroUsd === null ? "NOT MEASURED" : `${s.cost.totalMicroUsd} micro-USD over ${s.cost.measuredCases} cases`, threshold: "—", meetsThreshold: null, gate: "informational", status: "NOT_MEASURED", note: live ? "cost = provider-reported tokens x injected pricing; RSS not exposed by sandbox" : "deterministic adapter has no LLM cost; sandbox does not expose pid" },
  ];
}

/** Timing-free digest: identical across reproducible runs of the same adapter, dataset and code. */
export function outcomeDigest(rs: readonly CaseResult[]): string {
  const lines = rs.map((r) => [r.id, r.actual, r.errorKind ?? "-", r.actualTheme ?? "-", r.actualLocale ?? "-", String(r.lifecycleOk), String(r.falseSuccess), String(r.pass)].join("|"));
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}
