// What this omp session knows about hepos, and the steps it lets the panel take. omp has no way to
// run its own slash commands from an extension, so the panel calls what /mcp test, /mcp reauth and
// /login call. Every one of those is looked up when used: an omp without it keeps the command.
import { spawn } from "node:child_process";
import type { Can, Gateway, Live, Mcp } from "./hub.ts";
import type { Actions } from "./panel.ts";
import { sessionUsage, type SessionRecords } from "./session-usage.ts";

interface Model { provider: string; id: string; name?: string }
interface AuthStorage {
  credentials?: { hasOAuth?(provider: string): boolean };
  // The kind of credential, never the credential.
  keys?: { source?(provider: string): { kind: string } | undefined };
  oauth?: { login?(provider: string, callbacks: {
    signal: AbortSignal; onAuth(info: { url: string; instructions?: string }): void; onProgress?(message: string): void; onPrompt?(prompt: unknown): Promise<string>;
  }): Promise<unknown> };
}
interface Host {
  getAllTools?(): readonly { name: string; mcpServerName?: string }[];
  getActiveTools?(): readonly string[];
  setModel?(model: Model): Promise<boolean>;
  pi?: { settings?: unknown };
}
export interface OmpContext {
  cwd: string;
  sessionManager?: SessionRecords;
  model?: Model;
  models?: { current(): Model | undefined };
  modelRegistry?: {
    authStorage?: AuthStorage;
    getProviderModels?(provider: string): readonly Model[];
    getAll?(): readonly Model[];
    hasProvider?(provider: string): boolean;
    getProviderDiscoveryState?(provider: string): { status: string; stale: boolean; error?: string } | undefined;
    isProviderDiscoveryPending?(provider: string): boolean;
    refreshDiscoverableProviders?(providers: string[], strategy: "online"): Promise<void>;
    refreshProvider?(provider: string, strategy: "online"): Promise<void>;
  };
}
interface ServerConfig { type?: string; url?: string; enabled?: boolean }
interface Manager {
  getServerConfig?(name: string): ServerConfig | undefined;
  describeServer?(name: string): { status: string; tools: readonly string[]; error?: string } | undefined;
  restartServer?(name: string): Promise<unknown>;
  waitForConnection?(name: string): Promise<unknown>;
}
interface Reauth {
  findMcpServerForAuth?(name: string, cwd: string, manager: Manager, options: { enableProjectConfig: boolean }): Promise<{ config: ServerConfig } | null>;
  reauthorizeMcpServer?(name: string, found: { config: ServerConfig }, options: {
    authStorage: AuthStorage; mcpManager: Manager; cwd: string; signal: AbortSignal; silent: boolean; onAuth(info: { url: string }): void;
  }): Promise<unknown>;
  reconnectMcpManagerServer?(manager: Manager, name: string, config: ServerConfig): Promise<string | undefined>;
}

