# Durable Event Log — accepted controls (M2)

Date: 2026-11-23  
Status: design accepted. Implementation NOT started.  
Owner: Backend (Claude Code) on an independent branch.  
Frontend must not invent this store. No AI, no sandbox, no preview in this step.

## Existing patterns (inspected)
- No database library in the repo. No SQLite, PGlite, Neon, Drizzle, or Prisma.
- No auth implementation. `AI_WORKSPACE/DECISIONS.md` D8 proposes Better Auth / Lucia-class, unchosen.
- `AI_WORKSPACE/MVP_PLAN.md` names SQLite/PGlite as the local control-plane adapter. Neon remains BLOCKED (D10).
- API today: Hono health + input validation only. Demo SSE log is in-memory.
- Client cannot supply `workspace_id` / `user_id` (D4, verified).

Choose the local adapter from the existing plan. Do not introduce a new library without recording the choice in DECISIONS.md.

## Tables (minimum)
```
runs
  id, project_id, user_id, prompt, locale, state, retries, created_at

run_events
  id, run_id, seq, state, at, message_key, preview_url
  UNIQUE (run_id, seq)
```

## Four controls (required before this step is accepted)

### 1. Atomic transaction
Updating `runs.state` / `runs.retries` and inserting the `run_events` row must be one database transaction. A crash between them is a defect. The event is the source of the new snapshot.

### 2. Concurrency control
Two workers must not advance the same run. Use a row lock or a conditional update on the current state/version. A lost update is a defect. Transitions still go through `transition()` in `@jericho/shared`.

### 3. Replay-to-live handoff
After replaying events after `Last-Event-ID`, new events written during the handoff must not be dropped. Acceptable approach: read a high-water seq, subscribe to a shared notifier, then catch up from the log before going live. The log is the source of truth, not the in-memory fan-out.

### 4. Idempotency
A retried `POST /runs` (network drop) must not create two runs for the same user intent. Accept an `Idempotency-Key` scoped to the authenticated user. Same key + same user returns the original run. A different user with the same key does not collide.

## Client compatibility (fixed in this branch)
`409 event_log_gap` is a permanent stop for that `Last-Event-ID`.  
`decideSseAction` now returns `{ kind: "stop", reason: "gap" }` on status 409.  
It does not reconnect. A gap is not a transient 5xx.

## Acceptance
- Events persist across process restart.
- User/project isolation on every read and stream.
- Only legal `RUN_STATES` transitions are written.
- Reconnect replays; it does not re-execute the run.
- Unknown `Last-Event-ID` returns 409, not a silent full history.
- Tests cover concurrency, disconnect, resume, gap, and authz.

AI orchestration and isolated preview stay out of this step.
