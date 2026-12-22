// What the omp and Pi panel says. Facts come in, rows go out: nothing here runs or draws anything.
import { flags, text, type Target, type Workspace } from "./panel-state.ts";
import type { Report } from "./report.ts";
import type { SessionUsage } from "./session-usage.ts";

// wait is work for the person, warn and bad are connections to repair, note is a choice, off says nothing is known.
export type Tone = "ok" | "wait" | "warn" | "bad" | "note" | "off" | "busy";
export type Group = "spend" | "needs" | "glance" | "connections";
export interface Item {
  id: string; label: string; value: string; tone: Tone;
  // The value where the whole one does not fit.
  brief?: string; group: Group; detail: string;
  // What Enter does. Without it Enter shows the facts.
  action?: string;
  facts?: string[];
  // What to put in the prompt where the harness gives the panel no way to do it.
  command?: string;
  // The name of the limit the spending runs against.
  limit?: string;
  // The budget under the spending, as a bar and in words.
  meter?: { percent: number; text: string; brief: string };
  // What the harness counted in this session, never added to the Gateway's amounts above it.
  session?: { used: string[]; apart?: string };
}
// start is the row to focus: the first that needs the person, or else the spending on top.
export interface Hub { env: string; scope: string; headline: string; tone: Tone; items: Item[]; start: string; notice?: string }

export interface Mcp {
  state: "connected" | "connecting" | "signed_out" | "failed" | "off" | "other" | "unknown";
  tools?: number;
  hidden?: number;
  why?: string;
  pending?: Promise<void>;
}
export interface Gateway {
  model?: string;
  provider?: string;
  ours: boolean;
  // The hepos model in use is not on the list any more.
  gone?: boolean;
  // hep set it up with a workspace key: there is no sign-in to offer.
  key?: boolean;
  count: number;
  state: "ready" | "stale" | "pending" | "signed_out" | "expired" | "refused" | "unreachable" | "off" | "missing";
}
export interface Live { mcp: Mcp; gateway: Gateway }
// The next steps this harness lets the panel take. A row without one prepares its command.
export interface Can { mcp: boolean; gatewayRefresh: boolean; gatewaySignIn: boolean; models: boolean }

type Section<T> = ({ state: "ok" } & T) | { state: "signed_out" | "unsupported" | "unavailable" };
export interface Link { title: string; url?: string; note?: string }
export interface Overview {
  at: number;
  workspace?: { id: string; name: string };
  spending?: Section<{ today?: number; month?: number; unpriced?: number; openToday: boolean; budgets: { name: string; own: boolean; period?: string; used: number; least: boolean; limit?: number; resets?: string }[]; url?: string }>;
  approvals?: Section<{ waiting?: number; more: boolean; items: Link[]; url?: string }>;
  brain?: Section<{ entries?: number; attention?: number; changed?: number; more: boolean; project?: { slug: string; exists: boolean }; url?: string }>;
  todo?: Section<{ decisions?: number; more: boolean; all: boolean; items: Link[]; url?: string }>;
}

const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
const usd = (value: unknown) => typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : undefined;
const words = (value: unknown, size = 120) => typeof value === "string" ? text(value).slice(0, size) : "";
// Titles and addresses come from other people: only a hepos page can be opened from here.
const link = (value: unknown) => {
  if (typeof value !== "string" || !URL.canParse(value)) return;
  const { protocol, hostname, username, href } = new URL(value);
  if (protocol === "https:" && !username && hostname.endsWith(".hep.dev")) return href;
};
// The shape hep promises, with every value still to be checked.
type Maybe<K extends string> = { [key in K]?: unknown };
type WireLink = Maybe<"id" | "title" | "project" | "url"> | null;
interface Wire extends Maybe<"schema" | "env"> {
  workspace?: Maybe<"id" | "name">;
  spending?: Maybe<"state" | "today_usd" | "month_usd" | "unpriced_requests" | "today_unpriced_requests" | "url"> & { budgets?: (Maybe<"name" | "kind" | "period" | "used_percent" | "limit_usd" | "unpriced_requests" | "resets_at"> | null)[] };
  approvals?: Maybe<"state" | "waiting" | "more" | "url"> & { items?: WireLink[] };
  brain?: Maybe<"state" | "entries" | "needs_attention" | "changed_7d" | "changed_7d_more" | "url"> & { project?: Maybe<"slug" | "exists"> };
  todo?: Maybe<"state" | "scope" | "decisions" | "more" | "url"> & { items?: WireLink[] };
}
function links(items: WireLink[] | undefined): Link[] {
  const result: Link[] = [];
  for (const item of Array.isArray(items) ? items.slice(0, 5) : []) {
    const url = link(item?.url), title = words(item?.title) || words(item?.id);
    if (title) result.push({ title, url, note: words(item?.project, 40) || words(item?.id, 40) || undefined });
  }
  return result;
}

