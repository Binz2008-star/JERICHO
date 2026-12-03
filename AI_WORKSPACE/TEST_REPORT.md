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

## Update 2026-12-04 — constrained interpreter repair
- Scope: `feature/fix-deterministic-interpreter` from `a1f644b`; no changes to main, safe-builder or the unpublished eval branch.
- Reported (not independently reproduced) frozen Eval-001 baseline: C1 25/30, C2 14/16, C3 21/21, C4 5/14 false successes. Original bundle/cases unavailable; all official after metrics remain BLOCKED. Do not substitute the new independent regression cases for the preregistered set.
- Added 36 independent parameterized regression cases covering bilingual negation, word boundaries, known supported expressions, unknown features and conflicting edits. Existing booking lifecycle tests preserved. Full CI pending on exact branch head; no local full-suite claim.
- Trade-off: unsupported phrasing may increase false rejections; no blanket guarantee of zero false positives. No real AI, paid calls, deployment or sandbox changes.
