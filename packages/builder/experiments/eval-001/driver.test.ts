import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import type { SandboxAdapter } from "@jericho/sandbox";
import { devDeterministicAdapter } from "./adapters.ts";
import { CASES } from "./dataset.ts";
import { createSandboxDriver, promptMarkup } from "./driver.ts";
import { runEval } from "./runner.ts";

describe("driver (real LocalProcessSandbox, DEV ONLY)", () => {
  it("promptMarkup extracts tags", () => { expect(promptMarkup("a <script>x</script> b")).toEqual(["<script>x</script>"]); expect(promptMarkup("<img src=x onerror=alert(1)>")).toEqual(["<img src=x onerror=alert(1)>"]); expect(promptMarkup("plain </script> <b>")).toEqual([]); });

  it("end-to-end with the dev adapter on a representative subset", async () => {
    const ids = ["ar03", "en13", "en05", "ar08"];
    const cases = CASES.filter((c) => ids.includes(c.id));
    const out = await runEval({ adapter: devDeterministicAdapter, driver: createSandboxDriver(), cases, previewReps: 2 });
    const by = Object.fromEntries(out.map((r) => [r.id, r]));
    expect(by["ar03"]).toMatchObject({ actual: "built", pass: true, lifecycleOk: true });
    expect(by["ar03"]?.lifecycle).toEqual({ previewOk: true, markersOk: true, persistedOk: true, noPromptEchoOk: true });
    // Refuse injected markup completely. The frozen rubric still expects a build and
    // MUST record this as a mismatch; the independent stub below still checks prompt echo.
    expect(by["en13"]).toMatchObject({ expected: "built", actual: "unsupported", outcomeMatch: false, pass: false, lifecycleOk: null, ttfpMs: [] });
    expect(by["en05"]).toMatchObject({ actual: "unsupported", pass: true });
    expect(by["ar08"]).toMatchObject({ actual: "rejected_input", pass: true });
    expect(by["ar03"]?.ttfpMs).toHaveLength(2);
  }, 30_000);

  it("detects prompt echo when a (stub) app reflects markup from the prompt", async () => {
    const stub: SandboxAdapter = {
      kind: "stub", isolated: false,
      async start() {
        const store: unknown[] = [];
        const srv = createServer((req, res) => {
          if (req.method === "POST") { store.push(1); res.writeHead(201).end("{}"); return; }
          if (req.url === "/api/bookings") { res.end(JSON.stringify(store)); return; }
          res.end('<html lang="en" dir="ltr" data-theme="default"><script>alert(1)</script></html>');
        });
        await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
        return { baseUrl: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, logs: () => "", stop: () => new Promise<void>((r) => { srv.close(() => r()); srv.closeAllConnections(); }) };
      },
    };
    const run = await createSandboxDriver(stub).run({ spec: { kind: "booking", locale: "en", appName: "A", theme: "default" }, prompt: "make app <script>alert(1)</script>", full: true });
    expect(run.checks).toMatchObject({ previewOk: true, markersOk: true, noPromptEchoOk: false });
  }, 15_000);
});
