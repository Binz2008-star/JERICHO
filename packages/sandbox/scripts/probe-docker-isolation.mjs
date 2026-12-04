// Trusted fixture ONLY. Does not load, write, or execute model-generated code.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";

const image = process.env.JERICHO_DOCKER_PROBE_IMAGE ?? "";
if (!/^sha256:[a-f0-9]{64}$/.test(image)) throw new Error("An explicitly selected, already present image ID is required");
const name = "jericho-isolation-probe-" + randomUUID();
function docker(args, timeout = 15_000) {
  const r = spawnSync("docker", args, { encoding: "utf8", timeout, maxBuffer: 128 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  if (r.error || r.status !== 0) throw new Error("Docker probe command failed: " + args[0]);
  return r.stdout.trim();
}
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
  'assert.ok(!fs.existsSync("/jericho-host-sentinel"));',
  'assert.equal(process.env.JERICHO_HOST_PROBE_SECRET, undefined);',
  'assert.deepEqual(Object.keys(os.networkInterfaces()).sort(), ["lo"]);',
  'assert.throws(() => fs.writeFileSync("/root-probe", "x"), e => e.code === "EROFS" || e.code === "EACCES");',
  'fs.writeFileSync("/tmp/probe", "ok"); assert.equal(fs.readFileSync("/tmp/probe", "utf8"), "ok");',
  'console.log("TRUSTED_FIXTURE_PASS");',
].join("\n");

let created = false;
try {
  docker(["image", "inspect", image]);
  docker(["create", "--pull=never", "--name", name,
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
  // Clean up even when the CLI times out; never delete unrelated containers.
  if (created) {
    docker(["rm", "-f", name]);
    const check = spawnSync("docker", ["inspect", name], { encoding: "utf8", timeout: 5000 });
    if (check.error || check.status === 0) throw new Error("Probe container cleanup not verified");
    console.log("PASS: probe container removed");
  }
}
