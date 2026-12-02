# Durability status of the local run store

Date: 2026-11-23  
Status: local file proof only. Not a production durable store.

## What sql.js is
An in-memory SQLite compiled to WASM. A successful `COMMIT` updates that memory. It does not touch disk. `export()` / `openFrom()` only prove that a byte snapshot can be reloaded. They do not prove a crash after commit keeps the data.

## What this branch now does
`RunStore.openFile(path)` writes after every successful commit:

1. `export()` the database bytes.
2. Write them to `path.tmp`.
3. `fsync` the temp file.
4. `rename` over `path` (atomic on the same filesystem).

A crash before rename leaves the previous file. A crash after rename leaves the new file. The `.tmp` file is ignored on open.

## Crash proof
A child process writes with the same temp/fsync/rename pattern, prints `persisted`, then is `SIGKILL`ed. A new process reads the file and finds the row. Test: `survives a killed writer process after persist`. PASS on 2026-11-23.

This proves the file replace survives a kill after persist. It does not prove the window between SQL `COMMIT` and `persist()`.

## Enforced controls
- Persist before publish: methods return only after `fsync` of the temp file, `rename`, and `fsync` of the parent directory.
- Single writer: lock file stores `pid:starttime` from `/proc`. A recycled PID with a different start time does not keep the lock.
- Fail closed: a failed persist reloads the last renamed file and throws. The caller does not observe the unpersisted advance.
- Leftover `.tmp` is ignored. Open reads the last renamed file only.

## Still not production
Two processes cannot safely write. The lock prevents the second open; it does not make sql.js a multi-writer database. Neon stays blocked.

## Decision
sql.js in memory is allowed for logic tests.  
File-backed atomic replace is the local durability proof.  
Neither is accepted as the production Durable Event Log.  
HTTP and SSE stay unwired until a store with a real crash test is accepted.
