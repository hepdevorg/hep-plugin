// The omp and Pi panel as a person drives it: a fake hep, fake harness steps, and the real screen.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, symlinkSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, readOverview } from "../src/scripts/hub.ts";
import { inks, signs } from "../src/scripts/ink.ts";
import { layout, support } from "../src/scripts/panel-layout.ts";
import { registerPanel } from "../src/scripts/panel.ts";
import { text } from "../src/scripts/panel-state.ts";
import { view } from "../src/scripts/panel-view.ts";
import { sessionUsage } from "../src/scripts/session-usage.ts";

const omp = { harness: "omp", profile: "fallback", provider: "hep-qa-infra", server: "hep-qa:hepm", environment: "qa" };
const acme = "99999999-1111-2222-3333-aaaaaaaaaaaa", beta = "99999999-1111-2222-3333-bbbbbbbbbbbb";
const width = s => Array.from(s.replace(/\x1b\[[\d;]*m|\p{Mark}/gu, "").replace(/界|\p{Emoji_Presentation}/gu, "xx")).length;
// Plain words unless a test asks for the emoji: they have to be complete without them.
Object.assign(process.env, { LC_ALL: "C", TERM: "xterm-256color" });
// Never this computer's clipboard or terminal: a test names the programs it wants.
for (const name of ["NO_COLOR", "DISPLAY", "WAYLAND_DISPLAY", "WSL_DISTRO_NAME", "SSH_CONNECTION", "SSH_CLIENT", "SSH_TTY", "TMUX", "STY", "ZELLIJ"]) delete process.env[name];
Object.defineProperty(process.stdout, "isTTY", { value: false, writable: true });
const session = { input: 182_000, cached: 142_000, output: 9400, cost: .42, hidden: false, models: [{ name: "claude-opus-5-5", ours: false, input: 182_000, cached: 142_000, output: 9400, cost: .42 }] };
const overview = (more = {}) => ({
  schema: "hep.overview/v1", env: "qa", checked_at: "2026-12-22T20:00:00Z", workspace: { id: acme, name: "Acme" },
  spending: { state: "ok", month_usd: "45.6", budgets: [{ name: "Yours", kind: "own", period: "month", used_percent: 45, limit_usd: "100.00", resets_at: "2027-01-01T00:00:00Z" }], url: "https://gateway.qa.hep.dev/s" },
  approvals: { state: "ok", waiting: 2, more: false, items: [{ id: "a", title: "First", url: "https://approvals.qa.hep.dev/a" }, { id: "b", title: "Second", url: "https://approvals.qa.hep.dev/b" }] },
  brain: { state: "ok", entries: 128, changed_7d: 12, needs_attention: 4, project: { slug: "launch", exists: true } },
  todo: { state: "unsupported" }, ...more,
});
const connected = { mcp: { state: "connected", tools: 14 }, gateway: { model: "claude-opus-5-5", provider: "Anthropic", ours: false, count: 23, state: "ready" } };

// One open panel with its keyboard. hep's answers come from files the test writes.
function fixture(t, { live = connected, actions = {}, target = omp, answer = overview(), checks = "", repo = true, project = "launch", lesson, ...more } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "hep-panel-")), bin = join(cwd, "bin"), root = join(cwd, "repo");
  mkdirSync(bin); mkdirSync(root);
  const path = process.env.PATH;
  process.env.PATH = `${bin}:/usr/bin:/bin`;
  t.after(() => { process.env.PATH = path; rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  if (repo) execFileSync("git", ["init", "-q", root]);
  const put = (name, text) => writeFileSync(join(cwd, name), text);
  put("current", acme);
  if (answer) put("overview", JSON.stringify(answer));
  put("checks", checks || `{"id":"cli.session","state":"ok","reason":"credential_present","source":"credential_store"},{"id":"brain.config","state":"ok","reason":"configured","source":"checkout"},{"id":"brain.render","state":"ok","reason":"managed_block_present","source":"checkout"},{"id":"registry.installs","state":"ok","reason":"installed","source":"manifest"}`);
  writeFileSync(join(bin, "hep"), `#!/bin/sh
d='${cwd}'; echo "$@" >> $d/log; current=$(cat $d/current)
case "$1 $2" in
"overview "*) [ -f $d/slow ] && sleep 2; while [ -f $d/held ]; do sleep .05; done; [ -f $d/overview ] || exit $(cat $d/overviewcode 2>/dev/null || echo 2); cat $d/overview; echo; [ -f $d/linger ] && exec sleep 3; exit 0;;
"doctor "*) probe=''; case " $* " in *" --probe "*) probe=',{"id":"cli.workspace","state":"ok","reason":"authenticated","source":"accounts","workspace_id":"'$current'"}';; esac
 echo '{"schema_version":1,"observed_at":"'$(date -u +%FT%TZ)'","harness":"${target.harness}",${target.profile ? `"profile":"${target.profile}",` : ""}"environment":"qa","checks":['"$(cat $d/checks)$probe"']}';;
"workspaces list") for w in ${acme}:Acme ${beta}:Beta; do id=\${w%%:*}; now=false; [ $id = $current ] && now=true; list="$list\${list:+,}{\\"id\\":\\"$id\\",\\"name\\":\\"\${w#*:}\\",\\"current\\":$now}"; done; echo "{\\"env\\":\\"qa\\",\\"workspaces\\":[$list]}";;
"workspaces use") if [ -f $d/stuck ]; then trap 'sleep 0.6; echo '$3' > $d/current; exit 1' TERM; sleep 9 & wait; fi; echo $3 > $d/current;;
"login "*) printf 'To sign hep in to hepos (QA), open\\n  https://id.qa.hep.dev/device\\nand confirm the code ABCD-EFGH. Waiting…\\n' >&2
 case " $* " in *" --no-browser "*) ;; *) [ -n "$SSH_CONNECTION" ] || { echo page >> $d/pages; echo 'hep opened that page in your browser.' >&2; };; esac
 while [ ! -f $d/approve ]; do sleep .05; done;;
"brain scope") [ -f $d/refused ] && exit 5; echo '{"scopes":[{"path":"/company"},{"path":"/projects/accounts"},{"path":"/projects/repo"},{"path":"/projects/BAD SLUG"},{"path":"/teams/core"}]}';;
"brain api") [ -f $d/refused ] && exit 5; echo '{"id":"'$(cat $d/key 2>/dev/null || echo $current)'"}';;
"brain init") echo $@ | grep -q -- "--workspace $current" || ! echo $@ | grep -q -- --workspace || exit 10; echo "project: $4" > .brain.yaml; printf '/.brain.local.yaml\\n/CLAUDE.local.md\\n' >> .gitignore; [ -f $d/moves ] && echo ${beta} > $d/current;;
"brain sync") [ "$3" = --help ] && { [ -f $d/guard ] && echo '      --workspace string'; exit 0; }
 echo $@ | grep -q -- "--workspace $current" || ! echo $@ | grep -q -- --workspace || exit 10
 [ "$3" = --check ] && { [ -f $d/drift ] && exit 4; exit 0; }
 [ -f $d/syncfail ] && { read -r code said < $d/syncfail; echo "hep: $said" >&2; echo 'hep: warning: something else' >&2; exit \${code:-1}; }
 echo x >> AGENTS.md; echo x >> CLAUDE.local.md; [ -f $d/moves ] && echo ${beta} > $d/current;;
"install gateway") case " $* " in *" --dry-run "*) echo '{"harnesses":[{"files":["~/.omp/agent/extensions/x/index.ts"]}]}';; *) echo '{}';; esac;;
esac
exit 0
`, { mode: 0o700 });
  let component, size = { cols: 80, rows: 24 }, prompt = "", command;
  const notices = [], opened = [], status = [];
  const ui = {
    notify: message => notices.push(message), setStatus: (...args) => status.push(args), getEditorText: () => prompt, setEditorText(s) { prompt = s; },
    async custom(factory, { signal }) {
      const { promise, resolve, reject } = Promise.withResolvers();
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      component = factory({ requestRender() {}, size: () => size, ...more.terminal }, { fg: (_, s) => s, bg: (_, s) => s, bold: s => s }, {}, resolve);
      try { return await promise; } finally { component.dispose(); component = undefined; }
    },
  };
  const ctx = { cwd: root, ui, hasUI: true, mode: "tui", isIdle: () => true, ...more.ctx };
  const all = { live: async () => live, can: () => ({ mcp: true, gatewayRefresh: true, gatewaySignIn: true, models: true }), openPage: async url => { opened.push(url); return true; }, ...actions };
  const { reset } = registerPanel({ registerCommand(_, config) { command = config; } }, "hep-qa", target, all, async () => width,
    { project: () => project, lesson, ...more.extras });
  const shown = () => component?.render(size.cols).join("\n") ?? "";
  const until = async pattern => {
    for (let i = 0; i < 300; i++) { if (pattern.test(shown())) { await sleep(1); return shown(); } await sleep(10); }
    assert.match(shown(), pattern);
  };
  const press = (...keys) => { for (const key of keys) component.handleInput({ up: "\x1b[A", down: "\x1b[B", right: "\x1b[C", enter: "\r", esc: "\x1b" }[key] ?? key); };
  const focus = async label => { await until(/Connections/); for (let i = 0; i < 12 && !new RegExp(`› . ${label}`).test(shown()); i++) press("down"); await until(new RegExp(`› . ${label}`)); };
  return {
    ctx, root, put, notices, opened, status, shown, until, press, focus, reset, yes: () => press("up", "enter"), pages: () => existsSync(join(cwd, "pages")) ? readFileSync(join(cwd, "pages"), "utf8").trim().split("\n").length : 0,
    bin: (name, script) => writeFileSync(join(bin, name), script.replaceAll("$d", cwd), { mode: 0o700 }), size: (cols, rows) => { size = { cols, rows }; },
    has: name => existsSync(join(cwd, name)), log: () => { try { return readFileSync(join(cwd, "log"), "utf8"); } catch { return ""; } },
    open: (args = "") => { const done = command.handler(args, ctx); return done; }, isOpen: () => component !== undefined,
    get prompt() { return prompt; }, set prompt(s) { prompt = s; },
  };
}

test("the panel paints before hep answers, then fills in, and closing stops the reads", async t => {
  const f = fixture(t);
  f.put("linger", "");
  const done = f.open();
  await f.until(/Checking…/);
  await f.until(/Spend +Budget[^]*Session|Spend +Month +charged by hepos \$45\.60/);
  assert.match(f.shown(), /◆ Approvals +2 waiting for you/);
  assert.match(f.shown(), /1 thing needs you/);
  assert.match(f.log(), /overview --env qa --project launch --json/);
  f.press("esc");
  await done;
  assert.equal(f.isOpen(), false);
  assert.deepEqual(f.notices, []);
});

test("an older hep shows the panel without the overview and still checks the workspace on request", async t => {
  const f = fixture(t, { answer: null });
  const done = f.open();
  await f.until(/Workspace +Signed in/);
  await f.until(/Spend +Update hep to see your spending/);
  assert.doesNotMatch(f.shown(), /Approvals|\$|Checking/);
  await f.focus("Workspace");
  f.press("enter");
  await f.until(/Workspace +Acme/);
  f.press("esc"); await done;
});

const checked = { status: "ok", checks: new Map([["brain.config", { state: "ok", reason: "configured" }], ["brain.render", { state: "ok", reason: "managed_block_present" }], ["registry.installs", { state: "ok", reason: "empty" }]]) };
const hub = (more = {}, state = {}) => describe({ target: omp, live: connected, can: { mcp: true }, now: 0, report: checked, overview: readOverview(JSON.stringify(overview(more)), "qa", 0), ...state });
const spending = (used, more, shared = 60) => ({ spending: { state: "ok", today_usd: "1.23", month_usd: "45.6", budgets: [{ name: "Shared", kind: "shared", period: "week", used_percent: shared }, { name: "Yours", kind: "own", period: "month", used_percent: used, limit_usd: "100", resets_at: "2027-01-01T00:00:00Z" }], ...more } });

test("spending is always the first row, and focus starts on what needs the person", async t => {
  assert.deepEqual([hub().items[0].id, hub().start], ["spend", "approvals"]);
  const calm = hub({ approvals: { state: "ok", waiting: 0, items: [] } });
  assert.deepEqual([calm.items[0].id, calm.start, calm.headline], ["spend", "spend", "Nothing needs you"]);
  const f = fixture(t, { live: { ...connected, mcp: { state: "signed_out" } }, actions: { session: () => session } });
  const done = f.open();
  await f.until(/› ▲ hepm/);
  const lines = (await f.until(/\$45\.60/)).split("\n");
  assert.ok(lines.findIndex(l => / Spend /.test(l)) < lines.findIndex(l => /need you/.test(l)));
  assert.match(lines.join("\n"), /Budget +▰+▱+ +45% of \$100\.00 monthly · resets Jan 1\n +Session 182k in · 9\.4k out · \$0\.42 · not hepos\n/);
  f.press("esc"); await done;
});

test("near and over the budget the spending itself warns, without counting as a repair", () => {
  const quiet = { approvals: { state: "ok", waiting: 0 } };
  const says = used => { const { items, headline, tone, start } = hub({ ...spending(used), ...quiet }); assert.equal(start, "spend"); return [items[0].tone, tone, headline]; };
  assert.deepEqual(says(79), ["ok", "ok", "Nothing needs you"]);
  for (const used of [80, 99]) assert.deepEqual(says(used), ["warn", "warn", "Close to your monthly limit"]);
  for (const used of [100, 130]) assert.deepEqual(says(used), ["bad", "bad", "Your monthly limit is reached"]);
  assert.equal(hub(spending(100)).headline, "1 thing needs you", "a repair still comes first");
  // At a shared limit requests can be refused too. The person's own limit comes first.
  const shared = hub({ ...spending(10, {}, 100), ...quiet });
  assert.deepEqual([shared.items[0].tone, shared.headline, shared.start], ["warn", "A shared budget is used up", "spend"]);
  assert.match(shared.items[0].value, /A shared budget is used up$/);
  assert.equal(shared.items[0].spending.budgets[0].label, "Shared budget");
  assert.equal(hub({ ...spending(100, {}, 100), ...quiet }).headline, "Your monthly limit is reached");
  assert.equal(hub({ ...spending(10, {}, 99), ...quiet }).headline, "Nothing needs you");
});

test("without spending the block keeps its place, says why and shows no amount, but still this session", () => {
  for (const [more, state, why] of [
    [{ workspace: undefined, spending: { state: "signed_out" } }, {}, /Sign in with hep/], [{ spending: { state: "unsupported" } }, {}, /does not report spending yet/],
    [{ spending: { state: "unavailable" } }, {}, /did not load/], [{}, { overview: null }, /Update hep/],
    [{}, { overview: null, report: { status: "missing", checks: new Map() } }, /Install hep/], [{}, { overview: undefined }, /Reading/],
  ]) {
    const [first] = hub(more, { ...state, session }).items;
    assert.equal(first.id, "spend");
    assert.match(first.value, why);
    assert.doesNotMatch(first.value, /\$|\d/);
    assert.equal(first.meter, undefined);
    assert.match(first.session[0], /^182k in .* not hepos$/);
  }
});

test("this session is counted by model from the harness's records and kept apart from the Gateway", () => {
  const call = (provider, model, usage, type = "message") => type === "message" ? { type, message: { role: "assistant", provider, model, usage } } : { type, provider, model, usage };
  const entries = [
    { type: "message", message: { role: "user" } },
    call("anthropic", "opus", { input: 10, output: 5, cacheRead: 80, cacheWrite: 10, cost: { total: .4 } }),
    call("hep-qa-infra", "gpt", { input: 1000, output: 50, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } }),
    call("anthropic", "opus", { input: 0, output: 5, cacheRead: 100, cacheWrite: 0, cost: { total: .1 } }, "model_usage"),
    call("anthropic", "failed", { input: 0, output: 0 }),
  ];
  const usage = sessionUsage({ getEntries: () => entries }, "hep-qa-infra");
  assert.deepEqual(usage.models.map(m => [m.name, m.ours, m.input, m.cached, m.output]), [["gpt", true, 1000, 0, 50], ["opus", false, 200, 180, 10]]);
  assert.deepEqual([usage.input, usage.cached, usage.output, usage.cost], [1200, 180, 60, .5]);
  const [spend] = hub({}, { session: usage }).items;
  assert.deepEqual(spend.session, ["1.2k in · 60 out · $0.50+ · partly hepos", "1.2k in · $0.50+ · partly hepos"]);
  assert.match(hub({}, { session: { ...usage, models: usage.models.filter(m => m.ours) } }).items[0].session[0], /\$0\.50\+$/);
  assert.equal(spend.value, "Month: charged by hepos $45.60");
  assert.equal(sessionUsage({ getEntries: () => [] }, "hep"), undefined);
  assert.equal(sessionUsage(undefined, "hep"), undefined);
});

