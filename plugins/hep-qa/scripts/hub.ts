// What the panel says, in every harness. Facts come in, rows go out: nothing here runs or draws anything.
import { brainOff, flags, text, type Target, type Workspace } from "./panel-state.ts";
import type { Report } from "./report.ts";
import type { SessionUsage } from "./session-usage.ts";
import type { Budget, Costs, Spending } from "./spend-view.ts";

export const apps = { omp: "omp", pi: "Pi", "claude-code": "Claude Code", opencode: "OpenCode" };

// wait is work for the person, warn and bad are connections to repair, note is a choice, off says nothing is known.
export type Tone = "ok" | "wait" | "warn" | "bad" | "note" | "off" | "busy";
export type Group = "spend" | "needs" | "glance" | "connections";
// Where a row stands. The rule for the headline is here, and describe() below is the only one to apply it:
//   needs        something is known to be wrong, or work waits for this person
//   checking     an answer is still on its way
//   unchecked    something that matters has no answer, or one too old to trust
//   unavailable  known: this person has no access, or hepos does not offer it here
//   fine         known, and nothing to do. Also what the person turned off, chose or has not set up
// "Nothing needs you" takes every row to be fine or unavailable. In use is not the same as works,
// so a connection is only fine after an answer over it. A row that does not say where it stands is unchecked, and so is
// one that is still checking after twelve seconds. A budget that is used up has a headline of its own.
export type Health = "needs" | "checking" | "unchecked" | "unavailable" | "fine";
export const patience = 12_000;
export interface Item {
  id: string; label: string; value: string; tone: Tone;
  health: Health;
  // The value where the whole one does not fit, the best first.
  brief?: string[]; group: Group; detail: string;
  // What Enter does. Without it Enter shows the facts.
  action?: string;
  // Another step, offered with the facts.
  also?: string;
  // The hepos page about this. Enter opens it where the row needs nothing else.
  opens?: { name: string; url: string };
  facts?: string[];
  // What to put in the prompt where the harness gives the panel no way to do it.
  command?: string;
  // The headline for a budget that runs out.
  limit?: string;
  // The amounts, for the first screen and the table behind Enter. Without them value says why.
  spending?: Spending;
  // What the harness counted in this session, the longest first. Never added to the amounts above it.
  session?: string[];
}
// What the last step did. An object is about a page that opens: the best words first, for where they do not fit.
export type Notice = string | { words: string[]; failed: boolean };
// start is the row to focus: the first that needs the person, or else the spending on top.
export interface Hub { env: string; scope: string; headline: string; tone: Tone; items: Item[]; start: string; notice?: Notice }

// Lists, so that the test of the headline can ask for a decision on every one.
export const mcpStates = ["connected", "connecting", "signed_out", "failed", "off", "other", "unknown"] as const;
export const gatewayStates = ["ready", "unchecked", "failed", "stale", "pending", "signed_out", "expired", "refused", "unreachable", "off", "missing"] as const;
export const sectionStates = ["ok", "signed_out", "unsupported", "unavailable"] as const;
export interface Mcp {
  state: (typeof mcpStates)[number];
  // Absent from a harness that does not count them for the panel.
  tools?: number;
  hidden?: number;
  why?: string;
  // From a harness that does not tell whether it still is connected: when it last was. since is no later than that.
  at?: number;
  since?: number;
  // Why only the harness's own command can start the sign-in now.
  own?: string;
  // Pi was asked to connect again and says only in its chat how that went.
  told?: boolean;
  // Settles when there is something new to read.
  pending?: Promise<void>;
}
// An MCP error can quote a response with its headers. Only the kind of failure leaves here.
export function mcpFailure(error: string | undefined): Mcp {
  const status = /\b(?:HTTP|status) (\d{3})\b/.exec(error ?? "")?.[1];
  if (status === "401" || /log in again|needs a sign-in/.test(error ?? "")) return { state: "signed_out" };
  return { state: "failed", why: error === undefined ? "Not connected" : status === "403" ? "This account has no access" : status?.startsWith("5") || status === "429" ? "hepm is not answering" :
    /time(?:d )?out/i.test(error) ? "hepm took too long to answer" : "Could not reach hepm" };
}
export interface Gateway {
  id?: string;
  // The Gateway's own names for its models, which are also how the panel writes them.
  slugs?: readonly string[];
  model?: string;
  provider?: string;
  ours: boolean;
  // Without a model chosen: another provider has some that the person can use.
  elsewhere?: boolean;
  // The hepos model in use is not on the list any more.
  gone?: boolean;
  // hep set it up with a workspace key: there is no sign-in to offer.
  key?: boolean;
  // The harness's own settings say that it uses hep's sign-in.
  login?: boolean;
  // Why this session does not use hepos models that are set up. wrong is a mistake to look at, not a choice.
  why?: string;
  wrong?: boolean;
  count: number;
  // What the last refresh changed on the list, and where the person finds it.
  news?: string;
  // unchecked: this session uses it or a sign-in is stored, and nobody tried whether it works.
  state: (typeof gatewayStates)[number];
  // The newest answer to a message that went to a hepos model, from a harness that keeps them. away is one of another
  // session. null when the harness could not say.
  last?: { at: number; failed?: "budget" | "sign-in" | "model" | "other"; away?: boolean } | null;
}
// lost: the harness lost its server. What that said before does not count any more.
export interface Live { mcp: Mcp; gateway: Gateway; lost?: boolean }
// The next steps this harness lets the panel take. A row without one prepares its command.
// gatewayTest: only listing the models shows whether the stored sign-in works, so the panel does that.
// gatewayProbe: hep may try the credential it set up here, where the harness does not tell.
export interface Can { mcp: boolean; mcpSignIn?: boolean; gatewayRefresh: boolean; gatewayTest?: boolean; gatewayProbe?: boolean; gatewaySignIn: boolean; models: boolean }

