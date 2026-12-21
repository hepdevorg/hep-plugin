import type { Scope, Report } from "./diagnostics.ts";
import { text, type Row, type Screen } from "./panel-view.ts";

export type Live = {
  mcp: string; mcpDetail: string; mcpReady: boolean; mcpBlocked: boolean; mcpDisabled?: boolean;
  mcpPending?: Promise<void>;
  model: string; modelDetail: string; gatewaySelected: boolean; gatewayLoaded: boolean; catalogSize: number;
  gatewayAction?: "models" | "login" | "inspect" | "setup";
};
export type Target = Scope & { provider: string; server: string };
export type Workspace = { id: string; name: string; current: boolean };

export function directory(stdout: string, environment: string): Workspace[] | undefined {
  let data;
  try { data = JSON.parse(stdout); } catch { return; }
  if (data?.env !== environment || !Array.isArray(data.workspaces)) return;
  const result: Workspace[] = [];
  const ids = new Set<string>();
  for (const w of data.workspaces) {
    if (typeof w?.name !== "string" || !text(w.name) || typeof w.current !== "boolean" ||
        typeof w.id !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(w.id) ||
        ids.has(w.id) || /^0{8}-(?:0{4}-){3}0{12}$/.test(w.id)) return;
    ids.add(w.id);
    result.push({ id: w.id, name: text(w.name), current: w.current });
  }
  if (!result.length || result.filter(w => w.current).length === 1) return result;
}

export function flags(scope: Scope) {
  return `--harness ${scope.harness} --env ${scope.environment}` + (scope.profile ? ` --omp-profile ${scope.profile}` : "");
}

