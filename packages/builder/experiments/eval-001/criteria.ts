import { createHash } from "node:crypto";
import { CASES, type EvalCase } from "./dataset.ts";

/**
 * Pre-registered thresholds (AI_WORKSPACE/EVAL_001.md). FROZEN: changing a value changes
 * CRITERIA_SHA256 and fails criteria.test.ts, which forces a deliberate, reviewed edit.
 */
export const CRITERIA = {
  C1_outcomeAccuracyMin: 0.9,
  C2_specAccuracyMin: 1,
  C3_lifecycleSuccessMin: 1,
  C4_falseSuccessMax: 0,
  C5_ttfpP95MaxMs: 60_000,
} as const;

export const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");
export const datasetSha256 = (cases: readonly EvalCase[] = CASES): string => sha256(JSON.stringify(cases));
export const criteriaSha256 = (): string => sha256(JSON.stringify(CRITERIA));
