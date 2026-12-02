# MVP plan
M0 audit: done. M1 foundation: done (local). M2 next: control-plane persistence (SQLite/PGlite adapter locally), project+conversation models, SSE run events with the state machine, Build/Publish shells, auth foundation.
M3 BLOCKED: provider key + E2B authorization. M4 BLOCKED partly: Neon authorization.

## M2 frontend contract needs (coordination only — not implemented here)
Frontend will consume, not invent:

1. `POST /runs` — body `{ prompt, locale }` (matches `CreateProjectInputSchema`). Response `{ runId, state: "created" }`. Server owns id and transitions.
2. `GET /runs/:id/events` — SSE. Events: `{ runId, state, messageKey?, at, retry? }`. States from `RUN_STATES`. Terminal: `preview_ready | failed | cancelled`.
3. On `preview_ready` only: `{ previewUrl }` that is an isolated, authenticated preview. Frontend must not treat any earlier state as success.
4. `POST /runs/:id/cancel` — optional, server-controlled.
5. Frontend keeps demo banner until a real `preview_ready` with a verified URL arrives. No fake progress percentages.

Browser layout verification remains NOT TESTED until a real browser run is performed.
