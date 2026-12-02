# Neon exploration

Date: 2026-11-23  
Status: explored. Not adopted. D10 remains BLOCKED (no key, no authorization, no cost decision).

## What Neon is
Serverless Postgres. Compute scales to zero. Storage is separate and copy-on-write. A branch is an isolated clone with its own compute and connection string, billed for changed pages, not a full copy.<grok type="render_inline_citation" citation_id="71" />

The JS driver talks over HTTP or WebSockets, so it fits a Hono process without a TCP pool. Transactions are supported.<grok type="render_inline_citation" citation_id="75" />

## Pricing shape (as of late 2026)
| Plan | Projects | Compute | Storage | Branches |
|------|----------|---------|---------|----------|
| Free | 100 | 100 CU-hours / project / month | 1 GB / project, 20 GB account | 10 / project, no extras |
| Launch | 100 | $0.106 / CU-hour | usage | 10 included, then ~$0.002 / branch-hour |
| Scale | 1,000 | $0.222 / CU-hour | usage | 25 included, same extra rate |

No monthly minimum on paid plans. Idle compute can suspend after about 5 minutes.<grok type="render_inline_citation" citation_id="72" />

These are list figures for planning. Do not hardcode them. Inject prices when cost accounting is wired (D15).

## Two different isolation questions

### Control plane (runs, events, users)
One Neon project. Shared schema. `user_id` from the server session, never from the client (D4).  
Row ownership plus the existing CAS / fence rules.  
Do not create a branch or a project per run. That would multiply cold starts and connection strings for no isolation gain.

### Generated application data
This is D10. Generated apps must not touch the control database.  
Neon’s own guidance for true tenant isolation is **project per tenant**, not schema-per-tenant and not branch-per-customer. A branch is a dev/preview clone, not a customer boundary.<grok type="render_inline_citation" citation_id="83" />

| Strategy | Fit for generated apps | Cost / ops |
|----------|------------------------|------------|
| Project per tenant | Strongest isolation, own PITR, own region | One project each; Free caps at 100; provisioning via API |
| Schema per tenant | Weaker; Neon does not recommend it for SaaS | One project, many schemas, shared compute |
| Branch per tenant | Wrong tool. Branches are for previews and migrations | Expires, shares parent lineage, not a customer boundary |

Leave D10 unchosen until an owner authorizes a key and a cost cap.

## Fit with the current store
The local adapter is sql.js plus an atomic file replace. That is a dev proof, not production.  
Neon would replace it for the control plane when authorized:

- Same tables: `runs`, `run_events`, `run_claims`.
- Same CAS: `UPDATE ... WHERE id = $id AND version = $expected`.
- Same fence: claim / renew / appendOwned.
- Transactions are real Postgres transactions, so the COMMIT-then-export window goes away.
- Clock for leases should be `now()` from the database, not the app clock.

## Risks
- **Cold start.** Scale-to-zero wakes compute on the next query. Fine for `POST /runs`. Bad if an SSE handler expects the database to stay warm for heartbeats. Keep SSE fan-out in the API process; use Neon for short reads and writes.
- **No key here.** This environment has no `DATABASE_URL`. Do not add the driver or a live call.
- **Auth still unchosen (D8).** Neon offers managed Better Auth. That does not decide D8. Do not adopt it by side effect.
- **Generated-app boundary.** A Neon URL for a tenant database must never be the control-plane URL.

## Decision
Explore only.  
Do not add `@neondatabase/serverless`.  
Do not create a project.  
Do not wire SSE to Neon.  
Revisit when the owner supplies a key, a monthly cap, and a choice for D10.
