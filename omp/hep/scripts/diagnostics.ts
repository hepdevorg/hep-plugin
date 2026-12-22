import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { doctor, readReport, type Report, type Result, type Scope } from "./report.ts";

const limit = 512 * 1024;

// Aborting or running late settles the result at once and sends SIGTERM, never SIGKILL: hep may
// still be storing a sign-in Accounts already rotated, and losing it ends the hepos session.
// exited settles only when that process is gone, so a caller can wait before it reads what hep wrote.
export function startHep(args: string[], cwd: string, signal: AbortSignal, timeout: number, input?: string,
  { heard, line = false }: { heard?: (stderr: string) => void; line?: boolean } = {}): { result: Promise<Result>; exited: Promise<void> } {
  const outcome = Promise.withResolvers<Result>(), ended = Promise.withResolvers<void>();
  const settle = (code: number, stdout = "") => outcome.resolve(signal.aborted ? { code: 130, stdout: "" } : { code, stdout });
  // Only ENOENT permits a second attempt. A workspace switch may have succeeded
  // even if the caller saw a timeout, an interruption or an incomplete response.
  const attempt = (file: string, last: boolean) => {
    if (signal.aborted) { settle(130); ended.resolve(); return; }
    const child = spawn(file, args, { cwd, stdio: "pipe", windowsHide: true });
    let stdout = "", stopped = false, timer: NodeJS.Timeout | undefined;
    // Exactly one signal: a second one would cut off a sign-in hep is still storing.
    const stop = (code: number) => { settle(code); if (!stopped) child.kill("SIGTERM"); stopped = true; };
    const abort = () => stop(130);
    const finish = () => { clearTimeout(timer); signal.removeEventListener("abort", abort); };
    signal.addEventListener("abort", abort, { once: true });
    timer = setTimeout(() => stop(-2), timeout);
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
      // One line is the whole answer. hep may live on to store a renewed sign-in, and nobody waits for that.
      if (line && stdout.includes("\n")) { settle(0, stdout.slice(0, stdout.indexOf("\n"))); clearTimeout(timer); }
      else if (stdout.length > limit) stop(-2);
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => heard?.(chunk));
    // hep can exit before it reads its input.
    child.stdin.on("error", () => {}).end(input);
    child.on("error", (error: NodeJS.ErrnoException) => {
      if (child.pid !== undefined) return;
      finish();
      if (error.code === "ENOENT" && !last) return attempt(join(homedir(), ".local", "bin", "hep"), true);
      settle(error.code === "ENOENT" ? -1 : -2);
      ended.resolve();
    });
    child.on("exit", () => { if (child.pid !== undefined) ended.resolve(); });
    child.on("close", code => {
      // A command that never started has its answer above.
      if (child.pid === undefined) return;
      finish();
      if (code === 0) settle(0, stdout);
      // Only a request on stdin has an answer in a refusal: the entries still to classify.
      else settle(code ?? -2, input === undefined || code === null ? "" : stdout);
    });
  };
  attempt("hep", false);
  return { result: outcome.promise, exited: ended.promise };
}

export async function runHep(args: string[], cwd: string, signal: AbortSignal, timeout: number, input?: string): Promise<Result> {
  return startHep(args, cwd, signal, timeout, input).result;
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
