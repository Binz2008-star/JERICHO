# Concurrency control for the run event log

Date: 2026-11-23  
Status: design. Not implemented.  
Fits: local SQLite/PGlite now, Neon later. No sticky sessions required.

## Threat
Two workers, or a worker and a cancel request, advance the same run at once.  
Without a guard, both read `planning`, both write `generating`, and the log forks or loses an update.

## Options

### A. Optimistic compare-and-swap (recommended)
Each `runs` row has `version` (integer, starts at 0).

```sql
UPDATE runs
SET state = $next, retries = $retries, version = version + 1
WHERE id = $id AND version = $expected AND state = $from
RETURNING version;
```
Insert the event in the same transaction, with `seq = version`.

- 1 row updated → commit.
- 0 rows → conflict. Re-read, re-run `transition()`, retry once, or return 409 `conflict`.
- Works on SQLite and Postgres.
- No long-held lock. Safe across processes that share the database.

### B. Pessimistic row lock
```sql
SELECT * FROM runs WHERE id = $id FOR UPDATE;
```
Then transition, update, insert, commit.

- Correct on Postgres/Neon.
- SQLite has a database-level write lock, not `FOR UPDATE`. A local adapter that relies on it will not behave the same in production.
- Holds the row for the whole decision. Fine for a short transition; wrong if the lock covers AI work.

### C. Single-writer queue per run
One in-process mutex or a `claim` column (`worker_id`, `claimed_at`).  
Only the claimant may append.

- Simple for one Node process.
- Breaks when a second API instance or a restarted worker appears, unless the claim is in the database and expires.
- Still needs A or B underneath if more than one process can claim.

### D. Unique `(run_id, seq)` only
The unique index rejects a duplicate seq.  
It does not stop two workers from computing different next states and racing on the same seq. One fails; the other may have applied the wrong transition if it did not re-check `state`.

Use D as a backstop, not as the strategy.

## Recommendation
**A + D.**

1. Read `(state, retries, version)`.
2. Pure `transition(snapshot, to)` in `@jericho/shared`. Illegal → do not write.
3. One transaction:
   - conditional update on `id + version + state`
   - insert `run_events` with `seq = new version`
4. If the update matches 0 rows, abort and surface `conflict`. Do not emit an SSE event.
5. Unique `(run_id, seq)` catches a bug that skipped the version check.

Do not hold a lock across model calls or sandbox work. The worker claims the transition, releases, does the work, then claims the next transition.

## Cancel vs worker
Cancel is a transition to `cancelled`. Same CAS path.  
If the worker loses the CAS, it stops. It does not write a later event.  
If cancel loses, the worker’s event stands and cancel retries against the new version.

## Idempotent create (related, not the same problem)
`POST /runs` uses `(user_id, idempotency_key)` unique.  
A retry returns the existing run. It does not append a second `created` event.

## Tests that must exist before this is accepted
- Two concurrent advances from the same version: exactly one commit, one conflict.
- Cancel racing a worker: one terminal or one legal next state, never both applied.
- Process restart: version and last seq still agree.
- Unique seq violation is treated as a defect, not as success.
