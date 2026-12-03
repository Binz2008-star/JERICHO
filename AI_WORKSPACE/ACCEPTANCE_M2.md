# M2 acceptance — local run cycle

Each criterion is one observable. A pass is that observable only. It is not a pass for anything listed under "Does not prove".

Scope: `feature/grok-run-store`. Local process. Injected test principal only. No production, no merge, no deploy.

## Proven locally (reported, not independently re-run by review)

| ID | Pass | Fail | Does not prove |
|----|------|------|----------------|
| A1 | `POST /runs` without `JERICHO_TEST_PRINCIPAL` returns 401. | Any 2xx. | That D8 auth exists. |
| A2 | Body containing `user_id` or `userId` returns 400. The stored owner is the server principal. | 201 with the client id as owner. | Multi-user auth. |
| A3 | Chat shows only states that arrived as SSE events, via `run.state.*` keys. | Any progress percent, timer, or "demo progress" message. | That the run did useful work. |
| A4 | Reconnect sends the last seen event id. A repeated id is not applied twice. | UI advances twice for one id, or reconnect omits `Last-Event-ID`. | Network loss on a real socket. |
| A5 | Unknown `Last-Event-ID` returns 409 `event_log_gap`. Run state is unchanged. | Silent replay from the start, or run marked failed. | Log expiry policy. |
| A6 | 401 → sign-in not configured. 404 → not found (including another user's run). 409 → gap, not success. | 403 that reveals the run exists, or a success banner on 409. | Browser copy review. |
| A7 | Terminal event (`preview_ready`, `failed`, `cancelled`) stops the client. No further connect. | Client reconnects after terminal. | A real preview. |
| A8 | `preview_ready` renders the "no preview is connected" string. No iframe, no generated app. | Any frame, URL navigation, or "your app is ready". | Isolated preview (still NO-GO). |
| A9 | Follow-up chat does not invent a state. It reports the path as unavailable. | A new `run.state.*` without a server event. | Chat-based editing. |
| A10 | Persist returns only after temp `fsync`, `rename`, and directory `fsync`. Second `openFile` fails while the lock holder is alive. | Success returned before rename. | Production durability or multi-writer safety. |

## Explicitly not accepted yet

- SSE over a real network, or a client that stays connected across a server restart.
- Browser layout, RTL, or mobile tabs as independently tested.
- `preview_ready` as a working or safe preview.
- Any claim of AI generation, sandbox, or deployment.
- Opening these routes to real users before D8 is chosen.
- Neon, D10, merge to `main`, or deploy.

## How to re-check

```
pnpm --filter @jericho/i18n test
pnpm --filter @jericho/web test
pnpm --filter @jericho/api test
pnpm --filter @jericho/web typecheck
pnpm --filter @jericho/api typecheck
```

Last recorded on this branch: i18n 3, web 15, api 26, both typechecks PASS. That record is not an independent review.
