/* Eval 001 CLI. Usage: pnpm --filter @jericho/builder eval -- --adapter dev
 * Exit codes: 0 completed (criteria failures are findings, not process errors), 2 usage error, 3 BLOCKED. */
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { fileURLToPath } from "node:url";
import { devDeterministicAdapter } from "./adapters.ts";
import { parseArgs } from "./cli-args.ts";
import { createSandboxDriver } from "./driver.ts";
import { buildReport, toMarkdown, type EvalMeta } from "./report.ts";
import { runEval } from "./runner.ts";

const args = parseArgs(process.argv.slice(2));
if (args.kind === "usage") { console.error(args.message); process.exit(2); }
if (args.kind === "blocked") { console.error(args.message); process.exit(3); }

const git = (a: string[]): string | null => {
  try { return execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return null; }
};
const head = git(["rev-parse", "HEAD"]);
const porcelain = git(["status", "--porcelain"]);
const adapter = devDeterministicAdapter;
const startedAt = new Date().toISOString();
const results = await runEval({ adapter, driver: createSandboxDriver(), previewReps: args.previewReps, caseTimeoutMs: args.caseTimeoutMs, driverTimeoutMs: args.driverTimeoutMs });
const meta: EvalMeta = {
  adapterKind: adapter.kind, adapterLabel: adapter.label, startedAt, finishedAt: new Date().toISOString(),
  node: process.version, platform: `${process.platform}-${process.arch}`, cpu: `${cpus()[0]?.model ?? "unknown"} x${cpus().length}`,
  git: { head, dirty: porcelain === null ? null : porcelain.length > 0 },
  params: { previewReps: args.previewReps, caseTimeoutMs: args.caseTimeoutMs, driverTimeoutMs: args.driverTimeoutMs, sandbox: "LocalProcessSandbox (DEV ONLY, not isolated)" },
  provenance: { datasetCommitOriginal: "4f4dc16", datasetPatchId: "6d579b598f65", rebasedOnto: "a1f644b" },
};
const report = buildReport(meta, results);
const dir = args.outDir ?? fileURLToPath(new URL("../../../../AI_WORKSPACE/eval-001/", import.meta.url));
await mkdir(dir, { recursive: true });
await writeFile(`${dir}/results.${adapter.kind}.json`, `${JSON.stringify(report, null, 2)}\n`, "utf8");
await writeFile(`${dir}/results.${adapter.kind}.md`, toMarkdown(report), "utf8");
console.log(toMarkdown(report));
