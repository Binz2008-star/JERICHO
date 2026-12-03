# Architecture (current vs planned)
Implemented: packages/shared (run states, schemas), packages/i18n, apps/api (health, validation, Better Auth sessions, and protected local run lifecycle), apps/web (Start screen only).
Planned: control plane DB, AI orchestrator, builder worker, packages/sandbox (E2B), packages/db, SSE events, version snapshots.
Boundary: generated apps run only in sandboxes; never access the control DB.

## Added 2026-11-23
packages/sandbox: `SandboxAdapter` interface + `LocalProcessSandbox` (DEV ONLY). packages/builder: `AppSpec` (zod), deterministic dev interpreter, static booking template, `VersionStore`. packages/shared: cost accounting.
Flow (local): prompt -> AppSpec -> files -> sandbox -> preview; change -> new spec -> new snapshot; undo -> previous snapshot; data in separate file.


## D8 authentication boundary

Better Auth is mounted at `/api/auth/*` in the Hono control plane. Protected run routes resolve the authenticated user server-side from the Better Auth session cookie and pass only that principal into `RunStore`; request bodies cannot select the owner. Local development stores Better Auth core tables in a separate SQLite file through Node 22 `DatabaseSync`, while run data remains in the existing sql.js store. Production database, tenant isolation, and deployment topology are not yet implemented.
