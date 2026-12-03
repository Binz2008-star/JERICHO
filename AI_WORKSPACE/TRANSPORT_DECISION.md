# Transport investigation: WebSocket alternatives for run progress

Date: 2026-11-23  
Scope: M2 run progress only. No implementation change.

## Decision
**Keep SSE.** Do not introduce WebSockets for run progress.

## Why the shape fits SSE
The M2 path is:
1. Client sends the idea once (`POST /runs`).
2. Server pushes ordered state events until a terminal state.
3. Client sends rare commands on separate HTTP calls (`POST /runs/:id/cancel`, later chat messages).
4. Preview is a different isolated URL, not a message on the progress channel.

That is one-way progress with occasional commands. SSE matches it. WebSockets would add a second protocol for the same job.

## Comparison

| Concern | SSE (current) | WebSocket |
|---------|---------------|-----------|
| Direction | Server → client. Commands stay HTTP. | Both ways on one socket. |
| Reconnect / replay | Built-in `Last-Event-ID`. Helper and demo endpoint already exist. | Must invent resume, sequence numbers, and resubscribe. |
| Auth | Cookie / same-origin session. | Handshake headers or first message; still needs the same session model. |
| Proxies / CDNs | Ordinary HTTP. Needs heartbeat and no buffering. | Upgrade often needs special proxy config and sticky sessions. |
| Hono on Node | `streamSSE` is in-tree and already used by the demo route. | Needs `@hono/node-ws` or equivalent; not in the current API package. |
| Browser API | `EventSource` or fetch stream. | `WebSocket`. No standard resume header. |
| Binary / high-frequency both-ways | Not needed for run states. | Available, unused here. |
| Failure surface | Connection drop is recoverable with the existing client. | Same drops, plus protocol-upgrade failures and socket half-open states. |

## Alternatives considered and rejected for M2

1. **WebSocket progress channel**  
   Rejected. No bidirectional need. Loses free resume. Adds a Node adapter and upgrade path that the current API does not use.

2. **Short polling** (`GET /runs/:id` every N seconds)  
   Acceptable as a fallback if SSE is blocked by a proxy, but worse UX and more load. Not the primary path.

3. **WebTransport / HTTP/3 datagrams**  
   Not needed. Browser and infrastructure support is narrower. No benefit for low-frequency state events.

4. **Single WebSocket for chat + progress**  
   Deferred. Chat messages are user-initiated and fit `POST`. If a later feature needs live multi-user presence or collaborative cursors, revisit then. That is not M2.

## Conditions that would reverse the decision
- Frequent client→server messages on the same live channel (typing, live collaboration, multi-agent steering).
- Binary payloads on the progress stream.
- A hard requirement that one connection carry both commands and events, and HTTP commands are unacceptable.

None of these apply to the first real Run path.

## Implementation constraints (accepted)
- HTTP creates the run and carries commands.
- SSE carries progress events only.
- Resume uses `Last-Event-ID`. Duplicate ids are ignored by the client.
- Unknown or expired `Last-Event-ID` returns a clear gap (`409 event_log_gap`), not a silent full replay.
- Keepalive comments prevent idle proxy cuts.
- An SSE disconnect or exhausted reconnect attempts is a connection failure, not a run failure (`isConnectionFailure`).
- Isolated preview stays off this channel.
- Resume is not free: it requires a durable shared event log. Sticky sessions are not required when that log is shared across server instances.

## Next: Persistent Run API + durable event log
Not implemented here. Backend must provide:
1. `POST /runs` — real run bound to a user and project.
2. Persist every event before emitting it.
3. Replay after the last id on reconnect; gap response when the id is unknown.
4. Authorize access per run.
5. Tests for duplicates, disconnect, resume, terminal states, and gap.
6. Reconnect must not re-execute the run.

AI orchestration and isolated preview stay blocked until this lifecycle is proven.
