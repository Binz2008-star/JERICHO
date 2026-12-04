# Progress
- M0 Audit/architecture: complete. Repo was empty; env has no GITHUB/NEON/E2B/AI keys (BLOCKED integrations).
- M1 Local foundation: complete, verified locally. CI workflow written, never run remotely.
- M2 local run cycle: on `feature/grok-run-store`. See `ACCEPTANCE_M2.md` and `BRANCHES.md`. main is not a merge target.
- Experiment 001 (owner-approved): built sandbox adapter, constrained builder, cost accounting; 30 local lifecycles 0 failures. Live AI/E2B/Neon still BLOCKED. See EXPERIMENT_001.md.
- Frontend foundation (Grok): bilingual Start / Build / Publish shells with honest demo placeholders. Branch feature/grok-frontend-ux. Real generation and sandbox preview remain BLOCKED.
- Review fixes (post NO-GO): desktop shows both panels (mobile-only hide via CSS); Publish button stays disabled with reason; system chat messages store keys and re-render on language switch; messages unit tests added.

- D8 Authentication: implemented and locally verified on `feature/grok-run-store`. Better Auth email/password sessions are mounted in Hono, run routes derive ownership from the session, and 28 API tests plus Node 22 smoke pass. Production deployment remains blocked pending production database/tenant isolation, rate limiting, email verification/OAuth decisions, and the web sign-in UI.
- Eval-001 (owner-authorized 2026-12-04): runner, 30-case bilingual dataset, frozen criteria, 61 builder tests. Dev-adapter run: C1 83.3%, C3 PASS, C4 FAIL (5 false successes) — real defects in the keyword rules, not fixed here. Live AI adapter BLOCKED. Branch `feature/eval-001-bilingual-prompts` (not pushed: no GitHub credentials in this environment; delivered as a Git bundle).

- M3 local-first approved: branch feature/real-ai-isolated-preview from main 7a68671. Provider-neutral generation, Ollama local adapter and owner-scoped artifact endpoint implemented; exact-head CI pending. Live offline Ollama and Docker isolation evidence still required before running model-generated code. No cloud/paid services, main merge or deployment.

- M3.3 first isolation-policy probe: Docker trusted fixture CI added; no model-code runtime or preview exposed. Probe result pending. Shared-kernel development isolation requires additional security review and pinned execution image before activation.

- M3 review branch feature/m3-security-review from 5b4c0e2; original full CI and Docker fixture PASS. Auth/session/origin, model digest and cooldown hardening implemented; verification pending. Existing M3 branch and main unchanged. Live inference and generated execution still disabled.
