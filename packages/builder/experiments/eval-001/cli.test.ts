import { describe, expect, it } from "vitest";
import { blockedLiveAdapter, devDeterministicAdapter, AdapterResponseSchema, LiveAdapterBlockedError } from "./adapters.ts";
import { parseArgs } from "./cli-args.ts";

const sig = new AbortController().signal;
describe("cli args", () => {
  it("defaults", () => { expect(parseArgs(["--adapter", "dev"])).toMatchObject({ kind: "run", previewReps: 3, caseTimeoutMs: 10_000 }); });
  it("live is BLOCKED and makes no call", () => { expect(parseArgs(["--adapter", "live"])).toMatchObject({ kind: "blocked" }); });
  it.each([[[]], [["--adapter", "x"]], [["--adapter", "dev", "--reps", "0"]], [["--adapter", "dev", "--reps", "abc"]], [["--adapter", "dev", "--bogus"]], [["--adapter", "dev", "--case-timeout-ms"]]])("usage error for %j", (argv) => {
    expect(parseArgs(argv as string[]).kind).toBe("usage");
  });
});

describe("adapters", () => {
  it("dev adapter output always satisfies the response schema (AR and EN)", async () => {
    for (const [prompt, locale] of [["أنشئ تطبيق حجوزات فاخر", "ar"], ["booking app", "en"], ["build a store", "en"]] as const) {
      expect(AdapterResponseSchema.safeParse(await devDeterministicAdapter.interpret({ prompt, locale }, sig)).success).toBe(true);
    }
  });
  it("dev adapter is labelled as not AI and reports no usage", async () => {
    expect(devDeterministicAdapter.label).toContain("NOT an AI model");
    expect(await devDeterministicAdapter.interpret({ prompt: "booking", locale: "en" }, sig)).not.toHaveProperty("usage");
  });
  it("live adapter placeholder rejects without any network call", async () => {
    await expect(blockedLiveAdapter.interpret({ prompt: "x", locale: "en" }, sig)).rejects.toBeInstanceOf(LiveAdapterBlockedError);
  });
});
