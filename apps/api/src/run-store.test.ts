import { describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { once } from "node:events";
import { RunStore, RunStoreError, type Principal } from "./run-store";

const alice: Principal = { userId: "alice" };
const bob: Principal = { userId: "bob" };

describe("RunStore", () => {
  it("creates a run and a created event in one commit", async () => {
    const store = await RunStore.open();
    const run = store.create({ principal: alice, prompt: "booking app", locale: "en" });
    expect(run.state).toBe("created");
    expect(run.version).toBe(1);
    const events = store.eventsAfter(alice, run.id, null);
    expect(events).not.toBe("gap");
    if (events !== "gap") expect(events.map((e) => e.state)).toEqual(["created"]);
  });

  it("idempotent create returns the same run", async () => {
    const store = await RunStore.open();
    const a = store.create({ principal: alice, prompt: "a", locale: "en", idempotencyKey: "k1" });
    const b = store.create({ principal: alice, prompt: "a", locale: "en", idempotencyKey: "k1" });
    expect(b.id).toBe(a.id);
    const events = store.eventsAfter(alice, a.id, null);
    if (events !== "gap") expect(events).toHaveLength(1);
  });

  it("same idempotency key for another user does not collide", async () => {
    const store = await RunStore.open();
    const a = store.create({ principal: alice, prompt: "a", locale: "en", idempotencyKey: "k1" });
    const b = store.create({ principal: bob, prompt: "a", locale: "en", idempotencyKey: "k1" });
    expect(b.id).not.toBe(a.id);
  });

  it("rejects cross-user read", async () => {
    const store = await RunStore.open();
    const run = store.create({ principal: alice, prompt: "a", locale: "en" });
    expect(() => store.get(bob, run.id)).toThrow(RunStoreError);
  });

  it("CAS commits one advance and conflicts the second", async () => {
    const store = await RunStore.open();
    const run = store.create({ principal: alice, prompt: "a", locale: "en" });
    const first = store.append(alice, run.id, "understanding", run.version);
    expect(first.seq).toBe(2);
    expect(() => store.append(alice, run.id, "planning", run.version)).toThrow(RunStoreError);
    expect(store.get(alice, run.id).state).toBe("understanding");
  });

  it("survives a killed writer process after persist", async () => {
    const path = `/tmp/jericho-run-${crypto.randomUUID()}.sqlite`;
    const child = spawn(process.execPath, ["scripts/write-run.mjs", path, "--hold"], {
      cwd: new URL("..", import.meta.url).pathname,
    });
    let out = "";
    child.stdout.on("data", (b) => { out += String(b); });
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`writer did not persist: ${out}`)), 8_000);
      child.stdout.on("data", () => {
        if (out.includes("persisted")) {
          clearTimeout(t);
          resolve();
        }
      });
    });
    child.kill("SIGKILL");
    await once(child, "exit");
    const restored = await RunStore.openFile(path);
    const rows = restored;
    expect(rows).toBeTruthy();
    const probe = spawn(process.execPath, ["scripts/read-run.mjs", path], {
      cwd: new URL("..", import.meta.url).pathname,
    });
    let body = "";
    probe.stdout.on("data", (b) => { body += String(b); });
    await once(probe, "exit");
    expect(body).toContain("understanding");
  });

  it("rejects a second writer while the lock is held", async () => {
    const path = `/tmp/jericho-run-${crypto.randomUUID()}.sqlite`;
    const first = await RunStore.openFile(path);
    await expect(RunStore.openFile(path)).rejects.toThrow(RunStoreError);
    first.close();
    const second = await RunStore.openFile(path);
    expect(second).toBeTruthy();
    second.close();
  });

  it("ignores a leftover tmp file and keeps the last renamed database", async () => {
    const path = `/tmp/jericho-run-${crypto.randomUUID()}.sqlite`;
    const store = await RunStore.openFile(path);
    const run = store.create({ principal: alice, prompt: "a", locale: "en" });
    store.close();
    writeFileSync(`${path}.tmp`, Buffer.from("partial"));
    const restored = await RunStore.openFile(path);
    expect(restored.get(alice, run.id).state).toBe("created");
    restored.close();
  });

  it("survives discard and reopen from the file", async () => {
    const path = `/tmp/jericho-run-${crypto.randomUUID()}.sqlite`;
    const store = await RunStore.openFile(path);
    const run = store.create({ principal: alice, prompt: "a", locale: "en" });
    store.append(alice, run.id, "understanding", 1);
    store.close();
    const restored = await RunStore.openFile(path);
    expect(restored.get(alice, run.id).state).toBe("understanding");
    const events = restored.eventsAfter(alice, run.id, 1);
    if (events === "gap") throw new Error("unexpected gap");
    expect(events.map((e) => e.state)).toEqual(["understanding"]);
    restored.close();
  });

  it("unknown last seq is a gap", async () => {
    const store = await RunStore.open();
    const run = store.create({ principal: alice, prompt: "a", locale: "en" });
    expect(store.eventsAfter(alice, run.id, 99)).toBe("gap");
  });

  it("claim is exclusive until expiry, then steal advances the fence", async () => {
    const store = await RunStore.open();
    const run = store.create({ principal: alice, prompt: "a", locale: "en" });
    const a = store.claim(run.id, "w1", 60_000, 1_000);
    expect(a?.token).toBe(1);
    expect(store.claim(run.id, "w2", 60_000, 1_000)).toBeNull();
    const stolen = store.claim(run.id, "w2", 60_000, 1_000 + 60_001);
    expect(stolen?.token).toBe(2);
    expect(() => store.appendOwned(alice, run.id, "understanding", 1, "w1", 1, 1_000 + 60_001)).toThrow(RunStoreError);
    const ev = store.appendOwned(alice, run.id, "understanding", 1, "w2", 2, 1_000 + 60_001);
    expect(ev.state).toBe("understanding");
  });

  it("renew fails after the lease was stolen", async () => {
    const store = await RunStore.open();
    const run = store.create({ principal: alice, prompt: "a", locale: "en" });
    const a = store.claim(run.id, "w1", 1_000, 0);
    expect(a).not.toBeNull();
    store.claim(run.id, "w2", 1_000, 2_000);
    expect(store.renew(run.id, "w1", a!.token, 1_000, 2_000)).toBe(false);
  });

  it("replay then catch-up does not drop an event written in the gap", async () => {
    const store = await RunStore.open();
    const run = store.create({ principal: alice, prompt: "a", locale: "en" });
    const first = store.eventsAfter(alice, run.id, null);
    if (first === "gap") throw new Error("gap");
    const cursor = first[first.length - 1]?.seq ?? 0;
    store.append(alice, run.id, "understanding", 1);
    const catchUp = store.eventsAfter(alice, run.id, cursor);
    if (catchUp === "gap") throw new Error("gap");
    expect(catchUp.map((e) => e.state)).toEqual(["understanding"]);
  });
});

