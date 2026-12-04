export type ParsedArgs =
  | { readonly kind: "run"; readonly previewReps: number; readonly caseTimeoutMs: number; readonly driverTimeoutMs: number; readonly outDir: string | null }
  | { readonly kind: "blocked"; readonly message: string }
  | { readonly kind: "usage"; readonly message: string };

const USAGE = "usage: eval --adapter dev [--reps N] [--case-timeout-ms N] [--driver-timeout-ms N] [--out-dir PATH]";

const posInt = (v: string | undefined, name: string, min: number, max: number): number | string => {
  if (v === undefined || !/^[0-9]+$/.test(v)) return `${name} requires an integer`;
  const n = Number(v);
  return n < min || n > max ? `${name} must be between ${min} and ${max}` : n;
};

/** Pure argument parsing. `--adapter live` is BLOCKED: no provider integration or paid-call authorization exists. */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  let adapter: string | undefined;
  let previewReps = 3, caseTimeoutMs = 10_000, driverTimeoutMs = 30_000;
  let outDir: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    if (a === "--adapter") { adapter = v; i++; }
    else if (a === "--out-dir") { if (!v) return { kind: "usage", message: `--out-dir requires a path. ${USAGE}` }; outDir = v; i++; }
    else if (a === "--reps" || a === "--case-timeout-ms" || a === "--driver-timeout-ms") {
      const r = a === "--reps" ? posInt(v, a, 1, 10) : posInt(v, a, 1, 600_000);
      if (typeof r === "string") return { kind: "usage", message: `${r}. ${USAGE}` };
      if (a === "--reps") previewReps = r; else if (a === "--case-timeout-ms") caseTimeoutMs = r; else driverTimeoutMs = r;
      i++;
    } else return { kind: "usage", message: `unknown argument: ${a ?? ""}. ${USAGE}` };
  }
  if (adapter === "live") {
    return { kind: "blocked", message: "BLOCKED: live AI adapter requires a provider integration, a provider key, and explicit owner authorization for paid calls. None exist; no call was made." };
  }
  if (adapter !== "dev") return { kind: "usage", message: `--adapter must be "dev". ${USAGE}` };
  return { kind: "run", previewReps, caseTimeoutMs, driverTimeoutMs, outDir };
}
