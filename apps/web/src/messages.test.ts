import { describe, expect, it } from "vitest";
import { messageText, type ChatMessage } from "./messages";

const tr = (k: string) => (k === "demo.banner" ? "DEMO_EN" : k === "build.progress.demo" ? "PROGRESS_EN" : k);

describe("messageText", () => {
  it("returns user text unchanged", () => {
    const m: ChatMessage = { role: "user", text: "Build a store" };
    expect(messageText(m, tr)).toBe("Build a store");
  });

  it("resolves assistant key through the active translator", () => {
    const m: ChatMessage = { role: "assistant", key: "demo.banner" };
    expect(messageText(m, tr)).toBe("DEMO_EN");
    expect(messageText(m, (k) => (k === "demo.banner" ? "عرض" : k))).toBe("عرض");
  });

  it("does not freeze a previously translated string", () => {
    const m: ChatMessage = { role: "assistant", key: "build.progress.demo" };
    const first = messageText(m, () => "old");
    const second = messageText(m, () => "new");
    expect(first).toBe("old");
    expect(second).toBe("new");
  });
});
