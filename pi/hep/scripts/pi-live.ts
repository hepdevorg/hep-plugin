import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { openBrowser, started } from "./browser.ts";
import { mcpFailure, type Gateway, type Live, type Mcp } from "./hub.ts";
import type { Actions } from "./panel.ts";
import { sessionUsage, type SessionRecords } from "./session-usage.ts";

interface Model {
  provider: string;
  id: string;
  name?: string;
  // Dollars per million tokens. hep's extension gives 0 for a price it does not know.
  cost?: { input: number; output: number };
  contextWindow?: number;
  input?: readonly string[];
}

export interface PiContext {
  cwd: string;
  sessionManager?: SessionRecords;
  isProjectTrusted?(): boolean;
  model?: Model;
  modelRegistry?: {
    getProvider(provider: string): unknown;
    getProviderAuthStatus(provider: string): { configured: boolean; source?: string };
    getAll(): readonly Model[];
    refresh?(options: { providers: string[]; signal: AbortSignal }): Promise<{ aborted: boolean; errors: ReadonlyMap<string, Error> }>;
  };
}

interface Namespace {
  name: string;
  aliases?: readonly string[];
}

interface ServerConfig {
  url?: string;
  enabled?: boolean;
  exposure?: string;
  auth?: unknown;
  headers?: unknown;
  oauth?: unknown;
}

interface Host {
  getMcpServers?(): readonly { name: string; config?: ServerConfig }[];
  getPendingNamespaces?(): readonly { namespace: Namespace; ready: Promise<void> }[];
  getAllTools?(): readonly { name: string; exposure: string; namespace?: Namespace }[];
  getActiveTools?(): readonly string[];
  setModel?(model: Model): Promise<boolean>;
  getCommands?(): readonly { name: string; source: string; sourceInfo?: { path: string } }[];
  sendUserMessage?(text: string, options: { expandPromptTemplates: boolean }): void;
  on?(event: "input", handler: (event: { source: string; text: string }) => { action: "handled" } | void): void;
}

type Tried = Pick<Gateway, "state" | "why">;
// Pi's error can quote an answer. Only the kind of failure leaves here.
function failure(error: Error): Tried {
  const said = `${error.message} ${error.cause instanceof Error ? error.cause.message : ""}`, status = /\bHTTP (\d{3})\b/.exec(said)?.[1];
  if (status === "401" || /sign-in has ended|sign in again/.test(said)) return { state: "expired" };
  if (status === "403") return { state: "failed", why: "this account may not list its models" };
  if (status?.startsWith("5") || status === "429" || /could not (?:reach|read)|time(?:d )?out|fetch failed|ECONN|ENOTFOUND/i.test(said)) return { state: "unreachable" };
  return { state: "failed", why: "hepos gave an answer that Pi could not use" };
}

const short = (n: number) => n < 1e6 ? `${Math.round(n / 1000)}k` : `${+(n / 1e6).toFixed(1)}M`;
const dollars = (n: number) => `$${+n.toFixed(3)}`;
function modelFacts({ cost, contextWindow, input }: Model): string | undefined {
  const facts = [cost && (cost.input > 0 || cost.output > 0) ? `${dollars(cost.input)}/${dollars(cost.output)}` : "", contextWindow ? short(contextWindow) : "", input?.includes("image") ? "images" : ""];
  return facts.filter(Boolean).join(" · ") || undefined;
}

// tried is what listing the models said since the panel opened. Without it, a stored sign-in proves nothing.
function gateway(ctx: PiContext, provider: string, tried: Tried | undefined, selected = ctx.model): Gateway {
  const registry = ctx.modelRegistry;
  const ours = selected?.provider === provider;
  const slugs: string[] = [];
  let listed = false;
  for (const model of registry?.getAll() ?? []) {
    if (model.provider !== provider) continue;
    slugs.push(model.id);
    if (model.id === selected?.id) listed = true;
  }
  // Pi's snapshot says that a sign-in is stored, not that it works.
  const auth = registry?.getProviderAuthStatus(provider);
  const count = slugs.length;
  const stored = (): Tried => tried?.state === "ready" ? count ? tried : { state: "failed", why: "your workspace lists no models" }
    : tried ?? (testable(ctx) ? { state: "pending" } : { state: "unchecked", why: process.env.PI_OFFLINE === undefined ? undefined : "Pi is offline, so the stored sign-in was not tried." });
  return {
    id: selected?.id, slugs, model: selected && (selected.name || selected.id), provider: selected?.provider, ours, count, gone: ours && count > 0 && !listed,
    ...(!registry?.getProvider(provider) ? { state: "missing" } : auth && !auth.configured ? { state: auth.source === "stored" ? "expired" : "signed_out" } : stored()),
  };
}
const testable = (ctx: PiContext) => ctx.modelRegistry?.refresh !== undefined && process.env.PI_OFFLINE === undefined;

function normalized(name: string) {
  return name.replaceAll("-", "_");
}

