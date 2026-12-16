// Session start of the hep-qa plugin in omp (README "Session start"): runs
// scripts/session-start, as Claude Code's SessionStart hook does, and hands its lines to the agent
// as context and to the user as a notice. Only the host API it calls is typed here, so the plugin
// needs no host package.
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

interface ExecResult {
  stdout: string;
  code: number;
}

interface SessionContext {
  hasUI: boolean;
  cwd: string;
  agent?: { kind: string };
  ui: { notify(message: string, level: "info" | "warning" | "error"): void };
}

interface HostAPI {
  on(event: "session_start" | "session_switch", handler: (event: unknown, ctx: SessionContext) => Promise<void>): void;
  exec(command: string, args: string[], options: { timeout: number; cwd: string }): Promise<ExecResult>;
  sendMessage(
    message: { customType: string; content: string; display: boolean },
    options: { deliverAs: "nextTurn" },
  ): void;
}

const script = fileURLToPath(new URL("./scripts/session-start", import.meta.url));
const stateHome = process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
const dataDir = join(stateHome, "hep-plugin", "omp-hep-qa");

export default function hepSessionStart(host: HostAPI): void {
  const start = async (_event: unknown, ctx: SessionContext): Promise<void> => {
    if (ctx.agent?.kind === "sub") return;
    const result = await host.exec("sh", [script, "omp", dataDir], { timeout: 5000, cwd: ctx.cwd });
    const notes = result.stdout.trim();
    if (result.code !== 0 || notes === "") return;
    host.sendMessage({ customType: "hep-qa-session-start", content: notes, display: false }, { deliverAs: "nextTurn" });
    if (ctx.hasUI) ctx.ui.notify(`hepos: ${notes}`, "info");
  };
  host.on("session_start", start);
  // omp fires session_start once per process; /new and /resume fire session_switch, where Claude
  // Code would run its SessionStart hook again.
  host.on("session_switch", start);
}
