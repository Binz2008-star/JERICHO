import { describe, expect, it } from "vitest";
import { CRITERIA, criteriaSha256, datasetSha256 } from "./criteria.ts";

/**
 * Pins were recorded BEFORE the first eval run (2026-12-04). If either fails, the dataset or the
 * pre-registered criteria changed: that is a protocol change and must be reviewed, documented in
 * AI_WORKSPACE/EVAL_001.md, and results must not be compared with earlier runs.
 */
const PINNED_DATASET_SHA256 = "cec4e17e25048e516063af9ba54a8c1771a12c3426e13d6f8f9dd15e79eaf12c";
const PINNED_CRITERIA_SHA256 = "2f60e9eeaf4f5e24329ed2288e2248c3a0542eebfeb0221466dfb29f928c1ed6";

describe("pre-registration pins", () => {
  it("dataset is unchanged since pre-registration", () => { expect(datasetSha256()).toBe(PINNED_DATASET_SHA256); });
  it("criteria are unchanged since pre-registration", () => { expect(criteriaSha256()).toBe(PINNED_CRITERIA_SHA256); });
  it("thresholds match AI_WORKSPACE/EVAL_001.md", () => {
    expect(CRITERIA).toEqual({
      C1_outcomeAccuracyMin: 0.9, C2_specAccuracyMin: 1, C3_lifecycleSuccessMin: 1,
      C4_falseSuccessMax: 0, C5_ttfpP95MaxMs: 60_000,
    });
  });
});
