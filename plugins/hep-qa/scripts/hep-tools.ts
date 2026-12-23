// The hep commands a panel runs, over whatever the harness has to start a process with. No runtime import
// of its own: Claude Code loads this file into a mod, which has no Node.js.
import { directory, hepCommands, text } from "./panel-state.ts";
import { doctor, readReport, type Report, type Result, type Scope } from "./report.ts";

// result settles when hep answered, was canceled or took too long. exited settles only when that process is
// gone, so a caller can wait before it reads what hep wrote.
export type StartHep = (args: string[], cwd: string, signal: AbortSignal, timeout: number, input?: string,
  options?: { heard?: (stderr: string) => void; line?: boolean }) => { result: Promise<Result>; exited: Promise<void> };
// Promise.withResolvers, which Claude Code's types for mods do not have yet.
export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(settle => { resolve = settle; });
  return { promise, resolve };
}
// With hep's own last sentence on stderr, for a failure only hep can explain.
export type Said = { code: number; said: string };
// hep brain takes the workspace it must act in, and refuses any other with exit code 10. An older hep has no such flag.
export const wrongWorkspace = 10;

export type HepTools = ReturnType<typeof hepTools>;
export function hepTools(startHep: StartHep) {
  const runHep = (args: string[], cwd: string, signal: AbortSignal, timeout: number, input?: string): Promise<Result> =>
    startHep(args, cwd, signal, timeout, input).result;

  async function askHep(args: string[], cwd: string, signal: AbortSignal, timeout: number): Promise<Said> {
    let heard = "";
    const { code } = await startHep(args, cwd, signal, timeout, undefined, { heard: chunk => { heard = (heard + chunk).slice(-4096); } }).result;
    const last = heard.split("\n").map(line => text(line)).filter(line => line && !line.startsWith("hep: warning:")).at(-1) ?? "";
    return { code, said: last.replace(/^hep: (?:error: )?/, "").slice(0, 300) };
  }

  // The workspace hep's Brain commands act in. HEP_BRAIN_API_KEY or a stored key comes before hep's
  // sign-in there, so the workspace of the sign-in can be another one.
  async function brainWorkspaceId(env: "prod" | "qa", cwd: string, signal: AbortSignal): Promise<string | undefined> {
    const { code, stdout } = await runHep(["brain", "api", "GET", "/v1/workspace", "--json", "--env", env], cwd, signal, 10_000);
    if (code !== 0) return;
    try {
      const id = JSON.parse(stdout)?.id;
      return typeof id === "string" && id ? id : undefined;
    } catch {}
  }
  async function guardsWorkspace(cwd: string, signal: AbortSignal): Promise<boolean> {
    return (await runHep(["brain", "sync", "--help"], cwd, signal, 5000)).stdout.includes("--workspace");
  }
  async function brainWorkspace(env: "prod" | "qa", cwd: string, signal: AbortSignal): Promise<{ id: string; name: string } | undefined> {
    const id = await brainWorkspaceId(env, cwd, signal);
    if (!id) return;
    const { args, timeout } = hepCommands.list(env);
    const { code, stdout } = await runHep(args, cwd, signal, timeout);
    const entry = code === 0 ? directory(stdout, env)?.find(w => w.id === id) : undefined;
    return { id, name: entry?.name ?? text(id) };
  }
  async function diagnose(target: Scope, cwd: string, signal: AbortSignal, probe = false): Promise<Report> {
    const { args, timeout } = doctor(target, probe);
    const started = Date.now();
    const result = await runHep(args, cwd, signal, timeout);
    return readReport(signal.aborted ? { code: 130, stdout: "" } : result, target, probe, started);
  }
  return { startHep, runHep, askHep, brainWorkspaceId, guardsWorkspace, brainWorkspace, diagnose };
}
