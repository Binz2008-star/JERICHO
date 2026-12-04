import { z } from "zod";
import { CreateProjectInputSchema, LocaleSchema, type CreateProjectInput, type TokenUsage } from "@jericho/shared";

/** Untrusted source files, never executable by the control plane. No model-selected paths or dependencies. */
const GeneratedSchema = z.strictObject({
  outcome: z.literal("generated"),
  title: z.string().trim().min(1).max(80),
  locale: LocaleSchema,
  files: z.strictObject({
    "index.html": z.string().min(1).max(24_000),
    "styles.css": z.string().min(1).max(24_000),
    "app.js": z.string().min(1).max(32_000),
  }),
});
const UnsupportedSchema = z.strictObject({ outcome: z.literal("unsupported"), reason: z.enum(["out_of_scope", "unsafe_request"]) });
export const ArtifactSchema = z.discriminatedUnion("outcome", [GeneratedSchema, UnsupportedSchema]);
export type Artifact = z.infer<typeof ArtifactSchema>;
export const ARTIFACT_FORMAT = z.toJSONSchema(ArtifactSchema);
export type ProviderErrorCode = "invalid_input" | "invalid_config" | "unavailable" | "invalid_response" | "limit" | "timeout" | "cancelled" | "busy" | "rate_limited";
export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  constructor(code: ProviderErrorCode) { super("Generation " + code); this.code = code; this.name = "ProviderError"; }
}
export interface AiProvider {
  readonly kind: string;
  readonly model: string;
  generate(input: CreateProjectInput, signal?: AbortSignal): Promise<{ output: unknown; usage: TokenUsage | null }>;
}
export type Generation = { provider: string; model: string; artifact: Artifact; usage: TokenUsage | null; execution: "not_executed" };
export function validateArtifact(output: unknown, locale: CreateProjectInput["locale"]): Artifact {
  const parsed = ArtifactSchema.safeParse(output);
  if (!parsed.success) throw new ProviderError("invalid_response");
  const artifact = parsed.data;
  if (artifact.outcome === "generated") {
    if (artifact.locale !== locale || /[\u0000-\u001f]/.test(artifact.title)) throw new ProviderError("invalid_response");
    let size = 0;
    for (const file of Object.values(artifact.files)) {
      if (!file.trim() || file.includes("\0")) throw new ProviderError("invalid_response");
      size += Buffer.byteLength(file, "utf8");
    }
    if (size > 64 * 1024) throw new ProviderError("limit");
  }
  return artifact;
}

/** One active generation per local service, no retry, fallback, execution, or persisted model output. */
export class GenerationService {
  private readonly provider: AiProvider;
  private busy = false;
  private nextAllowed = -Infinity;
  private readonly now: () => number;
  constructor(provider: AiProvider, now: () => number = () => performance.now()) { this.provider = provider; this.now = now; }
  async generate(input: unknown, signal?: AbortSignal): Promise<Generation> {
    const validated = CreateProjectInputSchema.safeParse(input);
    if (!validated.success) throw new ProviderError("invalid_input");
    if (signal?.aborted) throw new ProviderError("cancelled");
    if (this.busy) throw new ProviderError("busy");
    if (this.now() < this.nextAllowed) throw new ProviderError("rate_limited");
    this.busy = true;
    try {
      const result = await this.provider.generate(validated.data, signal);
      if (signal?.aborted) throw new ProviderError("cancelled");
      const artifact = validateArtifact(result.output, validated.data.locale);
      const usage = result.usage;
      if (usage !== null && (!Number.isSafeInteger(usage.inputTokens) || usage.inputTokens < 0 || !Number.isSafeInteger(usage.outputTokens) || usage.outputTokens < 0 || (usage.cachedInputTokens !== undefined && (!Number.isSafeInteger(usage.cachedInputTokens) || usage.cachedInputTokens < 0 || usage.cachedInputTokens > usage.inputTokens)))) throw new ProviderError("invalid_response");
      return { provider: this.provider.kind, model: this.provider.model, artifact, usage: result.usage, execution: "not_executed" };
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      throw new ProviderError("unavailable");
    } finally { this.nextAllowed = this.now() + 10_000; this.busy = false; }
  }
}
