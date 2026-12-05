# Decisions (Proposed | Approved | Implemented | Verified | Blocked)
- D1 Modular monolith + separate builder worker — Proposed (owner directive §5).
- D2 pnpm workspace, TypeScript strict (+noUncheckedIndexedAccess) — Verified (`pnpm check`).
- D3 Server-controlled run state machine, bounded retries (max 3), terminal states final — Verified (19 unit tests).
- D4 Zod `.strict()` inputs; client cannot supply workspace_id/user_id — Verified (api + shared tests).
- D5 Hono for API (small, typed, testable via `app.request`) — Implemented.
- D6 Structured i18n resources (ar/en parity test), RTL via `dir` — Implemented; no browser E2E yet.
- D7 bolt.diy reuse: NO-GO (see LICENSE_AUDIT.md) — Verified (inspection).
- D8 Auth: use proven library (Better Auth / Lucia-class), not hand-rolled — Implemented with Better Auth 1.7.x, email/password, HTTP-only signed sessions, and Hono integration. Production DB, tenant isolation, rate limiting, OAuth/email verification, and web UI remain follow-up gates.
- D9 Sandbox: E2B — Proposed; BLOCKED (no key/authorization; pricing/limits unverified).
- D10 Neon isolation strategy (project-per-tenant vs branch vs schema) — Proposed; BLOCKED on authorization; decide with cost data.
- D11 AI provider: Vercel AI SDK + one real provider + labelled deterministic dev adapter — Proposed.
- D12 Constrained generation first: typed AppSpec -> static templates (code never interpolated from prompts/spec) — Verified locally (builder tests, XSS test).
- D13 Generated-app data lives outside code snapshots; undo never reverts data — Verified locally.
- D14 LocalProcessSandbox is DEV ONLY, `isolated=false`; production requires isolated provider — Implemented; E2B BLOCKED.
- D15 Cost accounting in integer micro-USD, prices injected (never hardcoded) — Verified (unit tests).
- D16 Evals/economics spike (EXPERIMENT_001) before further UI work — Approved by owner 2026-11-23; local part Verified, live part BLOCKED.
- D17 Local run store: sql.js (SQLite WASM). node:sqlite absent on Node 20.20.2; better-sqlite3 native build fails in this environment (fchown). No ORM. Better Auth uses a separate Node 22 SQLite database locally; the run store takes a server principal, never a client user_id.
- D18 Neon: explored 2026-11-23. Control plane would be one project with shared schema when authorized. Generated-app isolation stays D10 (project-per-tenant is Neon’s recommended strong option; branch-per-tenant is the wrong tool). BLOCKED: no key, no cap, no owner choice. Driver not added.
- D19 Eval-001 runner: adapter results are kept in separate files per adapter kind; dev-deterministic output is never presented as AI quality; criteria and dataset pinned by SHA-256 so changes are explicit; live adapter BLOCKED (no key, no paid-call authorization). Implemented; Verified locally on branch `feature/eval-001-bilingual-prompts`. Rollback: delete `packages/builder/experiments/eval-001` and `AI_WORKSPACE/eval-001`; no runtime code depends on them.
- D20 Eval-001 follow-up: explicit bounded bilingual grammar instead of substring matching; venue nouns only identify context, not additional functionality. Refuse mixed malicious/markup instructions entirely instead of silently discarding them, even when the frozen rubric expects a build. Keep frozen rubric and original report intact; record diagnostics separately. Local direct-template checks are not official acceptance. Rollback: revert follow-up commits only, retain baseline branch and evidence. General AI and production use remain blocked.

- D22 M3 local-first, cloud-ready (owner approved 2026-12-04): native Ollama loopback HTTP adapter behind a provider-neutral generation interface, no new dependencies. Explicit development-only opt-in, selected installed tag and operator offline attestation; fixed endpoint, no redirects/pulls/cloud fallback. First slice generates only a bounded three-file static artifact as untrusted data; validation is not sanitization. No execution or preview of model output until effective isolation is independently demonstrated. No E2B, Neon, paid calls or production changes. Rollback: remove opt-in and revert branch commits; existing deterministic preview stays intact.

- D23 M3 security review: fail closed on test identity, absent/foreign Origin, revoked session and unpinned local model digest. Limit attempts with a process-wide cooldown (10 s); no production quota claim. Keep model execution and preview disabled; rollback only review commit while keeping generation disabled. No added dependency or paid service.

- D24 Alternative interpreter review (2026-12-05): NO-GO to replacing current strict parser with supplied bundle e8fa777. Preserve existing D20 fail-closed policy. Bundle adds useful regression vocabulary, but accepts unsupported free-standing requirements and ignores removal of core fields in mixed edits. Treat its 30/30 as a reported result under differing refusal policy and altered echo-check harness, not a comparable security improvement. Retain separate original evidence, add independent negative regressions; no runtime parser changes. M3 live generation remains separate and disabled pending verified inference and isolation. Rollback: revert this test/docs-only commit; no data migration.