const periods: Record<string, string | undefined> = { day: "daily", week: "weekly", month: "monthly", lifetime: "total" };
// hep overview v1. A section counts only with a known state, and a number only when it was read.
export function readOverview(stdout: string, env: string, now: number): Overview | undefined {
  let data: Wire | null;
  try { data = JSON.parse(stdout); } catch { return; }
  if (data?.schema !== "hep.overview/v1" || data.env !== env) return;
  const section = <V extends Maybe<"state">, T>(value: V | undefined, ok: (value: V) => T): Section<T> | undefined => {
    const silent = (["signed_out", "unsupported", "unavailable"] as const).find(state => state === value?.state);
    if (silent) return { state: silent };
    if (value?.state === "ok") return { state: "ok", ...ok(value) };
  };
  const id = words(data.workspace?.id), name = words(data.workspace?.name, 60);
  return {
    at: now,
    workspace: id ? { id, name: name || id } : undefined,
    spending: section(data.spending, s => {
      const budgets = [];
      for (const b of Array.isArray(s.budgets) ? s.budgets.slice(0, 5) : []) {
        if (typeof b?.used_percent !== "number" || !(b.used_percent >= 0) || !words(b.name)) continue;
        const own = b.kind === "own", resets = new Date(typeof b.resets_at === "string" ? b.resets_at : NaN);
        budgets.push({ name: words(b.name, 40), own, period: periods[words(b.period)], used: Math.round(b.used_percent), least: !!count(b.unpriced_requests), limit: own ? usd(b.limit_usd) : undefined,
          resets: Number.isFinite(resets.getTime()) ? resets.toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" }) : undefined });
      }
      return { today: usd(s.today_usd), month: usd(s.month_usd), unpriced: count(s.unpriced_requests), openToday: !!count(s.today_unpriced_requests), budgets, url: link(s.url) };
    }),
    approvals: section(data.approvals, a => ({ waiting: count(a.waiting), more: a.more === true, items: links(a.items), url: link(a.url) })),
    brain: section(data.brain, b => {
      const slug = words(b.project?.slug, 63), exists = b.project?.exists;
      return { entries: count(b.entries), attention: count(b.needs_attention), changed: count(b.changed_7d), more: b.changed_7d_more === true, url: link(b.url),
        project: slug && typeof exists === "boolean" ? { slug, exists } : undefined };
    }),
    todo: section(data.todo, t => ({ decisions: count(t.decisions), more: t.more === true, all: t.scope === "workspace", items: links(t.items), url: link(t.url) })),
  };
}

// A hep that has an overview but gave none this time.
export const unanswered = (at: number): Overview => {
  const section = { state: "unavailable" as const };
  return { at, spending: section, approvals: section, brain: section, todo: section };
};

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const money = (n: number) => n > 0 && n < .01 ? "under $0.01" : `$${n.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export function ago(at: number, now: number) {
  const minutes = Math.floor((now - at) / 60_000);
  return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.floor(minutes / 60)} h ago` : `${Math.floor(minutes / 1440)} days ago`;
}
const quiet = { unsupported: "Not available yet", unavailable: "No answer right now" };
// A section says signed_out also when the sign-in is there but lacks this product.
const lacks = ({ overview, report }: State): "access" | "workspace" | undefined =>
  overview?.workspace ? "access" : report?.checks.get("cli.session")?.state === "ok" ? "workspace" : undefined;

export interface State {
  target: Target; live: Live; can: Can; now: number;
  // Absent while it is still being read.
  report?: Report;
  // null: this hep has no overview, or there is no hep.
  overview?: Overview | null;
  workspaces?: Workspace[]; checkedAt?: number;
  // A switch that hep has not finished: nothing said about workspaces counts until it does.
  switching?: boolean;
  lesson?: Item;
  session?: SessionUsage;
  notice?: string;
}

function hepmItem({ target: { server, environment, harness }, live: { mcp }, can }: State): Item {
  const app = harness === "omp" ? "omp" : "Pi";
  const base = { id: "hepm", label: "hepm", group: "connections" as const, command: harness === "omp" ? `/mcp test ${server}` : "/mcp" };
  const facts = [`${server} gives your agent hepos tools: Brain, Todo, Approvals, Registry and Chat.`, "hepm has its own sign-in. Its workspace is not checked here."];
  switch (mcp.state) {
  case "connected": return { ...base, value: `${plural(mcp.tools ?? 0, "tool")} ready`, tone: "ok", action: can.mcp ? "Reconnect" : undefined, command: can.mcp ? undefined : base.command,
    detail: `Connected to hepos ${environment.toUpperCase()} in this session.${mcp.hidden ? ` ${plural(mcp.hidden, "more is", "more are")} switched off in ${app}.` : ""}`, facts };
  case "connecting": return { ...base, value: "Connecting…", tone: "busy", detail: `${app} is reading its tools.`, facts, command: undefined };
  case "signed_out": return { ...base, value: "Signed out", tone: "warn", action: "Sign in", facts,
    detail: "Sign in once in the browser and your agent gets hepos tools such as Brain and Todo." };
  case "failed": return { ...base, value: mcp.why ?? "Could not connect", tone: "warn", action: can.mcp ? "Try again" : "Test", facts, detail: "Your agent has no hepos tools until it connects." };
  case "off": return { ...base, value: `Turned off in ${app}`, tone: "off", facts, detail: mcp.why ?? "This session does not load it.",
    command: harness === "omp" ? `/mcp enable ${server}` : "/mcp", action: "Turn on" };
  case "other": return { ...base, value: "Name taken by another server", tone: "warn", facts, action: "Review", command: harness === "omp" ? "/mcp list" : "/mcp",
    detail: `${server} points to a different address in your settings, so sign-in is blocked.` };
  default: return { ...base, value: mcp.why ?? "Not tested", tone: "off", facts, action: "Test", detail: `${app} does not tell the panel more. Its own command tests the connection.` };
  }
}

function gatewayItem({ target, live: { gateway: g }, can, report }: State): Item {
  const { harness, provider } = target;
  const app = harness === "omp" ? "omp" : "Pi";
  const login = harness === "omp" ? `/login ${provider}` : "/login", picker = harness === "omp" ? "/switch" : "/model";
  const base = { id: "gateway", label: "Gateway", group: "connections" as const, brief: !g.model || g.ours ? undefined : `${g.model} · not hepos` };
  const value = !g.model ? "No model chosen" : g.ours ? `${g.model} · hepos` : `${g.model} · ${g.provider}, not hepos`;
  const saved = g.count ? `${plural(g.count, "hepos model")} saved earlier.` : "No hepos models yet.";
  const facts = ["Requests to hepos models go through your workspace's Gateway. Other models do not.",
    report?.checks.get("gateway.config")?.reason === "configuration_changed" ? "The hepos provider's settings changed since hep installed them." : ""].filter(Boolean);
  const signIn = { tone: g.ours ? "bad" as const : "warn" as const, action: "Sign in", command: can.gatewaySignIn ? undefined : login, facts };
  switch (g.state) {
  case "ready": return { ...base, value, tone: "ok", action: "Choose a model", command: can.models ? undefined : picker, facts,
    detail: `${g.gone ? "Your workspace no longer lists this model. " : !g.model || g.ours ? "" : "This session uses a model outside hepos. "}${plural(g.count, "hepos model")} available.${g.key ? " It uses a workspace key, so it needs no sign-in." : ""}` };
  case "pending": return { ...base, value, tone: "busy", detail: "Reading the hepos model list…", facts };
  // Never signed in, and working with another provider: an offer, not a repair.
  case "signed_out": return { ...base, ...signIn, ...(g.ours ? {} : { tone: "note" as const }), value, detail: `${saved} You are signed out of the Gateway.` };
  case "expired": return { ...base, ...signIn, value, detail: `${saved} Could not refresh: the sign-in expired.` };
  case "refused": return { ...base, value, tone: g.ours ? "bad" : "warn", action: "Refresh", command: can.gatewayRefresh ? undefined : picker,
    facts: [...facts, `To store another key, run in a terminal: hep install gateway --auth key ${flags(target)}`], detail: `${saved} Could not refresh: its workspace key does not work.` };
  case "stale": case "unreachable": return { ...base, value, tone: "warn", action: "Refresh", command: can.gatewayRefresh ? undefined : picker, facts,
    detail: `${saved} Could not refresh: ${g.state === "stale" ? "it is out of date" : "hepos did not answer"}.` };
  case "off": return { ...base, value, tone: "off", detail: `hepos models are turned off in ${app}'s settings.`, facts };
  default: return { ...base, value, tone: "note", action: "Set up", facts,
    detail: `hepos models are not set up in ${harness === "omp" ? `omp profile ${target.profile}` : "Pi"}.` };
  }
}

function workspaceItem({ target, report, overview, workspaces, checkedAt, switching, now }: State): Item {
  const base = { id: "workspace", label: "Workspace", group: "connections" as const };
  const env = target.environment.toUpperCase();
  const facts = [`hep's sign-in serves every ${env} terminal. omp's Gateway and hepm sign-ins are separate.`.replace("omp", target.harness === "omp" ? "omp" : "Pi")];
  if (switching) return { ...base, value: "Finishing the switch…", tone: "busy", detail: "hep has not finished. The workspace is read again when it has.", facts };
  if (!report) return { ...base, value: "Checking…", tone: "busy", detail: "Reading hep's own state.", facts };
  const cli = report.checks.get("cli.session"), grant = report.checks.get("cli.workspace");
  const current = workspaces?.find(w => w.current) ?? overview?.workspace;
  if (report.status === "missing") return { ...base, value: "hep is not installed", tone: "warn", action: "Open the install page", facts,
    detail: "Approvals, spending and Brain need the hep command. hepm works without it." };
  if (cli?.reason === "signed_out") return { ...base, value: "Signed out", tone: "warn", action: "Sign in", facts, detail: "Approvals, spending and Brain need hep's sign-in." };
  if (current) {
    const at = overview?.workspace?.id === current.id ? overview.at : checkedAt ?? now;
    const other = report.checks.get("gateway.workspace")?.workspace_id;
    if (other && other !== current.id && report.checks.get("gateway.workspace")?.state === "ok") return { ...base, value: `${current.name}, but the Gateway uses another`, tone: "warn", action: "Switch", facts,
      detail: "hep and the Gateway are signed in to different workspaces." };
    return { ...base, value: current.name, tone: "ok", action: "Switch", facts: [`ID: ${current.id}`, ...facts], detail: `You are signed in. Checked ${ago(at, now)}.` };
  }
  if (grant?.state === "failed") return { ...base, value: "Access refused", tone: "warn", action: "Sign in", facts, detail: "hepos did not accept hep's sign-in. Sign in again." };
  if (cli?.state === "unavailable") return { ...base, value: "Sign-in cannot be read", tone: "warn", action: "Sign in", facts, detail: "hep could not open its credential store." };
  if (cli?.state === "ok") return { ...base, value: "Signed in", tone: "note", action: "Check", facts, detail: "Not checked yet which workspace this is." };
  return { ...base, value: "Not checked", tone: "off", action: "Check", facts,
    detail: report.status === "unsupported" ? "This hep is too old for a full check. Update it." : "hep gave no usable answer." };
}

function registryItem({ target, report }: State): Item {
  const check = report?.checks.get("registry.installs");
  const kind = target.harness === "omp" ? "agents" : "skills";
  return { id: "registry", label: "Registry", group: "connections", action: "How to add",
    value: check?.reason === "installed" ? `Approved ${kind} installed` : check?.reason === "empty" ? `No ${kind} yet` : check?.state === "pending" ? "An install did not finish" : "Not checked",
    tone: check?.reason === "installed" ? "ok" : check?.state === "pending" ? "warn" : "off",
    detail: `Add ${kind} your workspace approved.`, command: `hep install registry ${flags(target)}`, facts: [] };
}

function brainItem({ report, overview }: State): Item {
  const base = { id: "brain", label: "Brain", group: "glance" as const };
  const config = report?.checks.get("brain.config"), render = report?.checks.get("brain.render");
  const brain = overview?.brain;
  const stats = brain?.state === "ok" && brain.entries !== undefined
    ? [plural(brain.entries, "entry", "entries"), brain.changed ? `${brain.changed}${brain.more ? "+" : ""} active this week` : "", brain.attention ? `${brain.attention} disputed or on hold` : ""].filter(Boolean).join(" · ") : "";
  const brief = brain?.state === "ok" && brain.entries !== undefined ? plural(brain.entries, "entry", "entries") : undefined;
  const facts = ["Brain keeps your company's decisions and verified fixes. Your agent recalls them before it works.",
    ...(brain?.state === "ok" && brain.attention ? [`${plural(brain.attention, "entry is", "entries are")} disputed, suspended or held back until someone looks.`] : [])];
  if (!report) return { ...base, value: stats || "Checking…", tone: "busy", detail: "Reading this checkout.", facts };
  if (config?.reason === "not_configured") return { ...base, value: "Not set up in this repository", tone: "note", action: "Set up", facts,
    detail: `Pick a project and your agent starts from its decisions and fixes.${stats ? ` Your workspace has ${stats}.` : ""}` };
  if (config?.reason === "no_accessible_checkout") return { ...base, value: stats || "No Git repository here", tone: "off", facts, detail: "Open omp in a Git repository to set Brain up for it." };
  if (config?.reason === "invalid_configuration") return { ...base, value: ".brain.yaml needs a fix", tone: "warn", facts, detail: "hep could not read it. Correct the file, then refresh." };
  if (config?.state !== "ok") return { ...base, value: stats || "Not checked", tone: "off", facts, detail: "hep gave no answer about this checkout." };
  const project = brain?.state === "ok" ? brain.project : undefined;
  if (project && !project.exists) return { ...base, value: `No project named ${project.slug}`, tone: "warn", facts, detail: "Your workspace has no such project, or you cannot read it." };
  const written = render?.reason === "managed_block_present";
  return { ...base, value: stats || "Set up here", brief, tone: written ? "ok" : "note", action: written ? "Check files" : "Write guidance", facts,
    detail: `${project ? `Project ${project.slug}. ` : ""}${written ? "Its guidance is in this checkout." : "Its guidance is not in this checkout yet."}` };
}

function overviewItems(state: State): Item[] {
  const { overview, report } = state;
  if (overview === null) return [];
  if (!overview) return report && ["missing", "unsupported"].includes(report.status) ? [] : [
    { id: "approvals", label: "Approvals", value: "Checking…", tone: "busy", group: "glance", detail: "Reading what waits for you." },
  ];
  const { approvals, todo } = overview;
  const items: Item[] = [];
  const silent = (id: string, label: string, why: keyof typeof quiet | "signed_out") => {
    const lacking = lacks(state);
    const [value, detail] = why !== "signed_out" ? [quiet[why], "Nothing is shown rather than a guess."]
      : lacking === "access" ? ["No access with this sign-in", `hep is signed in, but may not read ${label} in this workspace. A workspace admin can change that.`]
      : lacking ? ["Not known for this sign-in", "Check the Workspace row: hep is signed in, but named no workspace."]
      : ["Sign in with hep to see this", "Sign in on the Workspace row."];
    items.push({ id, label, value, tone: "off", group: "glance", detail });
  };
  if (approvals?.state === "ok") {
    const { waiting, more, items: open, url } = approvals;
    const action = url || open.some(item => item.url) ? "Open" : undefined;
    items.push(waiting ? { id: "approvals", label: "Approvals", tone: "wait", group: "needs", action,
      value: `${waiting}${more ? "+" : ""} waiting for you`, detail: open[0] ? `Unchanged longest: ${open[0].title}` : "Decide in hepos Approvals." }
      : { id: "approvals", label: "Approvals", tone: waiting === 0 ? "ok" : "off", group: "glance", value: waiting === 0 ? "Nothing waiting for you" : "Count not known",
        detail: "Proposals you can decide show up here.", action });
  } else if (approvals) silent("approvals", "Approvals", approvals.state);
  if (todo?.state === "ok") {
    const { decisions, more, all, items: open, url } = todo;
    // The workspace's open questions include ones for somebody else, so they do not count as this person's work.
    if (decisions) items.push({ id: "todo", label: "Decisions", tone: "wait", group: all ? "glance" : "needs", action: url || open.some(item => item.url) ? "Open" : undefined,
      value: `${decisions}${more ? "+" : ""} open ${all ? "in the workspace" : "for you"}`, detail: open[0] ? `Unchanged longest: ${open[0].title}` : "Todo work waits for an answer." });
  } else if (todo) silent("todo", "Decisions", todo.state);
  return items;
}

const tokens = (n: number) => n < 1000 ? `${n}` : n < 999_500 ? `${(n / 1000).toFixed(n < 9950 ? 1 : 0)}k` : `${(n / 1_000_000).toFixed(1)}M`;
const share = (u: { input: number; cached: number }) => u.cached ? ` (${Math.round(u.cached / u.input * 100)}% cached)` : "";
// A price of nothing means that the harness knows none.
const price = (n: number) => n > 0 ? money(n) : "cost not known";
// The whole line, a shorter one, and what it has to do with the amounts above it.
function sessionLine({ session: s }: State): Item["session"] {
  if (!s) return;
  const ours = s.models.filter(m => m.ours).length, more = s.hidden ? "+" : "";
  const least = s.cost > 0 && (s.hidden || s.models.some(m => !m.cost) || (s.subagents && !s.subagents.cost)) ? "+" : "";
  const line = (cached: string) => `This session: ${tokens(s.input)}${more} in${cached}, ${tokens(s.output)}${more} out, ${price(s.cost)}${least}`;
  // Which models subagents used is not known for sure, so with them the note promises only what always holds.
  return { used: [line(share(s)), line("")],
    apart: s.subagents || s.hidden ? "Any hepos part is counted above" : ours === s.models.length ? undefined : ours ? "Only its hepos part is counted above" : "Outside hepos, so not counted above" };
}

// Always the first block. What is not known keeps its place and says why.
function spendItem(state: State): Item {
  const { overview, report, target, session: s } = state;
  const base = { id: "spend", label: "Spend", group: "spend" as const, action: "Details", detail: "", session: sessionLine(state) };
  const app = target.harness === "omp" ? "omp" : "Pi";
  const used = s ? ["", `This session, as ${app} counts it:`,
    ...s.models.map(m => `${m.name}${m.ours ? " through hepos" : ", not through hepos"}: ${tokens(m.input)} in${share(m)}, ${tokens(m.output)} out, ${price(m.cost)}`),
    ...(s.subagents ? [`Subagents, any model: ${tokens(s.subagents.input)} in${share(s.subagents)}, ${tokens(s.subagents.output)} out, ${price(s.subagents.cost)}`] : []),
    ...(s.hidden ? [`${app} does not tell the panel what background or nested subagents used, so "+" marks the least.`] : [])] : ["", "This session has used no tokens yet."];
  const without = (value: string, brief: string, tone: Tone = "off"): Item => ({ ...base, value, brief, tone, facts: used.slice(1) });
  if (report?.status === "missing") return without("Install hep to see your spending", "Install hep to see it");
  if (overview === undefined) return without("Reading your spending…", "Reading…", "busy");
  if (overview === null) return without("Update hep to see your spending", "Update hep to see it");
  const spending = overview.spending;
  if (spending?.state === "signed_out") {
    const lacking = lacks(state);
    return lacking === "access" ? without("No access to spending with this sign-in", "No access")
      : lacking ? without("Spending is not known for this sign-in", "Not known") : without("Sign in with hep to see your spending", "Sign in to see it");
  }
  if (spending?.state === "unsupported") return without("Your Gateway does not report spending yet", "Not reported yet");
  if (spending?.state !== "ok") return without("Spending did not load. Press r to try again", "Did not load. Press r");
  const { today, month, unpriced, openToday, budgets } = spending;
  const amounts = [today === undefined ? "" : `${money(today)}${openToday ? "+" : ""} today`, month === undefined ? "" : `${money(month)}${unpriced ? "+" : ""} this month`].filter(Boolean).join(" · ");
  const own = budgets.filter(b => b.own).sort((a, b) => b.used - a.used)[0];
  const least = own?.least ? "at least " : "";
  const line = (b: typeof budgets[number]) => `${b.own ? "Your" : "A shared"} ${b.period ? `${b.period} ` : ""}budget: ${b.least ? "at least " : ""}${b.used}% used${b.limit === undefined ? "" : ` of ${money(b.limit)}`}${b.resets ? `, resets ${b.resets}` : ""}`;
  return { ...base, limit: `Your ${own?.period ? `${own.period} ` : ""}limit`, value: amounts || "Amount not known", tone: !own ? amounts ? "ok" : "off" : own.used >= 100 ? "bad" : own.used >= 80 ? "warn" : "ok",
    meter: own && { percent: own.used, brief: `${least}${own.used}%${own.limit === undefined ? "" : ` of ${money(own.limit)}`}${own.resets ? `, resets ${own.resets}` : ""}`,
      text: `${least}${own.used}% of your ${own.limit === undefined ? "" : `${money(own.limit)} `}${own.period ? `${own.period} ` : ""}budget${own.resets ? `, resets ${own.resets}` : ""}` },
    facts: ["Your own requests through hepos, from every tool you use.", ...budgets.map(line),
      ...(unpriced ? [`${plural(unpriced, "request")} this month ${unpriced === 1 ? "has" : "have"} no known price and ${unpriced === 1 ? "is" : "are"} not counted.`] : []), ...used] };
}

const order = { bad: 0, warn: 1, wait: 2, busy: 3, note: 3, ok: 3, off: 3 };
export function describe(state: State): Hub {
  const { target, notice } = state;
  const items = [spendItem(state), ...overviewItems(state), brainItem(state), ...(state.lesson ? [state.lesson] : []), workspaceItem(state), gatewayItem(state), hepmItem(state), registryItem(state)];
  // A budget that runs out is worth a color, not a repair: it keeps its place on top.
  for (const item of items) if ((item.tone === "warn" || item.tone === "bad") && item.id !== "spend") item.group = "needs";
  const needs = items.filter(item => item.group === "needs").sort((a, b) => order[a.tone] - order[b.tone]);
  const rest = (group: Group) => items.filter(item => item.group === group);
  const loading = !state.report || state.overview === undefined;
  // Without anything to do, a budget that runs out is the news.
  const spend = items[0], limit = spend.tone === "bad" ? `${spend.limit} is reached` : spend.tone === "warn" ? `Close to ${spend.limit!.toLowerCase()}` : undefined;
  return {
    env: target.environment.toUpperCase(), scope: target.harness === "omp" ? `omp profile ${target.profile}` : "Pi", notice,
    headline: needs.length ? `${plural(needs.length, "thing needs", "things need")} you` : limit ?? (loading ? "Checking…" : "Nothing needs you"),
    tone: needs[0]?.tone ?? (limit ? spend.tone : loading ? "busy" : "ok"),
    items: [...rest("spend"), ...needs, ...rest("glance"), ...rest("connections")],
    start: needs[0]?.id ?? "spend",
  };
}
