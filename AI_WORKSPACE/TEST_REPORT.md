# Test report (2026-11-23)
`pnpm install` PASS · `pnpm typecheck` PASS · `pnpm test` PASS (shared 19, i18n 3, api 4; web none) · `pnpm build` PASS (vite 143.9 kB).
`pnpm audit --prod --audit-level=high`: initially 1 high (zod) + 1 moderate (@hono/node-server); fixed by upgrading to zod 4.6.6+ and @hono/node-server 2.1.3+; now clean. Re-ran `pnpm check` PASS (shared 19, i18n 3, api 4).
NOT TESTED: browser E2E, RTL rendering, live AI, sandbox, Neon, CI on GitHub.

## Update 2026-11-23 (experiment 001)
`pnpm check` PASS: shared 24, i18n 3, api 4, sandbox 7, builder 7 tests; build PASS. `pnpm audit --prod --audit-level=high` clean.
Experiment run: 30 lifecycles, 0 failures (see EXPERIMENT_001_RESULTS.md). Local deterministic/DEV adapters only: no live AI, no E2B, no Neon, no browser E2E (all NOT TESTED/BLOCKED).

## Update 2026-12-03 — Grok Run Store native Node smoke repair
- Remote import `72b4d2b`, CI #17 ([run 46967290502](https://github.com/Binz2008-star/JERICHO/actions/runs/46967290502)): install, typecheck, test and build PASS; API smoke FAIL with `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX` at `RunStoreError`; production audit SKIPPED.
- Repair on `feature/api-native-ts-smoke-fix`: explicit class fields in both RunStore constructors, explicit `.ts` extensions in runtime imports, and `erasableSyntaxOnly` in API/shared TypeScript configs (locked TS 5.9.3). No dependency, authentication, persistence or workflow changes.
- Acceptance: full unchanged CI including actual Node 22 built API smoke and production audit must pass on repair commit. Results pending remote CI; no claim of local rerun. Integration/merge remains NO-GO pending evidence. Rollback: revert this repair commit on the integration branch if needed.

## Update 2026-12-03 — D8 authentication
`pnpm install --frozen-lockfile` PASS · clean-tree `pnpm test` PASS: 98 tests (i18n 3, shared 38, api 28, web 15, sandbox 7, builder 7) · `pnpm typecheck` PASS · `pnpm build` PASS · `pnpm --filter @jericho/api smoke` PASS · `pnpm audit --prod --audit-level=high` PASS with no known vulnerabilities.

D8 tests cover Better Auth email/password signup, session retrieval, session-derived run ownership, rejection of client-supplied `user_id`, and rejection of unauthenticated run creation. Local auth uses Node 22 SQLite with an idempotent schema based on the official Better Auth SQLite/Kysely schema. Production deployment, OAuth, email delivery, rate limiting, tenant isolation, and browser sign-in UI remain NOT IMPLEMENTED.