export function summarize(target: Target, report: Report, live: Live, workspaces?: Workspace[]): Screen {
  const { environment: env, profile, provider, server } = target;
  const omp = target.harness === "omp";
  const { status, checks } = report;
  const current = workspaces?.find(w => w.current);
  const cli = checks.get("cli.session"), grant = checks.get("cli.workspace"), gateway = checks.get("gateway.workspace");
  const signedOut = cli?.reason === "signed_out";
  const verified = grant?.state === "ok" ? grant.workspace_id : undefined;
  const gatewayId = gateway?.state === "ok" ? gateway.workspace_id : undefined;
  const hasChoice = current && workspaces && workspaces.length > 1;
  const conflict = Boolean(verified && gatewayId && verified !== gatewayId);
  const name = (id: string) => {
    const entry = workspaces?.find(w => w.id === id);
    return entry ? `${entry.name} · ${id.slice(-8)}` : id;
  };
  const terminal = status === "unsupported" ? `hep status --env ${env}` : `hep doctor ${flags(target)}`;
  const session = verified ? "Verified" : signedOut ? "Signed out" : cli?.state === "unavailable" ? "Credential unreadable" : grant?.state === "failed" ? "Access denied" :
    grant?.state === "unavailable" ? "Verification unavailable" : cli?.state === "ok" ? "Credential stored" : "Not checked";
  const problems = { missing: "hep not found", unsupported: "Limited checks", incompatible: "Incompatible report", failed: "Check failed", cancelled: "Canceled" };
  const problem = status === "ok" ? undefined : problems[status];
  const evidence = (...ids: string[]) => ids.flatMap(id => {
    const check = checks.get(id);
    if (!check) return [];
    const age = check.age_seconds === undefined ? "" : ` · ${check.age_seconds}s ago`;
    return [`${id} · ${check.reason.replaceAll("_", " ")} (${check.source}${age})`];
  });
  const config = checks.get("gateway.config");
  const registry = checks.get("registry.installs"), brain = checks.get("brain.config"), render = checks.get("brain.render");
  const login = omp ? `/login ${provider}` : "/login";
  const picker = omp ? "/switch" : "/model";
  const restart = omp ? `Restart with omp --profile ${profile} for a changed module. /reload only refreshes context.` : "Reload Pi when idle. The QA and production packages share one Git identity.";
  const install = `hep install gateway ${flags(target)} --dry-run`;
  const test = omp ? `/mcp test ${server}` : "/mcp";
  const command = live.mcpBlocked ? (omp ? "/mcp list" : "/mcp") : test;
  const modelAction = live.gatewayAction ?? (live.catalogSize ? "models" : live.gatewayLoaded ? "inspect" : "setup");
  const installed = registry?.reason === "installed";
  const configured = brain?.state === "ok";
  const blocked = conflict || checks.get("gateway.comparison")?.reason === "workspace_mismatch";
  const rows: Row[] = [
    {
      label: "Workspace", value: current ? name(current.id) : verified ?? (workspaces ? "No memberships" : "Not verified"),
      action: hasChoice ? "Switch" : "Verify",
      detail: current ? "Switching affects every CLI terminal here, not Gateway or hepm." : "Check CLI access and list workspaces. No model call or sign-in.",
      evidence: [current ? `CLI: ${current.name} · ${current.id}` : `Terminal: hep workspaces list --env ${env} --json`,
        "Verify contacts Accounts and any CLI-managed Gateway. It cannot verify an independent hepm grant.", ...evidence("cli.workspace", "gateway.comparison")],
    },
    {
      label: "CLI", value: problem ?? session, warning: !!problem || signedOut || cli?.state === "unavailable" || grant?.state === "failed",
      action: problem || signedOut ? "Terminal" : "Verify",
      detail: status === "unsupported" ? `Check ${omp ? `omp profile ${profile}` : "Pi"} with ${terminal}` :
        problem ? "Use a current hep CLI for local checks. Native hepm works independently." : signedOut ? "Sign in privately in a terminal. Never paste a code into chat." :
        verified ? "Accounts verified this CLI workspace." : "Verify the CLI workspace before changing settings.",
      evidence: [status === "missing" ? "Install: https://github.com/hepdevorg/hep-cli/releases/latest" : `Terminal: ${signedOut ? `hep login --env ${env}` : terminal}`,
        ...evidence("cli.session", "cli.workspace")],
    },
    {
      label: "Gateway", value: blocked ? "Different workspace" : live.model, warning: blocked || config?.reason === "configuration_changed", reload: !omp,
      action: blocked ? "Review" : { models: "Models", login: "Sign in", inspect: "Inspect", setup: "Setup" }[modelAction],
      detail: conflict ? `Gateway: ${name(gatewayId!)}. CLI: ${name(verified!)}.` :
        modelAction === "setup" ? `Preview the ${provider} extension before installing. ${live.modelDetail}` : live.modelDetail,
      command: blocked ? undefined : modelAction === "models" ? picker : modelAction === "login" ? login : undefined,
      evidence: [blocked ? "Switch only the CLI workspace or review this provider's own sign-in. Do not reinstall." :
        modelAction === "models" ? `${picker} · Choose ${provider}. Listing is not proof of a successful turn.` :
        modelAction === "login" ? `${login} · Choose ${provider} only if sign-in is required.` :
        modelAction === "inspect" ? `Check ${provider} in ${picker} and refresh. Do not reauthorize on a timeout.` : `Preview in a terminal: ${install}`,
        ...(modelAction === "setup" && !blocked ? ["Review the target and any conflicts before replacing --dry-run with --yes.", restart, `After loading: ${login} for ${provider}, then ${picker}.`] : []),
        ...(gatewayId ? [`Gateway ID: ${gatewayId}`] : ["Gateway workspace not verified in this session."]),
        ...evidence("gateway.config", "gateway.session", "gateway.workspace", "gateway.catalog")],
    },
    {
      label: "hepm", value: live.mcp, detail: live.mcpDetail, action: live.mcpBlocked ? "Inspect" : omp ? "Test" : "Inspect",
      command: live.mcpDisabled ? undefined : command, warning: live.mcpBlocked,
      evidence: live.mcpDisabled ? ["Terminal: pi", `Check ${server} in /mcp in the new session.`] :
        [command, `${server} · Tool discovery does not verify workspace access.`, live.mcpBlocked ? "Review disabled or competing entries before signing in." :
        omp ? `Only if the live test requests sign-in: /mcp reauth ${server}` : `Only if authentication is required: /mcp login ${server}`],
    },
    {
      label: "Registry", value: installed ? "Install recorded" : registry?.reason === "empty" ? "No installs" : registry?.state === "pending" ? "Incomplete install" : "Not checked",
      action: blocked ? "Paused" : "Browse", detail: blocked ? "Resolve the workspace conflict first." : `Use the terminal picker for ${omp ? "agents" : "skills"} only. No automatic install.`,
      evidence: [...(blocked ? [] : [`Terminal: hep install registry ${flags(target)}`, "Choose only approved items. Review sources and revisions before confirming."]), ...evidence("registry.installs", "registry.loaded")],
    },
    {
      label: "Brain", value: configured ? render?.reason === "managed_block_present" ? "Guidance rendered" : "Check output" : brain?.reason === "not_configured" ? "Not configured" : "Not checked",
      action: blocked ? "Paused" : "Review", detail: blocked ? "Resolve the workspace conflict first." : configured ? "Check this checkout before updating shared guidance." : "Optional project guidance. Setup requires a project slug.",
      evidence: [...(blocked ? [] : configured ? [`Terminal: hep brain sync --check --env ${env}`, `Preview: hep brain sync --dry-run --env ${env}`, "Reload context after applying reviewed changes."] : [`Terminal: hep brain init --project <slug> --env ${env}`, "Confirm this checkout and replace <slug> with the intended project."]), ...evidence("brain.config", "brain.render")],
    },
  ];
  return { title: "hepos", scope: `${omp ? "omp" : "Pi"} · ${env.toUpperCase()}${profile ? ` · ${profile}` : ""}`, rows };
}