type Section<T> = ({ state: "ok" } & T) | { state: Exclude<(typeof sectionStates)[number], "ok"> };
// unknown is how many requests the number leaves out, because nobody knows theirs.
export interface Known { n: number; unknown: number }
export interface Usage {
  requests?: number; input?: Known; cached?: Known; output?: Known;
  charged?: Known; own?: Known; ownEstimate?: Known; workspace?: Known; workspaceEstimate?: Known;
}
export interface ModelRow extends Usage { model: string; payer?: "hepos" | "own_connection" | "workspace_key" }
export interface Overview {
  at: number;
  workspace?: { id: string; name: string };
  spending?: Section<{ today?: number; month?: number; unpriced?: number; openToday: boolean; budgets: { name: string; own: boolean; period?: string; used?: number; least: boolean; limit?: number; resets?: string }[]; url?: string;
    usage?: { since?: string; today?: Usage; month?: Usage; models: ModelRow[]; others?: Usage & { count: number } } }>;
  approvals?: Section<{ waiting?: number; more: boolean; oldest: string; url?: string }>;
  brain?: Section<{ entries?: number; attention?: number; changed?: number; more: boolean; project?: { slug: string; exists?: boolean }; url?: string }>;
  todo?: Section<{ decisions?: number; more: boolean; all: boolean; oldest: string; url?: string }>;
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
type WireUsage = { [key: string]: unknown };
type WireItem = Maybe<"id" | "title"> | null;
interface Wire extends Maybe<"schema" | "env"> {
  workspace?: Maybe<"id" | "name">;
  spending?: Maybe<"state" | "today_usd" | "month_usd" | "unpriced_requests" | "today_unpriced_requests" | "url"> & { budgets?: (Maybe<"name" | "kind" | "period" | "used_percent" | "limit_usd" | "unpriced_requests" | "resets_at"> | null)[]; usage?: { since?: unknown; today?: WireUsage; month?: WireUsage; models?: (WireUsage & Maybe<"model" | "paid_by"> | null)[]; other_models?: WireUsage & Maybe<"count"> } };
  approvals?: Maybe<"state" | "waiting" | "more" | "url"> & { items?: WireItem[] };
  brain?: Maybe<"state" | "entries" | "needs_attention" | "changed_7d" | "changed_7d_more" | "url"> & { project?: Maybe<"slug" | "exists"> };
  todo?: Maybe<"state" | "scope" | "decisions" | "more" | "url"> & { items?: WireItem[] };
}
const oldest = (items: WireItem[] | undefined) => Array.isArray(items) ? words(items[0]?.title) || words(items[0]?.id) : "";

function known(value: unknown): Known | undefined {
  const { count: n, micros, unknown } = (value ?? {}) as Maybe<"count" | "micros" | "unknown">;
  const amount = count(n) ?? (count(micros) === undefined ? undefined : count(micros)! / 1_000_000), without = count(unknown);
  if (amount !== undefined && without !== undefined) return { n: amount, unknown: without };
}
const usage = (u: WireUsage): Usage => ({
  requests: count(u.requests), input: known(u.input_tokens), cached: known(u.cached_input_tokens), output: known(u.output_tokens), charged: known(u.charged),
  own: known(u.own_connection_cost), ownEstimate: known(u.own_connection_estimate), workspace: known(u.workspace_key_cost), workspaceEstimate: known(u.workspace_key_estimate),
});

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
      for (const b of Array.isArray(s.budgets) ? s.budgets.slice(0, 50) : []) {
        // Without a share, nobody knows what the requests cost. The person's own limit is still worth showing.
        const own = b?.kind === "own", used = typeof b?.used_percent === "number" && b.used_percent >= 0 ? Math.round(b.used_percent) : undefined;
        if (!b || !words(b.name) || (used === undefined && !own)) continue;
        const resets = new Date(typeof b.resets_at === "string" ? b.resets_at : NaN);
        budgets.push({ name: words(b.name, 40), own, period: periods[words(b.period)], used, least: !!count(b.unpriced_requests), limit: own ? usd(b.limit_usd) : undefined,
          resets: Number.isFinite(resets.getTime()) ? resets.toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" }) : undefined });
      }
      return { today: usd(s.today_usd), month: usd(s.month_usd), unpriced: count(s.unpriced_requests), openToday: !!count(s.today_unpriced_requests), budgets, url: link(s.url), usage: s.usage && {
        since: typeof s.usage.since === "string" ? s.usage.since : undefined, today: s.usage.today && usage(s.usage.today), month: s.usage.month && usage(s.usage.month),
        models: (Array.isArray(s.usage.models) ? s.usage.models.slice(0, 5) : []).flatMap(m => {
          const model = words(m?.model, 60);
          return m && model ? [{ ...usage(m), model, payer: (["hepos", "own_connection", "workspace_key"] as const).find(payer => payer === m.paid_by) }] : [];
        }),
        others: s.usage.other_models && count(s.usage.other_models.count) ? { ...usage(s.usage.other_models), count: count(s.usage.other_models.count)! } : undefined,
      } };
    }),
    approvals: section(data.approvals, a => ({ waiting: count(a.waiting), more: a.more === true, oldest: oldest(a.items), url: link(a.url) })),
    brain: section(data.brain, b => {
      const slug = words(b.project?.slug, 63), exists = b.project?.exists;
      return { entries: count(b.entries), attention: count(b.needs_attention), changed: count(b.changed_7d), more: b.changed_7d_more === true, url: link(b.url),
        project: slug ? { slug, exists: typeof exists === "boolean" ? exists : undefined } : undefined };
    }),
    todo: section(data.todo, t => ({ decisions: count(t.decisions), more: t.more === true, all: t.scope === "workspace", oldest: oldest(t.items), url: link(t.url) })),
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
  return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.floor(minutes / 60)} h ago` : `${plural(Math.floor(minutes / 1440), "day")} ago`;
}
const hour = 3_600_000;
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
  // The repository's own file turns Brain off, whatever hep says about it.
  brainOff?: boolean;
  // The harness works on another computer. The hep and the files here say nothing about that one.
  away?: boolean;
  // When the panel began to read what it shows.
  since?: number;
  // hep is trying the Gateway's credential.
  probing?: boolean;
  // The Gateway uses a workspace key. A report of a refused one does not repeat that.
  keyed?: boolean;
  lesson?: Item;
  // A row only this harness has.
  extra?: Item;
  session?: SessionUsage;
  // Of a harness that tells what the session cost, but not its tokens.
  cost?: { usd: number };
  notice?: Notice;
}

const lostServer = ({ harness }: Target) => `${apps[harness]} lost its server and tries to reach it again.`;

function hepmItem({ target, live: { mcp, lost }, can, now }: State): Item {
  const { server, environment, harness } = target;
  const app = apps[harness], pi = harness === "pi", servers = harness === "opencode" ? "/mcps" : "/mcp";
  // The harness's own list of servers does more with one that is connected.
  const manages = harness === "claude-code" || harness === "opencode";
  // Without its /mcp, Pi would send the command to the model as a prompt.
  const gone = pi && !can.mcp ? { action: undefined, command: undefined } : {};
  const base = { id: "hepm", label: "hepm", group: "connections" as const, command: harness === "omp" ? `/mcp test ${server}` : servers };
  const facts = [`${server} gives your agent hepos tools: Brain, Todo, Approvals, Registry and Chat.`, "hepm has its own sign-in. Its workspace is not checked here."];
  if (lost) return { ...base, command: undefined, health: "unchecked", value: "Not known", tone: "off", detail: lostServer(target), facts };
  const last = mcp.at ?? mcp.since, old = last !== undefined && now - last >= hour;
  switch (mcp.state) {
  case "connected": return { ...base, health: old ? "unchecked" : "fine", value: mcp.tools === undefined ? "Connected" : `${plural(mcp.tools, "tool")}${mcp.at !== undefined ? `, connected ${ago(mcp.at, now)}` : old ? ", not checked lately" : " ready"}`, tone: old ? "off" : "ok", action: manages ? "Manage" : can.mcp ? "Reconnect" : undefined, command: can.mcp && !manages ? undefined : base.command,
    detail: `Connected to hepos ${environment.toUpperCase()} in this session.${mcp.hidden ? ` ${plural(mcp.hidden, "more is", "more are")} switched off in ${app}.` : ""}${pi ? " Pi does not say if the connection drops later." : ""}`, facts, ...gone };
  case "connecting": return { ...base, health: "checking", value: "Connecting…", tone: "busy", detail: `${app} is reading its tools.`, facts, command: undefined };
  case "signed_out": return { ...base, health: "needs", value: "Signed out", tone: "warn", action: mcp.own ? `Open ${servers}` : "Sign in", facts,
    detail: mcp.own ?? "Sign in once in the browser and your agent gets hepos tools such as Brain and Todo.", ...gone };
  case "failed": return { ...base, health: "needs", value: mcp.why ?? "Could not connect", tone: "warn", action: can.mcp ? "Try again" : "Test", facts, detail: "Your agent has no hepos tools until it connects.", ...gone };
  case "off": return { ...base, health: "fine", value: `Turned off in ${app}`, tone: "off", facts, detail: mcp.why ?? "This session does not load it.",
    command: harness === "omp" ? `/mcp enable ${server}` : servers, action: "Turn on", ...gone };
  case "other": return { ...base, health: "needs", value: mcp.why ? "Its address is not known" : "Name taken by another server", tone: "warn", facts, action: "Review", command: harness === "omp" ? "/mcp list" : servers,
    detail: mcp.why ?? `${server} points to a different address in your settings, so sign-in is blocked.`, ...gone };
  default:
    if (mcp.told) return { ...base, health: "unchecked", value: `${plural(mcp.tools ?? 0, "tool")}, see Pi's chat`, tone: "off", facts, action: "Reconnect", ...gone,
      detail: "Pi reports the result in its chat. This row changes when hepm has answered." };
    return { ...base, health: "unchecked", value: mcp.why ?? "Not tested", tone: "off", facts, action: "Test", ...gone,
    detail: pi && !can.mcp ? "The panel cannot test it: this session does not have Pi's own /mcp." : `${app} does not tell the panel more. ${pi ? "Connecting again tests it." : "Its own command tests the connection."}` };
  }
}

