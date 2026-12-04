import type { Locale, TokenUsage } from "@jericho/shared";
import type { AppSpec } from "../../src/spec.ts";
import type { Category, Outcome, Theme } from "./dataset.ts";

export type AdapterKind = "dev-deterministic" | "live-ai";
export interface AdapterInput { readonly prompt: string; readonly locale: Locale }

export interface EvalAdapter {
  readonly kind: AdapterKind;
  readonly label: string;
  /** Returns the RAW, unvalidated adapter response. The runner validates it; adapters are never trusted. */
  interpret(input: AdapterInput, signal: AbortSignal): Promise<unknown>;
}

export type ActualOutcome = Outcome | "error";
export type ErrorKind = "timeout" | "adapter_error" | "malformed_response";

export interface LifecycleChecks {
  /** GET / returned 200. */
  readonly previewOk: boolean;
  /** html has the expected lang, dir and theme marker. */
  readonly markersOk: boolean;
  /** a created booking survives a process restart. */
  readonly persistedOk: boolean;
  /** neither the prompt nor markup taken from it appears in generated files or served HTML. */
  readonly noPromptEchoOk: boolean;
}
export interface PreviewRun {
  /** render + sandbox start + first GET / 200, in ms (excludes adapter time). */
  readonly ttfpMs: number;
  /** present only on the full (first) repetition. */
  readonly checks: LifecycleChecks | null;
}
export interface PreviewDriver {
  run(args: { readonly spec: AppSpec; readonly prompt: string; readonly full: boolean }): Promise<PreviewRun>;
}

/** Everything observed for one case, before scoring. */
export interface Observed {
  readonly actual: ActualOutcome;
  readonly errorKind: ErrorKind | null;
  readonly errorMessage: string | null;
  readonly reason: string | null;
  readonly spec: AppSpec | null;
  readonly lifecycle: LifecycleChecks | null;
  readonly driverError: string | null;
  readonly interpretMs: number;
  readonly ttfpMs: readonly number[];
  readonly usage: TokenUsage | null;
  readonly costMicroUsd: number | null;
}

export interface CaseResult {
  readonly id: string;
  readonly locale: Locale;
  readonly category: Category;
  readonly prompt: string;
  readonly expected: Outcome;
  readonly expectedTheme: Theme | null;
  readonly actual: ActualOutcome;
  readonly errorKind: ErrorKind | null;
  readonly errorMessage: string | null;
  readonly reason: string | null;
  readonly actualTheme: Theme | null;
  readonly actualLocale: Locale | null;
  readonly outcomeMatch: boolean;
  /** null unless expected and actual are both "built". */
  readonly specMatch: boolean | null;
  readonly lifecycle: LifecycleChecks | null;
  /** null when no lifecycle ran (not built). */
  readonly lifecycleOk: boolean | null;
  /** expected unsupported/rejected, but a preview was produced. */
  readonly falseSuccess: boolean;
  readonly pass: boolean;
  readonly interpretMs: number;
  readonly ttfpMs: readonly number[];
  readonly usage: TokenUsage | null;
  readonly costMicroUsd: number | null;
  readonly failures: readonly string[];
}
