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
