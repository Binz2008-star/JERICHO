import { createAuth } from "./auth.ts";
import { createApp } from "./app.ts";
import { RunStore } from "./run-store.ts";

/**
 * The test principal is an explicit local-only test hook. Normal requests use Better Auth sessions.
 */
export async function createServerApp(env: NodeJS.ProcessEnv = process.env) {
  const id = env["JERICHO_TEST_PRINCIPAL"];
  const auth = createAuth(env);
  const store = await RunStore.open();
  return createApp({ auth, ...(id ? { principal: { userId: id } } : {}), store });
}
