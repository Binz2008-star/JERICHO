import { serve } from "@hono/node-server";
import { createServerApp } from "./local-app.ts";

const port = Number(process.env["JERICHO_API_PORT"] ?? 8787);
const app = await createServerApp();
serve({ fetch: app.fetch, port, hostname: "127.0.0.1" });
// The sql.js writer commits synchronously; release its lock before a normal
// process exit. A killed process deliberately leaves the lock for inspection.
function stop(): void {
  try { app.closeStore(); } catch { process.exit(1); }
  process.exit(0);
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
console.info(JSON.stringify({
  level: "info",
  msg: "api listening",
  port,
  testPrincipal: Boolean(process.env["JERICHO_TEST_PRINCIPAL"]),
}));