## 2026-12-04 — owned projects and local persistence
Baseline `8926cc9` (safe-builder CI #30 PASS). New dedicated branch adds server-owned project creation, owner-scoped reads/history, idempotency conflict checks, local persistence and a strict UUID/three-character prompt contract. Existing legacy labels are no longer accepted for new runs. Regression tests cover two real sessions, foreign project IDs, prompt history and SQLite reopen. Full CI pending; no local test execution claimed. No production rollout, multi-writer or browser verification. Eval-001 remains blocked independently.
Additional server-level regression: close the local app store, reopen the same file and retrieve the saved prompt under the same principal. Normal SIGTERM/SIGINT closes the writer. Pending exact-head CI.

## 2026-12-04 — Authentication UI and project dashboard
Base `d96fd02` CI #53 PASS (https://github.com/Binz2008-star/JERICHO/actions/runs/47203671633). New browser client calls actual session/project/run endpoints, requires session confirmation, validates response shapes, handles errors, and never claims a preview. Unit tests with injected fetch verify session confirmation, sign-out, server-assigned IDs, subsequent owned project requests, malformed/cross-project response rejection and network/auth errors. Full CI pending; browser interaction, mobile RTL layout, multi-tab races and live AI not independently tested. Dashboard shows recorded run state with manual refresh; live SSE integration remains pending.
Added real Better Auth API sign-up/sign-out/sign-in/revocation test, including a saved project becoming inaccessible with the revoked cookie. Visibility refresh does not restore private UI after an unconfirmed sign-out. Browser E2E still pending.

## Studio product slice — 2026-12-04
Prior browser acceptance #3 PASS at 87ec811 (https://github.com/Binz2008-star/JERICHO/actions/runs/47216216071); Ubuntu 26.04 was incompatible with pinned Playwright so the browser workflow uses Ubuntu 24.04. New browser assertions exercise actual booking persistence, theme changes, unsupported rejection, reopen and foreign preview access. CI and screenshot evidence pending on the new exact head. No production, AI calls or general-purpose generation.

## Update 2026-12-04 — eval-001 branch (`feature/eval-001-bilingual-prompts`, base a1f644b)
Code commit be7805e, clean tree. `pnpm install --frozen-lockfile` PASS · `pnpm typecheck` PASS · `pnpm test` PASS (i18n 3, shared 38, sandbox 7, web 15, api 32, builder 61) · `pnpm build` PASS · `pnpm --filter @jericho/api smoke` PASS · `pnpm audit --prod --audit-level=high` PASS.
Eval run (dev-deterministic, 30 cases, 3 preview reps): 23/30 cases fully pass; outcome accuracy 83.3%; lifecycle 21/21; false successes 5; reproducibility: two runs gave identical outcome digest `672f8372912593db…`. Details: `AI_WORKSPACE/eval-001/results.dev-deterministic.md`.
NOT TESTED: live AI adapter (BLOCKED), GitHub Actions for this branch (not pushed), browser/RTL rendering, isolated sandbox.

## Correction 2026-12-04
The earlier line above recorded `api 32`. On the identical tree `apps/api` reports 56 tests (two standalone runs and one full `pnpm test`); the earlier figure is unexplained and should not be relied on. Current counts on the sanitized eval branch: i18n 3, shared 38, sandbox 7, web 15, api 56, builder 61. All repository gates PASS (install --frozen-lockfile, typecheck, test, build, api smoke, audit).

## Eval-001 follow-up — 2026-12-04
- Verified received clean bundle SHA-256 `7fb2352432cc4e2de7559d82f3c458abdf3871fef5498f5a3470d912964c6fce`, full history, `git fsck --full`, tip `37fb356`, 21 commits, dataset patch-id `6d579b598f65`. Independently computed both frozen SHA-256 pins from the actual dataset and criteria. The pre-sanitization bundle was not supplied; its tree equality/sanitization mapping is provenance reported by its author, not independently compared.
- Dedicated local branch `feature/fix-deterministic-interpreter-eval001` based on `37fb356`; the existing remote repair branch is not overwritten. Frozen cases, criteria, scorer, runner and original results are unchanged. Restrictive parser reuses the earlier repair approach, expands venue-only and bilingual phrasing, rejects unrecognized functionality and conflicting themes. All three injection prompts are deliberately refused rather than silently discarding instructions (frozen cases expect built; retain these as mismatches). No claim of arbitrary app generation or injection resistance for a live model.
- **Offline diagnostic only:** actual pure parser on frozen prompts, mirrored length check (not actual Zod gate), 27/30 outcome matches, 13/13 matching themes, zero unexpected build classifications. Direct HTTP launch of unchanged trusted booking template for each of the 13 accepted prompts: 13/13 passed markers, POST and persistence after restart. 31 independent pure-parser assertions also PASS. Full per-case evidence: `eval-001/diagnostic.followup.offline.json`. This is NOT the official evaluation runner or equivalent to C1-C4 certification; no timing/AI cost measurements claimed. The before values (25/30, 14/16, 21/21, 5 false successes) are the supplied historical official report, not re-run here.
- **BLOCKED**: full pnpm install/typecheck/test/build/API smoke/audit and original runner on this branch. Corepack fails resolving registry.npmjs.org; direct Git transport also fails resolving github.com. Full regression Vitest suite added but not run in this environment. New branch-only CI workflow runs unchanged frozen eval and enforces C1-C4 gates when imported/pushed; ordinary repository CI remains unchanged. No deployment/paid services/AI calls/main merge. Official decision remains NO-GO until complete CI and eval pass.

## Remote import and official follow-up — 2026-12-04
- Both sanitized bundle trees were recreated byte-for-byte via GitHub API: baseline tree 6cd39a424ecf2e8f1731e9f3ce3074976f6c1e3b at 0ccdac8; follow-up tree 2d729e1dd3987beb284b23bc7da9d349157a7ac5 at b84507c. Snapshot import, not a history-preserving Git push; source commit IDs are retained in commit messages and original bundles remain intact.
- Baseline CI #96 PASS (run 47347195744). Official frozen follow-up workflow #1 PASS (run 47347614784): C1 27/30 (90%), C2 13/13, C3 13/13, C4 0/14. Dataset and criteria digests match the frozen pins; outcome digest 8b04f405bd5148e4da5d298d9641b1217783f08ad6b7d63efec16bd5cc8f9f77. No live AI. C6/C7 not measured.
- CI #97 (47347614519) failed exactly one historical driver assertion for en13, which assumed markup-containing prompts were built. The new independent driver assertion explicitly verifies refusal and retains the mismatch (expected built, actual unsupported, pass false); no frozen dataset, criteria, scorer, runner, or historical report change. Prompt-echo detection is still independently tested. Re-run CI and evaluation on updated head. Main remains unchanged.

## Product integration — 2026-12-04
- Integrate the evaluated deterministic parser into the previously browser-tested Studio branch. Preserve frozen evaluation inputs, results and product functionality. Browser acceptance and full CI must verify this integrated head; no production readiness claim.

- Workspace UX: owner-filtered title derived from first prompt (no schema migration), and per-request supported/refused labels derived from reconstructed deterministic preview history, not execution receipts. Added response validation, title persistence assertion and browser checks for refusal, title and Arabic venue build. Full gates required at this head. Revert only this change if regressions arise.

## M3.1 generation contract — 2026-12-04
Base main 7a68671. Acceptance: strict artifact schema and byte limits, locale consistency, honest unsupported, one active generation, fixed loopback endpoints, installed local tag, cloud/remote tag rejection, malformed/truncated/oversized output rejection, cancel-before-call, explicit dev opt-in. Injected HTTP tests only; live Ollama model and effective daemon egress isolation NOT TESTED. Docker and generated preview BLOCKED until isolation verification. Full exact-head CI pending. No source execution or paid services.

M3.2 API acceptance: two real auth sessions with injected provider; guest/foreign denied before calls, wrong origin and request overrides refused, only first stored prompt accepted, output JSON not_executed, no state transition, disabled by default. New integration tests added; exact-head CI pending. Live Ollama model, real network isolation, artifact durability and execution NOT TESTED.

- M3.1 full CI PASS at cf34a68 (run 47404311564; install, typecheck, test, build, API smoke, prod audit). M3.2 at e5a0175 runs separately. M3.3 preliminary trusted fixture workflow added (docker-isolation-probe). It tests configuration and observable restrictions without model-generated code. Actual result pending; live inference, execution adapter, stress/escape tests and preview remain NOT TESTED/BLOCKED. Docker base image tag used only for fixture and resolved to image ID; no approved production execution image yet.

## M3 security review
Baseline exact head 5b4c0e2: full CI 47404735645 PASS and trusted Docker probe 47404735821 PASS. Review regressions: reject test-principal activation, absent Origin, revoked session during generation, changed model digest, invalid usage, repeated generation. CI pending on review head. No live Ollama or user computer used.

- Extended trusted Docker fixture on review branch: runtime seccomp, actual host file isolation check, cgroup v2 values and active network denial; unique-label cleanup. Pending CI. No generated code, external AI calls or user PC access.

- First security-review CI 47405903033 failed typecheck in the new session-revocation test (Hono request returns Response | Promise<Response>). Normalize using Promise.resolve; no assertion weakened. Re-run all gates.
