import { text, type Live, type Target } from "./panel-state.ts";
import type { Report } from "./report.ts";

export type Session = { cloud?: string; baseUrl?: string; model: string; tools: readonly string[] };
export type Gateways = Record<"prod" | "qa", string>;

// Claude Code gives a mod its tool names, not its MCP servers. A server that waits for sign-in
// lists only its two authentication tools.
function hepm(tools: readonly string[], { plugin, server }: Target) {
  const prefix = `mcp__plugin_${plugin}_hepm__`;
  const names = tools.filter(tool => tool.startsWith(prefix)).map(tool => tool.slice(prefix.length));
  const ready = names.filter(name => name !== "authenticate" && name !== "complete_authentication").length;
  if (ready) return { mcp: `${ready} ${ready === 1 ? "tool" : "tools"} listed`, mcpDetail: "Workspace access is unverified.", mcpReady: true, mcpBlocked: false };
  return names.length
    ? { mcp: "Needs sign-in", mcpDetail: `Authenticate ${server} in /mcp.`, mcpReady: false, mcpBlocked: false, mcpSignIn: true }
    : { mcp: "No tools listed yet", mcpDetail: `Check ${server} in /mcp. It can be connecting, off or failed.`, mcpReady: false, mcpBlocked: false };
}

// The base URL this process uses now: settings files, --settings and the shell already merged.
function gateway({ cloud, baseUrl, model }: Session, { environment }: Target, gateways: Gateways, report: Report) {
  const uses = (env: "prod" | "qa") => Boolean(!cloud && baseUrl && URL.canParse(baseUrl) && new URL(baseUrl).origin === gateways[env]);
  const on = uses(environment), other = environment === "prod" ? "qa" : "prod";
  const name = text(model) || "Unknown model";
  const state = { gatewaySelected: on, gatewayLoaded: on, catalogSize: 0 };
  if (on) return { ...state, model: name, modelDetail: "This session uses hepos Gateway. No inference tested.", gatewayAction: "models" as const };
  if (cloud) return {
    ...state, model: `Uses ${cloud}`, gatewayAction: "inspect" as const, gatewayWarning: report.checks.get("gateway.config")?.state === "ok",
    modelDetail: `This session sends ${name} to ${cloud}, not to hepos Gateway.`,
  };
  if (uses(other)) return {
    ...state, model: `Uses ${other.toUpperCase()}`, gatewayAction: "inspect" as const, gatewayWarning: true,
    modelDetail: `This session sends ${name} to the ${other.toUpperCase()} Gateway. Claude Code has one Gateway for both.`,
  };
  if (report.checks.get("gateway.config")?.state === "ok") return {
    ...state, model: "Not in this session", gatewayAction: "inspect" as const, gatewayWarning: true,
    modelDetail: `hep set it up, but this session sends ${name} elsewhere, as hep claude --direct does on purpose.`,
  };
  return { ...state, model: report.checks.get("gateway.config")?.reason === "not_installed" ? "Not set up" : "Not used here", modelDetail: `Optional. This session uses ${name} without it.`, gatewayAction: "setup" as const };
}

export function readLive(session: Session, target: Target, gateways: Gateways, report: Report): Live {
  return { ...hepm(session.tools, target), ...gateway(session, target, gateways, report) };
}
