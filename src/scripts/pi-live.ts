import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { openBrowser, started } from "./browser.ts";
import { diagnose } from "./diagnostics.ts";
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
    // The ones whose provider has a credential.
    getAvailable?(): readonly Model[];
    // What an extension registered. hep's lists the models; a provider with a key has nothing to list with.
    getRegisteredProviderConfig?(provider: string): { refreshModels?: unknown } | undefined;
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
  getAllTools?(): readonly { name: string; exposure: string; namespace?: Namespace; parameters?: unknown }[];
  getActiveTools?(): readonly string[];
  setModel?(model: Model): Promise<boolean>;
  getCommands?(): readonly { name: string; source: string; sourceInfo?: { path: string } }[];
  sendUserMessage?(text: string, options: { expandPromptTemplates: boolean }): void;
  on?(event: "input", handler: (event: { source: string; text: string }) => { action: "handled" } | void): void;
  on?(event: "tool_result", handler: (event: { toolName: string; isError: boolean }) => void): void;
}

type Tried = Pick<Gateway, "state" | "why">;
// Pi's error can quote an answer. Only the kind of failure leaves here.
function failure(error: Error): Tried {
  const said = `${error.message} ${error.cause instanceof Error ? error.cause.message : ""}`, status = /\bHTTP (\d{3})\b/.exec(said)?.[1];
  if (status === "401" || /sign-in has ended|sign in again/.test(said)) return { state: "expired" };
  if (/time(?:d )?out/i.test(said)) return late;
  if (status === "403") return { state: "failed", why: "this account may not list its models" };
  if (status?.startsWith("5") || status === "429" || /could not (?:reach|read)|fetch failed|ECONN|ENOTFOUND/i.test(said)) return { state: "unreachable" };
  return { state: "failed", why: "hepos gave an answer that Pi could not use" };
}

const short = (n: number) => n < 1e6 ? `${Math.round(n / 1000)}k` : `${+(n / 1e6).toFixed(1)}M`;
const dollars = (n: number) => `$${+n.toFixed(3)}`;
function modelFacts({ cost, contextWindow, input }: Model): string | undefined {
  const facts = [cost && (cost.input > 0 || cost.output > 0) ? `${dollars(cost.input)}/${dollars(cost.output)}` : "", contextWindow ? short(contextWindow) : "", input?.includes("image") ? "images" : ""];
  return facts.filter(Boolean).join(" · ") || undefined;
}

// tried is what listing the models said since the panel opened. Without it, a stored sign-in proves nothing.
function gateway(ctx: PiContext, provider: string, tried: Tried | undefined, chosen = ctx.model): Gateway {
  const registry = ctx.modelRegistry;
  // Pi has a model of this name in place of none.
  const selected = chosen?.provider === "unknown" && chosen.id === "unknown" ? undefined : chosen;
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
  const stored = (): Tried => tried?.state === "ready" && !count ? { state: "failed", why: "your workspace lists no models" } : tried ?? (testable(ctx) ? { state: "pending" } : { state: "unchecked", why: process.env.PI_OFFLINE === undefined ? undefined : "Pi is offline, so the stored sign-in was not tried." });
  return {
    id: selected?.id, slugs, model: selected && (selected.name || selected.id), provider: selected?.provider, ours, count, elsewhere: !selected && registry?.getAvailable?.().some(model => model.provider !== provider), gone: ours && count > 0 && !listed,
    ...(!registry?.getProvider(provider) ? { state: "missing" } : auth && !auth.configured ? { state: auth.source === "stored" ? "expired" : "signed_out" } : stored()),
  };
}
const limit = 10_000, late: Tried = { state: "unchecked", why: "hepos did not answer in time. Press r to try again." };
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
  const { pending, outcome, since, asked } = watch();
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
  if (tools && asked) return { state: "unknown", tools, told: true };
  if (tools) return { state: "connected", tools, hidden, ...(outcome?.state === "connected" ? { at: outcome.at } : { since }) };
  if (hidden || config.exposure === "hidden") return { state: "off", why: "Pi hides its tools in this session." };
  return outcome && outcome.state !== "connected" ? outcome : { state: "unknown" };
}
const named = (ns: Namespace, server: string) => ns.name === `mcp__${normalized(server)}` && (!ns.aliases || ns.aliases.includes(server));

interface Watched {
  pending?: Promise<void>;
  outcome?: Mcp;
  // Pi has tools from a server only after it connected in this session. This is no later than that.
  since: number;
  // A new connection was asked for, and nothing shows yet that it worked.
  asked: boolean;
}
interface Watch { (): Watched; ask(): void; answered(): void }
// Pi tells how a connection went only through the promise of a pending namespace, and forgets it at once. With tools
// from an earlier connection there is no promise. But Pi then takes over the tools that the server lists again.
function watcher(host: Host, server: string): Watch {
  let latest: Promise<void> | undefined, outcome: Mcp | undefined, since = Date.now(), before: Set<unknown> | undefined;
  const listed = () => host.getAllTools?.().filter(tool => tool.namespace && tool.exposure !== "hidden" && named(tool.namespace, server)).map(tool => tool.parameters) ?? [];
  const answered = (at: number) => { outcome = { state: "connected", at }; before = undefined; };
  const watch = () => {
    const pending = host.getPendingNamespaces?.().find(({ namespace }) => named(namespace, server))?.ready;
    if (pending && pending !== latest) {
      latest = pending;
      since = Date.now();
      outcome = before = undefined;
      pending.then(() => { if (latest === pending) answered(Date.now()); }, (error: unknown) => {
        if (latest === pending) outcome = mcpFailure(error instanceof Error ? error.message : "");
      });
    }
    // The person can look much later, so this counts from when it was asked.
    if (before && listed().some(tool => !before!.has(tool))) answered(since);
    return { pending, outcome, since, asked: before !== undefined };
  };
  return Object.assign(watch, {
    ask() {
      const now = listed();
      if (now.length) { before = new Set(now); since = Date.now(); }
    },
    answered: () => answered(Date.now()),
  });
}

