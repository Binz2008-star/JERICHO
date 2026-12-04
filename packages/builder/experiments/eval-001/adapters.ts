import { z } from "zod";
import { interpretDev } from "../../src/interpret-dev.ts";
import { AppSpecSchema } from "../../src/spec.ts";
import type { AdapterInput, EvalAdapter } from "./types.ts";

const UsageSchema = z.strictObject({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cachedInputTokens: z.number().int().nonnegative().optional(),
});

/** The only shapes the runner accepts from any adapter. Anything else is a malformed_response. */
export const AdapterResponseSchema = z.discriminatedUnion("outcome", [
  z.strictObject({ outcome: z.literal("built"), spec: AppSpecSchema, usage: UsageSchema.optional() }),
  z.strictObject({ outcome: z.literal("unsupported"), reason: z.string().min(1).max(500), usage: UsageSchema.optional() }),
]);
export type AdapterResponse = z.infer<typeof AdapterResponseSchema>;

/** DETERMINISTIC keyword rules (interpretDev). NOT an AI model; reports no token usage. */
export const devDeterministicAdapter: EvalAdapter = {
  kind: "dev-deterministic",
  label: "dev-deterministic (keyword rules; NOT an AI model)",
  interpret(input: AdapterInput): Promise<unknown> {
    const r = interpretDev(input.prompt, input.locale);
    return Promise.resolve(r.ok ? { outcome: "built", spec: r.spec } : { outcome: "unsupported", reason: r.reason });
  },
};

export class LiveAdapterBlockedError extends Error {
  constructor() {
    super("live AI adapter is BLOCKED: no provider integration, no key, and no explicit authorization for paid calls");
    this.name = "LiveAdapterBlockedError";
  }
}

/** Placeholder so the live path is explicit. It never performs a network call. */
export const blockedLiveAdapter: EvalAdapter = {
  kind: "live-ai",
  label: "live-ai (BLOCKED)",
  interpret(): Promise<unknown> { return Promise.reject(new LiveAdapterBlockedError()); },
};
