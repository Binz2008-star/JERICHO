import { serve } from "@hono/node-server";
import { createServerApp } from "./local-app.ts";

const port = Number(process.env["JERICHO_API_PORT"] ?? 8787);
const app = await createServerApp();
serve({ fetch: app.fetch, port });
console.info(JSON.stringify({
  level: "info",
  msg: "api listening",
  port,
  testPrincipal: Boolean(process.env["JERICHO_TEST_PRINCIPAL"]),
}));