test("what nobody checked is named, in the headline and when the connections are folded, and never counts as fine", async t => {
  const calm = { approvals: { state: "ok", waiting: 0 } }, says = (more, state) => { const { headline, tone } = hub({ ...calm, ...more }, state); return [headline, tone]; };
  assert.deepEqual(says(), ["Nothing needs you", "ok"]);
  assert.deepEqual(says({}, { live: { ...connected, mcp: { state: "unknown" } } }), ["Not checked: hepm", "off"]);
  assert.deepEqual(says({}, { live: { mcp: { state: "unknown" }, gateway: { ...connected.gateway, state: "unchecked" } } }), ["Not checked: Gateway, hepm", "off"]);
  assert.deepEqual(says({}, { live: { ...connected, mcp: { state: "connecting" } } }), ["Checking…", "busy"]);
  assert.deepEqual(says({ approvals: { state: "unavailable" } }), ["Not checked: Approvals", "off"]);
  assert.deepEqual(says({ spending: { state: "unavailable" } }), ["Not checked: Spend", "off"]);
  assert.deepEqual(says({}, { report: { status: "ok", checks: new Map() } }), ["Not checked: Brain, Registry", "off"]);
  // Turned off by the person, or not there yet: nothing to check.
  assert.deepEqual(says({ todo: { state: "unsupported" } }, { live: { ...connected, mcp: { state: "off" } } }), ["Nothing needs you", "ok"]);
  const f = fixture(t, { live: { ...connected, mcp: { state: "unknown" } } }), done = f.open();
  await f.until(/Workspace +Acme/);
  f.size(48, 14);
  assert.match(f.shown(), /· hepm: not checked/);
  assert.doesNotMatch(f.shown(), /hepm[^·\n]*: nothing to do/);
  f.press("esc"); await done;
});

test("a section that was not read says so and never shows a number", () => {
  const state = (sections) => describe({ target: omp, live: connected, can: { mcp: true }, now: 0, report: { status: "ok", checks: new Map() }, overview: readOverview(JSON.stringify(overview({ workspace: undefined, ...sections })), "qa", 0) });
  const rows = Object.fromEntries(state({ spending: { state: "unavailable" }, approvals: { state: "signed_out" }, todo: { state: "unsupported" }, brain: { state: "unavailable" } }).items.map(i => [i.id, i]));
  assert.deepEqual([rows.spend.value, rows.approvals.value, rows.todo.value], ["Spending did not load. Press r to try again", "Sign in with hep to see this", "Not available yet"]);
  assert.doesNotMatch(JSON.stringify([rows.spend, rows.approvals, rows.todo, rows.brain]), /\d/);
  const partial = Object.fromEntries(state({ spending: { state: "ok" }, approvals: { state: "ok" }, todo: { state: "ok", scope: "workspace", decisions: 2, more: true } }).items.map(i => [i.id, i]));
  assert.deepEqual([partial.spend.value, partial.approvals.value, partial.todo.value, partial.todo.group], ["Amount not known", "Count not known", "2+ open in the workspace", "glance"]);
  assert.equal(readOverview(JSON.stringify(overview()), "prod", 0), undefined);
});

test("an amount or a share with unpriced requests is only a lower bound", () => {
  const spending = { state: "ok", today_usd: "1.2", today_unpriced_requests: 1, month_usd: "45.6", unpriced_requests: 2, budgets: [{ name: "Yours", kind: "own", period: "month", used_percent: 45, limit_usd: "100", unpriced_requests: 2 }, { name: "Shared", kind: "shared", period: "week", used_percent: 60, limit_usd: "9" }] };
  const spend = describe({ target: omp, live: connected, can: {}, now: 0, overview: readOverview(JSON.stringify(overview({ spending })), "qa", 0) }).items.find(i => i.id === "spend");
  assert.equal(spend.value, "Today: charged by hepos $1.20+. Month: charged by hepos $45.60+");
  assert.deepEqual(spend.spending.budgets.map(b => [b.label, b.text.at(-2)]), [["Budget", "at least 45% of $100.00"], ["Shared budget", "60%"]], "a shared budget has no amounts");
  assert.ok(spend.spending.notes.includes("+ some have no known price"));
});

test("titles cannot steer the terminal and addresses only lead to hepos", () => {
  const page = "https://approvals.qa.hep.dev/proposals?queue=mine", row = (id, part) => hub({ [id]: { state: "ok", ...part } }).items.find(item => item.id === id);
  assert.equal(row("approvals", { waiting: 5, items: [{ id: "a", title: "\x1b[31mHi\n\u202e" }], url: page }).detail, "Unchanged longest: Hi");
  for (const id of ["approvals", "brain", "todo"]) {
    assert.deepEqual([row(id, { entries: 1, url: page }).action, row(id, { entries: 1, url: page }).opens.url], ["Open", page]);
    for (const url of ["https://evil.example/hep.dev", "http://approvals.qa.hep.dev/", "https://user@x.hep.dev/", "https://evilhep.dev/", "file:///etc/passwd", undefined]) {
      const { action, opens } = row(id, { entries: 1, url });
      assert.deepEqual([action === "Open", opens], [false, undefined], `${id} ${url}`);
    }
  }
});

test("Enter on Brain opens it, except where something has to be set up or repaired", () => {
  const url = "https://brain.qa.hep.dev/brain", facts = (config, render) => ({ report: { status: "ok", checks: new Map([["brain.config", config], ["brain.render", render]].filter(([, c]) => c).map(([id, [state, reason]]) => [id, { state, reason }])) } });
  const configured = ["ok", "configured"], brain = more => ({ brain: { state: "ok", entries: 128, url, ...more } });
  for (const [told, action, also, state, more] of [
    ["fine", "Open", "Check files", facts(configured, ["ok", "managed_block_present"])], ["no guidance yet", "Open", "Write guidance", facts(configured, ["skipped", "no_managed_block"])],
    ["no repository", "Open", undefined, facts(["unavailable", "no_accessible_checkout"])], ["turned off", "Open", undefined, facts(["skipped", "turned_off"])],
    ["not set up", "Set up", undefined, facts(["skipped", "not_configured"])], ["a broken block", "Check files", undefined, facts(configured, ["failed", "invalid_managed_block"])],
    ["a broken file", undefined, undefined, facts(["failed", "invalid_configuration"])], ["no such project", undefined, undefined, facts(configured, ["ok", "managed_block_present"]), { project: { slug: "x", exists: false } }],
    ["no page known", "Check files", undefined, facts(configured, ["ok", "managed_block_present"]), { url: undefined }],
  ]) {
    const item = hub(brain(more), state).items.find(({ id }) => id === "brain");
    assert.deepEqual([item.action, item.also], [action, also], told);
  }
});

test("Approvals and Decisions can be opened also when nothing waits", () => {
  const { items, headline } = hub({ approvals: { state: "ok", waiting: 0, items: [], url: "https://approvals.qa.hep.dev/" }, todo: { state: "ok", scope: "workspace", decisions: 0, items: [], url: "https://todo.qa.hep.dev/inbox" } });
  assert.deepEqual(["approvals", "todo"].map(id => { const { value, action, health } = items.find(item => item.id === id); return [value, action, health]; }),
    [["Nothing waiting for you", "Open", "fine"], ["None open in the workspace", "Open", "fine"]]);
  assert.equal(headline, "Nothing needs you");
});

test("the Gateway row names the model in use, its provider, the hepos count and the reason", () => {
  const gateway = (g) => describe({ target: omp, live: { ...connected, gateway: { ...connected.gateway, ...g } }, can: { gatewayRefresh: true, gatewaySignIn: true, models: true }, now: 0, overview: null, report: { status: "ok", checks: new Map() } }).items.find(i => i.id === "gateway");
  const other = gateway({});
  assert.deepEqual([other.value, other.detail, other.group, other.action], ["claude-opus-5-5 · Anthropic, not hepos", "This session uses a model outside hepos. 23 hepos models available.", "connections", "Choose a model"]);
  assert.equal(gateway({ ours: true, model: "gpt-5.6" }).value, "gpt-5.6 · hepos");
  assert.deepEqual([gateway({ model: undefined }).value, gateway({ count: 0, state: "unreachable" }).detail], ["No model chosen", "No hepos models yet. Could not refresh: hepos did not answer."]);
  const expired = gateway({ state: "expired" });
  assert.deepEqual([expired.detail, expired.action, expired.group], ["23 hepos models saved earlier. Could not refresh: the sign-in expired.", "Sign in", "needs"]);
  assert.equal(gateway({ state: "stale" }).action, "Refresh");
  assert.deepEqual([gateway({ state: "signed_out" }).group, gateway({ state: "signed_out", ours: true }).group], ["connections", "needs"]);
  assert.match(gateway({ state: "missing" }).detail, /omp profile fallback/);
});

const signedOut = { ...connected, mcp: { state: "signed_out" } };
test("a 401 leads to one question, then the sign-in, then the tools, with no restart", async t => {
  const steps = [];
  const f = fixture(t, { live: signedOut, answer: overview({ approvals: { state: "ok", waiting: 0, items: [] } }), actions: {
    async signInMcp(_, signal, opened) { steps.push("sign in"); opened("https://id/authorize"); await sleep(30); return { state: "connected", tools: 14 }; },
  } });
  const done = f.open();
  await f.until(/› ▲ hepm +Signed out +⏎ Sign in/);
  f.press("enter");
  await f.until(/Sign in to hepm\?/);
  assert.match(f.shown(), /Opens your browser/);
  assert.deepEqual(steps, []);
  f.yes();
  await f.until(/Finish the sign-in in your browser/);
  await f.until(/hepm +14 tools ready/);
  await f.until(/Nothing needs you +hepm is connected/);
  f.press("esc"); await done;
});

test("canceling the question starts nothing, and Esc during the sign-in stops it", async t => {
  let started = 0, stopped = false;
  const f = fixture(t, { live: signedOut, actions: {
    signInMcp: (_, signal) => { started++; return new Promise(resolve => signal.addEventListener("abort", () => { stopped = true; resolve({ state: "signed_out" }); })); },
  } });
  const done = f.open("doctor");
  await f.until(/› ▲ hepm/);
  f.press("enter"); await f.until(/Sign in to hepm\?/);
  f.press("esc"); await f.until(/things? needs? you/);
  assert.equal(started, 0);
  f.press("enter"); await f.until(/Sign in to hepm\?/);
  f.yes(); await f.until(/Esc Cancel/);
  f.press("esc"); await f.until(/Sign-in canceled/);
  assert.deepEqual([started, stopped], [1, true]);
  assert.match(f.shown(), /hepm +Signed out/);
  f.press("esc"); await done;
});

