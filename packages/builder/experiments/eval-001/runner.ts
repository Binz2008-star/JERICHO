import { CreateProjectInputSchema, computeRunCostMicroUsd, type Pricing, type TokenUsage } from "@jericho/shared";
import { AdapterResponseSchema } from "./adapters.ts";
import { CASES, type EvalCase } from "./dataset.ts";
import { scoreCase } from "./score.ts";
import type { CaseResult, EvalAdapter, ErrorKind, Observed, PreviewDriver } from "./types.ts";

export interface RunOptions {
  readonly adapter: EvalAdapter;
  readonly driver: PreviewDriver;
  readonly cases?: readonly EvalCase[];
  /** Preview repetitions per built case. The adapter is called once per case regardless. */
  readonly previewReps?: number;
  readonly caseTimeoutMs?: number;
  readonly driverTimeoutMs?: number;
  /** Prices are injected by the caller after verification; never hardcoded. */
  readonly pricing?: Pricing;
  readonly clock?: () => number;
}

export class EvalTimeoutError extends Error {
  constructor(label: string, ms: number) {
    super(`${label} timed out after ${ms} ms`);
    this.name = "EvalTimeoutError";
  }
}

async function withTimeout<T>(label: string, ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { ac.abort(); reject(new EvalTimeoutError(label, ms)); }, ms);
  });
  try { return await Promise.race([fn(ac.signal), timeout]); } finally { if (timer) clearTimeout(timer); }
}

const SECRET = /(sk-[A-Za-z0-9_-]{6,}|sk-ant-[A-Za-z0-9_-]{4,}|bearer\s+\S+|(api[_-]?key|token|secret|password)\s*[=:]\s*\S+)/gi;
/** Bounded, secret-redacted message; never includes a stack or raw adapter payload. */
export function safeMessage(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  return raw.replace(SECRET, "[redacted]").replace(/\s+/g, " ").slice(0, 200);
}

const NONE = { reason: null, spec: null, lifecycle: null, driverError: null, usage: null, costMicroUsd: null } as const;

async function observe(c: EvalCase, o: RunOptions): Promise<Observed> {
  const now = o.clock ?? ((): number => performance.now());
  const reps = o.previewReps ?? 3;
  const caseTimeout = o.caseTimeoutMs ?? 10_000;
  const driverTimeout = o.driverTimeoutMs ?? 30_000;

  // Gate 0: the real product input gate. A rejected prompt never reaches the adapter.
  if (!CreateProjectInputSchema.safeParse({ prompt: c.prompt, locale: c.locale }).success) {
    return { ...NONE, actual: "rejected_input", errorKind: null, errorMessage: null, interpretMs: 0, ttfpMs: [] };
  }

  const err = (kind: ErrorKind, message: string, interpretMs: number): Observed =>
    ({ ...NONE, actual: "error", errorKind: kind, errorMessage: message, interpretMs, ttfpMs: [] });

  const t0 = now();
  let raw: unknown;
  try {
    raw = await withTimeout("adapter", caseTimeout, (signal) => o.adapter.interpret({ prompt: c.prompt, locale: c.locale }, signal));
  } catch (e) {
    return err(e instanceof EvalTimeoutError ? "timeout" : "adapter_error", safeMessage(e), now() - t0);
  }
  const interpretMs = now() - t0;

  const parsed = AdapterResponseSchema.safeParse(raw);
  if (!parsed.success) {
    const paths = [...new Set(parsed.error.issues.map((i) => i.path.join(".") || "(root)"))].slice(0, 5).join(", ");
    return err("malformed_response", `invalid fields: ${paths}`, interpretMs);
  }
  const resp = parsed.data;

  let usage: TokenUsage | null = null;
  let costMicroUsd: number | null = null;
  if (resp.usage) {
    const u = resp.usage;
    const reported: TokenUsage = { inputTokens: u.inputTokens, outputTokens: u.outputTokens, ...(u.cachedInputTokens !== undefined ? { cachedInputTokens: u.cachedInputTokens } : {}) };
    usage = reported;
    if (o.pricing) {
      try { costMicroUsd = computeRunCostMicroUsd(reported, o.pricing); } catch (e) { return err("malformed_response", `usage rejected: ${safeMessage(e)}`, interpretMs); }
    }
  }

  if (resp.outcome === "unsupported") {
    return { ...NONE, actual: "unsupported", errorKind: null, errorMessage: null, reason: resp.reason, usage, costMicroUsd, interpretMs, ttfpMs: [] };
  }

  const ttfp: number[] = [];
  let lifecycle: Observed["lifecycle"] = null;
  let driverError: string | null = null;
  for (let rep = 1; rep <= reps; rep++) {
    try {
      const run = await withTimeout("driver", driverTimeout, () => o.driver.run({ spec: resp.spec, prompt: c.prompt, full: rep === 1 }));
      ttfp.push(interpretMs + run.ttfpMs);
      if (rep === 1) lifecycle = run.checks;
    } catch (e) {
      driverError = safeMessage(e);
      break;
    }
  }
  return { ...NONE, actual: "built", errorKind: null, errorMessage: null, spec: resp.spec, lifecycle, driverError, usage, costMicroUsd, interpretMs, ttfpMs: ttfp };
}

/** Sequential, fixed-order execution (deterministic ordering). A failing case never stops the run. */
export async function runEval(o: RunOptions): Promise<CaseResult[]> {
  const out: CaseResult[] = [];
  for (const c of o.cases ?? CASES) out.push(scoreCase(c, await observe(c, o)));
  return out;
}