describe("owned project persistence", () => {
  it("creates and reopens a project with ordered prompts and rejects foreign access", async () => {
    const path = `/tmp/jericho-project-${crypto.randomUUID()}.sqlite`;
    const first = await RunStore.openFile(path);
    const run = first.create({ principal: alice, prompt: "booking", locale: "en", idempotencyKey: "first" });
    const next = first.create({ principal: alice, projectId: run.projectId, prompt: "change theme", locale: "en" });
    expect(first.create({ principal: alice, prompt: "booking", locale: "en", idempotencyKey: "first" }).id).toBe(run.id);
    expect(() => first.create({ principal: alice, prompt: "different", locale: "en", idempotencyKey: "first" })).toThrow(RunStoreError);
    expect(first.listProjects(bob)).toEqual([]);
    expect(() => first.create({ principal: bob, projectId: run.projectId, prompt: "foreign", locale: "en" })).toThrow(RunStoreError);
    first.close();
    const reopened = await RunStore.openFile(path);
    try {
      expect(reopened.listProjects(alice).map(p => [p.id, p.title])).toEqual([[run.projectId, "booking"]]);
      expect(reopened.listProjectRuns(alice, run.projectId).map(r => [r.id, r.prompt])).toEqual([[run.id, "booking"], [next.id, "change theme"]]);
      expect(() => reopened.getProject(bob, run.projectId)).toThrow(RunStoreError);
      expect(() => reopened.listProjectRuns(bob, run.projectId)).toThrow(RunStoreError);
    } finally { reopened.close(); }
  });
});