test("without the harness's own steps a row prepares its command and keeps a draft", async t => {
  const f = fixture(t, { live: { ...signedOut, mcp: { state: "unknown" } }, actions: { can: () => ({ mcp: false, gatewayRefresh: false, gatewaySignIn: false, models: false }) } });
  let done = f.open();
  f.prompt = "my draft";
  await f.focus("hepm");
  f.press("enter");
  await f.until(/Your draft is kept\. Run \/mcp test hep-qa:hepm yourself/);
  assert.equal(f.prompt, "my draft");
  f.prompt = "";
  f.press("enter");
  await done;
  assert.equal(f.prompt, "/mcp test hep-qa:hepm");
  done = f.open();
  f.prompt = "";
  await f.focus("Gateway");
  f.press("enter"); await done;
  assert.equal(f.prompt, "/switch");
});

test("a server that is not ours offers no sign-in", async t => {
  const f = fixture(t, { live: { ...connected, mcp: { state: "other" } }, actions: { signInMcp: () => assert.fail("signed in"), reconnectMcp: () => assert.fail("connected") } });
  const done = f.open();
  await f.until(/hepm +Name taken by another server/);
  await f.focus("hepm"); f.press("enter"); await done;
  assert.equal(f.prompt, "/mcp list");
});

for (const [state, action, method, page] of [["expired", "Sign in", "signInGateway", /Sign in to the Gateway\?/], ["unreachable", "Refresh", "refreshModels", undefined]]) {
  test(`a Gateway list that is ${state} is repaired from its row, and Esc stops that`, async t => {
    let fixed = false, aborted = false, hold = true, calls = 0;
    const work = async (_, signal) => {
      calls++;
      if (hold) return new Promise((_, reject) => signal.addEventListener("abort", () => { aborted = true; reject(new Error("private")); }));
      fixed = true;
    };
    const f = fixture(t, { actions: { [method]: work, live: async () => ({ ...connected, gateway: { ...connected.gateway, state: fixed ? "ready" : state } }),
      can: () => ({ mcp: true, gatewayRefresh: false, gatewaySignIn: true, models: true, ...(state === "unreachable" ? { gatewayRefresh: true } : {}) }) } });
    hold = state === "expired";
    if (state === "unreachable") { hold = true; }
    const done = f.open();
    await f.focus("Gateway");
    assert.match(f.shown(), new RegExp(`⏎ ${action}`));
    const go = async () => { f.press("enter"); if (page) { await f.until(page); f.yes(); } };
    await go(); await f.until(/Esc Cancel/);
    f.press("esc"); await f.until(/things? needs? you/);
    assert.equal(aborted, true);
    assert.doesNotMatch(f.shown(), /private/);
    hold = false;
    await f.focus("Gateway"); await go();
    await f.until(/● Gateway[^\n]*⏎ Choose a model/);
    f.press("esc"); await done;
  });
}

test("opening the panel and r list the models again, also when nothing is wrong", async t => {
  let count = 8;
  const f = fixture(t, { actions: { live: async () => ({ ...connected, gateway: { ...connected.gateway, count } }), refreshModels: async () => { count += 2; } } });
  const done = f.open();
  await f.focus("Gateway"); await f.until(/10 hepos models\s+available/);
  f.press("r"); await f.until(/12 hepos models\s+available/);
  f.press("esc"); await done;
  assert.equal(count, 12, "once each");
});

test("without a Gateway sign-in opening the panel lists nothing", async t => {
  for (const state of ["signed_out", "missing", "off"]) {
    const f = fixture(t, { live: { ...connected, gateway: { ...connected.gateway, state } }, actions: { refreshModels: () => assert.fail(state) } });
    const done = f.open();
    await f.until(/Connections/); f.press("r"); await f.until(/Refreshing/); await f.until(/^(?![^]*Refreshing)/);
    f.press("esc"); await done;
  }
});

test("choosing a hepos model switches this session after a pick, not before", async t => {
  const used = [];
  const f = fixture(t, { actions: { models: () => [{ id: "opus", name: "Claude Opus" }, { id: "gpt", name: "GPT" }], useModel: async (_, id) => { used.push(id); return true; } } });
  const done = f.open();
  await f.focus("Gateway"); f.press("enter");
  await f.until(/› +Keep claude-opus-5-5/);
  f.press("g", "p", "t"); await f.until(/› +GPT/);
  assert.doesNotMatch(f.shown(), /Claude Opus|Keep/);
  assert.deepEqual(used, []);
  f.press("enter"); await f.until(/now uses GPT/);
  assert.deepEqual(used, ["gpt"]);
  f.press("esc"); await done;
});

const linked = { approvals: { state: "ok", waiting: 2, more: false, items: [{ title: "First" }, { title: "Second" }], url: "https://approvals.qa.hep.dev/proposals?queue=mine" },
  brain: { state: "ok", entries: 128, project: { slug: "launch", exists: true }, url: "https://brain.qa.hep.dev/brain" }, todo: { state: "ok", scope: "workspace", decisions: 1, items: [{ title: "Which region?" }], url: "https://todo.qa.hep.dev/inbox" } };
// A panel with those pages, on a computer with a clipboard, or one whose program fails.
function opening(t, openPage, clipboard = "cat > $d/copy") {
  process.env.DISPLAY = ":77"; t.after(() => { delete process.env.DISPLAY; });
  const opened = [], f = fixture(t, { answer: overview(linked), actions: { openPage: async url => { opened.push(url); return openPage?.(); } } });
  f.bin("xclip", `#!/bin/sh\n${clipboard}\n`);
  const { focus } = f;
  return Object.assign(f, { opened, async focus(row) { await f.until(/● Brain +128 entries/); await focus(row); }, copied: () => f.has("copy") ? readFileSync(join(f.ctx.cwd, "..", "copy"), "utf8") : "" });
}

test("Enter on Approvals, Brain and Decisions opens the page and copies its address, on the main page and at once", async t => {
  // The browser does not say how it went until the end.
  const waits = [];
  const f = opening(t, () => new Promise(resolve => waits.push(resolve))), done = f.open();
  for (const [row, name, { url }] of [["Approvals", "Approvals", linked.approvals], ["Brain", "Brain", linked.brain], ["Decisions", "Todo", linked.todo]]) {
    await f.focus(row);
    assert.match(f.shown(), new RegExp(`› . ${row}[^\n]*⏎ Open`));
    f.press("enter");
    assert.match(f.shown(), new RegExp(`Opening hepos ${name} in your browser`));
    await f.until(new RegExp(`At a glance[^]*Connections`)); await f.until(new RegExp(`Opening hepos ${name} in your browser · address copied`));
    assert.deepEqual([f.opened.at(-1), f.copied()], [url, url]);
    f.size(48, 24); assert.match(f.shown(), new RegExp(`Opening hepos ${name} · address copied`)); f.size(80, 24);
    waits.pop()(true); await sleep(20);
    assert.match(f.shown(), new RegExp(`Opening hepos ${name} in your browser · address copied`));
  }
  assert.equal(f.opened.length, 3);
  f.press("esc"); await done;
});

test("two quick Enters open one tab, whether or not the browser answered in between", async t => {
  for (const slow of [0, 100]) {
    const f = opening(t, async () => { await sleep(slow); return true; }), done = f.open();
    await f.focus("Approvals");
    f.press("enter", "enter"); await sleep(60); f.press("enter"); await f.until(/address copied/);
    await sleep(150); f.press("enter"); await sleep(20);
    assert.equal(f.opened.length, 1);
    assert.match(f.shown(), /Opening hepos Approvals in your browser · address copied/);
    f.press("esc"); await done;
  }
});

test("while the browser starts, the other rows work, and the last page chosen is the one that is told and copied", async t => {
  const answers = [], f = opening(t, () => new Promise(resolve => answers.push(resolve)), "a=$(cat); case $a in *approvals*) sleep .1;; esac; printf %s \"$a\" > $d/copy"), done = f.open();
  await f.focus("Approvals"); f.press("enter"); await sleep(10);
  await f.focus("Brain"); f.press("enter"); await f.until(/Opening hepos Brain in your browser · address copied/);
  assert.deepEqual([f.opened, f.copied()], [[linked.approvals.url, linked.brain.url], linked.brain.url]);
  answers[0](false); await sleep(20);
  assert.match(f.shown(), /Opening hepos Brain in your browser/);
  f.press("right"); await f.until(/Check files/);
  answers[1](false); f.press("esc"); await f.until(/No browser opened here\. The address is in your clipboard/);
  f.press("esc"); await done;
});

test("a browser that is still starting gets no second page, however late the second Enter", async t => {
  const f = opening(t, async () => { await sleep(1900); return true; }), done = f.open();
  await f.focus("Approvals"); f.press("enter"); await sleep(1650); f.press("enter"); await sleep(20);
  assert.equal(f.opened.length, 1);
  assert.match(f.shown(), /Opening hepos Approvals in your browser · address copied/);
  f.press("esc"); await done;
});

test("a page that could not open can be tried again at once", async t => {
  for (const clipboard of ["exit 1", "cat > $d/copy"]) {
    let works = false;
    const f = opening(t, () => works, clipboard), done = f.open();
    await f.focus("Approvals"); f.press("enter");
    if (clipboard === "exit 1") { await f.until(/a Show address/); f.press("esc"); await f.until(/At a glance/); f.press("enter"); await f.until(/a Show address/); f.press("esc"); await f.until(/At a glance/); }
    else { await f.until(/in your clipboard/); f.press("enter"); await f.until(/in your clipboard/); }
    assert.equal(f.opened.length, 2);
    works = true; f.press("enter"); await sleep(20);
    assert.equal(f.opened.length, 3);
    assert.match(f.shown(), /Opening hepos Approvals in your browser/);
    f.press("esc"); await done;
  }
});

test("a browser that refuses is told at once, and the slow clipboard after it", async t => {
  const f = opening(t, () => false, "cat > $d/copy; while [ ! -f $d/go ]; do sleep .02; done"), done = f.open();
  await f.focus("Approvals"); f.press("enter"); await sleep(50);
  assert.match(f.shown(), /No browser opened here/); assert.doesNotMatch(f.shown(), /Opening|clipboard/);
  f.put("go", ""); await f.until(/No browser opened here\. The address is in your clipboard/);
  f.press("esc"); await done;
});

test("a failure that comes while another page is open says how to get the address, and that works", async t => {
  const answers = [], f = opening(t, () => new Promise(resolve => answers.push(resolve)), "exit 1"), done = f.open();
  await f.focus("Approvals"); f.press("enter"); await sleep(10); f.press("right"); await f.until(/› +Open/);
  answers[0](false); await sleep(50); f.press("esc");
  await f.until(/No browser opened here\. Open hepos Approvals again for the address/);
  f.size(48, 24); assert.match(f.shown(), /No browser · open it again for the address/); f.size(80, 24);
  // The address comes also when the clipboard works by then.
  f.bin("xclip", "#!/bin/sh\ncat > $d/copy\n");
  f.press("enter"); await sleep(5); answers[1](false); await f.until(/The address is in your clipboard[^]*a Show address/);
  f.press("esc"); await f.until(/At a glance/); f.press("esc"); await done;
});

test("a page that opens is told in normal text, a failure in the color of a warning, and other notes stay quiet", () => {
  const cells = s => s.length, draw = layout(cells, { sign: () => "" });
  const role = (notice, width, height) => draw.pane({ hub: { ...hub(), notice }, focus: "approvals" }, width, height).flatMap(row => row.line).find(([s]) => /Opening|No browser|Refreshing/.test(s))[1];
  const opens = { words: ["Opening it"], failed: false }, refused = { words: ["No browser opened here"], failed: true };
  for (const width of [48, 80]) {
    assert.deepEqual([opens, refused, "Refreshing…"].map(notice => role(notice, width, 24)), [undefined, "warn", "quiet"]);
    assert.deepEqual([opens, refused, "Refreshing…"].map(notice => role(notice, width, 8)), [undefined, "warn", undefined]);
  }
});

test("Esc right after Enter closes the panel, and nothing comes back", async t => {
  const f = opening(t, async () => { await sleep(100); return false; }, "exit 1"), done = f.open();
  await f.focus("Approvals"); f.press("enter", "esc"); await done;
  await sleep(200);
  assert.deepEqual([f.isOpen(), f.opened.length, f.notices], [false, 1, []]);
});

test("without a browser the main page says so and where the address is", async t => {
  const f = opening(t, () => false), done = f.open();
  await f.focus("Approvals"); f.press("enter");
  await f.until(/No browser opened here\. The address is in your clipboard[^]*At a glance/);
  assert.equal(f.copied(), linked.approvals.url);
  assert.doesNotMatch(f.shown(), /Opening|https:/);
  f.size(48, 24); assert.match(f.shown(), /No browser · address in your clipboard/);
  f.press("esc"); await done;
});

test("without a clipboard nothing is called copied, and without a browser too there is the address to show", async t => {
  const f = opening(t, () => true, "exit 1"), done = f.open();
  await f.focus("Brain"); f.press("enter"); await sleep(100);
  assert.match(f.shown(), /Opening hepos Brain in your browser/); assert.doesNotMatch(f.shown(), /copied|clipboard/);
  f.press("esc"); await done;
  const g = opening(t, () => false, "exit 1"), end = g.open();
  await g.focus("Brain"); g.press("enter");
  await g.until(/No browser could be opened from here[^]*Show the address and open it yourself[^]*a Show address/);
  g.press("esc"); await g.until(/At a glance/);
  assert.doesNotMatch(g.shown(), /Opening|clipboard/);
  g.press("esc"); await end;
});

test("the details keep the other steps, and name no list", async t => {
  const f = opening(t, () => true), done = f.open();
  await f.focus("Approvals"); f.press("right"); await f.until(/2 waiting for you[^]*› +Open/);
  assert.doesNotMatch(f.shown(), /Second|See all/);
  f.press("enter"); await f.until(/At a glance/); await f.until(/Opening hepos Approvals/);
  await f.focus("Brain"); f.press("right"); await f.until(/› +Open[^]*Check files/);
  assert.equal(f.shown().match(/\bOpen\b/g).length, 1, "one way to open it");
  f.press("down", "enter"); await f.until(/This checkout is up to date/);
  assert.match(f.log(), /brain sync --check/);
  f.press("esc"); await f.until(/At a glance/); f.press("esc"); await done;
});

