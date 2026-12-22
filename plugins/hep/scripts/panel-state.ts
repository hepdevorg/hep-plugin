// What a hepos panel shows and asks, in every harness: only the drawing and the live state are each
// harness's own. No runtime import: Claude Code loads this file into a mod, which has no Node.js.
import type { Report, Result, Scope } from "./report.ts";

export type Live = {
  mcp: string; mcpDetail: string; mcpReady: boolean; mcpBlocked: boolean; mcpDisabled?: boolean; mcpSignIn?: boolean;
  mcpPending?: Promise<void>;
  model: string; modelDetail: string; gatewaySelected: boolean; gatewayLoaded: boolean; catalogSize: number;
  gatewayAction?: "models" | "login" | "inspect" | "setup"; gatewayWarning?: boolean;
};
// plugin is the plugin's name in its marketplace, where the harness has one row for updates.
export type Target = Scope & { provider: string; server: string; plugin?: string };
export type Workspace = { id: string; name: string; current: boolean };
export type Updates = { hep?: string; checked?: boolean; newHep?: string; plugin?: string; newPlugin?: string };
export type Row = {
  label: string; value: string; detail: string; action: string;
  warning?: boolean; evidence: string[]; command?: string; reload?: boolean;
};
export type Screen = { title: string; scope: string; rows: Row[]; notice?: string };

export const sections = ["doctor", "setup", "workspace", "registry", "brain"];

// Host text can contain control strings, directional overrides or newlines. Keep grapheme joins.
const sequences = /(?:\x1b\]|\x9d)[^\x07\x1b\x9c]*(?:\x07|\x1b\\|\x9c)?|(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]?|\x1b[ -/]*[0-~]?/g;
export function text(s: string) {
  return s.replace(sequences, "").replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, " ").trim();
}

