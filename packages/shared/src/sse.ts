import { z } from "zod";
import { RunStateSchema, isTerminal, type RunState } from "./run-state.ts";

/** Wire event from the run SSE stream. Server assigns monotonic id. */
export const RunEventSchema = z.strictObject({
  id: z.string().min(1),
  runId: z.string().min(1),
  state: RunStateSchema,
  at: z.string().datetime(),
  messageKey: z.string().min(1).optional(),
  previewUrl: z.string().url().optional(),
});
export type RunEvent = z.infer<typeof RunEventSchema>;

export type SseClientAction =
  | { kind: "reconnect"; afterId: string | null; delayMs: number }
  | { kind: "stop"; reason: "terminal" | "auth" | "not_found" | "gap" | "invalid" | "max_retries" | "cancelled" }
  | { kind: "ignore" };

export interface SseDecisionInput {
  readonly status?: number;
  readonly lastEvent: RunEvent | null;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly userCancelled: boolean;
}

const BASE_DELAY_MS = 1_000;
const MAX_DELAY_MS = 15_000;

function backoff(attempt: number): number {
  const exp = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** Math.max(0, attempt - 1));
  return exp;
}

/**
 * Decide what the client should do after an SSE connection ends or fails.
 * Pure. Server remains source of truth for run state.
 */
export function decideSseAction(input: SseDecisionInput): SseClientAction {
  if (input.userCancelled) return { kind: "stop", reason: "cancelled" };
  if (input.lastEvent && isTerminal(input.lastEvent.state)) {
    return { kind: "stop", reason: "terminal" };
  }
  const s = input.status;
  if (s === 401 || s === 403) return { kind: "stop", reason: "auth" };
  if (s === 404) return { kind: "stop", reason: "not_found" };
  if (s === 409) return { kind: "stop", reason: "gap" };
  if (input.attempt >= input.maxAttempts) return { kind: "stop", reason: "max_retries" };
  // 5xx, network drop (no status), or stream closed before terminal → bounded reconnect
  return {
    kind: "reconnect",
    afterId: input.lastEvent?.id ?? null,
    delayMs: backoff(input.attempt),
  };
}

/** Reject events that would move the UI past a terminal state or fail validation. */
export function parseRunEvent(raw: unknown): { ok: true; event: RunEvent } | { ok: false; error: "invalid" } {
  const parsed = RunEventSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "invalid" };
  if (parsed.data.state === "preview_ready" && !parsed.data.previewUrl) {
    return { ok: false, error: "invalid" };
  }
  return { ok: true, event: parsed.data };
}

export function isTerminalState(s: RunState): boolean {
  return isTerminal(s);
}

export type ReplayResult =
  | { ok: true; events: RunEvent[] }
  | { ok: false; reason: "gap" };

/**
 * Events strictly after lastId.
 * Empty lastId: full history.
 * Unknown lastId: gap (log expired or never contained that id) — caller must not silently replay.
 */
export function eventsAfter(history: readonly RunEvent[], lastId: string | null | undefined): ReplayResult {
  if (!lastId) return { ok: true, events: [...history] };
  const idx = history.findIndex((e) => e.id === lastId);
  if (idx < 0) return { ok: false, reason: "gap" };
  return { ok: true, events: history.slice(idx + 1) };
}

/** Connection-level stop reasons. These do not mean the run itself failed. */
export const CONNECTION_STOP_REASONS = ["auth", "not_found", "gap", "max_retries", "invalid"] as const;
export function isConnectionFailure(reason: string): boolean {
  return (CONNECTION_STOP_REASONS as readonly string[]).includes(reason);
}