for (const [where, ssh, pages] of [["here", "", 1], ["over SSH", "10.0.0.1 1 10.0.0.2 22", 0]]) test(`hep signs in from the panel ${where}: ${pages} pages, and always the code and a way without that browser`, async t => {
  const before = process.env.SSH_CONNECTION;
  process.env.SSH_CONNECTION = ssh;
  t.after(() => { if (before === undefined) delete process.env.SSH_CONNECTION; else process.env.SSH_CONNECTION = before; });
  const f = fixture(t, { answer: overview({ workspace: undefined }), checks: '{"id":"cli.session","state":"failed","reason":"signed_out","source":"credential_store"}' });
  const done = f.open("workspace");
  await f.until(/Workspace +Signed out/);
  f.press("enter"); await f.until(/Sign hep in to hepos\?/);
  assert.doesNotMatch(f.log(), /login/);
  f.yes(); await f.until(/Confirm the code ABCD-EFGH[^]*Nothing opened\? Show the address and open it yourself\./);
  assert.doesNotMatch(f.shown(), /https:/);
  f.put("approve", ""); await f.until(/hep is signed in/);
  assert.deepEqual([f.pages(), f.opened], [pages, []]);
  f.press("esc"); await done;
});

test("a workspace switch needs a yes, and defaults to Cancel", async t => {
  const f = fixture(t, { answer: null });
  const done = f.open("workspace");
  await f.until(/Signed in +⏎ Check/); f.press("enter");
  await f.until(/Acme +⏎ Switch/); f.press("enter");
  await f.until(/Beta/); f.press("enter");
  await f.until(/› +Cancel/);
  assert.match(f.shown(), /Changes every QA CLI terminal/);
  f.press("enter"); await f.until(/Acme/);
  assert.doesNotMatch(f.log(), /workspaces use/);
  f.press("enter"); await f.until(/Beta/); f.press("enter"); await f.until(/› +Cancel/);
  f.press("up", "enter");
  await f.until(/Workspace +Beta/);
  assert.equal(f.log().match(/workspaces use/g).length, 1);
  f.press("esc"); await done;
});

test("a canceled switch says nothing about the workspace until hep has ended, also in a reopened panel", async t => {
  const f = fixture(t, { answer: null });
  f.put("stuck", "");
  let done = f.open("workspace");
  await f.until(/⏎ Check/); f.press("enter");
  await f.until(/⏎ Switch/); f.press("enter");
  await f.until(/Beta/); f.press("enter"); await f.until(/› +Cancel/);
  f.press("up", "enter");
  await f.until(/Switching to Beta/);
  for (let i = 0; i < 100 && !/workspaces use/.test(f.log()); i++) await sleep(10);
  await sleep(100);
  f.press("esc");
  await f.until(/Finishing the switch/);
  const before = f.log();
  f.press("esc"); await done;
  done = f.open("workspace");
  await f.until(/Finishing the switch/);
  assert.doesNotMatch(f.shown(), /Acme|Signed in/);
  assert.doesNotMatch(f.log().slice(before.length), /workspaces list|overview|doctor/);
  await f.until(/⏎ Check/);
  f.press("enter"); await f.until(/Workspace +Beta/);
  f.press("esc"); await done;
});

test("once a switch starts, nothing read from the old workspace stays on screen", async t => {
  const f = fixture(t);
  f.put("stuck", "");
  const done = f.open("workspace");
  await f.until(/Acme +⏎ Switch[^]*Approvals|Approvals[^]*Acme +⏎ Switch/); f.press("enter");
  await f.until(/Beta/); f.press("enter"); await f.until(/› +Cancel/); f.press("up", "enter");
  await f.until(/Switching to Beta/);
  for (let i = 0; i < 100 && !/workspaces use/.test(f.log()); i++) await sleep(10);
  await sleep(100);
  f.press("esc");
  await f.until(/Finishing the switch/);
  assert.doesNotMatch(f.shown(), /waiting for you|\$45|128 entries|Acme/);
  f.press("esc"); await done;
});

test("the time that a switch takes does not count against the answers that come after it", async t => {
  const f = fixture(t), { now } = Date;
  t.after(() => { Date.now = now; });
  f.put("stuck", ""); f.put("slow", "");
  const done = f.open("workspace");
  await f.until(/Acme +⏎ Switch/); f.press("enter");
  await f.until(/Beta/); f.press("enter"); await f.until(/› +Cancel/); f.press("up", "enter");
  await f.until(/Switching to Beta/);
  for (let i = 0; i < 100 && !/workspaces use/.test(f.log()); i++) await sleep(10);
  await sleep(100);
  f.press("esc");
  await f.until(/Finishing the switch/);
  assert.match(f.shown(), /Checking…/);
  // As if hep took this long to end it.
  Date.now = () => now() + 20_000;
  for (let i = 0; i < 300 && /Finishing the switch/.test(f.shown()); i++) await sleep(5);
  assert.match(f.shown(), /◌ Checking…/);
  assert.doesNotMatch(f.shown(), /Not checked:/);
  f.press("esc"); await done;
});

const bare = '{"id":"cli.session","state":"ok","reason":"credential_present","source":"credential_store"},{"id":"brain.config","state":"skipped","reason":"not_configured","source":"checkout"}';
test("Brain setup suggests the repository's project, names the files, asks once and lists what to commit", async t => {
  const f = fixture(t, { checks: bare, project: undefined });
  const done = f.open("brain");
  await f.until(/Brain +Not set up in this repository +⏎ Set up/);
  f.press("enter");
  await f.until(/Which Brain project/);
  assert.match(f.shown(), /› +repo +matches this repository/);
  assert.doesNotMatch(f.shown(), /BAD|teams/);
  f.press("enter");
  await f.until(/Set up Brain with repo\?/);
  assert.match(f.shown(), /Workspace: Acme[^]*\.brain\.yaml[^]*\.gitignore[^]*AGENTS\.md/);
  assert.equal(existsSync(join(f.root, ".brain.yaml")), false);
  assert.match(f.shown(), /CLAUDE\.local\.md: guidance only for you/);
  f.yes();
  await f.until(/Brain is set up with repo/);
  assert.match(f.shown().replace(/\n +/g, " "), /ask for it with \/skill:hep-qa-brain-init/);
  assert.match(f.shown(), /Review and commit:\n *\.brain\.yaml\n *\.gitignore\n *AGENTS\.md\n\n? *\n? *Only on this computer, Git ignores it:\n *CLAUDE\.local\.md/);
  assert.match(f.log(), /brain api GET \/v1\/workspace --json --env qa\nbrain init --project repo --env qa\nbrain api GET \/v1\/workspace --json --env qa\nbrain sync --env qa/);
  f.press("esc"); await f.until(/At a glance/); f.press("esc"); await done;
});

for (const [step, keys, screen] of [["the project list", ["esc"], /Which Brain project/], ["the question", ["enter", "wait", "esc"], /Set up Brain with/]]) {
  test(`leaving Brain setup at ${step} writes nothing`, async t => {
    const f = fixture(t, { checks: bare });
    const done = f.open("brain");
    await f.until(/⏎ Set up/); f.press("enter"); await f.until(/Which Brain project/);
    for (const key of keys) if (key === "wait") await f.until(screen); else f.press(key);
    await f.until(/At a glance/);
    assert.doesNotMatch(f.log(), /brain init|brain sync --env/);
    f.press("esc"); await done;
  });
}

test("Brain setup never touches an existing .brain.yaml, needs Git and says when hep is signed out", async t => {
  const f = fixture(t, { checks: bare });
  writeFileSync(join(f.root, ".brain.yaml"), "mine");
  let done = f.open("brain");
  await f.until(/⏎ Set up/); f.press("enter"); await f.until(/already has \.brain\.yaml/);
  f.press("esc"); await f.until(/At a glance/);
  rmSync(join(f.root, ".brain.yaml")); f.put("refused", "");
  f.press("enter"); await f.until(/hep is signed out, or has no Brain access/);
  f.press("esc"); await f.until(/At a glance/); f.press("esc"); await done;
  assert.doesNotMatch(f.log(), /brain init/);
  const none = fixture(t, { checks: bare, repo: false });
  done = none.open("brain");
  await none.until(/⏎ Set up/); none.press("enter"); await none.until(/not a Git repository/);
  none.press("esc"); await none.until(/At a glance/); none.press("esc"); await done;
});

test("a failed write after init keeps the setup and offers another try", async t => {
  const f = fixture(t, { checks: bare });
  f.put("syncfail", "");
  const done = f.open("brain");
  await f.until(/⏎ Set up/); f.press("enter"); await f.until(/Which/); f.press("enter"); await f.until(/Set up Brain with/); f.yes();
  await f.until(/its guidance is not written yet[^]*\.brain\.yaml[^]*› +Later/);
  rmSync(join(f.root, "../syncfail")); f.yes();
  await f.until(/Brain is set up with repo/);
  assert.equal(f.log().match(/brain init/g).length, 1);
  f.press("esc"); await f.until(/At a glance/); f.press("esc"); await done;
});

test("setting up models previews the files, asks, and passes the running profile", async t => {
  const f = fixture(t, { live: { ...connected, gateway: { ...connected.gateway, count: 0, state: "missing" } } });
  const done = f.open();
  await f.focus("Gateway"); f.press("enter");
  await f.until(/hep writes:[^]*extensions\/x\/index\.ts/);
  assert.doesNotMatch(f.log(), /--yes/);
  f.yes(); await f.until(/Restart to load the models/);
  assert.match(f.log(), /install gateway --harness omp --env qa --omp-profile fallback --json --yes/);
  f.press("esc"); await f.until(/At a glance/); f.press("esc"); await done;
});

test("every width and height keeps the focused row, its action and a way out, in color and without", async t => {
  const long = "界e\u0301".repeat(60);
  const f = fixture(t, { live: { mcp: { state: "signed_out" }, gateway: { ...connected.gateway, model: long, state: "expired" } }, actions: { refreshModels: async () => {}, session: () => session } });
  const done = f.open();
  await f.until(/Approvals +2/);
  for (const [cols, rows] of [[120, 40], [80, 24], [57, 24], [48, 24], [48, 14], [80, 10], [30, 24], [80, 8], [80, 7], [80, 6], [48, 6]]) {
    f.size(cols, rows);
    for (let i = 0; i < 9; i++) {
      const lines = f.shown().split("\n");
      assert.ok(lines.every(line => width(line) <= cols), `${cols}x${rows}: ${lines.find(line => width(line) > cols)}`);
      assert.ok(lines.length <= rows, `${cols}x${rows}: ${lines.length} lines`);
      assert.equal(lines.filter(line => line.startsWith(" ›")).length, 1, `${cols}x${rows}`);
      assert.match(lines.at(-1), /Esc/);
      assert.match(lines.join("\n"), rows < 8 ? / Spend / : / Spend [^]*45%[^]*Session/, `${cols}x${rows} drops spending`);
      f.press("down");
    }
  }
  f.press("esc"); await done;
});

test("a short screen folds the healthy connections before anything else, and opens them again when reached", async t => {
  const f = fixture(t, { live: { ...connected, mcp: { state: "signed_out" } }, actions: { session: () => session } });
  const done = f.open();
  await f.until(/Workspace +Acme/);
  f.size(80, 24);
  assert.match(f.shown(), /● Workspace +Acme[^]*● Gateway/);
  f.size(80, 19);
  assert.match(f.shown(), /Spend[^]*Session[^]*hepm[^]*Approvals[^]*Decisions[^]*Brain[^]*● Workspace, Gateway, Registry: nothing to do/);
  await sleep(1);
  for (let i = 0; i < 12 && !/› . Gateway/.test(f.shown()); i++) f.press("down");
  assert.match(f.shown(), /Spend[^]*› ● Gateway +claude-opus-5-5/);
  f.press("esc"); await done;
});

test("shape alone tells the states apart", () => {
  const items = ["ok", "wait", "warn", "bad", "note", "off", "busy"].map(tone => ({ id: tone, label: tone, value: "v", tone, group: "glance", detail: "" }));
  const model = { hub: { env: "QA", scope: "", headline: "", tone: "ok", items }, focus: "ok" };
  const lines = view(model, width, new AbortController().signal)({ requestRender() {}, size: () => ({ rows: 40 }) }, { fg: (_, s) => s, bold: s => s }, {}, () => {}).render(80);
  const marks = items.map(item => lines.find(line => line.includes(` ${item.label} `) && line.includes(" v")).trim().replace("› ", "")[0]);
  assert.equal(new Set(marks).size, items.length);
});

test("headless modes, subagents and a second open do nothing", async t => {
  const f = fixture(t);
  for (const ctx of [{ mode: "rpc" }, { hasUI: false }, { agent: { kind: "sub" } }]) { Object.assign(f.ctx, { mode: "tui", hasUI: true, agent: undefined }, ctx); await f.open(); }
  assert.equal(f.log(), "");
  Object.assign(f.ctx, { mode: "tui", hasUI: true, agent: undefined });
  const done = f.open();
  await f.until(/At a glance/);
  await f.open();
  f.reset(); await done;
  assert.equal(f.isOpen(), false);
});

const failed = { ...connected, mcp: { state: "failed", why: "Could not reach hepm" } };
test("opening and refreshing only read hepm. Its own row connects again, after a question that starts on Cancel", async t => {
  let live = failed, connects = 0, reads = 0;
  const f = fixture(t, { answer: overview({ approvals: { state: "ok", waiting: 0 } }), actions: { live: async () => { reads++; return live; }, reconnectMcp: async () => { connects++; live = connected; return connected.mcp; } } });
  const done = f.open();
  await f.until(/› ▲ hepm +Could not reach hepm +⏎ Try again/);
  f.press("r"); await f.until(/Refreshing/); await f.until(/needs you\n/);
  assert.ok(reads > 1);
  f.press("enter"); await f.until(/also for your other omp sessions[^]*may ask your model once[^]*› +Cancel/);
  f.press("enter"); await f.until(/thing needs you/);
  assert.equal(connects, 0);
  f.press("enter"); await f.until(/› +Cancel/); f.yes();
  await f.until(/hepm +14 tools ready/);
  await f.focus("hepm");
  f.press("r"); await f.until(/Refreshing/); await f.until(/needs you *\n/);
  assert.equal(connects, 1);
  assert.match(f.shown(), /hepm +14 tools ready +⏎ Reconnect/);
  f.press("esc"); await done;
});

