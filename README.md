# JERICHO (provisional name; trademark not cleared)
Chat-first AI app builder. Describe it → watch it work → improve it.
## Local setup
```
corepack enable && pnpm install
pnpm check            # typecheck + tests + build
pnpm --filter @jericho/api dev
pnpm --filter @jericho/web dev
```
Copy `.env.example` to `.env`; generate a random `BETTER_AUTH_SECRET` with at least 32 characters and set the local auth database path. Fill only placeholders you own. Status: see `AI_WORKSPACE/PROGRESS.md`.

## API runtime (Node.js >=22.16)

The API deliberately uses Node's built-in TypeScript type stripping. Its `build`
command typechecks and copies `.ts` runtime files into `apps/api/dist`; it **does not**
transpile to JavaScript. Run from an installed pnpm workspace so `@jericho/shared`
is available; standalone copying of `dist` without its workspace dependencies is not
supported. Node's `--experimental-strip-types` flag is required on Node 22.

```bash
pnpm --filter @jericho/api build
pnpm --filter @jericho/api smoke
pnpm --filter @jericho/api start
```

Do not deploy the API until the target runtime meets this requirement and the
remote CI smoke test passes.

## Authentication (D8)

The API uses Better Auth with email/password authentication, HTTP-only signed
session cookies, and a local SQLite database stored at `JERICHO_AUTH_DB_PATH`.
The Better Auth routes are mounted under `/api/auth/*`; protected run routes
derive `userId` from the server session and never trust a client-supplied
identity. Set `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and
`JERICHO_WEB_ORIGIN` in production. The local `JERICHO_TEST_PRINCIPAL` remains
available only as an explicit test hook and is not production authentication.

The current implementation protects the API run lifecycle. A web sign-in UI,
OAuth providers, email verification delivery, rate limiting, and production
database/tenant isolation are separate follow-up work and are not claimed by
D8 yet.
