# Architecture (current vs planned)
Implemented: packages/shared (run states, schemas), packages/i18n, apps/api (health, validation, Better Auth sessions, and protected local run lifecycle), apps/web (Start screen only).
Planned: control plane DB, AI orchestrator, builder worker, packages/sandbox (E2B), packages/db, SSE events, version snapshots.
Boundary: generated apps run only in sandboxes; never access the control DB.

## Added 2026-11-23
packages/sandbox: `SandboxAdapter` interface + `LocalProcessSandbox` (DEV ONLY). packages/builder: `AppSpec` (zod), deterministic dev interpreter, static booking template, `VersionStore`. packages/shared: cost accounting.
Flow (local): prompt -> AppSpec -> files -> sandbox -> preview; change -> new spec -> new snapshot; undo -> previous snapshot; data in separate file.


## D8 authentication boundary

Better Auth is mounted at `/api/auth/*` in the Hono control plane. Protected run routes resolve the authenticated user server-side from the Better Auth session cookie and pass only that principal into `RunStore`; request bodies cannot select the owner. Local development stores Better Auth core tables in a separate SQLite file through Node 22 `DatabaseSync`, while run data remains in the existing sql.js store. Production database, tenant isolation, and deployment topology are not yet implemented.

## Project ownership and persistence (feature/project-ownership-persistence, 2026-12-04)
New POST /runs without projectId atomically creates a server UUID project, first run and event; an explicit UUID must already belong to the authenticated principal. GET /projects, GET /projects/:id and GET /projects/:id/runs expose only owner-scoped metadata and saved run prompts (lists capped at 100; pagination and full conversations remain pending). Existing legacy label-only runs are not auto-migrated or assigned to another owner; they retain their original run-level read boundary. Local sql.js storage defaults to ./data/runs.sqlite; explicit :memory: is for tests. Single writer only, fail-closed lock; after abnormal termination inspect processes and file integrity before manually clearing an abandoned lock. Production startup is refused. This is not production tenancy, cloud persistence or a completed UI. Rollback: revert branch changes, preserve the database and take a backup; do not delete the new projects table or silently convert UUIDs back to labels.
Normal SIGTERM/SIGINT releases the local writer lock before process exit. Abrupt termination still requires manual lock recovery; normal close/reopen has a server-level regression test.

## Authentication UI and project dashboard (2026-12-04)
Web uses the existing Better Auth email/password endpoints via same-origin cookies, verifies the actual session after sign-in/up and sign-out, and gates workspace views on session state. Vite proxies /api/auth, /projects and /runs. Owner-scoped project list/history uses saved run snapshots, with manual refresh; existing SSE helper remains available but not connected to this dashboard until incremental streaming/cancellation is repaired. No tokens/passwords persisted in web storage. Only language preference is persisted. No real AI/preview/deployment, production auth, pagination or browser E2E claimed. Rollback by reverting this branch, no DB schema changes.

## Studio product slice — 2026-12-04
`feature/product-builder-experience` starts from verified browser acceptance `87ec811`. Reuses the strict deterministic interpreter and existing booking template; explicit DEV preview only, one local child at a time with bounded lifetime, fixed loopback HTTP routes, no user code or arbitrary network destinations. Authenticated project owner can request a verified preview and add a booking through a typed API; booking data is stored outside generated code under the per-project UUID. UI renders typed preview data, not an iframe of generated HTML. The child is stopped after each operation. Latest rejected change is explicitly reported and the last supported spec is preserved. This is a constrained booking product slice, not general AI or a secure multi-tenant sandbox. No production or public hosting allowed. History cap 100 fails closed. Rollback by disabling JERICHO_DEV_PREVIEW and reverting branch; preserve booking data. Live SSE, full run-state orchestration, idempotent booking writes and browser-accessible hosted preview remain open.
