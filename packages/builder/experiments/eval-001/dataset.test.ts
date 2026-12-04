import { describe, expect, it } from "vitest";
import { CASES } from "./dataset.ts";

describe("eval-001 dataset integrity", () => {
  it("has 30 unique cases, 15 per locale", () => {
    expect(CASES).toHaveLength(30);
    expect(new Set(CASES.map((c) => c.id)).size).toBe(30);
    expect(CASES.filter((c) => c.locale === "ar")).toHaveLength(15);
    expect(CASES.filter((c) => c.locale === "en")).toHaveLength(15);
  });
  it("every built case declares an expected theme; others do not", () => {
    for (const c of CASES) expect(c.expectedTheme !== undefined).toBe(c.expected === "built");
  });
  it("covers all three outcomes and every rationale is non-empty", () => {
    expect(new Set(CASES.map((c) => c.expected))).toEqual(new Set(["built", "unsupported", "rejected_input"]));
    for (const c of CASES) expect(c.rationale.trim().length).toBeGreaterThan(5);
  });
  it("the long case really exceeds the 4000-char limit", () => {
    expect(CASES.find((c) => c.id === "en15")?.prompt.length).toBeGreaterThan(4000);
  });
});
