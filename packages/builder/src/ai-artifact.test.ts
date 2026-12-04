import { describe, expect, it, vi } from "vitest";
import { GenerationService, validateArtifact, type AiProvider } from "./ai-artifact.ts";
import { OllamaProvider, createLocalGeneration } from "./ollama-provider.ts";
const model = "qwen-test:local";
const digest = "a".repeat(64);
const prompt = { locale: "ar" as const, prompt: "اصنع تطبيق قائمة مهام" };
const output = { outcome: "generated", title: "قائمة", locale: "ar", files: { "index.html": "<html lang='ar' dir='rtl'><body>Tasks</body></html>", "styles.css": "body{color:black}", "app.js": "document.body.dataset.ready='1'" } };
const tags = () => Response.json({ models: [{ name: model, digest }] });
const response = (value: unknown = output, extra: Record<string, unknown> = {}) => Response.json({ model, done: true, done_reason: "stop", response: JSON.stringify(value), prompt_eval_count: 12, eval_count: 20, ...extra });

describe("untrusted artifact contract", () => {
  it("accepts arbitrary static source as data, explicitly not executed", async () => {
    const provider: AiProvider = { kind: "fixture", model, generate: async () => ({ output, usage: null }) };
    expect(await new GenerationService(provider).generate(prompt)).toEqual({ provider: "fixture", model, artifact: output, usage: null, execution: "not_executed" });
  });
  it.each([
    { ...output, files: { ...output.files, "../server.js": "bad" } },
    { ...output, files: { ...output.files, "package.json": "{}" } },
    { ...output, locale: "en" },
    { ...output, title: "a\0b" },
    { ...output, files: { ...output.files, "app.js": " " } },
    { ...output, files: { ...output.files, "app.js": "x".repeat(32001) } },
    { ...output, files: { "index.html": "ع".repeat(24000), "styles.css": "ع".repeat(24000), "app.js": "x" } },
  ])("rejects invalid artifacts", value => expect(() => validateArtifact(value, "ar")).toThrow());
  it("enforces a global cooldown after an attempted generation without blocking invalid input validation", async () => {
    let now = 100;
    const generate = vi.fn(async () => ({ output, usage: null }));
    const svc = new GenerationService({ kind: "fixture", model, generate }, () => now);
    await svc.generate(prompt);
    await expect(svc.generate(prompt)).rejects.toMatchObject({ code: "rate_limited" });
    expect(generate).toHaveBeenCalledTimes(1);
    now += 10_000;
    await svc.generate(prompt);
    expect(generate).toHaveBeenCalledTimes(2);
  });
  it("rejects impossible provider-neutral usage", async () => {
    const svc = new GenerationService({ kind: "fixture", model, generate: async () => ({ output, usage: { inputTokens: 1, outputTokens: 1, cachedInputTokens: 2 } }) });
    await expect(svc.generate(prompt)).rejects.toMatchObject({ code: "invalid_response" });
  });
  it("preserves an honest unsupported outcome", () => expect(validateArtifact({ outcome: "unsupported", reason: "out_of_scope" }, "ar")).toEqual({ outcome: "unsupported", reason: "out_of_scope" }));
  it("validates prompts before calling the adapter and bounds concurrency", async () => {
    let finish!: (v: { output: unknown; usage: null }) => void;
    const generate = vi.fn(() => new Promise<{ output: unknown; usage: null }>(r => { finish = r; }));
    const svc = new GenerationService({ kind: "fixture", model, generate });
    await expect(svc.generate({ prompt: "a", locale: "ar" })).rejects.toMatchObject({ code: "invalid_input" });
    expect(generate).not.toHaveBeenCalled();
    const active = svc.generate(prompt);
    await expect(svc.generate(prompt)).rejects.toMatchObject({ code: "busy" });
    finish({ output, usage: null });
    await expect(active).resolves.toMatchObject({ execution: "not_executed" });
  });
});
describe("Ollama adapter (injected HTTP, no live model)", () => {
  it("uses fixed loopback, exact installed tag, bounded structured request, no credentials", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(tags()).mockResolvedValueOnce(response());
    const svc = new GenerationService(new OllamaProvider({ model, digest, offlineConfirmed: true }, fetcher));
    expect(await svc.generate(prompt)).toMatchObject({ provider: "ollama-local", model, artifact: output, usage: { inputTokens: 12, outputTokens: 20 } });
    expect(fetcher.mock.calls.map(c => c[0])).toEqual(["http://127.0.0.1:11434/api/tags", "http://127.0.0.1:11434/api/generate"]);
    const init = fetcher.mock.calls[1]?.[1];
    expect(init).toMatchObject({ redirect: "error", credentials: "omit", method: "POST" });
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ model, stream: false, options: { num_predict: 4096, num_ctx: 8192 }, format: expect.any(Object) });
    expect(JSON.parse(body.prompt)).toEqual({ locale: "ar", requirements: prompt.prompt });
    expect(body).not.toHaveProperty("tools");
  });
  it.each(["qwen:cloud", "qwen-cloud:latest", "http://example.com", "no-tag", ""])("rejects invalid/cloud model %s", name => expect(() => new OllamaProvider({ model: name, digest, offlineConfirmed: true })).toThrow());
  it("fails closed before transmitting prompt when the pinned installed digest changed", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ models: [{ name: model, digest: "b".repeat(64) }] }));
    await expect(new GenerationService(new OllamaProvider({ model, digest, offlineConfirmed: true }, fetcher)).generate(prompt)).rejects.toMatchObject({ code: "unavailable" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(() => new OllamaProvider({ model, digest: "", offlineConfirmed: true })).toThrow();
  });
  it("does not send the prompt for an absent or explicitly remote model", async () => {
    for (const models of [[], [{ name: model, digest, remote_host: "https://example.test" }]]) {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ models }));
      const svc = new GenerationService(new OllamaProvider({ model, digest, offlineConfirmed: true }, fetcher));
      await expect(svc.generate(prompt)).rejects.toMatchObject({ code: "unavailable" });
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
  });
  it.each([{ done: false }, { done_reason: "length" }, { model: "unexpected:tag" }, { response: "not-json" }])("rejects incomplete or invalid output", async extra => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(tags()).mockResolvedValueOnce(response(output, extra));
    await expect(new GenerationService(new OllamaProvider({ model, digest, offlineConfirmed: true }, fetcher)).generate(prompt)).rejects.toMatchObject({ code: "invalid_response" });
  });
  it("caps response bytes even without a content-length header", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(tags()).mockResolvedValueOnce(new Response("x".repeat(1024 * 1024 + 1)));
    await expect(new GenerationService(new OllamaProvider({ model, digest, offlineConfirmed: true }, fetcher)).generate(prompt)).rejects.toMatchObject({ code: "limit" });
  });
  it("rejects cancellation before contacting the daemon", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const ac = new AbortController(); ac.abort();
    await expect(new GenerationService(new OllamaProvider({ model, digest, offlineConfirmed: true }, fetcher)).generate(prompt, ac.signal)).rejects.toMatchObject({ code: "cancelled" });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("fails closed by default and requires explicit development/offline/model configuration", () => {
    expect(createLocalGeneration({})).toBeUndefined();
    expect(() => createLocalGeneration({ NODE_ENV: "test", JERICHO_AI_PROVIDER: "ollama" })).toThrow();
    expect(() => createLocalGeneration({ NODE_ENV: "development", JERICHO_AI_PROVIDER: "ollama", JERICHO_OLLAMA_MODEL: model })).toThrow();
    expect(createLocalGeneration({ NODE_ENV: "development", JERICHO_AI_PROVIDER: "ollama", JERICHO_OLLAMA_OFFLINE_CONFIRMED: "1", JERICHO_OLLAMA_MODEL: model, JERICHO_OLLAMA_MODEL_DIGEST: digest })?.model).toBe(model);
  });
});
