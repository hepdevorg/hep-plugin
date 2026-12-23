// What this Claude Code session tells about hepos, from facts the panel read. Nothing here calls Claude Code.
import type { Gateway, Mcp } from "./hub.ts";

export type Gateways = Record<"prod" | "qa", string>;

// Claude Code gives a mod its tool names, not its MCP servers. A server that waits for sign-in lists only its
// two authentication tools.
export function readMcp(tools: readonly string[], prefix: string): Mcp {
  const names = tools.filter(tool => tool.startsWith(prefix)).map(tool => tool.slice(prefix.length));
  const ready = names.filter(name => name !== "authenticate" && name !== "complete_authentication").length;
  return ready ? { state: "connected", tools: ready } : names.length ? { state: "signed_out" } : { state: "unknown", why: "No tools listed yet" };
}

export interface Session {
  model: string;
  // Another cloud that Claude Code sends its models to, whatever the base URL says.
  cloud?: string;
  // The base URL this process uses now: settings files, --settings and the shell already merged.
  baseUrl?: string;
  // The one in the person's own settings, where hep writes it.
  setUp?: string;
  // The hepos models hep listed in the settings.
  models: readonly string[];
  // Its settings get the Gateway's token from hep's sign-in, and from no key.
  login?: boolean;
}
export function readGateway({ model, cloud, baseUrl, setUp, models, login }: Session, env: "prod" | "qa", gateways: Gateways): Gateway {
  const at = (url: string | undefined) => url && URL.canParse(url) ? (["prod", "qa"] as const).find(name => new URL(url).origin === gateways[name]) : undefined;
  const now = cloud ? undefined : at(baseUrl), other = env === "prod" ? "qa" : "prod";
  const facts = { id: model, model: model || undefined, slugs: models, count: models.length, ours: now === env };
  // In use, as the address says. Whether hepos answers there is for hep to find out.
  if (now === env) return { ...facts, login, state: "unchecked" };
  if (now === other) return { ...facts, provider: `hepos ${other.toUpperCase()}`, state: "off", wrong: true,
    why: `This session uses the ${other.toUpperCase()} Gateway. Claude Code has one Gateway for both.` };
  const provider = cloud ?? (baseUrl && !/^https:\/\/api\.anthropic\.com\/?$/.test(baseUrl) ? "another address" : "Anthropic");
  if (at(setUp) === env) return { ...facts, provider, state: "off", why: `hepos is set up, but this session does not use it${cloud ? "" : ", as with hep claude --direct"}.` };
  return { ...facts, count: 0, provider, state: "missing" };
}
