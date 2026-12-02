# Branch map — 2026-11-24

Reviewed locally after `git fetch origin`.

| Branch | Tip | Relation | Decision |
|--------|-----|----------|----------|
| `origin/main` | `7686753` initialize | protected integration target | **NO merge.** AGENTS.md §2.5. No independent review, no D8, no isolated preview. |
| `origin/feature/jericho-foundation` | `7f150de` | ancestor of experiment | leave. Nothing unique versus experiment. |
| `origin/feature/experiment-001-booking-spike` | `a12215a` | ancestor of grok-run-store | leave. Already contained. |
| `feature/grok-frontend-ux` | `4901974` | ancestor of grok-run-store | leave. Already contained. |
| `feature/jericho-foundation` (local bundle) | `f3c501e` | diverged older bundle | **do not merge.** Remote foundation superseded it. |
| `feature/grok-run-store` | current | tip of the local line | **keep as the working branch.** Do not push to main. |

No fast-forward or merge was required. The local line is already linear:

`main` → foundation → experiment → frontend-ux → run-store.

Continuing development on `feature/grok-run-store` only.
