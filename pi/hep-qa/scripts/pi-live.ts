import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

interface Model {
  provider: string;
  id: string;
}

interface Context {
  cwd: string;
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
}

function gateway(ctx: Context, provider: string) {
  const registry = ctx.modelRegistry;
  const selected = ctx.model;
  const gatewaySelected = selected?.provider === provider;
  const gatewayLoaded = !!registry?.getProvider(provider);
  let catalogSize = 0;
  let listed = false;
  for (const model of registry?.getAll() ?? []) {
    if (model.provider !== provider) continue;
    catalogSize++;
    if (model.id === selected?.id) listed = true;
  }
  const model = !registry ? "Catalog unknown" : !gatewayLoaded ? "Provider not loaded"
    : gatewaySelected && !listed ? "Selection not listed" : !catalogSize ? "No models listed"
    : gatewaySelected ? "Gateway selected" : `${catalogSize} listed`;
  const selection = gatewaySelected ? "Gateway selected" : selected ? "Other provider selected" : "No model selected";
  // This is Pi's credential snapshot, not a request for a key, token refresh or grant check.
  const auth = registry?.getProviderAuthStatus(provider);
  const credential = !auth ? "Credential unknown" : auth.configured ? "Credential configured"
    : auth.source === "stored" ? "Stored credential unresolved" : "No credential configured";
  const catalog = registry ? `${catalogSize} listed` : "Catalog unknown";
  const modelDetail = `${selection}. ${catalog}. ${credential}. Grant/turn unverified.`;
  const gatewayAction = gatewayLoaded && auth && !auth.configured ? "login" as const : undefined;
  return { model, modelDetail, gatewaySelected, gatewayLoaded, catalogSize, gatewayAction };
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

async function override(ctx: Context, server: string) {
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

function status(mcp: string, mcpDetail: string, state?: "ready" | "blocked") {
  return { mcp, mcpDetail, mcpReady: state === "ready", mcpBlocked: state === "blocked" };
}

async function hepm(host: Host, ctx: Context, server: string, url: string, conflict: boolean) {
  if (process.argv.includes("--no-mcp")) {
    return { ...status("MCP disabled", "This session started with --no-mcp. Start Pi without it to use hepm.", "blocked"), mcpDisabled: true };
  }
  if (conflict) {
    return status("Namespace conflict", "Another extension owns this namespace. Review /mcp before signing in.", "blocked");
  }
  const file = await override(ctx, server).catch(() => null);
  if (file === null) {
    return status("Config uncertain", "Cannot rule out an mcp.json override. Check the source in /mcp.", "blocked");
  }
  const name = normalized(server);
  const entry = file ?? host.getMcpServers?.().find((entry) => normalized(entry.name) === name);
  if (!entry) return status("Not registered", "Check /mcp for the server and its source in this session.", "blocked");
  const config = entry.config;
  if (config?.enabled === false) {
    return status("Server disabled", file ? "Disabled in mcp.json. Review the file override in /mcp." : "Review the server in /mcp.", "blocked");
  }
  if (entry.name !== server || config?.url !== url || config.auth || config.headers || config.oauth) {
    return status(file ? "File override" : "Namespace conflict",
      "The server name, endpoint or auth may differ. Inspect /mcp before signing in.", "blocked");
  }
  const namespace = `mcp__${name}`;
  const matches = (ns: Namespace) => ns.name === namespace && (!ns.aliases || ns.aliases.includes(server));
  const source = file ? "mcp.json override. " : "";
  const pending = host.getPendingNamespaces?.().find(entry => matches(entry.namespace));
  if (pending) {
    return { ...status("Connecting", `${source}Pi is discovering tools. Check /mcp after discovery finishes.`),
      mcpPending: pending.ready };
  }
  // A tool can stay registered after a disconnect. Hidden also covers tools
  // withdrawn by a server or disabled for this session. Only /mcp knows why.
  const active = host.getActiveTools?.();
  let hidden = false;
  let inactive = false;
  for (const tool of host.getAllTools?.() ?? []) {
    if (!tool.namespace || !matches(tool.namespace) || !tool.name.startsWith(`${namespace}__`)) continue;
    if (tool.exposure === "hidden") {
      hidden = true;
      continue;
    }
    const indirect = tool.exposure === "codemode" || tool.exposure === "deferred";
    const route = active?.includes(tool.name) ? "Active tools"
      : indirect && active?.includes("codemode") ? "Tools via Code Mode"
      : indirect && active?.includes("tool_search") ? "Tools via search" : undefined;
    if (route) return status(route, `${source}Tools discovered. Connection and workspace unverified. See /mcp.`, "ready");
    inactive = true;
  }
  if (inactive && active) {
    return status("Tools inactive", `${source}Review active tools, Code Mode and tool search in /mcp.`, "blocked");
  }
  if (hidden || config.exposure === "hidden") {
    return status("Hidden or disabled", `${source}Review server state and tool exposure in /mcp.`, "blocked");
  }
  return status("Registered", `${source}Check /mcp for discovery, sign-in or disabled tools. Grant unknown.`);
}

// Pi registers the provider before restoring its catalog and exposes a separate
// readiness promise for each MCP namespace. Only the confirmed reload waits.
async function settleReload(host: Host, ctx: Context, provider: string, server: string, conflict: boolean, reload: AbortSignal) {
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

export async function readLive(host: Host, ctx: Context, provider: string, server: string, url: string, conflict: boolean,
  reload?: AbortSignal) {
  if (reload) await settleReload(host, ctx, provider, server, conflict, reload);
  const mcp = await hepm(host, ctx, server, url, conflict);
  return { ...mcp, ...gateway(ctx, provider) };
}
