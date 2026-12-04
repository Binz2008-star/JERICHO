import { criteriaSha256, datasetSha256 } from "./criteria.ts";
import { evaluateCriteria, outcomeDigest, summarize, type CriterionResult, type Summary } from "./score.ts";
import type { AdapterKind, CaseResult } from "./types.ts";

export interface EvalMeta {
  readonly adapterKind: AdapterKind;
  readonly adapterLabel: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly node: string;
  readonly platform: string;
  readonly cpu: string;
  readonly git: { readonly head: string | null; readonly dirty: boolean | null };
  readonly params: { readonly previewReps: number; readonly caseTimeoutMs: number; readonly driverTimeoutMs: number; readonly sandbox: string };
  readonly provenance: { readonly datasetCommitOriginal: string; readonly datasetPatchId: string; readonly rebasedOnto: string };
}
export interface EvalReport {
  readonly meta: EvalMeta;
  readonly digests: { readonly datasetSha256: string; readonly criteriaSha256: string; readonly outcomeDigest: string };
  readonly summary: Summary;
  readonly criteria: readonly CriterionResult[];
  readonly cases: readonly CaseResult[];
}

export function buildReport(meta: EvalMeta, cases: readonly CaseResult[]): EvalReport {
  const summary = summarize(cases);
  return {
    meta,
    digests: { datasetSha256: datasetSha256(), criteriaSha256: criteriaSha256(), outcomeDigest: outcomeDigest(cases) },
    summary,
    criteria: evaluateCriteria(summary, meta.adapterKind),
    cases,
  };
}

const cell = (s: string): string => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
const f1 = (n: number | null): string => (n === null ? "n/a" : n.toFixed(1));

export function toMarkdown(r: EvalReport): string {
  const live = r.meta.adapterKind === "live-ai";
  const banner = live
    ? "> **ADAPTER: live-ai.** Real provider results. Cost = provider-reported tokens x injected pricing."
    : "> **ADAPTER: dev-deterministic (keyword rules). NOT an AI model. These numbers measure the rule set and the pipeline around it; they say nothing about AI generation quality.**";
  const s = r.summary;
  const L: string[] = [
    `# Eval 001 results — ${r.meta.adapterKind}`, "", banner,
    "> Sandbox: LocalProcessSandbox is DEV ONLY and NOT isolated; only trusted template output ran in it.", "",
    "## Environment and provenance",
    `- Run: ${r.meta.startedAt} -> ${r.meta.finishedAt}`,
    `- Node ${r.meta.node}, ${r.meta.platform}, CPU: ${r.meta.cpu}`,
    `- Git HEAD: ${r.meta.git.head ?? "unknown"}${r.meta.git.dirty ? " (DIRTY working tree)" : ""}`,
    `- Params: previewReps=${r.meta.params.previewReps}, caseTimeoutMs=${r.meta.params.caseTimeoutMs}, driverTimeoutMs=${r.meta.params.driverTimeoutMs}, sandbox=${r.meta.params.sandbox}`,
    `- Dataset commit (original): ${r.meta.provenance.datasetCommitOriginal} (patch-id ${r.meta.provenance.datasetPatchId}), rebased onto ${r.meta.provenance.rebasedOnto}`,
    `- Dataset SHA-256: \`${r.digests.datasetSha256}\``,
    `- Criteria SHA-256: \`${r.digests.criteriaSha256}\``,
    `- Outcome digest (timing-free, for reproducibility): \`${r.digests.outcomeDigest}\``, "",
    "## Criteria (frozen before the first run)",
    "| ID | Metric | Value | Threshold | Gate | Status | Note |", "|---|---|---|---|---|---|---|",
    ...r.criteria.map((c) => `| ${c.id} | ${cell(c.metric)} | ${cell(c.value)} | ${cell(c.threshold)} | ${c.gate} | **${c.status}**${c.meetsThreshold === null ? "" : c.meetsThreshold ? " (met)" : " (not met)"} | ${cell(c.note)} |`), "",
    "## Summary",
    `- Cases passed (every check): ${s.passed}/${s.total}`,
    `- Outcome accuracy: ${s.outcome.correct}/${s.outcome.total}; ar ${s.byLocale.ar.correct}/${s.byLocale.ar.total}, en ${s.byLocale.en.correct}/${s.byLocale.en.total}`,
    `- Errors: timeout ${s.errors.timeout}, adapter_error ${s.errors.adapter_error}, malformed_response ${s.errors.malformed_response}`,
    `- Interpret latency p50/p95: ${f1(s.latency.interpretMs.p50)} / ${f1(s.latency.interpretMs.p95)} ms`,
    `- Time to first preview p50/p95: ${f1(s.latency.ttfpMs.p50)} / ${f1(s.latency.ttfpMs.p95)} ms (n=${s.latency.ttfpMs.n})`,
    `- Cost: ${s.cost.totalMicroUsd === null ? "NOT MEASURED (no token usage reported)" : `${s.cost.totalMicroUsd} micro-USD over ${s.cost.measuredCases} cases`}`, "",
    "### Outcome accuracy by category", "| Category | Correct | Total |", "|---|---|---|",
    ...Object.entries(s.byCategory).map(([k, v]) => `| ${k} | ${v.correct} | ${v.total} |`), "",
    "## Per-case results", "| ID | Loc | Category | Expected | Actual | Pass | TTFP p50 ms | Failures |", "|---|---|---|---|---|---|---|---|",
    ...r.cases.map((c) => {
      const sorted = [...c.ttfpMs].sort((a, b) => a - b);
      const med = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] ?? null : null;
      return `| ${c.id} | ${c.locale} | ${c.category} | ${c.expected}${c.expectedTheme ? `/${c.expectedTheme}` : ""} | ${c.actual}${c.actualTheme ? `/${c.actualTheme}` : ""} | ${c.pass ? "PASS" : "FAIL"} | ${f1(med)} | ${cell(c.failures.join("; ") || "—")} |`;
    }), "",
  ];
  return L.join("\n");
}
