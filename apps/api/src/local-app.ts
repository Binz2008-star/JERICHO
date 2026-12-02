import { createApp } from "./app.ts";
import { RunStore } from "./run-store.ts";

/**
 * A principal is injected only when JERICHO_TEST_PRINCIPAL is set.
 * The client cannot supply user_id. This is not production auth (D8 unchosen).
 */
export async function createServerApp(env: NodeJS.ProcessEnv = process.env) {
  const id = env["JERICHO_TEST_PRINCIPAL"];
  if (!id) return createApp();
  const store = await RunStore.open();
  return createApp({ principal: { userId: id }, store });
}