test("after an unfinished sign-in the row asks to sign in again, and can check for one made in another session", async t => {
  let signIns = 0, checks = 0;
  const f = fixture(t, { live: signedOut, actions: { signInMcp: async () => { signIns++; return { state: "signed_out", why: "The sign-in did not finish" }; }, reconnectMcp: async () => { checks++; return checks > 1 ? connected.mcp : { state: "signed_out" }; } } });
  const done = f.open();
  await f.until(/› ▲ hepm +Signed out/); f.press("enter"); await f.until(/› +Cancel/);
  f.yes();
  await f.until(/The sign-in did not finish/);
  f.press("enter"); await f.until(/Sign in to hepm\?[^]*Check again +if you signed in in another omp session[^]*Sign in[^]*› +Cancel/);
  f.press("up", "up", "enter"); await f.until(/hepm still needs a sign-in/);
  f.press("enter"); await f.until(/› +Cancel/); f.press("up", "up", "enter");
  await f.until(/hepm +14 tools ready/);
  assert.deepEqual([signIns, checks], [1, 2]);
  f.press("esc"); await done;
});

test("a server that is still connecting is followed until its tools are there, without a restart", async t => {
  const states = [{ state: "connecting", pending: Promise.resolve() }, { state: "connecting", pending: Promise.resolve() }, connected.mcp];
  const f = fixture(t, { actions: { live: async () => ({ ...connected, mcp: states.length > 1 ? states.shift() : states[0] }), reconnectMcp: () => assert.fail("restarted") } });
  const done = f.open();
  await f.until(/hepm +Connecting/);
  await f.until(/hepm +14 tools ready/);
  f.press("esc"); await done;
});

test("every row works while a slow service holds up a refresh", async t => {
  const f = fixture(t);
  const done = f.open();
  await f.until(/Approvals +2/); await f.focus("Spend");
  f.put("held", "");
  f.press("r"); await f.until(/Refreshing/);
  f.press("enter"); await f.until(/hepos\n +Month +\$45\.60/);
  f.press("esc"); await f.until(/At a glance/);
  f.press("r"); // Still the same refresh.
  rmSync(join(f.root, "../held")); await f.until(/^(?![^]*Refreshing)/);
  assert.equal(f.log().match(/^overview/gm).length, 2);
  f.press("esc"); await done;
});

test("a second quick Enter agrees to nothing", async t => {
  const did = [], no = name => async () => { did.push(name); };
  const all = { signInMcp: no("hepm"), signInGateway: no("gateway"), reconnectMcp: no("connect"), models: () => [{ id: "gpt", name: "GPT" }], useModel: no("model") };
  const cases = [
    ["hepm", { live: signedOut }], ["hepm", { live: connected }], ["Gateway", { live: { ...connected, gateway: { ...connected.gateway, state: "expired" } } }],
    ["Gateway", { live: connected }], ["Gateway", { live: { ...connected, gateway: { ...connected.gateway, count: 0, state: "missing" } } }],
    ["Workspace", { answer: null, checks: '{"id":"cli.session","state":"failed","reason":"signed_out","source":"credential_store"}' }],
    ["Brain", { drift: true }],
  ];
  for (const [row, { drift, ...options }] of cases) await t.test(`${row} ${JSON.stringify(options).slice(0, 60)}`, async t => {
    const f = fixture(t, { actions: { ...all, can: () => ({ mcp: true, gatewayRefresh: false, gatewaySignIn: true, models: true }) }, ...options });
    if (drift) f.put("drift", "");
    const done = f.open();
    await f.until(/Brain +128|Update hep/); await f.focus(row); await f.until(/⏎ (?!Details)[A-Z][^\n]*Esc Close/); f.press("enter");
    await f.until(/› +(Cancel|Keep)/); f.press("enter");
    await f.until(/Connections/);
    assert.deepEqual(did, []);
    assert.doesNotMatch(f.log(), /^login|--yes|brain sync --env/m);
    f.press("esc"); await done;
  });
});

test("the Gateway's device code stays beside its address", async t => {
  const f = fixture(t, { live: { ...connected, gateway: { ...connected.gateway, state: "expired" } }, actions: { can: () => ({ mcp: true, gatewayRefresh: false, gatewaySignIn: true, models: true }),
    signInGateway: (_, signal, opened) => { opened("https://id.qa.hep.dev/device?user_code=WXYZ-1234", "Enter code WXYZ-1234 at https://id.qa.hep.dev/device to sign in to hepos QA"); return new Promise(() => {}); } } });
  const done = f.open();
  await f.focus("Gateway"); f.press("enter"); await f.until(/Sign in to the Gateway\?/); f.yes();
  await f.until(/Confirm the code WXYZ-1234 in your browser[^]*Nothing opened\?[^]*a Show address/);
  f.press("esc"); await f.until(/canceled/); f.press("esc"); await done;
});

// A sign-in whose address is ready, with the clipboard programs of the test.
async function signingIn(t, { env = {}, programs = {}, url = "https://hepm.example/authorize?state=private&x=" + "y".repeat(200), ...more } = {}) {
  let finish;
  const f = fixture(t, { live: { ...connected, mcp: { state: "signed_out" } }, ...more,
    actions: { signInMcp: (_, signal, opened) => { opened(url); return new Promise(resolve => { finish = resolve; }); }, ...more.actions } });
  for (const [name, script] of Object.entries(programs)) f.bin(name, `#!/bin/sh\necho "${name} $*" >> $d/clip\n${script}\n`);
  for (const [name, value] of Object.entries(env)) { process.env[name] = value; t.after(() => { delete process.env[name]; }); }
  const done = f.open();
  await f.focus("hepm");
  f.press("enter"); await f.until(/Sign in to hepm\?/);
  assert.equal(f.has("clip"), false, "nothing is copied before a yes");
  f.yes(); await f.until(/Finish the sign-in in your browser/);
  return { ...f, url, done, finish: () => finish({ state: "connected", tools: 3 }), clip: () => f.has("clip") ? readFileSync(join(f.ctx.cwd, "..", "clip"), "utf8") : "" };
}

test("the address of a sign-in is in the clipboard, not on the screen", async t => {
  const f = await signingIn(t, { env: { DISPLAY: ":77" }, programs: { xclip: "cat > $d/copy; sleep 3 & exit 0" } });
  assert.match(text(await f.until(/Nothing opened\?/)).replace(/\s+/g, " "), /Nothing opened\? The address is in your clipboard: paste it in a browser\./);
  assert.match(f.shown(), /a Show address   c Copy again   Esc Cancel/);
  assert.doesNotMatch(f.shown(), /https:|private/);
  const copied = () => readFileSync(join(f.ctx.cwd, "..", "copy"), "utf8");
  assert.equal(copied(), f.url);
  assert.equal(f.clip(), "xclip -selection clipboard\n", "the address is no argument");
  f.put("copy", "something else"); f.press("c");
  await f.until(/Copied again\. Paste it in a browser\./);
  assert.equal(copied(), f.url);
  f.finish(); await f.until(/3 tools ready/);
  f.press("r"); await sleep(100);
  assert.equal(f.clip().split("\n").length, 3, "a refresh copies nothing");
  assert.deepEqual([f.notices, f.status, f.prompt], [[], [], ""]);
  f.press("esc"); await f.done;
});

test("each computer has its own clipboard program, and a broken one is no copy", async t => {
  const ok = "cat > $d/copy";
  for (const [env, programs, used] of [
    [{ WSL_DISTRO_NAME: "Ubuntu", DISPLAY: ":0" }, { "clip.exe": ok, xclip: ok }, "clip.exe "],
    [{ WAYLAND_DISPLAY: "wayland-0", DISPLAY: ":0" }, { "wl-copy": ok, xclip: ok }, "wl-copy "],
    [{ DISPLAY: ":0" }, { xclip: "exit 1", xsel: ok }, "xclip -selection clipboard\nxsel --clipboard --input"],
  ]) await t.test(used, async t => {
    const f = await signingIn(t, { env, programs });
    await f.until(/in your clipboard/);
    assert.equal(f.clip().trim(), used.trim());
    f.press("esc"); await f.until(/canceled/); f.press("esc"); await f.done;
  });
  await t.test("none that works", async t => {
    const f = await signingIn(t, { env: { DISPLAY: ":0" }, programs: { xclip: "exit 1" } });
    assert.match(await f.until(/Nothing opened\? Show the address and open it yourself\./), /a Show address   Esc Cancel/);
    assert.doesNotMatch(f.shown(), /clipboard|Copy/);
    f.press("esc"); await f.until(/canceled/); f.press("esc"); await f.done;
  });
});

test("Esc keeps the clipboard as it is, whatever address comes later", async t => {
  const url = "https://id/authorize?private", signedOut = '{"id":"cli.session","state":"failed","reason":"signed_out","source":"credential_store"}';
  process.env.DISPLAY = ":77";
  t.after(() => { delete process.env.DISPLAY; });
  for (const [row, question, more] of [
    ["hepm", /Sign in to hepm\?/, { live: { ...connected, mcp: { state: "signed_out" } } }],
    ["Gateway", /Sign in to the Gateway\?/, { live: { ...connected, gateway: { ...connected.gateway, state: "expired" } } }],
    ["Workspace", /Sign hep in to hepos\?/, { answer: overview({ workspace: undefined }), checks: signedOut }],
  ]) await t.test(row, async t => {
    let late;
    const wait = (_, signal, opened) => { late = () => opened(url); return new Promise(() => {}); };
    const f = fixture(t, { ...more, actions: { can: () => ({ mcp: true, gatewayRefresh: false, gatewaySignIn: true, models: true }), signInMcp: wait, signInGateway: wait } });
    f.bin("xclip", "#!/bin/sh\ncat > $d/copy\n");
    // A hep that says its address only as it stops.
    if (row === "Workspace") f.bin("hep", readFileSync(join(f.ctx.cwd, "..", "bin", "hep"), "utf8").replace('"login "*)', `"login "*) trap 'printf "open\\n  ${url}\\nand confirm the code ABCD-EFGH.\\n" >&2; echo > $d/said; exit 1' TERM; echo > $d/ready; sleep 5 & wait;;\n"never "*)`));
    const done = f.open();
    if (row === "Workspace") await f.until(/Workspace +Signed out/);
    await f.focus(row); f.press("enter"); await f.until(question); f.yes();
    await f.until(/Asking hepm|Starting the sign-in/);
    for (let i = 0; row === "Workspace" && i < 200 && !f.has("ready"); i++) await sleep(10);
    f.press("esc"); await f.until(/canceled/);
    late?.();
    for (let i = 0; row === "Workspace" && i < 200 && !f.has("said"); i++) await sleep(10);
    assert.equal(f.has("said"), row === "Workspace");
    await sleep(100);
    assert.equal(f.has("copy"), false);
    f.press("esc"); await done;
  });
});

test("a clipboard program that hangs holds nothing up, and Esc stops the next one", async t => {
  const f = await signingIn(t, { env: { DISPLAY: ":0" }, programs: { xclip: "trap '' TERM; sleep 9", xsel: "cat > $d/copy" } });
  const started = Date.now();
  await sleep(1500);
  assert.doesNotMatch(f.shown(), /Nothing opened/);
  for (let i = 0; i < 250 && !/Nothing opened/.test(f.shown()); i++) await sleep(10);
  assert.match(f.shown(), /in your clipboard/);
  assert.ok(Date.now() - started < 4000, "the limit, not the program's end");
  f.press("esc"); await f.until(/canceled/); f.press("esc"); await f.done;
  const again = await signingIn(t, { env: { DISPLAY: ":0" }, programs: { xclip: "sleep 0.5; exit 1", xsel: "cat > $d/copy" } });
  await sleep(100);
  again.press("esc"); await again.until(/canceled/);
  await sleep(700);
  assert.equal(again.clip(), "xclip -selection clipboard\n");
  again.press("esc"); await again.done;
});

