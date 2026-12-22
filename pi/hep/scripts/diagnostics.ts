import { execFile, type ExecFileException } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { doctor, readReport, type Report, type Result, type Scope } from "./report.ts";

const run = promisify(execFile);

// Only ENOENT permits a second attempt. A workspace switch may have succeeded
// even if the caller saw a timeout, an interruption or an incomplete response.
export async function runHep(args: string[], cwd: string, signal: AbortSignal, timeout: number): Promise<Result> {
  // Aborting returns at once and sends SIGTERM, never SIGKILL: hep may still be storing
  // a sign-in Accounts already rotated, and losing it ends the hepos session.
  const stop = AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
  const options = { cwd, signal: stop, maxBuffer: 512 * 1024, encoding: "utf8" } as const;
  let file = "hep";
  while (!signal.aborted) {
    try {
      const result = run(file, args, options);
      result.child.stdin?.end();
      const { stdout } = await result;
      if (!signal.aborted) return { code: 0, stdout };
    } catch (error) {
      if (signal.aborted) break;
      const code = (error as ExecFileException).code;
      if (code === "ENOENT" && file === "hep") {
        file = join(homedir(), ".local", "bin", "hep");
        continue;
      }
      return { code: typeof code === "number" ? code : code === "ENOENT" ? -1 : -2, stdout: "" };
    }
  }
  return { code: 130, stdout: "" };
}

export async function diagnose(scope: Scope, cwd: string, signal: AbortSignal, probe = false): Promise<Report> {
  const { harness, environment } = scope;
  if (signal.aborted) return { status: "cancelled", checks: new Map() };
  if ((harness !== "omp" && harness !== "pi") || (environment !== "prod" && environment !== "qa")) {
    return { status: "failed", checks: new Map() };
  }
  let profile = scope.profile;
  if (harness === "omp") {
    profile = (profile ?? process.env.OMP_PROFILE ?? process.env.PI_PROFILE)?.trim() || "default";
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(profile) || profile.endsWith(".") || profile === "all" ||
        /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/.test(profile)) return { status: "failed", checks: new Map() };
  } else if (profile !== undefined) return { status: "failed", checks: new Map() };
  const target = { harness, environment, profile };
  const { args, timeout } = doctor(target, probe);
  const started = Date.now();
  const result = await runHep(args, cwd, signal, timeout);
  return readReport(signal.aborted ? { code: 130, stdout: "" } : result, target, probe, started);
}
