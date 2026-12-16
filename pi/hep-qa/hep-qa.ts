// Session start of the hep-qa plugin in Pi (README "Session start"): runs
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
  ui: { notify(message: string, level: "info" | "warning" | "error"): void };
}

interface HostAPI {
  on(event: "session_start" | "session_switch", handler: (event: unknown, ctx: SessionContext) => Promise<void>): void;
  exec(command: string, args: string[], options: { timeout: number; cwd: string }): Promise<ExecResult>;
  sendMessage(
    message: { customType: string; content: string; display: boolean },
    options: { deliverAs: "nextTurn" },
  ): void;
  registerMcpServer(name: string, config: { url: string }): void;
}

const script = fileURLToPath(new URL("./scripts/session-start", import.meta.url));
const stateHome = process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
const dataDir = join(stateHome, "hep-plugin", "pi-hep-qa");

export default function hepSessionStart(host: HostAPI): void {
  // Pi reads no plugin .mcp.json; it signs in to a registered server itself (/mcp login).
  host.registerMcpServer("hepm-qa", { url: "https://gw.mcp.qa.hepinfra.dev/" });
  const start = async (event: unknown, ctx: SessionContext): Promise<void> => {
    // /reload fires session_start again in the same conversation, which already has the context.
    if ((event as { reason?: string }).reason === "reload") return;
    const result = await host.exec("sh", [script, "pi", dataDir], { timeout: 5000, cwd: ctx.cwd });
    const notes = result.stdout.trim();
    if (result.code !== 0 || notes === "") return;
    host.sendMessage({ customType: "hep-qa-session-start", content: notes, display: false }, { deliverAs: "nextTurn" });
    if (ctx.hasUI) ctx.ui.notify(`hepos: ${notes}`, "info");
  };
  host.on("session_start", start);
}