test("inside tmux only tmux knows where the person sits", async t => {
  const { stdout } = process, write = stdout.write;
  t.after(() => { stdout.write = write; stdout.isTTY = false; });
  stdout.isTTY = true;
  stdout.write = (s, ...rest) => String(s).startsWith("\x1b]52") || write.call(stdout, s, ...rest);
  for (const [what, env, tmux, says] of [
    ["started here, used over SSH", { TMUX: "x" }, "echo 'SSH_CONNECTION=10.0.0.1 1 10.0.0.2 22'", /was sent to your terminal's/],
    ["started over SSH, used here", { TMUX: "x", SSH_CONNECTION: "10.0.0.1 1 10.0.0.2 22" }, "echo -SSH_CONNECTION", /is in your clipboard/],
    ["it does not say", { TMUX: "x" }, "echo 'unknown variable: SSH_CONNECTION' >&2; exit 1", /was sent to your terminal's/],
    ["another program of that kind", { ZELLIJ: "0" }, "exit 1", /was sent to your terminal's/],
  ]) await t.test(what, async t => {
    const f = await signingIn(t, { env: { DISPLAY: ":0", ...env }, programs: { xclip: "cat > $d/copy", tmux } });
    assert.match((await f.until(/Nothing opened\?/)).replace(/\s+/g, " "), says);
    assert.equal(f.has("copy"), /is in/.test(says.source));
    f.press("esc"); await f.until(/canceled/); f.press("esc"); await f.done;
  });
});

test("a screen that omp or Pi cannot hand over leaves the panel as it was", async t => {
  let started = 0;
  for (const terminal of [{ suspend: async () => { throw new Error("private"); } }, { stop() { throw new Error("private"); }, start() { started++; } }]) {
    const f = await signingIn(t, { terminal });
    await f.until(/Nothing opened\?/);
    f.press("a");
    await f.until(/The address cannot be shown here\. Press c to copy it\./);
    assert.doesNotMatch(f.shown(), /private/);
    f.press("esc"); await f.until(/canceled/); f.press("esc"); await f.done;
  }
  assert.equal(started, 1);
});

test("over SSH the terminal is asked to copy, and the panel does not claim that it did", async t => {
  const wrote = [], { stdout } = process, write = stdout.write;
  t.after(() => { stdout.write = write; stdout.isTTY = false; });
  stdout.isTTY = true;
  stdout.write = (s, ...rest) => { if (!String(s).startsWith("\x1b]52")) return write.call(stdout, s, ...rest); wrote.push(s); return true; };
  const f = await signingIn(t, { env: { SSH_CONNECTION: "10.0.0.1 1 10.0.0.2 22", DISPLAY: ":10" }, programs: { xclip: "cat > $d/copy" } });
  assert.match((await f.until(/Nothing opened\?/)).replace(/\s+/g, " "), /The address was sent to your terminal's clipboard: paste it in a browser\./);
  assert.deepEqual(wrote, [`\x1b]52;c;${Buffer.from(f.url).toString("base64")}\x07`]);
  assert.equal(f.clip(), "", "not the clipboard of the computer over there");
  f.press("esc"); await f.until(/canceled/); f.press("esc"); await f.done;
  // omp keeps its terminal for itself. Only its own function reaches it.
  for (const [takes, says] of [[true, /was sent to your terminal's clipboard/], [false, /Show the address and open it yourself/]]) {
    const texts = [];
    const f = await signingIn(t, { env: { SSH_CONNECTION: "10.0.0.1 1 10.0.0.2 22" }, actions: { terminalCopy: async text => { texts.push(text); return takes; } } });
    assert.match((await f.until(/Nothing opened\?/)).replace(/\s+/g, " "), says);
    assert.deepEqual([texts, wrote.length], [[f.url], 1]);
    f.press("esc"); await f.until(/canceled/); f.press("esc"); await f.done;
  }
});

test("a shows the address on a screen of its own, in one piece, and gives the panel back", async t => {
  for (const host of ["omp", "Pi"]) await t.test(host, async t => {
    let wrote = "", held = 0;
    const { stdin, stdout } = process, write = stdout.write;
    t.after(() => { stdout.write = write; });
    stdout.write = (s, ...rest) => { if (!held) return write.call(stdout, s, ...rest); wrote += s; return true; };
    const terminal = host === "omp" ? { async suspend(work) { held++; try { return await work(); } finally { held--; } } } : { stop() { held++; }, start() { held--; } };
    const f = await signingIn(t, { terminal });
    await f.until(/Nothing opened\?/);
    f.press("a");
    const alone = `\x1b[?1049h\x1b[2J\x1b[HFinish the sign-in in your browser\r\n\r\nOpen the address below.\r\n\r\n${f.url}\r\n\r\nEnter Back`;
    assert.equal(wrote, alone);
    stdin.emit("data", Buffer.from("\r"));
    await sleep(5);
    assert.deepEqual([wrote, held, stdin.listenerCount("data")], [`${alone}\x1b[?1049l`, 0, 0]);
    assert.match(f.shown(), /Finish the sign-in/);
    // A sign-in that finishes brings the panel back by itself.
    f.press("a"); assert.equal(held, 1);
    f.finish(); await sleep(20);
    assert.deepEqual([held, stdin.listenerCount("data")], [0, 0]);
    await f.until(/3 tools ready/);
    f.press("esc"); await f.done;
  });
});

// The question for a checkout whose guidance is out of date.
async function update(f) {
  writeFileSync(join(f.root, ".brain.yaml"), "version: 1\nproject: launch\noutputs: # ours\n  agents_md: team/GUIDE.md\n  path_rules: 'team/rules'\n");
  writeFileSync(join(f.root, ".gitignore"), "/CLAUDE.local.md\n/private.md\n");
  writeFileSync(join(f.root, ".brain.local.yaml"), "outputs: {local: private.md}\n");
  writeFileSync(join(f.root, "old.md"), "<!-- hep-brain:file old.md -->\n");
  execFileSync("git", ["-C", f.root, "add", "old.md"]);
  f.put("drift", "");
  const done = f.open("brain");
  await f.until(/⏎ Check files/); f.press("enter");
  await f.until(/Update this checkout's guidance\?/);
  return { done };
}

test("an update names the workspace hep brain really uses, the project and every file hep can write", async t => {
  const f = fixture(t);
  // hep's sign-in is in Acme, but its stored Brain key belongs to Beta.
  f.put("key", beta);
  f.size(120, 40);
  const { done } = await update(f);
  await f.until(/Workspace: Beta\n[^]*Project: launch\n[^]*Repository/);
  for (const file of ["team/GUIDE.md", "AGENTS.md", "LEARNINGS.md", "team/rules/", ".claude/rules/brain/", "docs/", "private.md", "old.md"]) assert.ok(f.shown().includes(file), file);
  assert.doesNotMatch(f.log(), /brain sync --env/);
  f.yes(); await f.until(/This checkout is up to date/);
  assert.match(f.shown(), /Review and commit:\n *AGENTS\.md\n/, "files that were changed before are not listed");
  f.press("esc"); await f.until(/At a glance/); f.press("esc"); await done;
});

test("a personal file Git ignores is in the result of an update", async t => {
  const f = fixture(t);
  writeFileSync(join(f.root, ".brain.yaml"), "version: 1\nproject: launch\n");
  writeFileSync(join(f.root, ".gitignore"), "/CLAUDE.local.md\n");
  writeFileSync(join(f.root, "CLAUDE.local.md"), "before\n");
  f.put("drift", "");
  const done = f.open("brain");
  await f.until(/⏎ Check files/); f.press("enter"); await f.until(/› +Cancel/); f.yes();
  await f.until(/Git ignores it:\n *CLAUDE\.local\.md/);
  f.press("esc"); await f.until(/At a glance/); f.press("esc"); await done;
});

test("a workspace switched under a question or between two writes stops the next write", async t => {
  await t.test("before an update", async t => {
    const f = fixture(t);
    const { done } = await update(f);
    await f.until(/Workspace: Acme/);
    f.put("current", beta);
    f.yes(); await f.until(/The guidance was not updated[^]*another workspace now, not Acme/);
    assert.doesNotMatch(f.log(), /brain sync --env/);
    f.press("esc"); await f.until(/At a glance/); f.press("esc"); await done;
  });
  await t.test("before a setup", async t => {
    const f = fixture(t, { checks: bare });
    const done = f.open("brain");
    await f.until(/⏎ Set up/); f.press("enter"); await f.until(/Which/); f.press("enter"); await f.until(/Workspace: Acme/);
    f.put("current", beta);
    f.yes(); await f.until(/The workspace changed\.[^]*Nothing was set up/);
    assert.equal(existsSync(join(f.root, ".brain.yaml")), false);
    assert.doesNotMatch(f.log(), /brain init|brain sync --env/);
    f.press("esc"); await f.until(/At a glance/); f.press("esc"); await done;
  });
  await t.test("between init and sync", async t => {
    const f = fixture(t, { checks: bare });
    f.put("moves", "");
    const done = f.open("brain");
    await f.until(/⏎ Set up/); f.press("enter"); await f.until(/Which/); f.press("enter"); await f.until(/Workspace: Acme/); f.yes();
    await f.until(/not written yet[^]*another workspace now, not Acme/);
    assert.doesNotMatch(f.log(), /brain sync --env/);
    f.press("esc"); await f.until(/At a glance/); f.press("esc"); await done;
  });
  await t.test("while hep writes, it says so", async t => {
    const f = fixture(t);
    f.put("moves", "");
    const { done } = await update(f);
    await f.until(/Workspace: Acme/); f.yes();
    await f.until(/The workspace changed while hep wrote[^]*may not come from Acme[^]*AGENTS\.md/);
    f.press("esc"); await f.until(/At a glance/); f.press("esc"); await done;
  });
});

test("a hep that takes the workspace guards every write itself, also against a switch no check could see", async t => {
  const f = fixture(t, { checks: bare });
  f.put("guard", ""); f.put("moves", ""); // The switch comes right after init.
  const done = f.open("brain");
  await f.until(/⏎ Set up/); f.press("enter"); await f.until(/Which/); f.press("enter"); await f.until(/Workspace: Acme/); f.yes();
  await f.until(/not written yet[^]*another workspace now, not Acme/);
  assert.equal(existsSync(join(f.root, "AGENTS.md")), false);
  assert.match(f.log(), new RegExp(`brain init --project repo --workspace ${acme} --env qa\nbrain sync --workspace ${acme} --env qa`));
  f.press("esc"); await f.until(/At a glance/); f.press("esc"); await done;
});

test("a failure only the person can repair comes with hep's own reason", async t => {
  const f = fixture(t);
  f.put("syncfail", "2 unsafe Brain checkout path; use regular files and directories, not symlinks\n");
  const { done } = await update(f);
  await f.until(/› +Cancel/); f.yes();
  await f.until(/Trying again helps only after you fix this:\n *hep: unsafe Brain checkout path; use regular files/);
  assert.match(f.shown(), /› +Later/);
  f.press("esc"); await f.until(/At a glance/); f.press("esc"); await done;
});

test("large files are not read, and a list Git could not finish is called partial", async t => {
  const f = fixture(t);
  mkdirSync(join(f.root, "docs"));
  writeFileSync(join(f.root, "docs/video.bin"), ""); truncateSync(join(f.root, "docs/video.bin"), 300 * 1024 ** 2);
  const before = process.resourceUsage().maxRSS;
  let { done } = await update(f);
  await f.until(/› +Cancel/); f.yes(); await f.until(/This checkout is up to date/);
  assert.ok(process.resourceUsage().maxRSS - before < 150_000, "maxRSS in KiB");
  assert.doesNotMatch(f.shown(), /video/);
  f.press("esc"); await f.until(/At a glance/); f.press("esc"); await done;
  f.bin("git", `#!/bin/sh\ncase " $* " in *" status "*) head -c 5000000 /dev/zero | tr '\\0' x; exit;; esac\nexec /usr/bin/git "$@"\n`);
  ({ done } = await update(f));
  await f.until(/› +Cancel/); f.yes(); await f.until(/This list is not complete/);
  assert.doesNotMatch(f.shown(), /Nothing changed/);
  f.press("esc"); await f.until(/At a glance/); f.press("esc"); await done;
});

test("a current hep that fails or answers too late is not called old", async t => {
  const f = fixture(t, { answer: null });
  f.put("overviewcode", "1");
  const done = f.open();
  await f.until(/Spend +Spending did not load/);
  assert.match(f.shown(), /Approvals +No answer right now/);
  assert.doesNotMatch(f.shown(), /Update hep/);
  f.press("esc"); await done;
});

test("a sign-in that lacks a product is not called signed out", () => {
  const closed = { spending: { state: "signed_out" }, approvals: { state: "signed_out" }, todo: { state: "signed_out" } };
  const rows = Object.fromEntries(hub(closed).items.map(i => [i.id, i]));
  assert.deepEqual([rows.spend.value, rows.approvals.value, rows.todo.value], ["No access to spending with this sign-in", "No access with this sign-in", "No access with this sign-in"]);
  assert.doesNotMatch(JSON.stringify([rows.spend, rows.approvals, rows.todo]), /Sign in (with|on)/);
  // Signed in, but hep names no workspace.
  const report = { status: "ok", checks: new Map([["cli.session", { state: "ok", reason: "credential_present", source: "credential_store" }]]) };
  const without = hub({ ...closed, workspace: undefined }, { report }).items.find(i => i.id === "approvals");
  assert.deepEqual([without.value, /Check the Workspace row/.test(without.detail)], ["Not known for this sign-in", true]);
});

test("subagents count in tokens and in cost, and the hepos note holds for every mix", () => {
  const usage = (input, total) => ({ input, output: 10, cacheRead: 0, cacheWrite: 0, cost: { total } });
  const main = provider => ({ type: "message", message: { role: "assistant", provider, model: "m", usage: usage(1000, 2) } });
  const task = details => ({ type: "message", message: { role: "toolResult", toolName: "task", details } });
  const line = (...entries) => hub({}, { session: sessionUsage({ getEntries: () => entries }, "hep-qa-infra") }).items[0];
  for (const provider of ["anthropic", "hep-qa-infra"]) {
    const { session } = line(main(provider), task({ results: [{}], usage: usage(4000, 3) }));
    assert.equal(session[0], "5.0k in · 20 out · $5.00", "it does not say whether hepos counted it");
  }
  assert.match(line(main("anthropic")).session[0], / · not hepos$/);
  // omp records nothing for subagents in the background or below another one.
  const cell = c => ({ type: "message", message: { role: "toolResult", toolName: "eval", details: { cells: [c] } } });
  assert.match(line(main("anthropic"), cell({ code: "print(1)" })).session[0], /^1\.0k in .* · not hepos$/);
  for (const entry of [task({ results: [], async: { state: "running" } }), task({ results: [{ extractedToolData: { task: [{}] } }], usage: usage(4000, 3) }),
    cell({ code: "x", statusEvents: [{ op: "agent", id: "A" }] }), cell({ code: "h = await agent('look')" })]) {
    const { session } = line(main("anthropic"), entry);
    assert.match(session[0], /k\+ in · \d+\+ out · \$\d\.00\+$/);
    assert.doesNotMatch(session.join("\n"), /hepos/);
  }
});

const known = (n, unknown = 0) => ({ count: n, unknown }), usd = (n, unknown = 0) => ({ micros: Math.round(n * 1e6), unknown });
const used = more => ({ requests: 84, input_tokens: known(12_100_000), cached_input_tokens: known(10_600_000), output_tokens: known(96_000), charged: usd(0),
  own_connection_cost: usd(0), own_connection_estimate: usd(0), workspace_key_cost: usd(0), workspace_key_estimate: usd(0), ...more });
const spent = (today, month, more = {}, budgets = []) => ({ spending: { state: "ok", today_usd: "0.00", month_usd: "45.60", budgets, usage: { since: "2026-12-01T00:00:00Z", today: used(today), month: used({ charged: usd(45.6), ...month }), models: [], ...more } } });
const block = (sections, cols, session_ = session) => {
  const lines = view({ hub: hub(sections, { session: session_ }), focus: "brain" }, width, new AbortController().signal)({ requestRender() {}, size: () => ({ rows: 40 }) }, { fg: (_, s) => s, bold: s => s }, {}, () => {}).render(cols).map(l => l.trim());
  return lines.slice(2, lines.indexOf("", 2));
};
const plan = { own_connection_cost: usd(0, 84), own_connection_estimate: usd(4.75) }, planMonth = { own_connection_cost: usd(4.1, 900), own_connection_estimate: usd(98.1) };
const opus = { ...used(planMonth), model: "claude-opus-5.5", paid_by: "own_connection" };

const month_ = { ...planMonth, workspace_key_cost: usd(.7), workspace_key_estimate: usd(.7) };
const gpt = { ...used({ charged: usd(41.2), input_tokens: known(18_000_000), output_tokens: known(300_000) }), model: "openai/gpt-5.4", paid_by: "hepos" };
const gemini = { ...used({ input_tokens: known(1_400_000), output_tokens: known(21_000), workspace_key_cost: usd(.7), workspace_key_estimate: usd(.7) }), model: "gemini-3.8-pro", paid_by: "workspace_key" };
const full = { models: [{ ...opus, input_tokens: known(68_000_000), output_tokens: known(790_000) }, gemini, gpt], other_models: { ...used({ ...planMonth, charged: usd(4.4) }), count: 3 } };
const budget = [{ name: "Yours", kind: "own", period: "month", used_percent: 45, limit_usd: "100", resets_at: "2027-01-01T00:00:00Z" }];
const plain = { fg: (_, s) => s, bold: s => s };
const page = (sections, cols, { rows = 24, theme = plain } = {}) => {
  const item = hub(sections, { now: Date.parse("2026-12-22T20:00:00Z") }).items[0];
  const model = { hub: hub(sections), page: { title: "Spend", tone: item.tone, spending: item.spending, options: [{ id: "u", label: "Open in the browser" }], done() {} } };
  return view(model, width, new AbortController().signal)({ requestRender() {}, size: () => ({ rows }) }, theme, {}, () => {}).render(cols);
};

test("hepos and BYOK stand side by side, in line and never as one sum, in three lines", () => {
  const sections = spent(plan, planMonth, { models: [opus] });
  assert.deepEqual(block(sections, 80), ["● Spend       Today   hepos  $0.00   BYOK  ~$4.75", "Month   hepos $45.60   BYOK ~$98.10", "Session 182k in · 9.4k out · $0.42 · not hepos"]);
  // The amounts go below the name where they do not fit beside it.
  assert.deepEqual(block(sections, 48), ["● Spend", "Today   hepos  $0.00   BYOK  ~$4.75", "Month   hepos $45.60   BYOK ~$98.10", "Session 182k in · $0.42 · not hepos"]);
  assert.doesNotMatch(JSON.stringify(hub(sections).items[0]), /143\.70|102\.20/, "an amount hepos and BYOK or a cost and its estimate add up to");
  // A budget takes the place of the month.
  for (const cols of [80, 48]) assert.match(block(spent(plan, planMonth, {}, budget), cols).join("\n"), /BYOK ~\$4\.75\nBudget  ▰▰▰▰▰▱▱▱▱▱  45% of \$100\.00[^\n]*\nSession/);
});

test("BYOK says what is an estimate, what is missing and what nobody knows, and stays away without such use", () => {
  const line = today => block(spent(today, planMonth), 80)[0].replace(/ +/g, " ");
  for (const [today, says] of [
    [plan, "~$4.75"], [{ own_connection_cost: usd(0, 84), own_connection_estimate: usd(4.75, 2) }, "~$4.75+"], [{ own_connection_cost: usd(0, 84), own_connection_estimate: usd(0, 84) }, "cost not known"],
    // The provider told every price: no estimate. The workspace's key is BYOK too.
    [{ own_connection_cost: usd(2), own_connection_estimate: usd(2) }, "$2.00"], [{ ...plan, workspace_key_cost: usd(1), workspace_key_estimate: usd(1) }, "~$5.75"],
    // A Gateway from before the estimates.
    [{ own_connection_cost: usd(4.1, 9), own_connection_estimate: undefined }, "$4.10+"],
    // Under a cent, a lower bound or an estimate says how much.
    [{ own_connection_cost: usd(0, 2), own_connection_estimate: usd(.003, 1) }, "~$0.003+"], [{ own_connection_cost: usd(.003), own_connection_estimate: usd(.003) }, "<$0.01"],
  ]) assert.equal(line(today), `● Spend Today hepos $0.00 BYOK ${says}`);
  const text = month => page(spent({ input_tokens: known(0, 84), output_tokens: known(0, 84) }, month), 80).join("\n");
  assert.match(text({ own_connection_cost: usd(0, 9), own_connection_estimate: usd(0, 9) }), /tokens not known[^]*cost not known for 9 requests/);
  assert.doesNotMatch(text({ own_connection_cost: usd(0, 84), own_connection_estimate: usd(0, 84) }), /for \d+ requests/);
  for (const text of [block(spent({}, {}), 80), page(spent({}, {}), 80)]) assert.doesNotMatch(text.join("\n"), /BYOK|~/);
});

test("the details are one table: who paid, by period and by model, in line and within 14 lines", () => {
  assert.deepEqual(page(spent(plan, month_, full), 80).map(l => l.trimEnd()), [
    " hepos · QA › Spend                                                    December", "",
    "                                         hepos      BYOK",
    "   Today  12.1M in · 96k out             $0.00    ~$4.75",
    "   Month  12.1M in · 96k out            $45.60   ~$98.80", "",
    "   claude-opus-5.5  ▰▰▰▰▰▰▰▰▰▰  68.8M            ~$98.10",
    "   gpt-5.4          ▰▰▰         18.3M   $41.20",
    "   gemini-3.8-pro   ▰            1.4M            * $0.70",
    "   3 others         ▰▰          12.2M    $4.40   ~$98.10", "",
    "   ~ estimate at list prices, not a bill · * the workspace's key", "",
    " ⏎ Open in the browser   Esc Back"]);
  const narrow = page(spent(plan, month_, full), 48);
  assert.ok(narrow.every(l => width(l) <= 48));
  assert.match(narrow.join("\n"), /claude-opus-5\.5 +68\.8M +~\$98\.10/, "the names stay whole, and the bars go");
  assert.doesNotMatch(narrow.join("\n"), /▰|…/);
  // Every amount of a column ends at the same cell, also beside one with a "+".
  const loose = page(spent(plan, { ...month_, own_connection_estimate: usd(98.1, 2) }, full), 80).filter(l => /~\$/.test(l));
  assert.equal(new Set(loose.map(l => width(l.replace(/\+? *$/, "")))).size, 1);
});

test("the details hold for unknown payers and prices, a late start, budgets and any size", () => {
  const odd = { since: "2026-12-10T00:00:00Z", models: [{ ...opus, own_connection_cost: usd(0, 9), own_connection_estimate: usd(0, 9) }, { ...used(), model: "new\x1b[31m", paid_by: "somebody" }, { ...gpt, model: "x".repeat(60) }] };
  const sections = spent(plan, planMonth, odd, [...budget, { name: "Shared", kind: "shared", period: "week", used_percent: 60 }]);
  const text = page(sections, 80, { rows: 40 }).join("\n");
  assert.match(text, /claude-opus-5\.5 [^\n]*not known/);
  assert.match(text, /new +12\.2M *\n/, "no amount without a payer");
  assert.match(text, /Budget +▰+▱+ +45% of \$100\.00 monthly · resets Jan 1 *\n +Shared budget +▰+▱+ +60% weekly/);
  assert.match(text, /models since Dec 10/);
  for (const [cols, rows] of [[80, 24], [48, 14], [30, 24], [80, 6]]) {
    const lines = page(sections, cols, { rows });
    assert.ok(lines.length <= rows && lines.every(l => width(l) <= cols), `${cols}x${rows}:\n${lines.join("\n")}`);
    assert.match(lines.at(-1), /Esc/);
    if (rows > 20) assert.match(lines.join("\n"), /claude-opus-5\.5/);
  }
});

test("without the usage a zero says whose it is", () => {
  const old = { spending: { state: "ok", today_usd: "0.00", month_usd: "0.00", budgets: [] } };
  for (const cols of [80, 48]) assert.match(block(old, cols).join("\n"), /Today   charged by hepos \$0\.00\nMonth   charged by hepos \$0\.00/);
  assert.match(page(old, 80).join("\n"), /Use on your own keys is not in here yet/);
});

const esc = { fg: (c, s) => `<${c}>${s}</>`, bg: (_, s) => s, bold: s => `<b>${s}</b>` };
test("the os of hepos is the brand green at every color depth, and only in the name itself", () => {
  const utf = { LANG: "C.UTF-8", TERM: "xterm" };
  for (const [theme, code] of [[{ depth: "truecolor", dark: true }, "38;2;134;212;137"], [{ depth: "truecolor", dark: false }, "38;2;0;142;50"], [{ depth: "256", dark: true }, "38;5;114"], [{ depth: "16", dark: true }, "32"],
    [{ getColorMode: () => "256color", appearance: "light" }, "38;5;28"]]) assert.equal(inks({ ...plain, ...theme }, utf)("a hepos b"), `a hep\x1b[${code}mos\x1b[39m b`);
  const ink = inks({ ...esc, depth: "16", dark: true }, utf), os = s => `\x1b[32m${s}\x1b[39m`;
  // The color and weight around the name go on after it.
  assert.equal(ink("to hepos now", "quiet", true), `<muted><b>to </b></><muted><b>hep</b></>${os("<b>os</b>")}<muted><b> now</b></>`);
  assert.equal(inks(esc, utf)("hepos"), "hep<success>os</>", "a theme that tells no depth");
  for (const s of ["~/.omp/hepos-gateway/index.ts", "https://hepos.dev/x", "/hepos", "hepostle"]) assert.equal(ink(s), s);
  for (const env of [{ ...utf, NO_COLOR: "1" }, { ...utf, TERM: "dumb" }]) {
    const off = inks({ ...esc, depth: "truecolor" }, env);
    assert.deepEqual([off("hepos", "bad", true), off.line([["a hepos", "byok", true]]), off.selected("x"), off.sign("🔑")], ["hepos", "a hepos", "x", ""]);
  }
});

test("as a payer's label hepos keeps a plain hep and a green os, and only the amounts are all green", () => {
  const theme = { ...plain, fg: (c, s) => `<${c}>${s}</>`, depth: "16", dark: true };
  const sections = spent(plan, planMonth, { models: [opus] }), label = "hep\x1b[32mos\x1b[39m", green = s => `\x1b[32m${s}\x1b[39m`;
  const screen = view({ hub: hub(sections), focus: "brain" }, width, new AbortController().signal)({ requestRender() {}, size: () => ({ rows: 40 }) }, theme, {}, () => {}).render(80);
  assert.ok(screen.some(l => l.includes(`<muted>Today   </>${label} ${green(" $0.00")}`)), screen.join("\n"));
  assert.ok(screen.some(l => l.includes(`<muted>Month   </>${label} ${green("$45.60")}`)));
  const table = page(sections, 80, { theme });
  assert.match(table[2], new RegExp(`^ +${label.replaceAll("[", "\\[")} +<mdLink>`));
  assert.ok(table[4].includes(green("$45.60")));
});

test("emoji appear only where the terminal can draw them", () => {
  const sign = (env, theme = {}, platform = "linux") => inks({ ...plain, ...theme }, { TERM: "xterm", ...env }, platform).sign("🔑");
  assert.deepEqual([sign({ LANG: "en_US.UTF-8" }), sign({ LC_ALL: "C", LANG: "en_US.UTF-8" }), sign({}), sign({}, {}, "darwin"), sign({ LANG: "C.utf8" }, { symbols: { preset: "ascii" } })], ["🔑 ", "", "", "🔑 ", ""]);
  for (const s of Object.values(signs)) assert.match(s, /^\p{Emoji_Presentation}$/u, "two cells in every terminal, and no selector");
});

test("color and emoji change no width and no word, on the first screen and in the table", t => {
  const before = process.env.LC_ALL;
  t.after(() => { process.env.LC_ALL = before; });
  const color = { ...plain, fg: (_, s) => `\x1b[35m${s}\x1b[39m`, bold: s => `\x1b[1m${s}\x1b[22m`, bg: (_, s) => `\x1b[48;5;1m${s}\x1b[49m`, depth: "truecolor", dark: true };
  const sections = spent(plan, month_, full, budget);
  const hubAt = (cols, theme) => view({ hub: hub(sections, { session }), focus: "brain" }, width, new AbortController().signal)({ requestRender() {}, size: () => ({ rows: 40 }) }, theme, {}, () => {}).render(cols);
  const words = lines => lines.join(" ").replace(/\x1b\[[\d;]*m|\p{Emoji_Presentation}|┈/gu, "").replace(/\*/g, "").split(/\s+/).join(" ");
  for (const cols of [80, 48]) for (const draw of [hubAt, (cols, theme) => page(sections, cols, { theme, rows: 40 })]) {
    process.env.LC_ALL = "C";
    const bare = draw(cols, plain);
    process.env.LC_ALL = "C.UTF-8";
    const rich = draw(cols, color);
    assert.ok(rich.every(l => width(l) <= cols));
    assert.match(rich.join(""), /💰/);
    if (draw !== hubAt || cols === 80) assert.equal(words(rich), words(bare));
    assert.doesNotMatch(bare.join(""), /\x1b|\p{Emoji_Presentation}/u);
  }
});

// What stands between the sections of a screen, and that it never doubles or hangs in the air.
const rhythm = (drawn, where) => {
  const lines = drawn.map(l => l.replace(/\x1b\[[\d;]*m/g, ""));
  const kinds = lines.map(l => !l.trim() ? "blank" : /^ *┈+ *$/.test(l) ? "rule" : "text");
  assert.notEqual(kinds[0], "rule", where); assert.equal(kinds.at(-1), "text", where);
  for (const [i, kind] of kinds.entries()) if (kind !== "text") assert.equal(kinds[i + 1], "text", `${where}: two separators in a row\n${lines.join("\n")}`);
  for (const [i, line] of lines.entries()) if (/\S ┈{4,} *$/.test(line)) assert.notEqual(kinds[i + 1], "rule", `${where}: a rule under a line that has one`);
  return { blanks: kinds.filter(k => k === "blank").length, rules: kinds.filter(k => k === "rule").length, titles: lines.filter(l => /\S ┈{4,} *$/.test(l)).length };
};

test("space and a rule keep the sections apart at any size, and only healthy connections give way before that", t => {
  const before = process.env.LC_ALL;
  t.after(() => { process.env.LC_ALL = before; });
  process.env.LC_ALL = "C.UTF-8";
  const cells = s => width(s), sections = { spending: spent(plan, month_, full).spending, approvals: { state: "ok", waiting: 3, items: [{ title: "First" }] }, brain: { state: "ok", entries: 128 }, todo: { state: "ok", decisions: 2, all: true, items: [] } };
  for (const harness of ["omp", "pi", "claude-code"]) for (const cols of [80, 48]) {
    const state = hub(sections, { target: { ...omp, harness }, live: { ...connected, mcp: { state: "signed_out" } }, session });
    const at = rows => {
      const model = { hub: state, focus: "hepm" };
      // Claude Code gives the panel about half of its window, in a frame.
      const lines = harness === "claude-code" ? layout(cells, inks(plain)).pane(model, cols - 4, Math.max(3, rows - 6)).map(({ line }) => line.map(([s]) => s).join(""))
        : view(model, cells, new AbortController().signal)({ requestRender() {}, size: () => ({ rows }) }, plain, {}, () => {}).render(cols);
      const where = `${harness} ${cols}x${rows}`;
      assert.ok(lines.length <= rows && lines.every(l => cells(l) <= cols), where);
      assert.match(lines.join("\n"), /Spend [^]*hepm +Signed out/, `${where}: spending and what needs the person stay`);
      const text = lines.join("\n");
      return { ...rhythm(lines, where), listed: /Gateway {2,}/.test(text), folded: /Gateway[^\n]*: nothing to do/.test(text), head: /At a glance/.test(text) };
    };
    const seen = [12, 16, 24, 30, 45].map(at);
    assert.deepEqual([seen[4].blanks, seen[4].rules, seen[4].titles], [4, 1, 3], `${harness} ${cols}x45`);
    // Each title begins where the shape of the headline does, after a signpost of its own.
    const tall = layout(cells, inks(plain)).pane({ hub: state, focus: "hepm" }, cols, 40).map(({ line }) => line.map(([s]) => s).join(""));
    for (const start of ["▲ 3 things need you ┈", "📊 At a glance ┈", "🔌 Connections ┈"]) assert.equal(tall.filter(l => l.startsWith(start)).length, 1, start);
    // From tall to short: the healthy connections fold while every section still has its space. Then the blank row under
    // the first line goes, the rule over the keys, the space over each section, and the titles. Nothing comes back.
    let last = at(60);
    for (let rows = 59; rows >= 12; rows--) {
      const now = at(rows), where = `${harness} ${cols}x${rows}`;
      if (harness === "claude-code" && rows - 6 < 11) break;
      if (last.listed && now.folded) assert.ok(last.blanks >= 3 && now.blanks >= 3 && now.rules === 1, `${where}: connections fold before space goes`);
      else {
        assert.equal(now.listed, last.listed, `${where}: nothing else ends the list`);
        assert.ok(now.blanks <= last.blanks && now.rules <= last.rules, where);
      }
      if (now.rules < last.rules) assert.equal(now.blanks, 3, `${where}: the rule over the keys goes before the space between sections`);
      if (last.head && !now.head) assert.deepEqual([last.blanks, last.rules], [0, 0], `${where}: the titles go last`);
      last = now;
    }
    assert.equal(last.listed, false, `${harness} ${cols}: folded in the end`);
  }
});

test("the same rhythm in the table, in Details and in a question, and plain blank rows where nothing may be drawn", t => {
  const before = process.env.LC_ALL;
  t.after(() => { process.env.LC_ALL = before; delete process.env.NO_COLOR; });
  const sections = spent(plan, month_, full, budget);
  const draw = (page, rows = 40) => view({ hub: hub(sections), focus: "brain", page: { done() {}, ...page } }, width, new AbortController().signal)({ requestRender() {}, size: () => ({ rows }) }, plain, {}, () => {}).render(80);
  const pages = {
    table: { title: "Spend", spending: hub(sections).items[0].spending, options: [{ id: "u", label: "Open in the browser" }] },
    details: { title: "Brain", head: "128 entries", lines: ["What it is.", "", "A fact.", "", support, "brain.config: configured"], options: [{ id: "a", label: "Check files" }, { id: "b", label: "Open" }] },
    question: { title: "Set up?", lines: ["It writes:", "a file"], index: 1, options: [{ id: "yes", label: "Set up" }, { id: "no", label: "Cancel" }] },
  };
  process.env.LC_ALL = "C.UTF-8";
  assert.deepEqual(rhythm(draw(pages.table), "table"), { blanks: 2, rules: 3, titles: 0 }, "totals, models, budget with its note, then the keys");
  assert.deepEqual(rhythm(draw(pages.details), "details"), { blanks: 4, rules: 1, titles: 1 });
  assert.match(draw(pages.details).join("\n").replace(/\x1b\[[\d;]*m/g, ""), /For support ┈+ *\n +brain\.config/);
  assert.deepEqual(rhythm(draw(pages.question), "question"), { blanks: 2, rules: 1, titles: 0 });
  for (const env of [{ LC_ALL: "C" }, { LC_ALL: "C.UTF-8", NO_COLOR: "1" }]) {
    Object.assign(process.env, env);
    for (const [name, page] of Object.entries(pages)) {
      const lines = draw(page);
      assert.doesNotMatch(lines.join(""), /┈|\p{Emoji_Presentation}/u, name);
      rhythm(lines, name);
    }
    const lines = view({ hub: hub(sections), focus: "brain" }, width, new AbortController().signal)({ requestRender() {}, size: () => ({ rows: 40 }) }, plain, {}, () => {}).render(80);
    assert.doesNotMatch(lines.join(""), /┈|\p{Emoji_Presentation}/u);
    assert.match(lines.join("\n"), /^ At a glance$[^]*^ Connections$/m);
    assert.equal(rhythm(lines, "hub").blanks, 5);
  }
});

test("a model has the Gateway's name everywhere, and an unknown one keeps its own", () => {
  const gateway = (id, more) => hub(spent(plan, planMonth, { models: [opus] }), { live: { ...connected, gateway: { ...connected.gateway, id, model: "Claude Opus 5.5", ...more } } }).items.find(i => i.id === "gateway").value;
  assert.equal(gateway("claude-opus-5-5"), "claude-opus-5.5 · Anthropic, not hepos");
  assert.equal(gateway("claude-sonnet-5-5", { slugs: ["anthropic/claude-sonnet-5.5"], model: "Sonnet" }), "claude-sonnet-5.5 · Anthropic, not hepos");
  assert.equal(gateway("claude-opus-5"), "Claude Opus 5.5 · Anthropic, not hepos");
});

test("a Gateway with a workspace key is healthy and never offers a sign-in", () => {
  const row = g => hub({}, { live: { ...connected, gateway: { ...connected.gateway, key: true, ...g } }, can: { models: true, gatewaySignIn: true, gatewayRefresh: true } }).items.find(i => i.id === "gateway");
  const ready = row({});
  assert.deepEqual([ready.tone, ready.group, ready.action], ["ok", "connections", "Choose a model"]);
  assert.match(ready.detail, /23 hepos models available\. It uses a workspace key, so it needs no sign-in/);
  const refused = row({ state: "refused" });
  assert.deepEqual([refused.action, refused.group], ["Refresh", "needs"]);
  assert.match(refused.detail, /its workspace key does not work/);
  assert.match(refused.facts.join(), /hep install gateway --auth key --harness omp --env qa --omp-profile fallback/);
});

test("a question on a very short screen keeps its title, both answers and a way out", async t => {
  const f = fixture(t, { live: signedOut, actions: { signInMcp: () => assert.fail("signed in") } });
  const done = f.open();
  await f.until(/› ▲ hepm/); f.press("enter"); await f.until(/Sign in to hepm\?/);
  for (const [cols, rows] of [[80, 6], [48, 6], [48, 8], [48, 14]]) {
    f.size(cols, rows);
    const lines = f.shown().split("\n");
    assert.ok(lines.length <= rows, `${cols}x${rows}: ${lines.length} lines`);
    assert.match(lines.join("\n"), /Sign in to hepm\?[^]*Opens your browser[^]*Sign in *\n[^]*› +Cancel[^]*Esc/);
  }
  f.press("esc"); await f.until(/2 things need you/); f.press("esc"); await done;
});

test("a panel the harness cannot draw prints the same facts, and a broken one names the terminal command", async t => {
  const f = fixture(t);
  const { custom } = f.ctx.ui;
  f.ctx.ui.custom = undefined;
  await f.open();
  assert.match(f.notices[0], /hepos · QA · omp profile fallback\n[^]*hepm: 14 tools ready/);
  f.ctx.ui.custom = async () => { throw new Error("private"); };
  await f.open();
  assert.equal(f.notices[1], "Panel unavailable. Terminal: hep doctor --harness omp --env qa --omp-profile fallback");
  f.ctx.ui.custom = custom;
});

test("Pi reloads only after a yes, from the Gateway's page", async t => {
  let reloads = 0;
  const f = fixture(t, { target: { ...omp, harness: "pi", profile: undefined, server: "hepm-qa" }, extras: { beforeReload() {} }, ctx: { reload: async () => { reloads++; } } });
  const done = f.open();
  await f.focus("Gateway"); f.press("right");
  await f.until(/Reload Pi/);
  f.press("down"); await f.until(/› +Reload Pi/); f.press("enter");
  await f.until(/Reload Pi\?/);
  assert.equal(reloads, 0);
  f.yes(); await done;
  assert.equal(reloads, 1);
});

test("a lesson that could not start is offered again on refresh, a saved one stays", async t => {
  const row = (value, action) => ({ id: "lesson", label: "Lesson", group: "glance", tone: "note", value, action, detail: "" });
  const results = [{ row: row("No Brain access") }, { receipt: row("Recorded · Provisional") }];
  const f = fixture(t, { lesson: { row: () => row("Save what this session fixed", "Draft"), save: async () => results.shift() } });
  const done = f.open();
  await f.focus("Lesson"); f.press("enter");
  await f.until(/No Brain access/);
  f.press("r"); await f.until(/Save what this session fixed/); await f.until(/needs you\n/);
  f.press("enter"); await f.until(/Recorded · Provisional/);
  f.press("r"); await sleep(200);
  assert.match(f.shown(), /Recorded · Provisional/);
  f.press("esc"); await done;
});

test("text from outside keeps no control sequence", () => {
  assert.equal(text("\x1b[31mred\x1b]8;;https://x\x07link\x1b\\ \u202eend\n\x9b1m"), "redlink  end");
});

test("a repository that turns Brain off is not asked to set it up or repair it, also by an older hep that calls its file broken", async t => {
  const invalid = '{"id":"cli.session","state":"ok","reason":"credential_present","source":"credential_store"},{"id":"brain.config","state":"failed","reason":"invalid_configuration","source":"checkout"},{"id":"registry.installs","state":"ok","reason":"empty","source":"manifest"}';
  const f = fixture(t, { checks: invalid, answer: overview({ approvals: { state: "ok", waiting: 0, items: [] } }) });
  const file = join(f.root, ".brain.yaml");
  // The hooks follow a link too.
  symlinkSync("shared.yaml", file);
  writeFileSync(file, "version: 1\nproject: launch\nenabled: false # not here\n");
  f.ctx.cwd = join(f.root, "packages", "api"); mkdirSync(f.ctx.cwd, { recursive: true });
  const done = f.open("brain");
  await f.until(/● Nothing needs you[^]*› · Brain +Off in this repository *\n/);
  assert.match(f.shown().replace(/\n +/g, " "), /\.brain\.yaml turns Brain off here; remove enabled: false from it to turn it on again\./);
  f.press("right"); await f.until(/› Brain|Brain *\n/);
  assert.doesNotMatch(f.shown(), /support|configuration|Set up|Check files/);
  f.press("esc"); await f.until(/Connections/);
  writeFileSync(file, "project: launch\n");
  f.press("r"); await f.until(/Brain +\.brain\.yaml needs a fix/);
  f.press("esc"); await done;
});

test("Brain setup stops at a file that turned Brain off while the panel was open", async t => {
  const f = fixture(t, { checks: bare }), done = f.open("brain");
  await f.until(/Not set up in this repository +⏎ Set up/);
  writeFileSync(join(f.root, ".brain.yaml"), "enabled: FALSE\n");
  f.press("enter"); await f.until(/Brain is turned off in this repository\.[^]*remove enabled: false/);
  assert.doesNotMatch(f.log(), /brain (?:scope|init|sync)/);
  f.press("esc", "esc"); await done;
});
