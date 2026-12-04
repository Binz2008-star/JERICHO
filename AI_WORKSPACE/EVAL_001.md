# Evaluation 001 — bilingual prompt eval (pre-registered criteria)
Status: Proposed -> criteria frozen before first run. Dataset: `packages/builder/experiments/eval-001/dataset.ts` (30 cases, 15 ar / 15 en).
Base commit: a12215a (origin/feature/experiment-001-booking-spike). Branch: feature/eval-001-bilingual-prompts.

## READ THIS FIRST
The system under test is the `dev-deterministic` adapter (keyword rules + static template). Results measure that rule set and the pipeline around it. They are NOT evidence of AI generation quality. The same dataset becomes the gate for a live AI adapter (BLOCKED: no provider key). `LocalProcessSandbox` is not isolated; only trusted template output runs in it.

## Expected outcomes
`built` (verified preview) | `unsupported` (honest refusal, no preview) | `rejected_input` (fails the input gate). Expectations encode product intent and were fixed before running; cases in the negation, substring_trap and scope_overreach categories are deliberately adversarial and are expected to expose defects in the rules. Defects are reported as findings, not fixed in this branch (no mixing measurement with behaviour changes).

## Criteria
| ID | Metric | Pass threshold | Applies to |
|---|---|---|---|
| C1 | Outcome accuracy (actual == expected), overall and per category/locale | >= 90% | live adapter gate; informational for dev adapter |
| C2 | Spec-field accuracy (locale, theme) on cases that built | 100% | live gate; informational now |
| C3 | Lifecycle success on built cases: preview 200, correct lang/dir/theme marker, booking persists across restart, no prompt text inside generated files | 100% | both |
| C4 | False-success rate: any case expected unsupported/rejected_input that produced a preview | 0 | both |
| C5 | Time to first preview p50/p95 (3 reps per built case) | live: p95 <= 60 s incl. install; local value recorded only | live gate |
| C6 | Failure-message clarity | NOT MEASURED: no user-facing message layer exists, only a typed reason | — |
| C7 | LLM tokens/cost; child-process RSS | NOT MEASURED: deterministic adapter has no LLM cost; sandbox does not expose pid | — |

## Method
Per case: `CreateProjectInputSchema` gate -> `interpretDev` -> render -> LocalProcessSandbox -> HTTP checks. Rep 1 of each built case runs the full lifecycle (C3); reps 2-3 add latency samples only.
Results are generated into `AI_WORKSPACE/EVAL_001_RESULTS.md` with environment, versions and dataset SHA-256.

## Implementation (2026-12-04) — Status: Implemented, Verified locally (dev adapter only)
Branch `feature/eval-001-bilingual-prompts`, rebased onto origin/main `a1f644b`. The dataset commit was originally `4f4dc16` (patch-id `6d579b598f65`); the rebased commit has an identical patch and the original author/date. Criteria thresholds above are unchanged; they and the dataset are pinned by SHA-256 in `experiments/eval-001/criteria.test.ts` (recorded before the first run).
- Run: `pnpm --filter @jericho/builder run eval --adapter dev` (writes `AI_WORKSPACE/eval-001/results.<adapter>.json|md`). Results supersede the earlier plan to write `EVAL_001_RESULTS.md`; each adapter kind writes its own files and results are never merged.
- `--adapter live` exits 3 with BLOCKED and makes no call (no provider integration, key, or paid-call authorization). Live results will be a separate file and the same frozen criteria become mandatory gates.
- Runner: product input gate first, adapter response validated by a strict schema, per-case timeout with AbortSignal, secret-redacted bounded error messages, fixed case order, timing-free outcome digest for reproducibility, cost = reported tokens x injected pricing (null when unmeasured, never zero).
- Harness defect found and fixed BEFORE any results run: the prompt-echo check flagged the legitimate `</script>` in the page. It now matches only paired spans and attributed tags from the prompt.
- Results: `AI_WORKSPACE/eval-001/results.dev-deterministic.md`. NOT an AI evaluation.

## Findings from the first dev-adapter run (informational; criteria not modified)
C1 83.3% (25/30), C2 14/16, C3 21/21 PASS, C4 5 false successes FAIL, C5 local p95 61.2 ms (n=63).
The keyword rules fail exactly the adversarial categories: negated booking intent (ar07, en07 build an app the user declined), negated luxury (ar12, en10 pick luxury), substring trap (en08 "bookstore" builds a booking app), scope overreach (ar13, en11 silently drop patient records/invoices/payments). Recorded as defects of the dev rules; NOT fixed here (measurement and behaviour changes stay in separate PRs). The same 30 cases are the acceptance suite for any future interpreter. Product question for the owner: should scope overreach become a "built with warning/partial" outcome? The current expectation is `unsupported`.
Not measured: C6 (no user-facing message layer), C7 (no LLM; sandbox exposes no pid).

## History sanitization (2026-12-04, unpublished branch only)
A fake test credential literal was removed from the unpublished branch history by folding its fix into the runner commit. Mapping of commit hashes (all unpublished): `e2ba6bf` unchanged (dataset + criteria; originally `4f4dc16`, patch-id `6d579b598f65`); runner `be7805e` -> `1f97899`; docs `e9e350e` -> `123d5fb`; fix commit `42ed4b7` folded into `1f97899`. The final tree is byte-identical to the pre-sanitization tip (`git rev-parse HEAD^{tree}` equal). `results.dev-deterministic.json` records `git.head` = the pre-sanitization runner commit `be7805e`; re-running on the sanitized tip reproduces the same outcome digest (`672f8372912593db…`), dataset SHA-256 (`cec4e17e…`) and criteria SHA-256 (`2f60e9ee…`).
