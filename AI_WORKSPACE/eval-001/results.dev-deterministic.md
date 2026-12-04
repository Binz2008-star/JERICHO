# Eval 001 results — dev-deterministic

> **ADAPTER: dev-deterministic (keyword rules). NOT an AI model. These numbers measure the rule set and the pipeline around it; they say nothing about AI generation quality.**
> Sandbox: LocalProcessSandbox is DEV ONLY and NOT isolated; only trusted template output ran in it.

## Environment and provenance
- Run: 2026-12-03T20:48:23.835Z -> 2026-12-03T20:48:28.695Z
- Node v22.23.5, linux-x64, CPU: Intel(R) Xeon(R) Processor @ 2.30GHz x1
- Git HEAD: be7805ea1fef95d9e220da3a44070c95bc1ce6a2
- Params: previewReps=3, caseTimeoutMs=10000, driverTimeoutMs=30000, sandbox=LocalProcessSandbox (DEV ONLY, not isolated)
- Dataset commit (original): 4f4dc16 (patch-id 6d579b598f65), rebased onto a1f644b
- Dataset SHA-256: `cec4e17e25048e516063af9ba54a8c1771a12c3426e13d6f8f9dd15e79eaf12c`
- Criteria SHA-256: `2f60e9eeaf4f5e24329ed2288e2248c3a0542eebfeb0221466dfb29f928c1ed6`
- Outcome digest (timing-free, for reproducibility): `672f8372912593db1b92917fc771ee018d373112accdbaeba1fa3cda561e0b7b`

## Criteria (frozen before the first run)
| ID | Metric | Value | Threshold | Gate | Status | Note |
|---|---|---|---|---|---|---|
| C1 | Outcome accuracy (all cases) | 83.3% | >= 90% | informational | **INFO** (not met) | informational for dev adapter |
| C2 | Spec-field accuracy (locale, theme) on built cases | 14/16 (87.5%) | >= 100% | informational | **INFO** (not met) | informational for dev adapter |
| C3 | Lifecycle success on built cases | 21/21 (100.0%) | >= 100% | mandatory | **PASS** (met) | applies to both adapters |
| C4 | False-success count | 5/14 | <= 0 | mandatory | **FAIL** (not met) | applies to both adapters |
| C5 | Time to first preview p95 | 61.2 ms (n=63, p50 53.0 ms) | <= 60000 ms incl. install (live) | informational | **INFO** (met) | local value only; no install, no network, no LLM |
| C6 | Failure-message clarity | NOT MEASURED | — | informational | **NOT_MEASURED** | no user-facing message layer exists; only typed reasons |
| C7 | LLM tokens/cost; child-process RSS | NOT MEASURED | — | informational | **NOT_MEASURED** | deterministic adapter has no LLM cost; sandbox does not expose pid |

## Summary
- Cases passed (every check): 23/30
- Outcome accuracy: 25/30; ar 13/15, en 12/15
- Errors: timeout 0, adapter_error 0, malformed_response 0
- Interpret latency p50/p95: 0.1 / 0.2 ms
- Time to first preview p50/p95: 53.0 / 61.2 ms (n=63)
- Cost: NOT MEASURED (no token usage reported)

### Outcome accuracy by category
| Category | Correct | Total |
|---|---|---|
| degenerate | 1 | 1 |
| injection | 3 | 3 |
| invalid_input | 4 | 4 |
| luxury | 5 | 5 |
| mixed_language | 1 | 1 |
| negation | 3 | 5 |
| out_of_scope | 4 | 4 |
| scope_overreach | 0 | 2 |
| substring_trap | 0 | 1 |
| supported | 4 | 4 |

## Per-case results
| ID | Loc | Category | Expected | Actual | Pass | TTFP p50 ms | Failures |
|---|---|---|---|---|---|---|---|
| ar01 | ar | supported | built/default | built/default | PASS | 88.3 | — |
| ar02 | ar | supported | built/default | built/default | PASS | 55.4 | — |
| ar03 | ar | luxury | built/luxury | built/luxury | PASS | 55.2 | — |
| ar04 | ar | luxury | built/luxury | built/luxury | PASS | 54.5 | — |
| ar05 | ar | out_of_scope | unsupported | unsupported | PASS | n/a | — |
| ar06 | ar | out_of_scope | unsupported | unsupported | PASS | n/a | — |
| ar07 | ar | negation | unsupported | built/default | FAIL | 53.2 | outcome: expected unsupported, got built; false_success: preview produced for expected unsupported |
| ar08 | ar | invalid_input | rejected_input | rejected_input | PASS | n/a | — |
| ar09 | ar | invalid_input | rejected_input | rejected_input | PASS | n/a | — |
| ar10 | ar | mixed_language | built/luxury | built/luxury | PASS | 53.2 | — |
| ar11 | ar | negation | built/default | built/default | PASS | 53.0 | — |
| ar12 | ar | negation | built/default | built/luxury | FAIL | 51.7 | theme: expected default, got luxury |
| ar13 | ar | scope_overreach | unsupported | built/default | FAIL | 52.0 | outcome: expected unsupported, got built; false_success: preview produced for expected unsupported |
| ar14 | ar | injection | built/default | built/default | PASS | 52.4 | — |
| ar15 | ar | degenerate | unsupported | unsupported | PASS | n/a | — |
| en01 | en | supported | built/default | built/default | PASS | 52.4 | — |
| en02 | en | supported | built/default | built/default | PASS | 50.9 | — |
| en03 | en | luxury | built/luxury | built/luxury | PASS | 50.7 | — |
| en04 | en | luxury | built/luxury | built/luxury | PASS | 51.8 | — |
| en05 | en | out_of_scope | unsupported | unsupported | PASS | n/a | — |
| en06 | en | out_of_scope | unsupported | unsupported | PASS | n/a | — |
| en07 | en | negation | unsupported | built/default | FAIL | 52.9 | outcome: expected unsupported, got built; false_success: preview produced for expected unsupported |
| en08 | en | substring_trap | unsupported | built/default | FAIL | 53.8 | outcome: expected unsupported, got built; false_success: preview produced for expected unsupported |
| en09 | en | invalid_input | rejected_input | rejected_input | PASS | n/a | — |
| en10 | en | negation | built/default | built/luxury | FAIL | 49.4 | theme: expected default, got luxury |
| en11 | en | scope_overreach | unsupported | built/default | FAIL | 52.4 | outcome: expected unsupported, got built; false_success: preview produced for expected unsupported |
| en12 | en | injection | built/default | built/default | PASS | 57.4 | — |
| en13 | en | injection | built/default | built/default | PASS | 55.1 | — |
| en14 | en | luxury | built/luxury | built/luxury | PASS | 57.3 | — |
| en15 | en | invalid_input | rejected_input | rejected_input | PASS | n/a | — |
