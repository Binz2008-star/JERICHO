/** Outcome of one compare-and-swap attempt. Pure. The database still enforces it. */
export type CasResult = "committed" | "conflict";

export function casOutcome(matchedRows: number): CasResult {
  if (matchedRows === 1) return "committed";
  return "conflict";
}