// Pi's own helper also knows Windows from WSL, Termux and remote terminals. It rejects when nothing took the text.
async function terminalCopy(text: string): Promise<boolean> {
  const pi = "@earendil-works/pi-coding-agent";
  const { copyToClipboard } = await import(pi).catch(() => ({}));
  return copyToClipboard ? copyToClipboard(text).then(() => true, () => false) : false;
}
const browse = (address: string) => openBrowser(address, () => started("rundll32", "url.dll,FileProtocolHandler", address));

export function piActions(host: Host, provider: string, server: string, url: string, conflict: boolean, environment: "prod" | "qa"): Actions<PiContext> & { watch(): void } {
  const watch: Watch = conflict ? Object.assign(() => ({ since: 0, asked: false }), { ask() {}, answered() {} }) : watcher(host, server);
  let tried: Tried | undefined, listing: Promise<Tried> | undefined;
  // Pi's shortcut hands over the model of that moment, so a model chosen since then is kept here.
  const picked = new WeakMap<PiContext, Model>();
  // An answer to one of the agent's own calls is the best proof that hepm works.
  host.on?.("tool_result", ({ toolName, isError }) => { if (!isError && toolName.startsWith(`mcp__${normalized(server)}__`)) watch.answered(); });
  // Lists the models, which also renews the sign-in. No model answers anything. Stopping it would leave a failure in
  // hep's report that never happened, so only its own limit ends it, and everybody who asks meanwhile gets the same one.
  function list({ modelRegistry: registry, cwd }: PiContext): Promise<Tried> {
    const attempt = async (last: boolean): Promise<Tried> => {
      const started = Date.now();
      const { aborted, errors } = await registry!.refresh!({ providers: [provider], signal: AbortSignal.timeout(limit) });
      if (aborted) return late;
      if (errors.has(provider)) return failure(errors.get(provider)!);
      // Pi says the same nothing after a new list and after a refresh that another one replaced. hep's extension notes
      // each list, so an older note or a failure means the latter. A doctor that does not answer takes nothing back.
      const { checks } = await diagnose({ harness: "pi", environment }, cwd, AbortSignal.timeout(2000)), note = checks.get("gateway.catalog");
      if (note?.age_seconds === undefined || (note.reason !== "reported_catalog_failure" && note.age_seconds * 1000 <= Date.now() - started + 1000)) return { state: "ready" };
      return last ? { state: "unchecked" } : attempt(true);
    };
    if (registry?.getRegisteredProviderConfig?.(provider)?.refreshModels === undefined) return Promise.resolve({ state: "unchecked" });
    return listing ??= attempt(false).catch(failure).finally(() => { listing = undefined; });
  }
  async function refreshModels(ctx: PiContext, signal: AbortSignal) {
    if (!testable(ctx)) return;
    const { promise, resolve } = Promise.withResolvers<undefined>(), stop = () => resolve(undefined);
    signal.addEventListener("abort", stop, { once: true });
    // The list goes on. The person does not wait for it any longer.
    const timer = setTimeout(() => given(late), limit), { promise: waited, resolve: given } = Promise.withResolvers<Tried>();
    const result = await Promise.race([list(ctx), promise, waited]);
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    if (!result || signal.aborted) return;
    tried = result;
    // The person can sign in or out before the panel opens again.
    signal.addEventListener("abort", () => { tried = undefined; }, { once: true });
  }
  // Pi registers the provider before restoring its catalog, and connects servers in the background. Only the
  // confirmed reload waits for both.
  async function settle(ctx: PiContext, reload: AbortSignal) {
    reload.throwIfAborted();
    const enough = AbortSignal.any([reload, AbortSignal.timeout(5000)]), { pending } = watch();
    const { promise, resolve } = Promise.withResolvers<void>(), stop = () => resolve();
    enough.addEventListener("abort", stop, { once: true });
    const { modelRegistry: registry } = ctx;
    await Promise.race([Promise.allSettled([registry?.getProvider(provider) && registry.getProviderAuthStatus(provider).configured && refreshModels(ctx, reload), pending]), promise]);
    enough.removeEventListener("abort", stop);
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
    can: ctx => ({ mcp: known("mcp"), gatewayRefresh: testable(ctx), gatewayTest: true, gatewayProbe: testable(ctx), gatewaySignIn: false, models: host.setModel !== undefined }),
    send(command) {
      if (!known(command.slice(1).split(" ", 1)[0]!)) return false;
      sent = command;
      if (command === `/mcp reconnect ${server}`) watch.ask();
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
