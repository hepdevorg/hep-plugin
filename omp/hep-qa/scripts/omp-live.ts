// omp 19.8.6 exposes the session's tool registry, not MCPManager. A registered
// tool can outlive a failed reconnect; it proves neither sign-in nor identity.
interface Host {
  getAllTools?(): readonly { name: string; mcpServerName?: string }[];
  getActiveTools?(): readonly string[];
  pi?: { settings?: unknown };
}

interface Model {
  provider: string;
  id: string;
}

interface Context {
  model?: Model;
  modelRegistry?: {
    getProviderModels?(provider: string): readonly Model[];
    getAll?(): readonly Model[];
    hasProvider?(provider: string): boolean;
    getProviderDiscoveryState?(provider: string): { status: string; stale: boolean } | undefined;
    isProviderDiscoveryPending?(provider: string): boolean;
    refreshDiscoverableProviders?(providers: string[], strategy: "online"): Promise<void>;
  };
}

interface Settings {
  allowed: unknown;
  threshold: unknown;
  evalNamespaces: unknown;
  disabledProviders: unknown;
}

// The host resolves this subpath only inside omp. A static import breaks
// standalone Node and embedders that expose only the tool and model APIs.
async function readSettings(scope: unknown): Promise<Settings | undefined> {
  const path = "@oh-my-pi/pi-coding-agent/config/registry";
  if (!scope) return;
  const registry = await import(path).catch(() => undefined);
  if (!registry) return;
  const get = (id: string): unknown => registry.lookup(id)?.get(scope);
  return {
    allowed: get("mcp.allowedServers"),
    threshold: get("mcp.namespaceThreshold"),
    evalNamespaces: get("mcp.evalNamespaces"),
    disabledProviders: get("disabledProviders"),
  };
}

function tools(host: Host, server: string, conflict: boolean, settings?: Settings) {
  const result = (mcp: string, mcpDetail: string, mcpReady = false, mcpBlocked = false) =>
    ({ mcp, mcpDetail, mcpReady, mcpBlocked });
  if (conflict) return result("Server conflict", "Check the server in /mcp before signing in.", false, true);
  const allowed = settings?.allowed;
  if (Array.isArray(allowed) && allowed.length && !allowed.includes(server)) {
    return result("Disabled for session", "The MCP allow-list excludes this server. Check --only-mcp.", false, true);
  }
  const all = host.getAllTools?.();
  if (!all) return result("Discovery unknown", "This session does not expose its tool registry.");
  // Names are sanitized and truncated, so only match the original server ID.
  const active = host.getActiveTools?.();
  let count = 0;
  let enabled = 0;
  for (const tool of all) {
    if (tool.mcpServerName !== server) continue;
    count++;
    if (active?.includes(tool.name)) enabled++;
  }
  if (!count) {
    return result("No tools listed yet", `Test ${server} before signing in. Discovery may be pending.`);
  }
  if (!active) return result(`${count} discovered`, "Tool visibility is unknown. Discovery may be cached.");
  if (!enabled) return result("Tools hidden", `${count} discovered, none enabled. Check tool selection before sign-in.`, false, true);

  // getActiveTools includes enabled bash commands and eval methods, not just
  // top-level names. The threshold is strictly greater-than, after selection.
  const threshold = settings?.threshold;
  const grouped = typeof threshold === "number" ? threshold > 0 && enabled > threshold : enabled > 12;
  const namespaced = grouped || (settings?.evalNamespaces === true && active.includes("eval"));
  const label = namespaced ? (settings ? "namespaced" : "namespace likely") : "enabled";
  const hidden = count > enabled ? `${count - enabled} hidden. ` : "";
  return result(`${enabled} ${label}`, `${hidden}Tool discovery may be cached. Sign-in and workspace are unverified.`, true);
}

function models(ctx: Context, provider: string, settings?: Settings) {
  const registry = ctx.modelRegistry;
  const selected = ctx.model;
  const gatewaySelected = selected?.provider === provider;
  const disabled = settings?.disabledProviders;
  const blocked = Array.isArray(disabled) && disabled.includes(provider);
  // Prefer the provider lookup: getAll composes the entire bundled catalog.
  const catalog = registry?.getProviderModels?.(provider) ?? registry?.getAll?.();
  let catalogSize = 0;
  let listed = false;
  for (const row of catalog ?? []) {
    if (row.provider !== provider) continue;
    catalogSize++;
    if (gatewaySelected && row.id === selected.id) listed = true;
  }
  const gatewayLoaded = !blocked && (catalogSize > 0 || registry?.hasProvider?.(provider) === true);
  const discovery = registry?.getProviderDiscoveryState?.(provider);
  const pending = registry?.isProviderDiscoveryPending?.(provider) || discovery?.status === "idle";
  const stale = discovery?.stale || discovery?.status === "cached";
  let model: string;
  if (blocked) model = "Provider disabled";
  else if (discovery?.status === "unauthenticated") model = "Catalog needs sign-in";
  else if (pending) model = "Catalog pending";
  else if (discovery?.status === "unavailable") model = "Catalog unavailable";
  else if (catalogSize) model = `${catalogSize} ${stale ? "cached" : "listed"}${gatewaySelected ? " · selected" : ""}`;
  else if (!catalog) model = "Catalog unknown";
  else if (gatewayLoaded) model = "No models listed";
  else model = "Provider not loaded";

  const selection = !selected ? "No model selected." : !gatewaySelected ? "Another provider selected."
    : catalog && !listed ? "Selected model not listed." : "Gateway selected.";
  const cache = catalogSize && (pending || discovery?.status === "unavailable" || discovery?.status === "unauthenticated")
    ? `${catalogSize} listed, possibly stale. ` : "";
  const modelDetail = `${selection} ${cache}No inference tested.`;
  const gatewayAction = blocked || pending || discovery?.status === "unavailable" ? "inspect" as const
    : discovery?.status === "unauthenticated" ? "login" as const : undefined;
  return { model, modelDetail, gatewaySelected, catalogSize, gatewayLoaded, gatewayAction };
}

export async function readLive(host: Host, ctx: Context, provider: string, server: string, _url: string, conflict: boolean) {
  const settings = await readSettings(host.pi?.settings);
  return { ...tools(host, server, conflict, settings), ...models(ctx, provider, settings) };
}