// omp and the Gateway spell one model in two ways, such as claude-opus-4-5 and claude-opus-4.5. The Gateway's is the one shown.
export function slug(id: string, known: readonly string[]): string | undefined {
  const key = (s: string) => s.toLowerCase().replace(/^.*\//, "").replaceAll(".", "-");
  return known.find(s => key(s) === key(id))?.replace(/^.*\//, "");
}

// hep answered this check in words of a newer version, so nothing may rest on it.
const unread = (report: Report | undefined, id: string) => report?.checks.get(id)?.reason === "unread";

// What hep found when it tried the credential of a Gateway whose harness does not tell. Undefined while nobody did.
export function gatewayProof(state: State): Pick<Gateway, "state" | "why" | "key"> | undefined {
  const { keyed, report, overview, live: { gateway }, target } = state;
  // Only hep knows whether Claude Code still has the settings that an answer over the credential is about.
  const key = keyed || undefined, unsure = target.harness === "claude-code" && unread(report, "gateway.config");
  const { last } = gateway, reason = report?.checks.get("gateway.catalog")?.reason;
  switch (reason) {
  case "unread": return;
  // hep's try lists the models. It does not take back what the last message got.
  case "models_listed": if (target.harness === "opencode" && (last === null || (last?.failed && state.now - last.at < hour))) return accepted(state);
    return unsure ? undefined : { state: "ready", key };
  case "empty": return { state: "failed", key, why: "your workspace lists no models" };
  case "missing_key": case "invalid_key": return { state: "refused", key: true };
  // Whether that is a key or hep's sign-in is what gateway.session says.
  case "credential_refused": return unread(report, "gateway.session") ? undefined : { state: keyed ? "refused" : "expired", key };
  case "no_cli_session": return { state: "expired" };
  case "permission_denied": case "catalog_refused": return { state: "failed", key, why: "this account may not list its models" };
  // A timeout says nothing about the Gateway: hep asks Accounts in the same three seconds.
  case "service_unreachable": return { state: "unreachable", key };
  }
  // With a key hep can try it, and that says more than any older answer.
  if (target.harness === "opencode") return keyed && (reason === undefined || reason === "probe_not_requested") ? undefined : accepted(state);
  // Spending comes from the Gateway with hep's own sign-in, so it proves nothing about a key. With changed settings
  // hep does not say which of the two it is, and only the harness can.
  const session = report?.checks.get("gateway.session")?.reason, own = session === "uses_cli_session" || (session === "configuration_unconfirmed" && gateway.login);
  if (own && !unsure && overview?.spending?.state === "ok") return { state: "ready" };
}

// OpenCode keeps its sign-in itself, and marks one that hepos ended. Everything else that shows whether it works is an
// answer over it: to a message, or to its Gateway plugin, which lists the models when OpenCode starts and lists them
// again after a failure. hepos ends a sign-in that nobody used for seven days.
const week = 168 * hour;
function accepted({ report, overview, live: { gateway: { last } }, now }: State): Pick<Gateway, "state" | "why"> | undefined {
  const note = report?.checks.get("gateway.catalog"), session = report?.checks.get("gateway.session");
  const noted = (check: typeof note) => check?.age_seconds === undefined ? undefined : now - check.age_seconds * 1000;
  const listed = noted(note), good = last && !last.failed ? last.at : undefined;
  if (listed !== undefined && listed > (good ?? 0) && now - listed < hour) {
    if (note!.reason === "reported_empty_catalog") return { state: "failed", why: "your workspace lists no models" };
    if (note!.reason === "reported_catalog_failure") return { state: "failed", why: "hepos did not list them the last time" };
  }
  if (last === null) return { state: "unchecked", why: "OpenCode did not give its messages, so nobody can tell whether the last one failed. Press r to try again." };
  const lists = note?.reason === "reported_models_listed";
  // An old failure gives way to a list that hepos gave since.
  if (last?.failed && !(lists && listed! > last.at && now - last.at >= hour)) return { state: "unchecked", why: `Your last message to a hepos model failed ${ago(last.at, now)}${last.away ? " in another session. That" : ". The"} session says why. Your next one shows if it works again.` };
  const renewed = lists && session?.reason === "reported_signed_in" ? noted(session) : undefined;
  const at = Math.max(good ?? 0, (lists && listed) || 0, renewed ?? 0);
  if (!at || now - at >= week) return at ? { state: "unchecked", why: `hepos last answered OpenCode ${ago(at, now)}. Your next message to a hepos model shows if the sign-in still works.` } : undefined;
  if (now - at < hour) return { state: "ready" };
  if (overview?.spending?.state === "unavailable") return { state: "unchecked", why: "hepos gives no answer right now. Press r to try again." };
  return { state: "ready", why: `hepos last answered OpenCode ${ago(at, now)}, and nothing failed since.` };
}
// The answer that the newest message got, when it was a refusal and nothing newer says otherwise.
function refusal({ report, overview, live: { gateway: { last, ours, key } }, keyed, now }: State): "budget" | "sign-in" | "model" | undefined {
  if (!ours || !last?.failed || last.failed === "other" || now - last.at >= hour) return;
  const { failed } = last, budgets = overview?.spending?.state === "ok" ? overview.spending.budgets : [], note = report?.checks.get("gateway.catalog");
  // Raised or begun again since.
  if (failed === "budget" && budgets.length && budgets.every(b => b.used !== undefined && b.used < 100)) return;
  // hep tries a key itself. A newer list came with the sign-in that the message was refused with.
  if (failed === "sign-in" && (key || keyed || (note?.reason === "reported_models_listed" && now - (note.age_seconds ?? 0) * 1000 > last.at))) return;
  return failed;
}

// Without any model the harness cannot work, so the next step to a hepos one is not just an offer. Claude Code always
// has a model: there none only means that it did not say which.
function gatewayItem(state: State): Item {
  const { model, elsewhere, news } = state.live.gateway, { harness } = state.target;
  const stuck = !model && !elsewhere && harness !== "claude-code", item = gatewayRow(state, stuck);
  if (news) item.detail += ` ${news}.`;
  if (!stuck || item.health === "checking") return item;
  return { ...item, health: "needs", tone: item.tone === "bad" ? "bad" : "warn", detail: `${apps[harness]} has no model to work with. ${item.detail.trimStart()}` };
}

function gatewayRow(state: State, stuck: boolean): Item {
  const { target, can, report, overview, away } = state;
  // A part of OpenCode's proof is in hep's report.
  const asking = state.probing || (target.harness === "opencode" && !report && !away);
  const proof = state.live.gateway.state === "unchecked" && !asking ? gatewayProof(state) : undefined;
  const live: Gateway = { ...state.live.gateway, ...(state.live.gateway.state !== "unchecked" ? {} : asking ? { state: "pending" } : proof) };
  const used = overview?.spending?.state === "ok" ? overview.spending.usage?.models.map(m => m.model) ?? [] : [];
  const g = { ...live, model: (live.id && slug(live.id, [...live.slugs ?? [], ...used])) || live.model };
  const { harness, provider } = target;
  const app = apps[harness];
  const login = harness === "opencode" ? "/connect" : harness === "claude-code" ? "/login" : `/login ${provider}`, picker = harness === "omp" ? "/switch" : harness === "opencode" ? "/models" : "/model";
  const config = report?.checks.get("gateway.config");
  const lost = g.state === "unchecked" ? unread(report, "gateway.catalog") || unread(report, "gateway.session") || (harness === "claude-code" && unread(report, "gateway.config"))
    : g.state === "missing" && unread(report, "gateway.config");
  const base = { id: "gateway", label: "Gateway", group: "connections" as const, brief: lost || !g.model || g.ours ? undefined : [`${g.model} · not hepos`] };
  const value = lost && !stuck ? "Not checked" : !g.model ? harness === "claude-code" ? "Model not known" : "No model chosen" : g.ours ? `${g.model} · hepos` : `${g.model} · ${g.provider}, not hepos`;
  const saved = g.count ? `${plural(g.count, "hepos model")} saved earlier.` : stuck ? "" : "No hepos models yet.";
  const changed = config?.reason === "configuration_changed" ? "The hepos settings changed since hep installed them." : "";
  const repair = `To put hep's own settings back, run in a terminal: hep install gateway ${flags(target)} --force (with a workspace key, add --auth key).`;
  const facts = ["Requests to hepos models go through your workspace's Gateway. Other models do not.", ...(changed ? [repair] : [])];
  if (config?.state === "pending") return { ...base, health: "needs", value: g.ours ? value : "Setup did not finish", tone: "warn", action: "Set up", facts, detail: "hep did not finish setting up hepos models. Set them up again." };
  // hep found this out, so hep tries again.
  const again = proof ? { action: "Try again", command: undefined } : { action: "Refresh", command: can.gatewayRefresh ? undefined : picker };
  const signIn = { health: "needs" as const, tone: g.ours ? "bad" as const : "warn" as const, action: "Sign in", command: can.gatewaySignIn ? undefined : login, facts };
  if (state.live.lost) return { ...base, health: "unchecked", value: g.model ? value : "Not known", tone: "off", detail: lostServer(target), facts };
  const choose = { action: "Choose a model", command: can.models ? undefined : picker };
  if (harness === "opencode" && state.live.gateway.state === "unchecked" && !asking) {
    const message = `your last message${state.live.gateway.last?.away ? " in another session" : ""}`;
    switch (refusal(state)) {
    case "budget": return { ...base, health: "needs", value, tone: "bad", action: "See spending", facts, detail: `hepos refused ${message}, because a budget is used up.` };
    case "sign-in": return { ...base, ...signIn, value, detail: `hepos did not accept the sign-in with ${message}.` };
    case "model": return { ...base, health: "needs", value, tone: "warn", ...choose, facts, detail: `hepos refused ${message}, because you cannot use this model.` };
    }
    // Nothing here depends on hepos, so nobody has to check it.
    if (g.state === "unchecked" && !g.ours && !stuck) return { ...base, health: "fine", value: g.model ? `${g.model} · ${g.provider}, not hepos` : value, tone: "note", ...(g.count ? choose : {}), facts,
      detail: `${g.model ? "This session uses a model outside hepos. " : ""}${saved}` };
  }
  switch (g.state) {
  // A model that is not on the list any more is about to fail.
  case "ready": return { ...base, health: g.gone ? "needs" : "fine", value, tone: g.gone ? "warn" : harness === "opencode" && g.why ? "note" : "ok", ...choose, facts,
    detail: `${g.gone ? "Your workspace no longer lists this model. " : !g.model || g.ours ? "" : "This session uses a model outside hepos. "}${plural(g.count, "hepos model")} available.${g.key ? " It uses a workspace key, so it needs no sign-in." : ""}${harness === "opencode" && g.ours && g.why ? ` ${g.why}` : ""}${changed && ` ${changed}`}` };
  case "unchecked": return { ...base, health: "unchecked", value, tone: "off", ...(g.count ? choose : {}), facts,
    detail: changed ? `${changed} So hep cannot check them. ${repair}` : g.why ?? (g.ours ? "This session uses hepos, but nobody could check whether it works. Press r to try again." : `${saved} Nobody could check whether they work.`) };
  case "pending": return { ...base, health: "checking", value, tone: "busy", detail: "Checking with hepos…", facts };
  // Never signed in, and working with another provider: an offer, not a repair.
  case "signed_out": return { ...base, ...signIn, ...(g.ours ? {} : { tone: "note" as const, health: "fine" as const }), value, detail: `${saved} You are signed out of the Gateway.` };
  case "expired":
    if (harness === "claude-code") return { ...base, ...signIn, action: undefined, command: undefined, value, detail: `It uses hep's sign-in, which hepos did not accept. Run hep login --env ${target.environment} in a terminal.` };
    return { ...base, ...signIn, value, detail: `${saved} Could not refresh: the sign-in expired.` };
  case "refused": return { ...base, health: "needs", value, tone: g.ours ? "bad" : "warn", ...again,
    facts: [...facts, `To store another key, run in a terminal: hep install gateway --auth key ${flags(target)}`], detail: `${saved} Could not refresh: its workspace key does not work.` };
  case "stale": case "unreachable": return { ...base, health: "needs", value, tone: "warn", ...again, facts,
    detail: `${saved} Could not refresh: ${g.state === "stale" ? "it is out of date" : "hepos did not answer"}.` };
  case "failed": return { ...base, health: "needs", value, tone: g.ours ? "bad" : "warn", ...again, facts, detail: `${saved} Could not refresh: ${g.why}.` };
  case "off": return { ...base, health: g.wrong ? "needs" : "fine", value, tone: g.wrong ? "warn" : "off", detail: g.why ?? `hepos models are turned off in ${app}'s settings.`, facts };
  default:
    if (away) return { ...base, health: "fine", value, tone: "note", detail: `hepos models are not set up in ${app} there.`, facts: [...facts, "", "To add them, run on that computer:", `hep install gateway ${flags(target)}`] };
    if (config?.state === "ok") return { ...base, health: "needs", value, tone: "warn", action: harness === "pi" ? "Reload Pi" : undefined, facts,
      detail: `hepos models are set up. ${harness === "pi" ? "Pi loads them when it reloads." : harness === "opencode" ? "OpenCode loads them by itself. If it does not, run in a terminal: opencode service restart" : `Restart ${app} to load them.`}` };
    if (lost) return { ...base, health: "unchecked", value, tone: "off", facts, detail: "hep gave no usable answer." };
    if (config?.reason === "manifest_unreadable") return { ...base, health: "unchecked", value, tone: "off", facts, detail: "hep could not read what it installed here." };
    return { ...base, health: "fine", value, tone: "note", action: "Set up", facts,
    detail: changed || `hepos models are not set up in ${harness === "omp" ? `omp profile ${target.profile}` : app}.` };
  }
}

function workspaceItem({ target, report, overview, workspaces, checkedAt, switching, now }: State): Item {
  const base = { id: "workspace", label: "Workspace", group: "connections" as const };
  const env = target.environment.toUpperCase();
  const facts = [target.harness === "claude-code" ? `hep's sign-in serves every ${env} terminal, and Claude Code's Gateway unless that uses a workspace key. hepm has its own.`
    : `hep's sign-in serves every ${env} terminal. ${apps[target.harness]}'s Gateway and hepm sign-ins are separate.`];
  if (switching) return { ...base, health: "checking", value: "Finishing the switch…", tone: "busy", detail: "hep has not finished. The workspace is read again when it has.", facts };
  if (!report) return { ...base, health: "checking", value: "Checking…", tone: "busy", detail: "Reading hep's own state.", facts };
  const cli = report.checks.get("cli.session"), grant = report.checks.get("cli.workspace");
  const current = workspaces?.find(w => w.current) ?? overview?.workspace;
  if (report.status === "missing") return { ...base, health: "needs", value: "hep is not installed", tone: "warn", action: "Open the install page", facts,
    detail: "Approvals, spending and Brain need the hep command. hepm works without it." };
  if (cli?.reason === "signed_out") return { ...base, health: "needs", value: "Signed out", tone: "warn", action: "Sign in", facts, detail: "Approvals, spending and Brain need hep's sign-in." };
  if (current) {
    const at = overview?.workspace?.id === current.id ? overview.at : checkedAt ?? now;
    const seen = report.checks.get("gateway.workspace"), other = seen?.workspace_id;
    // Two workspaces can be on purpose. The row says it, and the headline does not ask for anything.
    if (other && other !== current.id) {
      const name = workspaces?.find(w => w.id === other)?.name ?? "another workspace", sure = seen?.state === "ok";
      return { ...base, health: "fine", value: `${current.name} · Gateway ${sure ? "in" : "last seen in"} ${name}`, brief: [`${current.name} · Gateway: ${name}`], tone: "note", action: "Switch", facts: [`ID: ${current.id}`, ...facts],
        detail: `hep and the Gateway have sign-ins of their own.${target.harness === "claude-code" ? "" : ` To move the Gateway to ${current.name} too, run ${target.harness === "opencode" ? "/connect" : `/login ${target.provider}`}.`}` };
    }
    return { ...base, health: "fine", value: current.name, tone: "ok", action: "Switch", facts: [`ID: ${current.id}`, ...facts], detail: `You are signed in. Checked ${ago(at, now)}.` };
  }
  if (grant?.state === "failed") return { ...base, health: "needs", value: "Access refused", tone: "warn", action: "Sign in", facts, detail: "hepos did not accept hep's sign-in. Sign in again." };
  if (cli?.state === "unavailable") return { ...base, health: "needs", value: "Sign-in cannot be read", tone: "warn", action: "Sign in", facts, detail: "hep could not open its credential store." };
  if (cli?.state === "ok") return { ...base, health: "unchecked", value: "Signed in", tone: "note", action: "Check", facts, detail: "Not checked yet which workspace this is." };
  return { ...base, health: "unchecked", value: "Not checked", tone: "off", action: "Check", facts,
    detail: report.status === "unsupported" ? "This hep is too old for a full check. Update it." : "hep gave no usable answer." };
}

function registryItem({ target, report }: State): Item {
  const check = report?.checks.get("registry.installs");
  const kind = target.harness === "omp" ? "agents" : target.harness === "pi" ? "skills" : "skills and agents";
  // Where the whole line does not fit.
  const brief = target.harness === "opencode" && check?.reason === "installed" ? ["Approved ones installed"] : undefined;
  return { id: "registry", label: "Registry", brief, group: "connections", action: "How to add", health: !report ? "checking" : check?.state === "ok" ? "fine" : check?.state === "pending" ? "needs" : "unchecked",
    value: check?.reason === "installed" ? `Approved ${kind} installed` : check?.reason === "empty" ? `No ${kind} yet` : check?.state === "pending" ? "An install did not finish" : "Not checked",
    tone: check?.reason === "installed" ? "ok" : check?.state === "pending" ? "warn" : "off",
    detail: `Add ${kind} your workspace approved.`, command: `hep install registry ${flags(target)}`, facts: [] };
}

// Claude Code asks before it calls a tool, unless a rule allows it. Only the person's own settings are known here.
function reads(report: Report | undefined): string[] {
  switch (report?.checks.get("brain.access")?.reason) {
  case "preapproved": return ["Your user settings let your agent read Brain without asking. Project or organization rules can differ."];
  case "approval_required": return ["Claude Code asks before each Brain read, unless a project or organization rule allows it. Unattended runs refuse one it would ask about."];
  case "restricted_by_rule": return ["A deny or ask rule in your own settings covers Brain reads."];
  case "configuration_changed": return ["Rules that hep added for Brain reads are gone from your settings."];
  }
  return [];
}

const opening = (name: string, url: string | undefined): Pick<Item, "action" | "opens"> => url ? { action: "Open", opens: { name, url } } : {};

// Enter opens Brain's page, unless something has to be set up or repaired first. The other steps stay with the facts.
function brainItem(state: State): Item {
  const item = brainRow(state), brain = state.overview?.brain, { action, opens } = opening("hepos Brain", brain?.state === "ok" ? brain.url : undefined);
  if (!opens || item.health === "checking") return item;
  return item.action === "Set up" || item.health === "needs" ? { ...item, opens } : { ...item, action, opens, also: item.action };
}
function brainRow(state: State): Item {
  const { target, report, overview } = state;
  const base = { id: "brain", label: "Brain", group: "glance" as const };
  const config = report?.checks.get("brain.config"), render = report?.checks.get("brain.render");
  const brain = overview?.brain;
  const stats = brain?.state === "ok" && brain.entries !== undefined
    ? [plural(brain.entries, "entry", "entries"), brain.changed ? `${brain.changed}${brain.more ? "+" : ""} active this week` : "", brain.attention ? `${brain.attention} disputed or on hold` : ""].filter(Boolean).join(" · ") : "";
  const brief = brain?.state === "ok" && brain.entries !== undefined ? [plural(brain.entries, "entry", "entries")] : undefined;
  if (state.brainOff || config?.reason === "turned_off") return { ...base, ...brainOff, health: "fine", tone: "off" };
  const facts = ["Brain keeps your company's decisions and verified fixes. Your agent recalls them before it works.",
    ...(brain?.state === "ok" && brain.attention ? [`${plural(brain.attention, "entry is", "entries are")} disputed, suspended or held back until someone looks.`] : []),
    ...(target.harness === "claude-code" ? reads(report) : [])];
  if (!report) return { ...base, health: "checking", value: stats || "Checking…", tone: "busy", detail: "Reading this checkout.", facts };
  if (config?.reason === "not_configured") return { ...base, health: "fine", value: "Not set up in this repository", tone: "note", action: "Set up", facts,
    detail: `Pick a project and your agent starts from its decisions and fixes.${stats ? ` Your workspace has ${stats}.` : ""}` };
  if (config?.reason === "no_accessible_checkout") return { ...base, health: "fine", value: stats || "No Git repository here", tone: "off", facts, detail: `Open ${apps[target.harness]} in a Git repository to set Brain up for it.` };
  if (config?.reason === "invalid_configuration") return { ...base, health: "needs", value: ".brain.yaml needs a fix", tone: "warn", facts, detail: "hep could not read it. Correct the file, then refresh." };
  if (config?.state !== "ok") return { ...base, health: "unchecked", value: stats || "Not checked", tone: "off", facts, detail: "hep gave no answer about this checkout." };
  if (render?.reason === "invalid_managed_block") return { ...base, health: "needs", value: "Its guidance needs a fix", tone: "warn", action: "Check files", facts,
    detail: "The part that hep wrote in AGENTS.md or another guidance file is broken. Check files asks hep which." };
  const written = render?.reason === "managed_block_present", files = { action: render?.reason === "no_managed_block" ? "Write guidance" : "Check files", facts };
  if (overview === undefined) return { ...base, health: "checking", value: "Checking…", tone: "busy", detail: "Asking Brain about this project.", facts };
  if (brain?.state !== "ok" || brain.entries === undefined) {
    const known = brain?.state === "unsupported" ? "not available" : brain?.state === "signed_out" && lacks(state) === "access" ? "no access" : undefined;
    return { ...base, ...files, health: known ? "unavailable" : "unchecked", tone: "off",
      value: known === "no access" ? "No access with this sign-in" : known ? quiet.unsupported : brain?.state === "signed_out" ? "Sign in with hep to see this" : overview === null ? "Update hep to see this" : quiet.unavailable,
      detail: `This repository is set up for Brain.${known ? "" : " Whether Brain answers is not known."}` };
  }
  const { project } = brain;
  if (project?.exists === false) return { ...base, health: "needs", value: `No project named ${project.slug}`, tone: "warn", facts, detail: "Your workspace has no such project, or you cannot read it." };
  if (project && project.exists === undefined) return { ...base, ...files, health: "unchecked", value: stats, brief, tone: "off", detail: `hep could not look up project ${project.slug}.` };
  if (!written && render?.reason !== "no_managed_block") return { ...base, ...files, health: "unchecked", value: stats, brief, tone: "off", detail: "hep could not read the guidance files of this checkout." };
  return { ...base, ...files, health: "fine", value: stats, brief, tone: written ? "ok" : "note",
    detail: `${project ? `Project ${project.slug}. ` : ""}${written ? "Its guidance is in this checkout." : "Its guidance is not in this checkout yet."}` };
}

function overviewItems(state: State): Item[] {
  const { overview, report } = state;
  if (overview === null) return [];
  if (!overview) return report && ["missing", "unsupported"].includes(report.status) ? [] : [
    { id: "approvals", label: "Approvals", health: "checking", value: "Checking…", tone: "busy", group: "glance", detail: "Reading what waits for you." },
  ];
  const { approvals, todo } = overview;
  const items: Item[] = [];
  const silent = (id: string, label: string, why: keyof typeof quiet | "signed_out") => {
    const lacking = lacks(state);
    const [value, detail] = why !== "signed_out" ? [quiet[why], "Nothing is shown rather than a guess."]
      : lacking === "access" ? ["No access with this sign-in", `hep is signed in, but may not read ${label} in this workspace. A workspace admin can change that.`]
      : lacking ? ["Not known for this sign-in", "Check the Workspace row: hep is signed in, but named no workspace."]
      : ["Sign in with hep to see this", "Sign in on the Workspace row."];
    items.push({ id, label, value, tone: "off", health: why === "unsupported" || (why === "signed_out" && lacking === "access") ? "unavailable" : "unchecked", group: "glance", detail });
  };
  if (approvals?.state === "ok") {
    const { waiting, more, oldest, url } = approvals, action = opening("hepos Approvals", url);
    items.push(waiting ? { id: "approvals", label: "Approvals", health: "needs", tone: "wait", group: "needs", ...action,
      value: `${waiting}${more ? "+" : ""} waiting for you`, detail: oldest ? `Unchanged longest: ${oldest}` : "Decide in hepos Approvals." }
      : { id: "approvals", label: "Approvals", health: waiting === 0 ? "fine" : "unchecked", tone: waiting === 0 ? "ok" : "off", group: "glance", value: waiting === 0 ? "Nothing waiting for you" : "Count not known",
        detail: "Proposals you can decide show up here.", ...action });
  } else silent("approvals", "Approvals", approvals?.state ?? "unavailable");
  if (todo?.state === "ok") {
    const { decisions, more, all, oldest, url } = todo, action = opening("hepos Todo", url), where = all ? "in the workspace" : "for you";
    // The workspace's open questions include ones for somebody else, so they do not count as this person's work.
    if (decisions) items.push({ id: "todo", label: "Decisions", health: all ? "fine" : "needs", tone: "wait", group: all ? "glance" : "needs", ...action,
      value: `${decisions}${more ? "+" : ""} open ${where}`, detail: oldest ? `Unchanged longest: ${oldest}` : "Todo work waits for an answer." });
    else items.push({ id: "todo", label: "Decisions", health: decisions === 0 ? "fine" : "unchecked", tone: decisions === 0 ? "ok" : "off", group: "glance", ...action, value: decisions === 0 ? `None open ${where}` : "Count not known",
      detail: "Questions that Todo work waits for show up here." });
  } else silent("todo", "Decisions", todo?.state ?? "unavailable");
  return items;
}

const tokens = (n: number) => n < 1000 ? `${n}` : n < 999_500 ? `${(n / 1000).toFixed(n < 9950 ? 1 : 0)}k` : `${(n / 1_000_000).toFixed(1)}M`;
// A price of nothing means that the harness knows none.
const price = (n: number) => n > 0 ? money(n) : "cost not known";
// The line, then shorter ones. It says itself when the amounts above it leave this session out.
function sessionLine({ session: s, cost: total, live }: State): Item["session"] {
  if (total && total.usd > 0) return [`about ${money(total.usd)} at list prices${live.gateway.ours ? "" : " · not hepos"}`, `about ${money(total.usd)}`];
  if (!s) return;
  const ours = s.models.filter(m => m.ours).length, more = s.hidden ? "+" : "";
  const least = s.cost > 0 && (s.hidden || s.models.some(m => !m.cost) || (s.subagents && !s.subagents.cost)) ? "+" : "";
  // Which models subagents used is not known for sure, so with them it says nothing about hepos.
  const apart = s.subagents || s.hidden || ours === s.models.length ? "" : ours ? " · partly hepos" : " · not hepos";
  const used = `${tokens(s.input)}${more} in`, cost = `${price(s.cost)}${least}${apart}`;
  return [`${used} · ${tokens(s.output)}${more} out · ${cost}`, `${used} · ${cost}`];
}

type Paid = { usd: number; unknown: number; estimate: boolean };
// What requests cost outside hepos. The estimate includes the known cost, so it replaces one that is not complete, as with a subscription.
function outside(...parts: [cost: Known | undefined, estimate: Known | undefined][]): Paid | undefined {
  const all = { usd: 0, unknown: 0, estimate: false };
  let any = false;
  for (const [cost, estimate] of parts) {
    const best = cost && !cost.unknown ? cost : estimate ?? cost;
    if (!best) continue;
    all.usd += best.n;
    all.unknown += best.unknown;
    all.estimate ||= best === estimate && best.n > 0;
    any ||= best.n > 0 || best.unknown > 0 || !!cost?.unknown;
  }
  return any ? all : undefined;
}
const byok = (u: Usage | undefined) => u && outside([u.own, u.ownEstimate], [u.workspace, u.workspaceEstimate]);
const paid = ({ usd, unknown, estimate }: Paid) => {
  if (!usd && unknown) return "not known";
  // "under a cent" and a mark that says about or more do not go together.
  const amount = usd > 0 && usd < .01 ? unknown || estimate ? `$${usd.toFixed(6).replace(/0+$/, "")}` : "<$0.01" : money(usd);
  return `${estimate ? "~" : ""}${amount}${unknown ? "+" : ""}`;
};
const charge = ({ n, unknown }: Known) => paid({ usd: n, unknown, estimate: false });
const load = (u: Usage | undefined) => {
  if (!u) return;
  if (u.requests === 0) return ["no requests yet"];
  const part = (k: Known | undefined, word: string) => k && (k.n || !k.unknown) ? [`${tokens(k.n)}${k.unknown ? "+" : ""} ${word}`] : [];
  const parts = [...part(u.input, "in"), ...part(u.output, "out")];
  return parts.length ? [parts.join(" · "), parts[0]!] : u.input || u.output ? ["tokens not known"] : undefined;
};
const day = (date: Date) => date.toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

function spent({ today, month, unpriced, openToday, usage: u, budgets }: Extract<Overview["spending"], { state: "ok" }>, now: number): Spending | undefined {
  const hepos = (n: number | undefined, unknown: boolean, from: Known | undefined) => n === undefined ? from && charge(from) : charge({ n, unknown: unknown ? 1 : 0 });
  const costs = (hep: string | undefined, use: Usage | undefined) => {
    const other = byok(use);
    return hep || other ? { hepos: hep, byok: other && paid(other), load: load(use) } : undefined;
  };
  const daily = costs(hepos(today, openToday, u?.today?.charged), u?.today), total = costs(hepos(month, !!unpriced, u?.month?.charged), u?.month);
  const row = (m: Usage) => {
    const n = (m.input?.n ?? 0) + (m.output?.n ?? 0), open = m.input?.unknown || m.output?.unknown;
    return { tokens: n, amount: !m.input && !m.output ? "" : !n && open ? "not known" : `${tokens(n)}${open ? "+" : ""}` };
  };
  const models = (u?.models ?? []).map(m => {
    const own = outside([m.own, m.ownEstimate]), key = outside([m.workspace, m.workspaceEstimate]);
    const cost: Costs = m.payer === "hepos" ? { hepos: m.charged ? charge(m.charged) : "not known" } : m.payer === "own_connection" ? { byok: own ? paid(own) : "$0.00" } : m.payer ? { byok: key ? paid(key) : "$0.00", workspace: true } : {};
    return { name: m.model.replace(/^.*\//, ""), ...row(m), ...cost };
  }).sort((a, b) => b.tokens - a.tokens);
  if (u?.others) {
    const other = byok(u.others), { charged } = u.others;
    models.push({ name: plural(u.others.count, "other"), ...row(u.others), hepos: charged?.n || charged?.unknown ? charge(charged) : undefined, byok: other && paid(other) });
  }
  if (!daily && !total && !budgets.length) return;
  // Some requests have a price of nothing, and the others none that anybody knows.
  const open = byok(u?.month), some = open && !open.usd && open.unknown < (u?.month?.requests ?? 0) ? open.unknown : 0;
  const amounts = [daily, total, ...models].flatMap(c => [c?.hepos ?? "", c?.byok ?? ""]), since = u?.since ? new Date(u.since) : undefined;
  return {
    month: new Date(now).toLocaleDateString("en", { month: "long", timeZone: "UTC" }), today: daily, total, partial: !u, models,
    // One that is used up comes first, then the person's own.
    budgets: [...budgets].sort((a, b) => Number((b.used ?? 0) >= 100) - Number((a.used ?? 0) >= 100) || Number(b.own) - Number(a.own) || (b.used ?? 0) - (a.used ?? 0)).slice(0, 2).map((b): Budget => {
      const words = `${b.used === undefined ? "use not known" : `${b.least ? "at least " : ""}${b.used}%`}${b.limit === undefined ? "" : ` of ${money(b.limit)}`}`;
      return { label: b.own ? "Budget" : "Shared budget", percent: b.used, text: [`${words}${b.period ? ` ${b.period}` : ""}${b.resets ? ` · resets ${b.resets}` : ""}`, ...(b.resets ? [`${words} · resets ${b.resets}`] : []), words, b.used === undefined ? "use not known" : `${b.used}%`] };
    }),
    notes: [
      ...(!u ? ["Use on your own keys is not in here yet"] : []),
      ...(since && Number.isFinite(since.getTime()) && since.getUTCDate() > 1 ? [`models since ${day(since)}`] : []),
      ...(amounts.some(a => a.startsWith("~")) ? ["~ estimate at list prices, not a bill"] : []),
      ...(amounts.some(a => a.endsWith("+")) ? ["+ some have no known price"] : []),
      ...(some ? [`cost not known for ${plural(some, "request")}`] : []),
    ],
  };
}

// Always the first block. What is not known keeps its place and says why.
function spendItem(state: State): Item {
  const { overview, report, target, away } = state;
  const page = overview?.spending?.state === "ok" ? overview.spending.url : undefined;
  const base = { id: "spend", label: "Spend", group: "spend" as const, action: "Details", opens: page ? { name: "your spending", url: page } : undefined, detail: "", session: sessionLine(state) };
  const without = (value: string, brief: string, health: Health = "unchecked"): Item => ({ ...base, health, value, brief: [brief], tone: health === "checking" ? "busy" : "off" });
  // The one place that says it. Approvals and the others have no row then.
  if (away) return { ...without("Only known there, like approvals and Brain", "Not known from here", "unavailable"),
    detail: `${apps[target.harness]} runs on another computer. Its spending, approvals, decisions, workspace and Brain are only known there.`,
    facts: ["This panel does not show the ones of the hep on this computer.", "", "To see them, run on that computer:", `hep overview --env ${target.environment}`] };
  if (report?.status === "missing") return without("Install hep to see your spending", "Install hep to see it");
  if (overview === undefined) return without("Reading your spending…", "Reading…", "checking");
  if (overview === null) return without("Update hep to see your spending", "Update hep to see it");
  const spending = overview.spending;
  if (spending?.state === "signed_out") {
    const lacking = lacks(state);
    return lacking === "access" ? without("No access to spending with this sign-in", "No access", "unavailable")
      : lacking ? without("Spending is not known for this sign-in", "Not known") : without("Sign in with hep to see your spending", "Sign in to see it");
  }
  if (spending?.state === "unsupported") return without("Your Gateway does not report spending yet", "Not reported yet", "unavailable");
  if (spending?.state !== "ok") return without("Spending did not load. Press r to try again", "Did not load. Press r");
  const own = spending.budgets.filter(b => b.own).sort((a, b) => (b.used ?? 0) - (a.used ?? 0))[0], amounts = spent(spending, state.now);
  // Requests without a price are an answer too.
  if (!amounts) return spending.unpriced || spending.openToday ? without("Your requests have no known price", "No known price", "fine") : without("Amount not known", "Amount not known");
  const pair = (name: string, c: Costs | undefined) => c && `${name}: ${[c.hepos && `${amounts.partial ? "charged by hepos" : "hepos"} ${c.hepos}`, c.byok && `BYOK ${c.byok === "not known" ? "cost not known" : c.byok}`].filter(Boolean).join(" · ")}`;
  // Requests can be refused at a shared limit too. Below it, it is not this person's to watch.
  const name = `our ${own?.period ? `${own.period} ` : ""}limit`, used = own?.used ?? 0, shared = spending.budgets.some(b => !b.own && (b.used ?? 0) >= 100);
  const [tone, limit]: [Tone, string?] = used >= 100 ? ["bad", `Y${name} is reached`] : shared ? ["warn", "A shared budget is used up"] : used >= 80 ? ["warn", `Close to y${name}`] : ["ok"];
  return { ...base, health: "fine", limit, spending: amounts, value: [pair("Today", amounts.today), pair("Month", amounts.total), limit].filter(Boolean).join(". "), tone };
}

const order = { bad: 0, warn: 1, wait: 2, busy: 3, note: 3, ok: 3, off: 3 };
export function describe(state: State): Hub {
  const { target, notice, away } = state;
  const items = away ? [spendItem(state), gatewayItem(state), hepmItem(state)]
    : [spendItem(state), ...overviewItems(state), brainItem(state), ...(state.lesson ? [state.lesson] : []), workspaceItem(state), gatewayItem(state), hepmItem(state), registryItem(state), ...(state.extra ? [state.extra] : [])];
  // Nobody waits for ever: what has not answered by now is not known.
  if (state.since !== undefined && state.now - state.since >= patience) for (const item of items) if (item.health === "checking") item.health = "unchecked";
  // A budget that runs out is worth a color, not a repair: it keeps its place on top.
  for (const item of items) if (item.health === "needs") item.group = "needs";
  const needs = items.filter(item => item.group === "needs").sort((a, b) => order[a.tone] - order[b.tone]);
  const rest = (group: Group) => items.filter(item => item.group === group);
  const loading = items.some(item => item.health === "checking");
  const unknown = items.filter(item => !(["needs", "unavailable", "fine"] as (Health | undefined)[]).includes(item.health)).map(item => item.label).join(", ");
  // Without anything to do, a budget that runs out is the news.
  const spend = items[0]!, { limit } = spend;
  return {
    env: target.environment.toUpperCase(), scope: target.harness === "omp" ? `omp profile ${target.profile}` : `${apps[target.harness]}${away ? " on another computer" : ""}`, notice,
    headline: needs.length ? `${plural(needs.length, "thing needs", "things need")} you` : limit ?? (loading ? "Checking…" : unknown ? `Not checked: ${unknown}` : `Nothing needs you${away ? ` in ${apps[target.harness]}` : ""}`),
    tone: needs[0]?.tone ?? (limit ? spend.tone : loading ? "busy" : unknown ? "off" : "ok"),
    items: [...rest("spend"), ...needs, ...rest("glance"), ...rest("connections")],
    start: needs[0]?.id ?? "spend",
  };
}