// How many terminal cells a text takes: each harness measures it its own way.
export type Cells = (s: string) => number;
const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export const graphemes = (s: string) => Array.from(segments.segment(s), part => part.segment);
export function fit(s: string, width: number, cells: Cells) {
  if (width <= 0) return "";
  if (cells(s) <= width) return s;
  let left = "", right = "";
  const parts = graphemes(s);
  let room = width - 1;
  for (let i = parts.length - 1; i >= 0; i--) {
    const w = cells(parts[i]!);
    if (room - w < width * .6) break;
    right = parts[i]! + right;
    room -= w;
  }
  for (const part of parts) {
    room -= cells(part);
    if (room < 0) break;
    left += part;
  }
  return left + "…" + right;
}
export function wrap(value: string, width: number, cells: Cells) {
  const lines: string[] = [];
  let line = "", used = 0;
  for (const word of value.split(" ")) {
    if (line && used + 1 + cells(word) > width) {
      lines.push(line); line = ""; used = 0;
    }
    if (line) { line += " "; used++; }
    if (cells(word) <= width) { line += word; used += cells(word); continue; }
    for (const segment of graphemes(word)) {
      const n = cells(segment);
      if (used + n > width) { lines.push(line); line = ""; used = 0; }
      line += segment; used += n;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// The only other hep commands a panel runs, and how long it waits for each.
export const hepCommands = {
  list: (env: string) => ({ args: ["workspaces", "list", "--json", "--env", env], timeout: 5000 }),
  use: (env: string, id: string) => ({ args: ["workspaces", "use", id, "--env", env], timeout: 6000 }),
  version: { args: ["version", "--json", "--check"], timeout: 5000 },
};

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

// Only version numbers leave hep's answer: never its upgrade command.
const release = /^v?\d+\.\d+\.\d+$/;
export function hepVersion({ code, stdout }: Result): Updates {
  let data;
  try { data = code === 0 ? JSON.parse(stdout) : undefined; } catch { /* no version */ }
  const version = (value: unknown) => typeof value === "string" && release.test(value) ? value : undefined;
  const latest = version(data?.latest);
  return { hep: version(data?.version), checked: latest !== undefined, newHep: data?.update_available === true ? latest : undefined };
}

// The session start keeps "<epoch> <plugin release> <hep release>" of its last check.
export function newerPlugin(current: string, cached: string): string | undefined {
  const latest = cached.trim().split(" ")[1] ?? "";
  if (release.test(latest) && latest.localeCompare(current, "en", { numeric: true }) > 0) return latest;
}

export const verifyQuestion = (env: string) => ({
  title: `Verify ${env.toUpperCase()} workspace access?`,
  detail: "Read Accounts memberships and CLI-managed Gateway access. No model request or sign-in.",
});
export const switchTitle = (env: string) => `Switch CLI workspace · ${env.toUpperCase()}`;
export const switchDetail = (env: string, from: Workspace, to: Workspace) => [
  `From ${from.name} (${from.id})`, `To ${to.name} (${to.id})`,
  `Changes every ${env.toUpperCase()} CLI terminal. Gateway and hepm keep their grants.`,
];

// The same switch as one question. room is the most cells a name may take: names shorten, never the
// effect. A name that then reads like another workspace's gets its short ID.
export function switchQuestion(env: string, workspaces: Workspace[], to: Workspace, room: number, cells: Cells) {
  const names = workspaces.map(w => ({ id: w.id, name: fit(w.name, room, cells) }));
  const label = (id: string) => {
    const { name } = names.find(w => w.id === id)!;
    return names.some(w => w.id !== id && w.name === name) ? `${name} · ${id.slice(-8)}` : name;
  };
  return `Switch every ${env.toUpperCase()} CLI terminal from ${label(workspaces.find(w => w.current)!.id)} to ${label(to.id)}?`;
}
export const switchEffect = "Gateway and hepm keep their own workspace.";

// A listing counts only when Doctor verified the same current workspace. expected is the one a switch chose.
export function verified(report: Report, values: Workspace[] | undefined, expected?: string): { workspaces?: Workspace[]; notice?: string } {
  const current = values?.find(w => w.current)?.id;
  const grant = report.checks.get("cli.workspace");
  const trusted = values?.length && !(grant?.workspace_id && current !== grant.workspace_id) && grant?.state !== "stale";
  const workspaces = trusted ? values : undefined;
  if (expected) return { workspaces, notice: trusted && current === expected ? "CLI workspace changed · Recheck other grants" : "Switch unverified · Check before retrying" };
  return { workspaces, notice: !values ? "Workspace list unavailable" : !values.length ? "No workspace memberships" : trusted ? undefined : "Workspace changed · Verify again" };
}

// What a verification said about workspaces is no longer known once a switch may have happened.
export function forget({ status, checks }: Report): Report {
  return { status, checks: new Map([...checks].filter(([id]) => !/^(?:cli\.(?!session$)|gateway\.(?!config$))/.test(id))) };
}

// Nothing moved between the question and the answer.
export function sameChoice(before: Workspace[], fresh: Workspace[] | undefined, choice: Workspace) {
  return Boolean(fresh?.some(w => w.current && before.some(old => old.current && w.id === old.id)) &&
    fresh.some(w => w.id === choice.id && w.name === choice.name));
}

// The Gateway row asks for a review only when its workspace is not the CLI's.
export const conflicted = (rows: Row[]) => rows[2]!.action === "Review";

// The one row a panel opens on: the section asked for, or the first repair.
export function firstRow(section: string, rows: Row[], live: Live) {
  if (conflicted(rows)) return 2;
  return section === "workspace" ? 0 : section === "registry" ? 4 : section === "brain" ? 5 :
    rows[1]!.warning ? 1 : !live.mcpReady ? 3 : !live.gatewayLoaded ? 2 : 0;
}

export function summary({ scope, rows }: Screen) {
  return [scope, ...rows.map(r => `${r.label}: ${r.value}`), rows[1]!.evidence[0]].join("\n");
}

export function flags(scope: Scope) {
  return `--harness ${scope.harness} --env ${scope.environment}` + (scope.profile ? ` --omp-profile ${scope.profile}` : "");
}

// The harness's own names and commands. Everything the rows say about hep is shared.
function words({ harness, profile, provider, server }: Target) {
  switch (harness) {
  case "omp": return {
    name: "omp", scope: `omp profile ${profile}`, login: `/login ${provider}`, picker: "/switch",
    mcp: "Test", mcpCommand: `/mcp test ${server}`, mcpList: "/mcp list",
    mcpSignIn: `Only if the live test requests sign-in: /mcp reauth ${server}`,
    module: `Preview the ${provider} extension before installing. `,
    installed: [
      `Restart with omp --profile ${profile} for a changed module. /reload only refreshes context.`,
      `After loading: /login ${provider} for ${provider}, then /switch.`,
    ],
    kinds: "agents only",
  };
  case "pi": return {
    name: "Pi", scope: "Pi", login: "/login", picker: "/model",
    mcp: "Inspect", mcpCommand: "/mcp", mcpList: "/mcp",
    mcpSignIn: `Only if authentication is required: /mcp login ${server}`,
    module: `Preview the ${provider} extension before installing. `,
    installed: [
      "Reload Pi when idle. The QA and production packages share one Git identity.",
      `After loading: /login for ${provider}, then /model.`,
    ],
    kinds: "skills only",
  };
  case "claude-code": return {
    name: "Claude Code", scope: "Claude Code", login: undefined, picker: "/model",
    mcp: "Inspect", mcpCommand: "/mcp", mcpList: "/mcp",
    mcpSignIn: `Only if sign-in is required: select ${server} in /mcp and choose Authenticate.`,
    module: "",
    installed: ["Claude Code applies changed settings by itself. Then choose a model in /model.", "Restart Claude Code only if this row still says Not set up."],
    kinds: "skills and agents",
  };
  }
}

function brainAccess(report: Report): Pick<Row, "value" | "detail" | "warning"> | undefined {
  switch (report.checks.get("brain.access")?.reason) {
  case "preapproved": return { value: "Allowed in your settings", detail: "Your user settings allow Brain reads. Project or organization rules can differ." };
  case "approval_required": return { value: "Not allowed in advance", detail: "Your user settings do not allow Brain reads in advance. Project or organization rules can differ." };
  case "restricted_by_rule": return { value: "Reads limited", detail: "A deny or ask rule in your own settings covers Brain reads. hep leaves it alone." };
  case "configuration_changed": return { value: "Read access changed", detail: "Rules that hep added are gone from your settings.", warning: true };
  case "install_incomplete": return { value: "Incomplete install", detail: "Run the Brain install again to finish it.", warning: true };
  }
}

function updatesRow({ environment, plugin }: Target, { hep, checked, newHep, plugin: loaded, newPlugin }: Updates): Row {
  const update = `/plugin update ${plugin}@hepos`;
  return {
    label: "Updates",
    value: newPlugin && newHep ? `Plugin ${newPlugin} and hep ${newHep}` : newPlugin ? `Plugin ${newPlugin} available` :
      newHep ? `hep ${newHep} available` : hep && checked ? `hep ${hep} is current` : "Not checked",
    action: "Review", command: newPlugin ? update : undefined,
    detail: "A plugin update needs /reload-plugins. Settings that hep changes do not.",
    evidence: [
      `Plugin: ${loaded ? `${loaded} loaded` : `${plugin} follows main`}. Update with ${update}, then /reload-plugins.`,
      `hep: ${hep ?? "version unknown"}. Upgrade in a terminal: https://github.com/hepdevorg/hep-cli#install`,
      `Settings: Claude Code applies hep install changes to this session. A new default model needs /model or a new session.`,
      ...(environment === "prod" ? ["The session start looks for a new plugin release once a day."] : []),
    ],
  };
}

export function summarize(target: Target, report: Report, live: Live, workspaces?: Workspace[], updates?: Updates): Screen {
  const { environment: env, profile, provider, server } = target;
  const harness = words(target);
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
  const install = `hep install gateway ${flags(target)} --dry-run`;
  const command = live.mcpBlocked ? harness.mcpList : harness.mcpCommand;
  const modelAction = live.gatewayAction ?? (live.catalogSize ? "models" : live.gatewayLoaded ? "inspect" : "setup");
  const installed = registry?.reason === "installed";
  const configured = brain?.state === "ok";
  const guidance = configured ? render?.reason === "managed_block_present" ? "Guidance rendered" : "Check output" : brain?.reason === "not_configured" ? "Not configured" : "Not checked";
  const access = target.harness === "claude-code" ? brainAccess(report) : undefined;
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
      detail: status === "unsupported" ? `Check ${harness.scope} with ${terminal}` :
        problem ? "Use a current hep CLI for local checks. Native hepm works independently." : signedOut ? "Sign in privately in a terminal. Never paste a code into chat." :
        verified ? "Accounts verified this CLI workspace." : "Verify the CLI workspace before changing settings.",
      evidence: [status === "missing" ? "Install: https://github.com/hepdevorg/hep-cli/releases/latest" : `Terminal: ${signedOut ? `hep login --env ${env}` : terminal}`,
        ...evidence("cli.session", "cli.workspace")],
    },
    {
      label: "Gateway", value: blocked ? "Different workspace" : live.model, warning: blocked || config?.reason === "configuration_changed" || live.gatewayWarning, reload: target.harness === "pi",
      action: blocked ? "Review" : { models: "Models", login: "Sign in", inspect: "Inspect", setup: "Setup" }[modelAction],
      detail: conflict ? `Gateway: ${name(gatewayId!)}. CLI: ${name(verified!)}.` :
        modelAction === "setup" ? harness.module + live.modelDetail : live.modelDetail,
      command: blocked ? undefined : modelAction === "models" ? harness.picker : modelAction === "login" ? harness.login : undefined,
      evidence: [blocked ? "Switch only the CLI workspace or review this provider's own sign-in. Do not reinstall." :
        modelAction === "models" ? `${harness.picker} · Choose ${target.harness === "claude-code" ? "a model" : provider}. Listing is not proof of a successful turn.` :
        modelAction === "login" ? `${harness.login} · Choose ${provider} only if sign-in is required.` :
        modelAction === "setup" ? `Preview in a terminal: ${install}` :
        target.harness === "claude-code" ? "Terminal: claude starts a session with your settings. /status shows which settings this one uses." :
        `Check ${provider} in ${harness.picker} and refresh. Do not reauthorize on a timeout.`,
        ...(modelAction === "setup" && !blocked ? ["Review the target and any conflicts before replacing --dry-run with --yes.", ...harness.installed] : []),
        ...(gatewayId ? [`Gateway ID: ${gatewayId}`] : ["Gateway workspace not verified in this session."]),
        ...evidence("gateway.config", "gateway.session", "gateway.workspace", "gateway.catalog")],
    },
    {
      label: "hepm", value: live.mcp, detail: live.mcpDetail, action: live.mcpBlocked ? "Inspect" : live.mcpSignIn ? "Sign in" : harness.mcp,
      command: live.mcpDisabled ? undefined : command, warning: live.mcpBlocked || live.mcpSignIn,
      evidence: live.mcpDisabled ? ["Terminal: pi", `Check ${server} in /mcp in the new session.`] :
        [command, `${server} · Tool discovery does not verify workspace access.`,
          ...(live.mcpSignIn ? [] : [live.mcpBlocked ? "Review disabled or competing entries before signing in." : harness.mcpSignIn])],
    },
    {
      label: "Registry", value: installed ? "Install recorded" : registry?.reason === "empty" ? "No installs" : registry?.state === "pending" ? "Incomplete install" : "Not checked",
      action: blocked ? "Paused" : "Browse", detail: blocked ? "Resolve the workspace conflict first." : `Use the terminal picker for ${harness.kinds}. No automatic install.`,
      evidence: [...(blocked ? [] : [`Terminal: hep install registry ${flags(target)}`, "Choose only approved items. Review sources and revisions before confirming."]), ...evidence("registry.installs", "registry.loaded")],
    },
    {
      label: "Brain", value: access?.value ?? guidance, warning: access?.warning,
      action: blocked ? "Paused" : "Review", detail: blocked ? "Resolve the workspace conflict first." : access ? `${access.detail} This checkout: ${guidance.toLowerCase()}.` :
        configured ? "Check this checkout before updating shared guidance." : "Optional project guidance. Setup requires a project slug.",
      evidence: [...(blocked ? [] : [
        ...(access && !["preapproved", "restricted_by_rule"].includes(checks.get("brain.access")!.reason) ? [`Allow four Brain reads, preview first: hep install brain ${flags(target)} --dry-run`, "Claude Code asks before other reads. An unattended run refuses them."] : []),
        ...(configured ? [`Terminal: hep brain sync --check --env ${env}`, `Preview: hep brain sync --dry-run --env ${env}`, "Reload context after applying reviewed changes."] : [`Terminal: hep brain init --project <slug> --env ${env}`, "Confirm this checkout and replace <slug> with the intended project."]),
      ]), ...evidence("brain.config", "brain.render", ...(access ? ["brain.access"] : []))],
    },
    ...(target.harness === "claude-code" ? [updatesRow(target, updates ?? {})] : []),
  ];
  return { title: "hepos", scope: `${harness.name} · ${env.toUpperCase()}${profile ? ` · ${profile}` : ""}`, rows };
}