// omp resolves its own modules only from a literal import, and only inside omp.
// @ts-ignore: resolved by omp at run time
const managers = (): Promise<{ MCPManager?: { instance?(): Manager | undefined } } | undefined> => import("@oh-my-pi/pi-coding-agent/mcp/manager").catch(() => undefined);
// @ts-ignore: resolved by omp at run time
const reauth = (): Promise<Reauth | undefined> => import("@oh-my-pi/pi-coding-agent/mcp/oauth-reauth").catch(() => undefined);
// @ts-ignore: resolved by omp at run time
const opener = (): Promise<{ openPath?(url: string): void } | undefined> => import("@oh-my-pi/pi-coding-agent/utils/open").catch(() => undefined);
// omp's own opener does not tell when it failed, and hep's extension and hep itself open nothing where
// nobody would see it. So this follows hep's rules: not over SSH, on Linux only with a screen, and a
// browser that did not refuse within two seconds counts as open.
async function browse(address: string): Promise<boolean> {
  const { env, platform } = process;
  if (env.SSH_CONNECTION || env.SSH_CLIENT || env.SSH_TTY) return false;
  if (platform === "linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY && !env.WSL_DISTRO_NAME) return false;
  if (platform === "win32") {
    const open = (await opener())?.openPath;
    open?.(address);
    return open !== undefined;
  }
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const child = spawn(platform === "darwin" ? "open" : "xdg-open", [address], { stdio: "ignore", detached: true });
  const timer = setTimeout(() => resolve(true), 2000);
  child.on("error", () => resolve(false)).on("exit", code => resolve(code === 0)).unref();
  return promise.finally(() => clearTimeout(timer));
}
// omp's own way to its terminal: what an extension writes there itself is dropped.
// @ts-ignore: resolved by omp at run time
const clipboard = (): Promise<{ copyToClipboard?(text: string, options: { terminalOnly: boolean; passthrough: boolean }): Promise<void> } | undefined> => import("@oh-my-pi/pi-coding-agent/utils/clipboard").catch(() => undefined);
// @ts-ignore: resolved by omp at run time
const registry = (): Promise<{ lookup(id: string): { get(scope: unknown): unknown } | undefined } | undefined> => import("@oh-my-pi/pi-coding-agent/config/registry").catch(() => undefined);
// @ts-ignore: resolved by omp at run time
const names = (): Promise<{ providerDisplayName?(id: string): string } | undefined> => import("@oh-my-pi/pi-catalog/compat/auth").catch(() => undefined);

async function setting(host: Host, id: string): Promise<unknown> {
  const scope = host.pi?.settings;
  return scope ? (await registry())?.lookup(id)?.get(scope) : undefined;
}

// omp's error can quote a response with its headers. Only the kind of failure leaves here.
function failure(error: string | undefined): Mcp {
  const status = /\bHTTP (\d{3})\b/.exec(error ?? "")?.[1];
  if (status === "401" || /log in again/.test(error ?? "")) return { state: "signed_out" };
  return { state: "failed", why: error === undefined ? "Not connected" : status === "403" ? "This account has no access" : status?.startsWith("5") || status === "429" ? "hepm is not answering" :
    /time(?:d )?out/i.test(error ?? "") ? "hepm took too long to answer" : "Could not reach hepm" };
}

export function ompActions(host: Host, provider: string, server: string, url: string): Actions<OmpContext> {
  let manager: Manager | undefined;

  function tools(): Pick<Mcp, "tools" | "hidden"> | undefined {
    const active = host.getActiveTools?.();
    let all = 0, enabled = 0;
    // Tool names are sanitized and cut, so only the server's own name counts.
    for (const tool of host.getAllTools?.() ?? []) {
      if (tool.mcpServerName !== server) continue;
      all++;
      if (!active || active.includes(tool.name)) enabled++;
    }
    return all ? { tools: enabled, hidden: all - enabled } : undefined;
  }
  // The compiled-in name with another address is somebody else's server: never tested, never signed in.
  const ours = (config: ServerConfig | undefined) => config?.type === "http" && config.url === url;

  async function mcp(): Promise<Mcp> {
    manager = (await managers())?.MCPManager?.instance?.();
    const allowed = await setting(host, "mcp.allowedServers");
    if (Array.isArray(allowed) && allowed.length && !allowed.includes(server)) return { state: "off", why: "This session allows only other MCP servers." };
    if (!manager?.describeServer || !manager.getServerConfig) {
      // Listed tools can outlive a lost connection, so they are no proof of one.
      const listed = tools();
      return { state: "unknown", why: listed ? `${listed.tools} tools listed, not tested` : undefined };
    }
    const config = manager.getServerConfig(server);
    if (!config) return { state: "off", why: "omp has not loaded it in this session." };
    if (!ours(config)) return { state: "other" };
    const seen = manager.describeServer(server);
    if (seen?.status === "connected") return { state: "connected", ...(tools() ?? { tools: seen.tools.length }) };
    if (seen?.status === "connecting") return { state: "connecting", pending: manager.waitForConnection?.(server).then(() => {}, () => {}) };
    return failure(seen?.error);
  }

  async function gateway(ctx: OmpContext): Promise<Gateway> {
    const registry = ctx.modelRegistry, selected = ctx.models ? ctx.models.current() : ctx.model;
    // Prefer the provider lookup: getAll composes the entire bundled catalog.
    const rows = registry?.getProviderModels?.(provider) ?? registry?.getAll?.().filter(m => m.provider === provider) ?? [];
    const off = await setting(host, "disabledProviders");
    const seen = registry?.getProviderDiscoveryState?.(provider);
    const auth = registry?.authStorage, signedIn = auth?.credentials?.hasOAuth?.(provider);
    // Any credential but a sign-in is the key hep's install names. It has no sign-in to renew or to offer.
    const kind = auth?.keys?.source?.(provider)?.kind, key = signedIn === false && kind !== undefined && kind !== "oauth";
    const id = selected?.provider ?? "";
    const facts = {
      id: selected?.id, slugs: rows.map(m => m.id), model: selected && (selected.name || selected.id), ours: id === provider, count: rows.length, key,
      gone: id === provider && rows.length > 0 && !rows.some(m => m.id === selected?.id),
      provider: (await names())?.providerDisplayName?.(id) ?? id,
    };
    const state = (): Gateway["state"] => {
      if (Array.isArray(off) && off.includes(provider)) return "off";
      if (!rows.length && registry?.hasProvider?.(provider) !== true) return "missing";
      if (registry?.isProviderDiscoveryPending?.(provider) || seen?.status === "idle") return "pending";
      if (key) {
        if (seen?.status === "unauthenticated" || /\b40[13]\b/.test(seen?.error ?? "")) return "refused";
        if (seen?.status === "unavailable" || seen?.error) return "unreachable";
        return seen?.stale || seen?.status === "cached" ? "stale" : "ready";
      }
      // The provider says when a renewal failed. Without a stored sign-in there is nothing to renew.
      if (signedIn === false) return "signed_out";
      if (/sign-in could not be renewed|refused the sign-in/.test(seen?.error ?? "")) return "expired";
      if (seen?.status === "unauthenticated") return signedIn ? "expired" : "signed_out";
      if (seen?.status === "unavailable") return "unreachable";
      return seen?.stale || seen?.status === "cached" ? "stale" : "ready";
    };
    return { ...facts, state: state() };
  }
  const live = async (ctx: OmpContext): Promise<Live> => ({ mcp: await mcp(), gateway: await gateway(ctx) });

  const actions: Actions<OmpContext> = {
    live,
    can: (ctx): Can => ({
      mcp: manager?.restartServer !== undefined, gatewayRefresh: ctx.modelRegistry?.refreshDiscoverableProviders !== undefined,
      gatewaySignIn: ctx.modelRegistry?.authStorage?.oauth?.login !== undefined, models: host.setModel !== undefined,
    }),
    async reconnectMcp() {
      const before = await mcp();
      if (before.state === "other" || before.state === "off" || !manager?.restartServer) return before;
      // omp gives no way to stop a reconnect. After Esc its result is only no longer waited for.
      const error = await manager.restartServer(server).then(() => undefined, (e: Error) => e.message);
      const after = await mcp();
      return after.state === "connected" ? after : failure(error);
    },
    async signInMcp(ctx, signal, opened) {
      const oauth = await reauth();
      const auth = ctx.modelRegistry?.authStorage;
      const before = await mcp();
      if (before.state === "other" || before.state === "off") return before;
      if (!manager || !auth || !oauth?.findMcpServerForAuth || !oauth.reauthorizeMcpServer || !oauth.reconnectMcpManagerServer) return { state: "unknown", why: "This omp cannot sign in from here" };
      const found = await oauth.findMcpServerForAuth(server, ctx.cwd, manager, { enableProjectConfig: await setting(host, "mcp.enableProjectConfig") !== false });
      // omp looks in files first: the entry it would sign in has to be ours too.
      if (!found || !ours(found.config)) return { state: "other" };
      try {
        await oauth.reauthorizeMcpServer(server, found, { authStorage: auth, mcpManager: manager, cwd: ctx.cwd, signal, silent: true,
          onAuth({ url }) { opened(url); void browse(url); } });
      } catch {
        // Its message can quote the server. A refusal and a lost connection read the same to the person.
        return { state: "signed_out", why: signal.aborted ? undefined : "The sign-in did not finish" };
      }
      const state = await oauth.reconnectMcpManagerServer(manager, server, found.config);
      // omp hands the new tools to the session just after it connects.
      for (let i = 0; state === "connected" && !tools() && i < 20; i++) await new Promise(resolve => setTimeout(resolve, 100));
      return mcp();
    },
    async refreshModels(ctx) {
      await ctx.modelRegistry?.refreshDiscoverableProviders?.([provider], "online").catch(() => {});
    },
    async signInGateway(ctx, signal, opened) {
      await ctx.modelRegistry!.authStorage!.oauth!.login!(provider, {
        signal, onAuth({ url, instructions }) { opened(url, instructions); void browse(url); },
        onPrompt: () => Promise.reject(new Error("The panel cannot answer this")),
      });
      await (ctx.modelRegistry?.refreshProvider?.(provider, "online") ?? actions.refreshModels!(ctx, signal)).catch(() => {});
    },
    models: ctx => (ctx.modelRegistry?.getProviderModels?.(provider) ?? []).map(m => ({ id: m.id, name: m.name || m.id })),
    async useModel(ctx, id) {
      const model = ctx.modelRegistry?.getProviderModels?.(provider).find(m => m.id === id);
      return model !== undefined && await host.setModel!(model);
    },
    session: ctx => sessionUsage(ctx.sessionManager, provider),
    openPage: browse,
    async terminalCopy(text) {
      const send = (await clipboard())?.copyToClipboard;
      await send?.(text, { terminalOnly: true, passthrough: true });
      return send !== undefined;
    },
  };
  return actions;
}
