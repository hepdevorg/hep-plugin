// Session start and task recall for {{plugin}} in {{harness_name}}. Only the host API the
// extension calls is typed here, so the plugin needs no host package.
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { recall } from "./scripts/task-recall.mjs";
import { registerPanel, type PanelContext, type PanelHost } from "./scripts/panel.ts";
import { readLive } from "./scripts/{{harness}}-live.ts";
type LiveContext = PanelContext & SessionContext & Parameters<typeof readLive>[1];

interface ExecResult {
  stdout: string;
  code: number;
}

interface SessionContext {
  mode: string;
  hasUI: boolean;
  sessionManager: { getBranch(): readonly { type: string }[] };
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

type LiveHost = Parameters<typeof readLive>[0];
interface HostAPI extends PanelHost<LiveContext>, LiveHost {
  on(event: "session_shutdown", handler: () => void): void;
{{#if omp}}
  on(event: "session_compact" | "session_clear", handler: (event: object, ctx: LiveContext) => Promise<void>): void;
{{else}}
  on(event: "session_compact", handler: (event: object, ctx: LiveContext) => Promise<void>): void;
{{/if}}
  on(event: "session_start" | "session_switch", handler: (event: { reason?: string }, ctx: LiveContext) => Promise<void>): void;
  on(event: "before_agent_start", handler: (event: { reason?: string; messageType?: string }, ctx: SessionContext) => void): void;
  on(event: "agent_end", handler: () => void): void;
{{#if omp}}
  on(event: "message_end", handler: (event: { message: { role: string; provider?: string; stopReason?: string } }, ctx: LiveContext) => void): void;
{{/if}}
  on(event: "context", handler: (event: { messages: Message[] }, ctx: SessionContext) => Promise<{ messages: Message[] } | void>): void;
  exec(command: string, args: string[], options: { timeout: number; cwd: string }): Promise<ExecResult>;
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
  // Pi reports an extension error if we register with MCP disabled. Registrations
  // from other extensions also collide when only "-" and "_" differ.
  const disabled = process.argv.includes("--no-mcp");
  const conflict = !disabled && host.getMcpServers?.().some(({ name }) => name.replaceAll("_", "-") === "{{hepm}}");
  if (!disabled && !conflict) host.registerMcpServer?.("{{hepm}}", { url: "{{hepm_url}}" });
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

  const reference = (content: string, timestamp: number, name: string): Message => (
{{#if omp}}
    // omp projects ordinary custom messages as developer instructions. Use an
    // agent-attributed user message in model context only.
    { role: "user", content, attribution: "agent", timestamp }
{{else}}
    { role: "custom", customType: `{{plugin}}-${name}`, display: false, content, timestamp }
{{/if}}
  );
  const fromUser = (m: Message) => m.role === "user"
{{#if omp}}
    || (m.role === "custom" && m.customType === "skill-prompt" && m.attribution === "user")
{{/if}}
  ;

  const withRecall = async (messages: Message[], ctx: SessionContext): Promise<Message[] | undefined> => {
    const current = task;
    if (!current || current.cwd !== ctx.cwd || ctx.agent?.kind === "sub") return;
    // Start only from a new user message, never a continuation of old history.
    let index = messages.length - 1;
    for (; index >= 0; index--) {
      const m = messages[index];
      if (fromUser(m)) break;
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
    return messages.toSpliced(index + 1, 0, reference(content, user.timestamp, "task-recall"));
  };

  // The latest hepos Todo brief stays before the first user message, or before
  // everything when a compaction left none.
  let brief = "";
  host.on("context", async ({ messages }, ctx) => {
    const recalled = await withRecall(messages, ctx);
    const all = recalled ?? messages;
    if (brief && all.length && ctx.agent?.kind !== "sub") {
      const first = Math.max(0, all.findIndex(fromUser));
      return { messages: all.toSpliced(first, 0, reference(brief, all[first].timestamp, "todo-brief")) };
    }
    if (recalled) return { messages: recalled };
  });

  // Notices are for the person at this start, not instructions for a later model turn.
  let session = 0;
{{#if omp}}
  const profile = (process.env.OMP_PROFILE ?? process.env.PI_PROFILE)?.trim() || "default";
  const conflict = false;
  const measure = async () => (s: string) => Bun.stringWidth(s);
  // Discovery cannot renew expired access. A successful assistant message
  // means omp has usable credentials again. Repair only this stale catalog,
  // once per outage, off the response path and without replaying inference.
  let attempted = false;
  host.on("message_end", ({ message }, ctx) => {
    if (!ctx.hasUI || ctx.mode !== "tui" || ctx.agent?.kind === "sub" ||
        message.role !== "assistant" || message.provider !== "{{provider}}" ||
        (message.stopReason !== "stop" && message.stopReason !== "toolUse" && message.stopReason !== "length")) return;
    const registry = ctx.modelRegistry;
    const state = registry?.getProviderDiscoveryState?.("{{provider}}");
    if (!state || !registry?.refreshDiscoverableProviders) return;
    if (state.status === "ok" && !state.stale) { attempted = false; return; }
    if (attempted || (!state.stale && state.status !== "cached" && state.status !== "unauthenticated" && state.status !== "unavailable")) return;
    attempted = true;
    // Keep the last usable list on failure; Doctor reads the host's discovery status.
    void registry.refreshDiscoverableProviders(["{{provider}}"], "online").catch(() => {});
  });
{{else}}
  // Pi provides this virtual module only in its own runtime. Do not load it in headless modes.
  const measure = async () => {
    const tui = "@earendil-works/pi-tui";
    return (await import(tui)).visibleWidth;
  };
  // Pi replaces the module on reload but retains the session manager. Carry only
  // an opt-in bit across that boundary, never the old context or report.
  const key = Symbol.for("{{plugin}}.pi.reload");
  const runtime = globalThis as typeof globalThis & { [key]?: WeakSet<object> };
  const reloads = runtime[key] ??= new WeakSet<object>();
{{/if}}
{{#if omp}}
  const observe = (ctx: LiveContext) => readLive(host, ctx, "{{provider}}", "{{hepm}}", "{{hepm_url}}", conflict);
{{else}}
  const observe = (ctx: LiveContext, reload?: AbortSignal) =>
    readLive(host, ctx, "{{provider}}", "{{hepm}}", "{{hepm_url}}", conflict ?? false, reload);
{{/if}}
  const panel = registerPanel(host, "{{plugin}}", {
    harness: "{{harness}}", environment: "{{env}}", server: "{{hepm}}", provider: "{{provider}}",
{{#if omp}}
    profile,
  }, observe, measure);
{{else}}
  }, observe, measure, ctx => reloads.add(ctx.sessionManager));
{{/if}}
  host.on("session_shutdown", () => { ++session; brief = ""; panel.reset(); });
  // Runs the session-start script, keeps its brief and returns its notices.
  const run = async (ctx: LiveContext, ...only: "brief"[]): Promise<string> => {
    const active = session;
    const result = await host.exec("sh", [script, "{{harness}}", dataDir, ...only], { timeout: 5000, cwd: ctx.cwd }).catch(() => undefined);
    if (session !== active || result?.code !== 0) return "";
    const [notes, todo = ""] = result.stdout.split("\x1e");
    brief = todo.trim() || brief;
    return notes.trim();
  };
  const refresh = async (_event: object, ctx: LiveContext): Promise<void> => {
    if (ctx.agent?.kind !== "sub") await run(ctx, "brief");
  };
  host.on("session_compact", refresh);
{{#if omp}}
  host.on("session_clear", refresh);
{{/if}}
  const start = async ({ reason }: { reason?: string }, ctx: LiveContext): Promise<void> => {
    reset();
    const active = ++session;
    brief = "";
    panel.reset();
{{#if omp}}
    attempted = false;
{{/if}}
    if (ctx.agent?.kind === "sub") return;
    const interactive = ctx.hasUI && ctx.mode === "tui";
{{#if pi}}
    if (interactive && reason === "reload" && reloads.delete(ctx.sessionManager)) {
      // Pi restores focus and replaces the last status after session_start.
      // Resume outside the event with only the new runtime's context.
      setImmediate(() => {
        if (session === active) void panel.open("doctor", ctx, true);
      });
    }
{{/if}}
    // --continue can report startup rather than a switch to an existing conversation.
    const fresh = interactive && (!reason || reason === "startup" || reason === "new") &&
      (reason === "new" || !ctx.sessionManager.getBranch().some((entry) => entry.type === "message"));
{{#if pi}}
    if (fresh && conflict) {
      ctx.ui.notify("hepos: Another extension registered {{hepm}} or its namespace. Review /mcp before signing in.", "warning");
    }
    const notes = fresh && !conflict ? await run(ctx) : await run(ctx, "brief");
{{else}}
    const notes = fresh ? await run(ctx) : await run(ctx, "brief");
{{/if}}
    if (notes) ctx.ui.notify(`hepos: ${notes}`, "info");
  };
  host.on("session_start", start);
{{#if omp}}
  host.on("session_switch", start);
{{/if}}
}
