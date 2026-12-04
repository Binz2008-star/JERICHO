import { mkdirSync } from "node:fs";
import { createLocalGeneration, GenerationService } from "@jericho/builder";
import { dirname } from "node:path";
import { createAuth } from "./auth.ts";
import { createApp } from "./app.ts";
import { RunStore } from "./run-store.ts";
import { DevPreview } from "./dev-preview.ts";

/**
 * The test principal is an explicit local-only test hook. Normal requests use Better Auth sessions.
 */
export async function createServerApp(env: NodeJS.ProcessEnv = process.env) {
  const id = env["JERICHO_TEST_PRINCIPAL"];
  const mode = env["NODE_ENV"];
  if (id && mode !== "test" && mode !== "development") {
    throw new Error("JERICHO_TEST_PRINCIPAL is allowed only in explicit test or development environments");
  }
  if (mode === "production") throw new Error("Local project store is not production-ready");
  if (env["JERICHO_DEV_PREVIEW"] === "1" && mode !== "development" && mode !== "test") throw new Error("DEV preview requires explicit development or test mode");
  const preview = env["JERICHO_DEV_PREVIEW"] === "1" ? new DevPreview(env["JERICHO_DEV_PREVIEW_DIR"] ?? "./data/dev-previews") : undefined;
  const provider = createLocalGeneration(env);
  if (provider && id) throw new Error("Local generation cannot use JERICHO_TEST_PRINCIPAL");
  const generation = provider ? new GenerationService(provider) : undefined;
  // Local only, no arbitrary origin or network target. Vite serves the approved web origin.
  const origin = env["JERICHO_WEB_ORIGIN"] ?? "http://localhost:5173";
  if (generation && !/^http:\/\/(?:localhost|127\.0\.0\.1):5173$/.test(origin)) throw new Error("Local generation requires loopback web origin");
  const auth = createAuth(env);
  const path = env["JERICHO_RUN_DB_PATH"] ?? "./data/runs.sqlite";
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const store = path === ":memory:" ? await RunStore.open() : await RunStore.openFile(path);
  const app = createApp({ auth, ...(id ? { principal: { userId: id } } : {}), store, ...(preview ? { preview } : {}), ...(generation ? { generation, generationOrigin: origin } : {}) });
  return Object.assign(app, { closeStore: () => store.close() });
}
