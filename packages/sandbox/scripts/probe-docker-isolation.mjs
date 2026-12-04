// Trusted fixture ONLY. Does not load, write, or execute model-generated code.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const image = process.env.JERICHO_DOCKER_PROBE_IMAGE ?? "";
if (!/^sha256:[a-f0-9]{64}$/.test(image)) throw new Error("An explicitly selected, already present image ID is required");
const name = "jericho-isolation-probe-" + randomUUID();
function docker(args, timeout = 15_000) {
  const r = spawnSync("docker", args, { encoding: "utf8", timeout, maxBuffer: 128 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  if (r.error || r.status !== 0) throw new Error("Docker probe command failed: " + args[0]);
  return r.stdout.trim();
}
const sentinelDir = mkdtempSync(join(tmpdir(), "jericho-host-probe-"));
const sentinel = join(sentinelDir, "host-only.txt");
const fixture = [
  'const assert = require("node:assert/strict");',
  'const fs = require("node:fs");',
  'const os = require("node:os");',
  'assert.equal(process.getuid(), 65532);',
  'assert.equal(process.getgid(), 65532);',
  'const status = fs.readFileSync("/proc/self/status", "utf8");',
  'assert.match(status, /^CapEff:\\s+0+$/m);',
  'assert.match(status, /^NoNewPrivs:\\s+1$/m);',
  'assert.ok(!fs.existsSync("/var/run/docker.sock"));',
  'assert.ok(!fs.existsSync("/run/docker.sock"));',
  'assert.match(status, /^Seccomp:\\s+2$/m);',
  'assert.ok(!fs.existsSync(' + JSON.stringify(sentinel) + '));',
  'assert.equal(process.env.JERICHO_HOST_PROBE_SECRET, undefined);',
  'assert.deepEqual(Object.keys(os.networkInterfaces()).sort(), ["lo"]);',
  'assert.throws(() => fs.writeFileSync("/root-probe", "x"), e => e.code === "EROFS" || e.code === "EACCES");',
  'fs.writeFileSync("/tmp/probe", "ok"); assert.equal(fs.readFileSync("/tmp/probe", "utf8"), "ok");',
  'assert.equal(fs.readFileSync("/sys/fs/cgroup/memory.max", "utf8").trim(), "134217728");',
  'assert.equal(fs.readFileSync("/sys/fs/cgroup/memory.swap.max", "utf8").trim(), "0");',
  'assert.equal(fs.readFileSync("/sys/fs/cgroup/pids.max", "utf8").trim(), "64");',
  'const [quota,period] = fs.readFileSync("/sys/fs/cgroup/cpu.max","utf8").trim().split(/\\s+/).map(Number); assert.equal(quota/period,0.5);',
  'const net = require("node:net");',
  // Reserved documentation address; an unexpected connection or timeout fails the fixture.
  'const conn = net.connect({host:"192.0.2.1",port:80});',
  'conn.setTimeout(2000);',
  'conn.once("connect",()=>{conn.destroy();throw new Error("Unexpected network access");});',
  'conn.once("timeout",()=>{conn.destroy();throw new Error("Network denial not proven");});',
  'conn.once("error",e=>{assert.ok(["ENETUNREACH","EHOSTUNREACH"].includes(e.code));console.log("TRUSTED_FIXTURE_PASS");});',
].join("\n");

let created = false;
try {
  writeFileSync(sentinel, "host-only fixture", { mode: 0o600 });
  docker(["image", "inspect", image]);
  docker(["create", "--pull=never", "--name", name, "--label", "jericho.probe=" + name,
    "--network", "none", "--read-only",
    "--user", "65532:65532", "--cap-drop", "ALL", "--security-opt", "no-new-privileges=true",
    "--memory", "128m", "--memory-swap", "128m", "--cpus", "0.5", "--pids-limit", "64",
    "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=16m", "--log-driver", "none",
    "--entrypoint", "node", image, "-e", fixture]);
  created = true;
  const cfg = JSON.parse(docker(["inspect", name]))[0];
  const h = cfg.HostConfig;
  assert.equal(cfg.Image, image);
  assert.equal(cfg.Config.User, "65532:65532");
  assert.equal(h.Privileged, false);
  assert.equal(h.ReadonlyRootfs, true);
  assert.equal(h.NetworkMode, "none");
  assert.equal(h.Memory, 128 * 1024 * 1024);
  assert.equal(h.MemorySwap, h.Memory);
  assert.equal(h.NanoCpus, 500_000_000);
  assert.equal(h.PidsLimit, 64);
  assert.deepEqual(h.CapDrop, ["ALL"]);
  assert.ok(!h.CapAdd?.length);
  assert.ok(h.SecurityOpt?.includes("no-new-privileges=true"));
  assert.ok(!h.Binds?.length);
  assert.ok(!h.PortBindings || Object.keys(h.PortBindings).length === 0);
  assert.notEqual(h.PidMode, "host");
  assert.ok(!h.SecurityOpt?.some(v => /unconfined/.test(v)));
  assert.notEqual(h.IpcMode, "host");
  assert.ok(!h.Devices?.length);
  assert.ok(!h.DeviceRequests?.length);
  assert.ok(Object.keys(h.Tmpfs ?? {}).length === 1 && h.Tmpfs["/tmp"]?.includes("noexec"));
  assert.ok(cfg.Mounts.every(m => m.Type === "tmpfs" && m.Destination === "/tmp"));
  // Set sentinel only in the CLI parent. Never pass the value to the container.
  const run = spawnSync("docker", ["start", "--attach", name], {
    encoding: "utf8", timeout: 20_000, maxBuffer: 128 * 1024,
    env: { ...process.env, JERICHO_HOST_PROBE_SECRET: "trusted-fixture-sentinel" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (run.error || run.status !== 0 || run.stdout.trim() !== "TRUSTED_FIXTURE_PASS") {
    throw new Error("Trusted in-container isolation assertions failed: " + (run.stderr ?? "").slice(0, 1000));
  }
  assert.equal(JSON.parse(docker(["inspect", name]))[0].State.ExitCode, 0);
  console.log("PASS: Docker inspected policy and trusted runtime fixture, image " + image);
} finally {
  // Query by our unique label even if create timed out after reaching the daemon.
  try {
    const matches = docker(["ps", "-aq", "--filter", "label=jericho.probe=" + name]).split(/\s+/).filter(Boolean);
    if (matches.length > 1) throw new Error("Unexpected probe container count");
    if (matches[0]) docker(["rm", "-f", matches[0]]);
    if (docker(["ps", "-aq", "--filter", "label=jericho.probe=" + name]) !== "") throw new Error("Probe cleanup not verified");
    if (created && matches.length !== 1) throw new Error("Created probe disappeared unexpectedly");
    console.log("PASS: probe container removed");
  } finally { rmSync(sentinelDir, { recursive: true, force: true }); }
}
