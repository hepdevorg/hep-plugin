import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import type { Gateway, Live, Mcp } from "./hub.ts";
import type { Actions } from "./panel.ts";
import { sessionUsage, type SessionRecords } from "./session-usage.ts";

interface Model {
  provider: string;
  id: string;
  name?: string;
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
    refresh?(options: { providers: string[]; signal: AbortSignal }): Promise<unknown>;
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
}

function gateway(ctx: PiContext, provider: string): Gateway {
  const registry = ctx.modelRegistry, selected = ctx.model;
  const ours = selected?.provider === provider;
  const slugs: string[] = [];
  let listed = false;
  for (const model of registry?.getAll() ?? []) {
    if (model.provider !== provider) continue;
    slugs.push(model.id);
    if (model.id === selected?.id) listed = true;
  }
  // This is Pi's credential snapshot, not a request for a key, token refresh or grant check.
  const auth = registry?.getProviderAuthStatus(provider);
  const count = slugs.length;
  return {
    id: selected?.id, slugs, model: selected && (selected.name || selected.id), provider: selected?.provider, ours, count, gone: ours && count > 0 && !listed,
    state: !registry?.getProvider(provider) ? "missing" : auth && !auth.configured ? auth.source === "stored" ? "expired" : "signed_out" : count ? "ready" : "unreachable",
  };
}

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

async function hepm(host: Host, ctx: PiContext, server: string, url: string, conflict: boolean): Promise<Mcp> {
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
  const matches = (ns: Namespace) => ns.name === namespace && (!ns.aliases || ns.aliases.includes(server));
  const pending = host.getPendingNamespaces?.().find(entry => matches(entry.namespace));
  if (pending) return { state: "connecting", pending: pending.ready };
  // A tool can stay registered after a disconnect, so Pi's list is not proof of a connection.
  const active = host.getActiveTools?.();
  let tools = 0, hidden = 0;
  for (const tool of host.getAllTools?.() ?? []) {
    if (!tool.namespace || !matches(tool.namespace) || !tool.name.startsWith(`${namespace}__`)) continue;
    const indirect = tool.exposure === "codemode" || tool.exposure === "deferred";
    if (tool.exposure !== "hidden" && (active?.includes(tool.name) || (indirect && (active?.includes("codemode") || active?.includes("tool_search"))))) tools++;
    else hidden++;
  }
  if (tools) return { state: "unknown", why: `${tools} tools listed, not tested` };
  if (hidden || config.exposure === "hidden") return { state: "off", why: "Pi hides its tools in this session." };
  return { state: "unknown" };
}

// Pi registers the provider before restoring its catalog and exposes a separate
// readiness promise for each MCP namespace. Only the confirmed reload waits.
async function settleReload(host: Host, ctx: PiContext, provider: string, server: string, conflict: boolean, reload: AbortSignal) {
  reload.throwIfAborted();
  const signal = AbortSignal.any([reload, AbortSignal.timeout(5000)]);
  const registry = ctx.modelRegistry;
  const namespace = `mcp__${normalized(server)}`;
  const pending = !conflict && host.getPendingNamespaces?.().find(({ namespace: ns }) =>
    ns.name === namespace && (!ns.aliases || ns.aliases.includes(server)));
  const catalog = registry?.getProvider(provider) && registry.getProviderAuthStatus(provider).configured
    ? registry.refresh?.({ providers: [provider], signal }) : undefined;
  const canceled = Promise.withResolvers<void>();
  const stop = () => canceled.resolve();
  signal.addEventListener("abort", stop, { once: true });
  await Promise.race([Promise.allSettled([catalog, pending && pending.ready]), canceled.promise]);
  signal.removeEventListener("abort", stop);
  reload.throwIfAborted();
}

export function piActions(host: Host, provider: string, server: string, url: string, conflict: boolean): Actions<PiContext> {
  return {
    async live(ctx, reload): Promise<Live> {
      if (reload) await settleReload(host, ctx, provider, server, conflict, reload);
      return { mcp: await hepm(host, ctx, server, url, conflict), gateway: gateway(ctx, provider) };
    },
    // Pi gives extensions no MCP test and no sign-in, so those rows prepare its commands.
    can: ctx => ({ mcp: false, gatewayRefresh: ctx.modelRegistry?.refresh !== undefined, gatewaySignIn: false, models: host.setModel !== undefined }),
    async refreshModels(ctx, signal) { await ctx.modelRegistry?.refresh?.({ providers: [provider], signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) }).catch(() => {}); },
    session: ctx => sessionUsage(ctx.sessionManager, provider),
    models: ctx => (ctx.modelRegistry?.getAll() ?? []).filter(m => m.provider === provider).map(m => ({ id: m.id, name: m.name || m.id })),
    async useModel(ctx, id) {
      const model = ctx.modelRegistry?.getAll().find(m => m.provider === provider && m.id === id);
      return model !== undefined && await host.setModel!(model);
    },
  };
}
