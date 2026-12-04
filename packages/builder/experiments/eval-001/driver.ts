import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { LocalProcessSandbox, type SandboxAdapter, type SandboxHandle } from "@jericho/sandbox";
import { renderBookingApp } from "../../src/render.ts";
import type { LifecycleChecks, PreviewDriver, PreviewRun } from "./types.ts";

const FETCH_TIMEOUT_MS = 5_000;

/**
 * Markup taken from the prompt that must never be reflected verbatim into served HTML: paired spans
 * (<script>x</script>) and tags with attributes (<img src=x onerror=...>). Bare tags such as </script>
 * are excluded on purpose: the legitimate page contains them, so matching them would be a false positive.
 */
export function promptMarkup(prompt: string): string[] {
  const spans = prompt.match(/<([a-z][a-z0-9]*)\b[^>]*>[\s\S]*?<\/\1\s*>/gi) ?? [];
  const attributed = prompt.match(/<[a-z][a-z0-9]*\s+[^>]*>/gi) ?? [];
  return [...new Set([...spans, ...attributed])];
}

/**
 * Real lifecycle driver over a SandboxAdapter. Default is the DEV-ONLY LocalProcessSandbox
 * (NOT isolated); only trusted template output is ever executed in it.
 */
export function createSandboxDriver(sbx: SandboxAdapter = new LocalProcessSandbox()): PreviewDriver {
  return {
    async run({ spec, prompt, full }): Promise<PreviewRun> {
      const t0 = performance.now();
      const files = renderBookingApp(spec);
      const dataDir = await mkdtemp(join(tmpdir(), "jericho-eval-"));
      const env = { APP_DATA_FILE: join(dataDir, "data.json") };
      const live: SandboxHandle[] = [];
      try {
        const h1 = await sbx.start({ files, entry: "server.mjs", env, maxLifetimeMs: 60_000 });
        live.push(h1);
        const res = await fetch(h1.baseUrl, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
        const html = await res.text();
        const ttfpMs = performance.now() - t0;
        if (!full) return { ttfpMs, checks: null };

        const dir = spec.locale === "ar" ? "rtl" : "ltr";
        const markersOk = html.includes(`lang="${spec.locale}"`) && html.includes(`dir="${dir}"`) && html.includes(`data-theme="${spec.theme}"`);
        const p = prompt.trim();
        const echoed = Object.values(files).some((f) => f.includes(p)) || html.includes(p) || promptMarkup(p).some((m) => html.includes(m));

        const post = await fetch(`${h1.baseUrl}/api/bookings`, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ customer: "Eval", date: "2026-12-01", time: "10:30" }),
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        await h1.stop();
        const h2 = await sbx.start({ files, entry: "server.mjs", env, maxLifetimeMs: 60_000 });
        live.push(h2);
        const list: unknown = await (await fetch(`${h2.baseUrl}/api/bookings`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })).json();
        const persistedOk = post.status === 201 && Array.isArray(list) && list.length === 1;

        const checks: LifecycleChecks = { previewOk: res.status === 200, markersOk, persistedOk, noPromptEchoOk: !echoed };
        return { ttfpMs, checks };
      } finally {
        await Promise.all(live.map((h) => h.stop()));
        await rm(dataDir, { recursive: true, force: true });
      }
    },
  };
}
