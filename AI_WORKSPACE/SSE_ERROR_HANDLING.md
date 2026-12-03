# SSE error handling — M2 contract (proposed)

Server owns run state and event history. Client decides reconnect vs stop from protocol signals only.

## Event shape
`{ id, runId, state, at, messageKey?, previewUrl? }`
- `id`: monotonic per run, stable, used for `Last-Event-ID`.
- `preview_ready` requires `previewUrl`. Missing URL is invalid.
- Unknown fields rejected (strict).

## Server responsibilities
1. Persist every emitted event before writing it to the stream.
2. On connect, read `Last-Event-ID`. Replay events after that id, then continue live.
3. Send `retry:` (e.g. 2000) and periodic comment heartbeats (`: keepalive`) so proxies do not idle-timeout the stream.
4. On worker failure, emit a `failed` event (with id) before closing. Do not leave the stream open without a terminal event.
5. On client disconnect, stop writing; do not abort the underlying run unless the user cancelled.
6. 401/403 = auth failure (no body stream). 404 = unknown run. 409 = event log gap (stop; do not reconnect). 503 = temporary; client may retry with backoff.
7. Cap stored events per run (e.g. last 200 or until terminal + 1h) to bound memory.

## Client responsibilities
1. On terminal state (`preview_ready`, `failed`, `cancelled`) or user cancel: close the source and do not reconnect.
2. On 401/403/404: stop. Do not auto-reconnect.
3. On network drop, 5xx, or clean close before terminal: reconnect with exponential backoff (1s, 2s, 4s… cap 15s), passing last seen `id` as `Last-Event-ID`.
4. Max attempts (suggested 8). Then surface a recoverable error and keep the last known state.
5. Invalid payload: do not advance UI state; count as a soft failure. After repeated invalid events, stop.
6. Never treat a reconnect or a non-terminal event as success. Preview URL is shown only from a validated `preview_ready` event.
7. Use cookies or same-origin session for auth. Native `EventSource` cannot set Authorization headers.

## Failure modes covered by the pure helper
- user cancel → stop
- terminal event → stop
- 401/403/404 → stop
- network / 5xx / pre-terminal close → bounded reconnect with last id
- max attempts → stop

Implementation:
- `packages/shared/src/sse.ts` — `decideSseAction`, `parseRunEvent`, `eventsAfter`
- `apps/web/src/sse-client.ts` — injectable client with bounded reconnect and Last-Event-ID
- `apps/api/src/app.ts` — demo `GET /runs/demo/events` and local `GET /runs/:id/events`

Local run store and injected test principal are implemented on `feature/grok-run-store`. Production auth (D8), isolated preview, and AI generation are NOT IMPLEMENTED. See `ACCEPTANCE_M2.md` for what a pass does and does not prove.
