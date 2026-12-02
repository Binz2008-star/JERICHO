import { describe, expect, it } from "vitest";
import { casOutcome } from "./concurrency";

describe("casOutcome", () => {
  it("commits only when exactly one row matched", () => {
    expect(casOutcome(1)).toBe("committed");
  });
  it("conflicts on zero or many", () => {
    expect(casOutcome(0)).toBe("conflict");
    expect(casOutcome(2)).toBe("conflict");
  });
});
