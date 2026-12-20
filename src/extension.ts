// Session start and task recall for {{plugin}} in {{harness_name}}. Only the host API the
// extension calls is typed here, so the plugin needs no host package.
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { recall } from "./scripts/task-recall.mjs";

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

interface Message {
  role: string;
  timestamp: number;
  content?: string | { type: string; text?: string }[];
  customType?: string;
  display?: boolean;
{{#if omp}}
  attribution?: string;
  synthetic?: boolean;
  details?: { args?: string; prompt?: string };
{{/if}}
}

interface HostAPI {
  on(event: "session_start" | "session_switch", handler: (event: unknown, ctx: SessionContext) => Promise<void>): void;
  on(event: "before_agent_start", handler: (event: { reason?: string; messageType?: string }, ctx: SessionContext) => void): void;
  on(event: "agent_end", handler: () => void): void;
  on(event: "context", handler: (event: { messages: Message[] }, ctx: SessionContext) => Promise<{ messages: Message[] } | void>): void;
  exec(command: string, args: string[], options: { timeout: number; cwd: string }): Promise<ExecResult>;
  sendMessage(
    message: { customType: string; content: string; display: boolean },
    options: { deliverAs: "nextTurn" },
  ): void;
{{#if pi}}
  on(event: "input", handler: (event: { source: string }) => void): void;
  registerMcpServer?(name: string, config: { url: string }): void;
{{/if}}
}

const script = fileURLToPath(new URL("./scripts/session-start", import.meta.url));
const stateHome = process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
const dataDir = join(stateHome, "hep-plugin", "{{harness}}-{{plugin}}");

export default function hepSessionStart(host: HostAPI): void {
{{#if pi}}
  // Pi versions with native MCP sign in to the registered server themselves (/mcp login).
  host.registerMcpServer?.("{{hepm}}", { url: "{{hepm_url}}" });
  // Only input distinguishes Pi's sendUserMessage from a real user prompt.
  let userInput = false;
  host.on("input", ({ source }) => { userInput = source !== "extension"; });
{{/if}}

  // Wait for delivery: cancelled prompts and policy retries must not queue stale notes.
  let task: { cwd: string; timestamp?: number; prompt?: string; result?: Promise<string> } | undefined;
  const reset = () => {
    task = undefined;
{{#if pi}}
    userInput = false;
{{/if}}
  };
  host.on("agent_end", reset);
{{#if pi}}
  host.on("before_agent_start", (event, ctx) => {
    task = userInput && event.messageType !== "custom" && ctx.agent?.kind !== "sub" ? { cwd: ctx.cwd } : undefined;
    userInput = false;
{{else}}
  host.on("before_agent_start", (event, ctx) => {
    task = event.reason !== "revive" && ctx.agent?.kind !== "sub" ? { cwd: ctx.cwd } : undefined;
{{/if}}
  });

  host.on("context", async ({ messages }, ctx) => {
    const current = task;
    if (!current || current.cwd !== ctx.cwd || ctx.agent?.kind === "sub") return;
    // Start only from a new user message, never a continuation of old history.
    let index = messages.length - 1;
    for (; index >= 0; index--) {
      const m = messages[index];
      if (m.role === "user") break;
{{#if omp}}
      if (m.role === "custom" && m.customType === "skill-prompt" && m.attribution === "user") break;
{{/if}}
      if (!current.result && (m.role === "assistant" || m.role === "toolResult")) return;
    }
    const user = messages[index];
    if (!user || (current.result && current.timestamp !== user.timestamp)) return;
{{#if omp}}
    if (user.synthetic || user.attribution === "agent") return;
    const text = user.role === "custom" ? user.details?.args ?? user.details?.prompt : user.content;
{{else}}
    const text = user.content;
{{/if}}
    let prompt = "";
    if (typeof text === "string") prompt = text;
    else if (text) {
      for (const block of text) if (block.type === "text") prompt += block.text;
    }

    // Keep the reference next to this task through tool calls and provider retries,
    // without searching again or changing the saved transcript.
    if (!current.result) {
      if (!prompt.trim()) return;
      current.timestamp = user.timestamp;
      current.prompt = prompt;
      current.result = recall(ctx.cwd, prompt);
    } else if (current.prompt !== prompt) return;
    const content = await current.result;
    if (!content || current !== task) return;
{{#if omp}}
    // omp projects ordinary custom messages as developer instructions. Use an
    // agent-attributed user message in model context only.
    const reference = { role: "user", content, attribution: "agent", timestamp: user.timestamp };
{{else}}
    const reference = {
      role: "custom", customType: "{{plugin}}-task-recall", display: false, content, timestamp: user.timestamp,
    };
{{/if}}
    return { messages: messages.toSpliced(index + 1, 0, reference) };
  });
{{#if pi}}
  const start = async (event: unknown, ctx: SessionContext): Promise<void> => {
{{else}}
  const start = async (_event: unknown, ctx: SessionContext): Promise<void> => {
{{/if}}
    reset();
{{#if omp}}
    if (ctx.agent?.kind === "sub") return;
{{/if}}
{{#if pi}}
    // /reload fires session_start again in the same conversation, which already has the context.
    if ((event as { reason?: string }).reason === "reload") return;
{{/if}}
    const result = await host.exec("sh", [script, "{{harness}}", dataDir], { timeout: 5000, cwd: ctx.cwd });
    const notes = result.stdout.trim();
    if (result.code !== 0 || notes === "") return;
    host.sendMessage({ customType: "{{plugin}}-session-start", content: notes, display: false }, { deliverAs: "nextTurn" });
    if (ctx.hasUI) ctx.ui.notify(`hepos: ${notes}`, "info");
  };
  host.on("session_start", start);
{{#if omp}}
  // omp fires session_start once per process; /new and /resume fire session_switch, where Claude
  // Code would run its SessionStart hook again.
  host.on("session_switch", start);
{{/if}}
}
