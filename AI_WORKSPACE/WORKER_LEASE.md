# Worker lease pattern

Date: 2026-11-23  
Status: explored and applied to the local store. Not a production worker.

## What a lease is
Temporary ownership of one run. It expires. A dead worker stops renewing, and another worker may take the run. A lease does not stop a paused process. Expiry is a clock fact, not a kill switch.

## What a fence is
A monotonic token issued on each new acquisition. Renewal keeps the same token. Steal increments it. Every protected write checks the token. A late write from the old owner matches zero rows and is rejected.

CAS on `runs.version` still guards the state transition. The fence guards *who may attempt that transition*. They are different locks.

## Pattern chosen
| Piece | Role |
|-------|------|
| `claim` | Insert or steal an expired row. Returns `{ token }`. Live foreign owner → null. |
| `renew` | Extend expiry only if worker + token still match and the lease is unexpired. |
| `release` | Delete only the matching token. |
| `appendOwned` | Append only if that token is still live. Stale token → conflict. |
| Heartbeat | Caller renews at about 25% of the TTL. Failed renew means stop. |

External side effects (model call, sandbox) stay at-least-once between checkpoints. The fence stops the stale worker from committing the next state. It does not recall an HTTP request already sent. Those calls need their own idempotency key.

## Rejected as primary
- In-process mutex. Dies with the process and does not fence a zombie.
- Lease without a token. The old worker can still complete after takeover.
- Peek-then-work. Two workers can both see the run as free.

## Clock
Tests inject `now`. Production must use one clock (database time when on Neon) so expiry is not split across machine clocks.