// getMcpServers() lists only extension registrations. Pi's built-in MCP extension
// prefers mcp.json, including a file entry whose name differs only by '-' vs '_'.
// Never resolve commands, headers, environment variables or authentication here.
async function fileEntry(directory: string, server: string) {
  const path = join(directory, "mcp.json");
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!file) return;
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > 1024 * 1024) throw Error("Cannot inspect MCP config");
    const config = JSON.parse((await file.readFile("utf8")).replace(/^\uFEFF/, ""));
    const servers: Record<string, ServerConfig> = config.mcpServers ?? {};
    const matches = Object.keys(servers).filter((name) => normalized(name) === normalized(server));
    if (matches.length > 1) throw Error("Ambiguous MCP config");
    const name = matches[0];
    if (name) return { name, config: servers[name] };
  } finally {
    await file.close();
  }
}

async function override(ctx: PiContext, server: string) {
  const dir = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
  const global = await fileEntry(dir.replace(/^~(?=\/|$)/, () => homedir()), server);
  if (!ctx.isProjectTrusted?.()) return global;
  const project = await fileEntry(join(ctx.cwd, ".pi"), server);
  if (!project) return global;
  if (global && global.name !== project.name) throw Error("Conflicting MCP namespaces");
  const config = project.config;
  if ("url" in config || "command" in config || "type" in config) return project;
  // A partial project entry can modify a global file entry, not a registration.
  if (!global) return;
  return { name: global.name, config: { ...global.config, ...config } };
}

async function hepm(host: Host, ctx: PiContext, server: string, url: string, conflict: boolean, watch: () => Watched): Promise<Mcp> {
  if (process.argv.includes("--no-mcp")) return { state: "off", why: "This session started with --no-mcp. Start Pi without it to use hepm." };
  if (conflict) return { state: "other" };
  const file = await override(ctx, server).catch(() => null);
  // An mcp.json that cannot be read may still redirect the name.
  if (file === null) return { state: "other" };
  const name = normalized(server);
  const entry = file ?? host.getMcpServers?.().find((entry) => normalized(entry.name) === name);
  if (!entry) return { state: "off", why: "Pi has not registered it in this session." };
  const config = entry.config;
  if (config?.enabled === false) return { state: "off", why: file ? "mcp.json turns it off." : "Pi has it turned off." };
  if (entry.name !== server || config?.url !== url || config.auth || config.headers || config.oauth) return { state: "other" };
  const namespace = `mcp__${name}`;
  const { pending, outcome } = watch();
  if (pending) return { state: "connecting", pending };
  // A tool can stay registered after a disconnect, so Pi's list is not proof of a connection.
  const active = host.getActiveTools?.();
  let tools = 0, hidden = 0;
  for (const tool of host.getAllTools?.() ?? []) {
    if (!tool.namespace || !named(tool.namespace, server) || !tool.name.startsWith(`${namespace}__`)) continue;
    const indirect = tool.exposure === "codemode" || tool.exposure === "deferred";
    if (tool.exposure !== "hidden" && (active?.includes(tool.name) || (indirect && (active?.includes("codemode") || active?.includes("tool_search"))))) tools++;
    else hidden++;
  }
  // Pi declares a server's connection only while it has no tools from it. So tools after a failure mean that it connected since.
  if (tools) return outcome ? { state: "connected", tools, hidden, at: outcome.state === "connected" ? outcome.at : undefined } : { state: "unknown", why: `${tools} tools listed, not tested` };
  if (hidden || config.exposure === "hidden") return { state: "off", why: "Pi hides its tools in this session." };
  return outcome && outcome.state !== "connected" ? outcome : { state: "unknown" };
}
const named = (ns: Namespace, server: string) => ns.name === `mcp__${normalized(server)}` && (!ns.aliases || ns.aliases.includes(server));

interface Watched { pending?: Promise<void>; outcome?: Mcp }
// Pi tells how a connection went only through this promise, and forgets it at once.
function watcher(host: Host, server: string): (again?: boolean) => Watched {
  let latest: Promise<void> | undefined, outcome: Mcp | undefined;
  return (again = false) => {
    // Pi does not tell how a new attempt went while it has tools from an earlier one. What was known no longer holds.
    if (again && host.getAllTools?.().some(tool => tool.namespace && tool.exposure !== "hidden" && named(tool.namespace, server))) outcome = undefined;
    const pending = host.getPendingNamespaces?.().find(({ namespace }) => named(namespace, server))?.ready;
    if (pending && pending !== latest) {
      latest = pending;
      outcome = undefined;
      const settle = (result: Mcp) => { if (latest === pending) outcome = result; };
      pending.then(() => settle({ state: "connected", at: Date.now() }), (error: unknown) => settle(mcpFailure(error instanceof Error ? error.message : "")));
    }
    return { pending, outcome };
  };
}

