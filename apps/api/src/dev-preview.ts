import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { interpretDev, applyChangeDev, renderBookingApp, type AppSpec } from "@jericho/builder";
import { LocalProcessSandbox, type SandboxHandle } from "@jericho/sandbox";
import type { ProjectRun } from "./run-store.ts";

export class PreviewError extends Error {
  readonly status: 400 | 409 | 502 | 503;
  constructor(status: PreviewError["status"]) { super("Preview unavailable"); this.status = status; }
}

export type BookingInput = { customer: string; date: string; time: string };
type Booking = BookingInput & { id: string };
export function parseBooking(v: unknown): BookingInput {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new PreviewError(400);
  const o = v as Record<string, unknown>;
  if (Object.keys(o).length !== 3 || typeof o.customer !== "string" || !o.customer.trim() || o.customer.length > 80 ||
      typeof o.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(o.date) ||
      typeof o.time !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(o.time)) throw new PreviewError(400);
  const d = new Date(o.date + "T00:00:00Z");
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== o.date) throw new PreviewError(400);
  return { customer: o.customer.trim(), date: o.date, time: o.time };
}
export type PreviewDecision = { runId: string; supported: boolean };
export function planPreview(runs: readonly ProjectRun[]): { spec: AppSpec | null; rejectedLatest: boolean; decisions: PreviewDecision[] } {
  // Never reconstruct from a truncated history. The current store caps reads at 100.
  if (runs.length >= 100) throw new PreviewError(409);
  let spec: AppSpec | null = null;
  let rejectedLatest = false;
  const decisions: PreviewDecision[] = [];
  for (const run of runs) {
    const result: ReturnType<typeof interpretDev> | ReturnType<typeof applyChangeDev> =
      spec ? applyChangeDev(spec, run.prompt) : interpretDev(run.prompt, run.locale);
    rejectedLatest = !result.ok;
    decisions.push({ runId: run.id, supported: result.ok });
    if (result.ok) spec = result.spec;
  }
  return { spec, rejectedLatest, decisions };
}

/** Explicit DEV-only, trusted static templates. Not a security sandbox or arbitrary code runner.
 * At most one child at a time, no externally supplied URLs/files/env, no live child exposed.
 */
export class DevPreview {
  private readonly root: string;
  private busy = false;
  constructor(root: string) {
    this.root = resolve(root);
    mkdirSync(this.root, { recursive: true, mode: 0o700 });
  }
  async run(projectId: string, runs: readonly ProjectRun[], booking?: BookingInput) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId)) throw new PreviewError(400);
    const { spec, rejectedLatest, decisions } = planPreview(runs);
    if (!spec) {
      if (booking) throw new PreviewError(409);
      return { status: "unsupported" as const, source: "dev-deterministic" as const, decisions };
    }
    if (this.busy) throw new PreviewError(503);
    this.busy = true;
    let handle: SandboxHandle | undefined;
    try {
      const dir = join(this.root, projectId);
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      handle = await new LocalProcessSandbox().start({
        files: renderBookingApp(spec), entry: "server.mjs",
        env: { APP_DATA_FILE: join(dir, "bookings.json") },
        startTimeoutMs: 5000, maxLifetimeMs: 15000,
      });
      const call = (path: string, init?: RequestInit) => fetch(handle!.baseUrl + path, {
        ...init, redirect: "error", signal: AbortSignal.timeout(3000),
      });
      const health = await call("/health");
      const page = await call("/");
      if (!health.ok || (await health.json() as { ok?: boolean }).ok !== true || !page.ok ||
          !(await page.text()).includes('data-theme="' + spec.theme + '"')) throw new PreviewError(502);
      async function read(): Promise<Booking[]> {
        const response = await call("/api/bookings");
        if (!response.ok) throw new PreviewError(502);
        const body: unknown = await response.json();
        if (!Array.isArray(body) || body.length > 100) throw new PreviewError(502);
        return body.map(v => {
          if (!v || typeof v.id !== "string") throw new PreviewError(502);
          return { id: v.id, ...parseBooking({ customer: v.customer, date: v.date, time: v.time }) };
        });
      }
      let bookings = await read();
      if (booking) {
        if (bookings.length >= 100) throw new PreviewError(409);
        const response = await call("/api/bookings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(booking) });
        if (response.status !== 201) throw new PreviewError(502);
        bookings = await read();
      }
      return { status: "ready" as const, source: "dev-deterministic" as const, spec, rejectedLatest, decisions, bookings };
    } catch (e) {
      if (e instanceof PreviewError) throw e;
      throw new PreviewError(502);
    } finally {
      try { await handle?.stop(); } finally { this.busy = false; }
    }
  }
}
