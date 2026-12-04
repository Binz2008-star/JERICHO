# Security
Implemented+tested: path-traversal guard (`isSafeProjectPath`), strict input schemas, no client-supplied tenant IDs, and D8 session authentication on the API run lifecycle.
Not implemented: tenant isolation, rate limiting, secret redaction, audit log, sandbox, preview access control, and production database controls.
Rules: no secrets in repo/CI logs; `.env.example` placeholders only; generated apps never touch the control DB.

## Added 2026-11-23 (local only)
Tested: generated-app HTML escaping (XSS), request-size limit (413), input validation (400), CSP + nosniff headers, atomic writes, corrupt-data refusal, sandbox path-traversal rejection, env scrubbing (host env not visible to child), start timeout + cleanup, max-lifetime kill.
Known gaps: LocalProcessSandbox shares host network/filesystem (SSRF/egress NOT mitigated); no per-sandbox CPU/memory limits; preview has no auth; abuse/phishing policy and content filtering absent; no package allowlist (templates are zero-dependency).


## D8 Authentication (implemented on feature/grok-run-store)

- Better Auth 1.7.x provides email/password sign-up, sign-in, sign-out, and session management.
- Hono mounts the Better Auth handler at `/api/auth/*`.
- Sessions use Better Auth HTTP-only signed cookies. `BETTER_AUTH_SECRET` is required and must be at least 32 characters; no default secret is accepted.
- `POST /runs`, `GET /runs/:id`, and `GET /runs/:id/events` derive the principal from the server session. Client-supplied `user_id` and `userId` remain rejected.
- Local development uses Node 22 `node:sqlite` for a separate Better Auth SQLite database. The schema is idempotently initialized from the official Better Auth Kysely/SQLite schema.
- `JERICHO_TEST_PRINCIPAL` is retained only as an explicit local test hook and is not production authentication.

Still not implemented: OAuth, email verification delivery, rate limiting, CSRF/origin review for a deployed topology, tenant isolation, audit log, production database migration, and web sign-in UI. Do not expose the API to real users until those deployment-specific controls are reviewed.

## 2026-12-04 — test principal fail-closed hardening (feature/m2-safe-builder)

- Baseline: `a1f644b294494f30b2a4d1b81d9c97ce1feea575` (PR #4 merged). `createServerApp` previously injected `JERICHO_TEST_PRINCIPAL` without checking environment, taking precedence over session auth.
- Reject startup when this override is set outside explicit `NODE_ENV=test` or `NODE_ENV=development`, including production, staging and unspecified mode. Check before creating auth or run store. Existing normal session flow is unchanged.
- Regression tests cover denied modes and allowed development/test behavior. CI verification pending; no production deployment or full tenant-isolation claim. Never expose a development instance with an injected principal to untrusted networks.
- Rollback: revert this change on the feature branch only; restoring the previous override is not safe for production.

## 2026-12-04 — run access boundary and strict inputs

- Prior auth override hardening: GitHub CI #26 PASS on `9e86c6c` (https://github.com/Binz2008-star/JERICHO/actions/runs/47197523290).
- Run creation now uses a strict shared schema: bounded nonempty project label, prompt and optional idempotency key; rejects unknown identity/workspace/tenant fields. The local project label is not an authorized project resource or a globally unique ID.
- SSE verifies run ownership before parsing cursors; foreign and missing runs return the same 404. Only positive safe integer event IDs are accepted.
- Regression coverage: two real Better Auth sessions, separate run IDs for the same project label/key, repeat idempotency within one user, forbidden cross-user reads/SSE, invalid cursor and guest access. New CI pending; not independently run locally.
- Full project/workspace membership, persistent production tenancy, preview isolation and execution isolation remain unimplemented. Rollback by reverting this scoped change on the feature branch only.

## M3 generation boundary (2026-12-04)
No generated code execution, file writes, shell commands, package installation, or generated HTML rendering in this slice. Strict fixed file names and byte limits reject malformed output, not malicious source; never pass output to LocalProcessSandbox. Model is operator-configured and never selected by a request. No automatic model pull, external URL, redirect, credentials, logging of prompts/responses, or fallback. Loopback alone does not prove offline inference: before live use the operator must disable Ollama cloud and verify daemon outbound network isolation; the explicit config flag is an attestation, not a security proof. No cloud credentials or service provisioning. Test HTTP transport is injected and does not prove local inference. Docker isolation acceptance must separately demonstrate no host/control DB access, no network, nonroot, capability drops, resource limits, cleanup and fail-closed execution; shared-kernel Docker is development-only, not a production tenancy guarantee.

Owner-only artifact route requires explicit JSON confirmation; no user-selectable prompt/model/credentials. Rejects cross-site fetch and mismatched Origin; loopback web origin only when enabled. Artifact remains untrusted JSON; no preview URL or executed status. No durable generated-artifact storage; no generated code runs in the existing trusted template preview.

M3.3 preliminary Docker probe: trusted Node fixture only, never model code. Inspect no network, nonroot UID/GID, readonly root, tmpfs noexec, dropped caps, no-new-privileges, no host PID/IPC/devices/bind mounts/port publishing, memory/CPU/PID settings; in-container assertions check identity, capabilities, NNP, loopback-only interfaces, write protection, absent socket/sentinel and temp storage. Probe cleanup verified separately. Runner uses public node:22-alpine resolved to a recorded image ID for this test, not an approved execution image. This is not a proof of kernel/daemon security, host escape resistance, active CPU/memory exhaustion, or production isolation; no generated-code execution adapter is enabled.

## M3 security review — 2026-12-04
Code review of 5b4c0e2 (previous CI and Docker probe PASS) found local test-principal bypass risk, missing session recheck after slow generation, permissive absent Origin, mutable model tag and repeated generation. The review branch requires real session auth, exact configured Origin, session/ownership recheck before output, full installed model digest checked before prompt transmission, and a 10-second global cooldown after each attempted provider operation. No fallback. Digest check does not eliminate concurrent daemon model replacement; do not mutate models while serving, and restrict daemon access. Ollama cloud must be disabled (`OLLAMA_NO_CLOUD=1` on daemon and restart) and egress independently verified (https://docs.ollama.com/faq; https://docs.ollama.com/api/tags). The flag in JERICHO is still operator attestation. Cooldown is process-local, not production rate limiting. No artifact execution or publication.

M3.3 review probe: actual host-only temp sentinel, seccomp mode, cgroup v2 memory/swap/CPU/PID settings from inside the trusted container, active socket attempt to reserved TEST-NET address (requires kernel unreachable error; timeout is not success), label-scoped cleanup even after ambiguous create. Still not a kernel escape audit, workload exhaustion test or execution adapter. Requires Linux cgroup v2; other runtimes fail closed. No generated code run.