// Pi's own helper also knows Windows from WSL, Termux and remote terminals. It rejects when nothing took the text.
async function terminalCopy(text: string): Promise<boolean> {
  const pi = "@earendil-works/pi-coding-agent";
  const { copyToClipboard } = await import(pi).catch(() => ({}));
  return copyToClipboard ? copyToClipboard(text).then(() => true, () => false) : false;
}
const browse = (address: string) => openBrowser(address, () => started("rundll32", "url.dll,FileProtocolHandler", address));

export function piActions(host: Host, provider: string, server: string, url: string, conflict: boolean): Actions<PiContext> & { watch(): void } {
  const watch = conflict ? () => ({}) : watcher(host, server);
  let tried: Tried | undefined;
  // Pi's shortcut hands over the model of that moment, so a model chosen since then is kept here.
  const picked = new WeakMap<PiContext, Model>();
  // Lists the models, which also renews the sign-in. No model answers anything.
  async function refreshModels(ctx: PiContext, signal: AbortSignal) {
    if (!testable(ctx)) return;
    const registry = ctx.modelRegistry!, limit = AbortSignal.timeout(10_000);
    const result: Tried = await registry.refresh!({ providers: [provider], signal: AbortSignal.any([signal, limit]) }).then(
      ({ aborted, errors }) => aborted ? { state: "unreachable" } : errors.has(provider) ? failure(errors.get(provider)!) : { state: "ready" }, failure);
    if (signal.aborted) return;
    tried = result;
    // The person can sign in or out before the panel opens again.
    signal.addEventListener("abort", () => { tried = undefined; }, { once: true });
  }
  // Pi registers the provider before restoring its catalog, and connects servers in the background. Only the
  // confirmed reload waits for both.
  async function settle(ctx: PiContext, reload: AbortSignal) {
    reload.throwIfAborted();
    const limit = AbortSignal.any([reload, AbortSignal.timeout(5000)]), { pending } = watch();
    const { promise, resolve } = Promise.withResolvers<void>(), stop = () => resolve();
    limit.addEventListener("abort", stop, { once: true });
    const { modelRegistry: registry } = ctx;
    await Promise.race([Promise.allSettled([registry?.getProvider(provider) && registry.getProviderAuthStatus(provider).configured && refreshModels(ctx, reload), pending]), promise]);
    limit.removeEventListener("abort", stop);
    reload.throwIfAborted();
  }
  const live = async (ctx: PiContext): Promise<Live> => ({ mcp: await hepm(host, ctx, server, url, conflict, watch), gateway: gateway(ctx, provider, tried, picked.get(ctx)) });

  // Pi sends the text of an unknown command to the model. So a command is only sent while Pi lists it, /mcp only when it
  // is Pi's own, and should Pi still take one for a prompt, the input event ends it there.
  const known = (name: string) => host.sendUserMessage !== undefined && host.getCommands?.().some(command =>
    command.name === name && command.source === "extension" && (name !== "mcp" || command.sourceInfo?.path === "builtin:mcp")) === true;
  let sent: string | undefined;
  host.on?.("input", ({ source, text }) => { if (source === "extension" && text === sent) return { action: "handled" }; });
  return {
    watch,
    async live(ctx, reload) {
      if (reload) await settle(ctx, reload);
      return live(ctx);
    },
    // Pi gives extensions no Gateway sign-in, so that row prepares /login.
    can: ctx => ({ mcp: known("mcp"), gatewayRefresh: testable(ctx), gatewayTest: true, gatewaySignIn: false, models: host.setModel !== undefined }),
    send(command) {
      if (!known(command.slice(1).split(" ", 1)[0]!)) return false;
      sent = command;
      if (command === `/mcp reconnect ${server}`) watch(true);
      host.sendUserMessage!(command, { expandPromptTemplates: true });
      return true;
    },
    async reconnectMcp(ctx, signal) {
      if (this.send!(`/mcp reconnect ${server}`)) {
        // Pi declares the attempt at once, or after the connections it is still making. A refusal ends it within milliseconds.
        for (let i = 0; i < 2000 && !signal.aborted; i++) {
          await new Promise<void>(resolve => { if (i) setTimeout(resolve, 5); else process.nextTick(resolve); });
          const { pending } = watch();
          if (!pending) continue;
          await pending.catch(() => {});
          break;
        }
      }
      return (await live(ctx)).mcp;
    },
    refreshModels,
    openPage: browse,
    terminalCopy,
    session: ctx => sessionUsage(ctx.sessionManager, provider),
    models: ctx => (ctx.modelRegistry?.getAll() ?? []).filter(m => m.provider === provider).map(m => ({ id: m.id, name: m.name || m.id, facts: modelFacts(m) })),
    async useModel(ctx, id) {
      const model = ctx.modelRegistry?.getAll().find(m => m.provider === provider && m.id === id);
      if (!model || !await host.setModel!(model)) return false;
      picked.set(ctx, model);
      return true;
    },
  };
}
