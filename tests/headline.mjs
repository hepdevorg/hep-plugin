// The headline's rule, as a table over every row, what can be known about it, and the four harnesses.
import assert from "node:assert/strict";
import test from "node:test";
import { describe, gatewayStates, mcpStates, patience, readOverview, sectionStates } from "../src/scripts/hub.ts";
import { facts, readReport } from "../src/scripts/report.ts";

const acme = "99999999-1111-2222-3333-aaaaaaaaaaaa", beta = "99999999-1111-2222-3333-bbbbbbbbbbbb", hour = 3_600_000, now = 100 * hour;
const ok = (reason, more) => ({ state: "ok", reason, ...more }), bad = (reason, more) => ({ state: "failed", reason, ...more });
const targets = {
  omp: { harness: "omp", profile: "default", environment: "prod", provider: "hep", server: "hep:hepm" },
  pi: { harness: "pi", environment: "prod", provider: "hep", server: "hepm" },
  "claude-code": { harness: "claude-code", environment: "prod", provider: "hep", server: "plugin:hep:hepm" },
  opencode: { harness: "opencode", environment: "prod", provider: "hep", server: "hepm" },
};
// What each harness knows at a healthy start.
const healthy = harness => ({
  target: targets[harness], now, can: { mcp: harness !== "claude-code", gatewayRefresh: harness !== "claude-code" && harness !== "opencode", gatewayTest: harness === "pi", gatewayProbe: harness !== "omp", gatewaySignIn: harness !== "pi", models: harness !== "claude-code" && harness !== "opencode" },
  live: { mcp: { state: "connected", tools: 14, ...(harness === "pi" ? { at: now } : {}) }, gateway: { id: "opus", model: "opus", slugs: ["opus"], provider: "hep", ours: true, count: 1, state: harness === "claude-code" ? "unchecked" : "ready" } },
  report: { status: "ok", checks: new Map(Object.entries({
    "cli.session": ok("credential_present"), "brain.config": ok("configured"), "brain.render": ok("managed_block_present"), "registry.installs": ok("empty"),
    "gateway.session": harness === "claude-code" ? ok("uses_cli_session") : { state: "unknown", reason: "reported_signed_in" },
  })) },
  overview: { at: now, workspace: { id: acme, name: "Acme" }, spending: { state: "ok", today: 1, month: 2, openToday: false, budgets: [] }, approvals: { state: "ok", waiting: 0, more: false, items: [] },
    brain: { state: "ok", entries: 12, more: false, project: { slug: "launch", exists: true } }, todo: { state: "ok", decisions: 0, more: false, all: true, items: [] } },
});
const labels = { spend: "Spend", approvals: "Approvals", todo: "Decisions", brain: "Brain", workspace: "Workspace", gateway: "Gateway", hepm: "hepm", registry: "Registry" };
const mcp = value => s => { s.live.mcp = value; }, gateway = value => s => { Object.assign(s.live.gateway, value); }, check = (id, value) => s => { value ? s.report.checks.set(id, value) : s.report.checks.delete(id); };
const section = (id, value) => s => { s.overview[id] = value; }, probe = value => s => { gateway({ state: "unchecked" })(s); s.overview.spending = { state: "unsupported" }; check("gateway.session", value)(s); check("gateway.catalog", value)(s); };
const budgets = (...list) => section("spending", { state: "ok", today: 1, month: 2, budgets: list.map(b => ({ name: "x", least: false, ...b })) });
const changedSettings = s => { gateway({ state: "unchecked" })(s); check("gateway.config", bad("configuration_changed"))(s); check("gateway.session", { state: "skipped", reason: "configuration_unconfirmed" })(s); };
const none = value => gateway({ id: undefined, model: undefined, provider: undefined, ours: false, ...value }), stuck = other => ({ omp: "needs", pi: "needs", opencode: "needs", "claude-code": other });
const elsewhere = [undefined, "unavailable", "signed_out", "unsupported"];
const differs = state => ({ state, reason: state === "ok" ? "authenticated" : "last_catalog_workspace", workspace_id: beta });

// row, what is known, where the row then stands.
const table = [
  ["hepm", "connected", mcp({ state: "connected", tools: 1 }), "fine"], ["hepm", "connected 59 min ago", mcp({ state: "connected", tools: 1, at: now - hour + 60_000 }), "fine"],
  ["hepm", "connected an hour ago", mcp({ state: "connected", tools: 1, at: now - hour }), "unchecked"], ["hepm", "connected at the latest an hour ago", mcp({ state: "connected", tools: 1, since: now - hour }), "unchecked"],
  ["hepm", "connecting", mcp({ state: "connecting" }), "checking"], ["hepm", "signed out", mcp({ state: "signed_out" }), "needs"], ["hepm", "failed", mcp({ state: "failed" }), "needs"],
  ["hepm", "turned off", mcp({ state: "off" }), "fine"], ["hepm", "another server", mcp({ state: "other" }), "needs"], ["hepm", "unknown", mcp({ state: "unknown" }), "unchecked"], ["hepm", "asked to reconnect", mcp({ state: "unknown", told: true, tools: 1 }), "unchecked"],

  ["gateway", "listed", gateway({ state: "ready" }), "fine"], ["gateway", "model not listed", gateway({ state: "ready", gone: true }), "needs"], ["gateway", "pending", gateway({ state: "pending" }), "checking"],
  ...["failed", "stale", "expired", "refused", "unreachable", "signed_out"].map(state => ["gateway", state, gateway({ state }), "needs"]),
  ["gateway", "never signed in, another provider", gateway({ state: "signed_out", ours: false }), "fine"], ["gateway", "not set up", gateway({ state: "missing", ours: false }), "fine"],
  ["gateway", "turned off", gateway({ state: "off", ours: false }), "fine"], ["gateway", "the wrong one", gateway({ state: "off", wrong: true }), "needs"],
  // Without any model the harness cannot work, whatever stands between it and a hepos one. Claude Code always has one.
  ...["ready", "unchecked", "signed_out", "missing", "off"].flatMap(state => [["gateway", `no model, ${state}`, none({ state }), stuck("fine")],
    ["gateway", `no model, ${state}, another provider ready`, none({ state, elsewhere: true }), state === "unchecked" ? { omp: "unchecked", pi: "unchecked", opencode: "fine", "claude-code": "fine" } : "fine"]]),
  ["gateway", "no model, pending", none({ state: "pending" }), "checking"], ["gateway", "no model, expired", none({ state: "expired", elsewhere: true }), "needs"],
  ["gateway", "in use, nobody tried", probe(undefined), "unchecked"], ["gateway", "a stored key", probe(ok("key_present")), "unchecked"], ["gateway", "being tried", s => { probe(ok("key_present"))(s); s.probing = true; }, "checking"],
  ["gateway", "tried, models listed", probe(ok("models_listed")), "fine"], ["gateway", "tried, no models", probe(ok("empty")), "needs"], ["gateway", "tried, refused", probe(bad("credential_refused")), "needs"],
  ["gateway", "tried, no key", probe(bad("missing_key")), "needs"], ["gateway", "tried, denied", probe(bad("permission_denied")), "needs"], ["gateway", "tried, no answer", probe({ state: "unavailable", reason: "service_unreachable" }), "needs"],
  ["gateway", "tried too late", probe({ state: "unavailable", reason: "probe_timeout" }), "unchecked"], ["gateway", "nothing to try with", probe({ state: "unavailable", reason: "no_cached_access" }), "unchecked"],

  ...["ok", "unknown", "stale"].map(state => ["workspace", `the Gateway in another one, ${state}`, check("gateway.workspace", differs(state)), "fine"]),
  ["workspace", "switching", s => { s.switching = true; }, "checking"], ["workspace", "signed out", check("cli.session", bad("signed_out")), "needs"],
  ["workspace", "no name for it", s => { s.overview.workspace = undefined; }, "unchecked"], ["workspace", "no answer", s => { s.overview.workspace = undefined; check("cli.session")(s); }, "unchecked"],
  ["workspace", "refused", s => { s.overview.workspace = undefined; check("cli.workspace", bad("credential_refused"))(s); }, "needs"], ["workspace", "unreadable", s => { s.overview.workspace = undefined; check("cli.session", { state: "unavailable", reason: "credential_unreadable" })(s); }, "needs"],
  ["workspace", "no hep", s => { s.report = { status: "missing", checks: new Map() }; s.overview = null; }, "needs"],

  ["registry", "installed", check("registry.installs", ok("installed")), "fine"], ["registry", "unfinished", check("registry.installs", { state: "pending", reason: "install_incomplete" }), "needs"],
  ["registry", "unreadable", check("registry.installs", { state: "unavailable", reason: "manifest_unreadable" }), "unchecked"], ["registry", "no answer", check("registry.installs"), "unchecked"],

  ["brain", "not set up", check("brain.config", { state: "skipped", reason: "not_configured" }), "fine"], ["brain", "no repository", check("brain.config", { state: "unavailable", reason: "no_accessible_checkout" }), "fine"],
  ["brain", "broken file", check("brain.config", bad("invalid_configuration")), "needs"], ["brain", "no answer about the checkout", check("brain.config"), "unchecked"], ["brain", "no guidance yet", check("brain.render", { state: "skipped", reason: "no_managed_block" }), "fine"],
  ["brain", "no such project", section("brain", { state: "ok", entries: 1, project: { slug: "x", exists: false } }), "needs"], ["brain", "ok without a count", section("brain", { state: "ok" }), "unchecked"],
  // Turned off by the repository's own file, whatever hep makes of that file or does not say.
  ...["skipped not_configured", "failed invalid_configuration", "unavailable checkout_unreadable", "ok configured"].map(fact => ["brain", `turned off, ${fact}`, s => { s.brainOff = true; const [state, reason] = fact.split(" "); check("brain.config", { state, reason })(s); }, "fine"]),
  ["brain", "turned off, a broken block", s => { s.brainOff = true; check("brain.render", bad("invalid_managed_block"))(s); }, "fine"], ["brain", "turned off, no answer", s => { s.brainOff = true; check("brain.config")(s); check("brain.render")(s); s.overview.brain = undefined; }, "fine"],
  ["brain", "a project hep could not look up", section("brain", { state: "ok", entries: 1, project: { slug: "x" } }), "unchecked"],
  ["approvals", "waiting", section("approvals", { state: "ok", waiting: 2, items: [] }), "needs"], ["approvals", "ok without a count", section("approvals", { state: "ok", items: [] }), "unchecked"],
  ["todo", "for the person", section("todo", { state: "ok", decisions: 1, all: false, items: [] }), "needs"], ["todo", "for the workspace", section("todo", { state: "ok", decisions: 1, all: true, items: [] }), "fine"],
  ["todo", "ok without a count", section("todo", { state: "ok", items: [] }), "unchecked"], ["spend", "ok without an amount", section("spending", { state: "ok", budgets: [] }), "unchecked"],
  ["spend", "only requests without a price", section("spending", { state: "ok", budgets: [], unpriced: 3 }), "fine"], ["spend", "some requests without a price", section("spending", { state: "ok", budgets: [], month: 2, unpriced: 3 }), "fine"],
  ["spend", "an own budget with unknown use", budgets({ own: true, limit: 100 }), "fine"], ["spend", "a shared budget at 99%", budgets({ own: false, used: 99 }), "fine"],
  ["spend", "a shared budget used up", budgets({ own: false, used: 100 }, { own: true, used: 45 }), "fine", "A shared budget is used up"],
  ["spend", "an own budget used up", budgets({ own: false, used: 100 }, { own: true, used: 100 }), "fine", "Your limit is reached"], ["spend", "close to an own budget", budgets({ own: true, used: 80 }), "fine", "Close to your limit"],
  // The person changed what hep wrote. With an answer over it that is a fact on the row.
  ["gateway", "changed settings, no answer", s => { probe({ state: "skipped", reason: "configuration_unconfirmed" })(s); check("gateway.config", bad("configuration_changed"))(s); }, "unchecked"],
  // Spending answers to hep's own sign-in. Only the harness can still say that the Gateway uses that one, and no key.
  ["gateway", "changed settings, spending answers", s => changedSettings(s), "unchecked"],
  ["gateway", "changed settings, spending answers, with hep's sign-in", s => { changedSettings(s); s.live.gateway.login = true; }, { omp: "fine", pi: "fine", "claude-code": "fine", opencode: "unchecked" }],
  ["gateway", "a key, spending answers", s => { gateway({ state: "unchecked" })(s); check("gateway.session", ok("key_present"))(s); }, "unchecked"],
  ["gateway", "changed settings, models listed", s => { gateway({ state: "ready" })(s); check("gateway.config", bad("configuration_changed"))(s); }, "fine"],
  // A section that did not come, did not answer, is out of reach for this person, or that hepos does not have yet.
  ...["spend", "approvals", "todo", "brain"].flatMap(row => elsewhere.map((state, i) => [row, state ?? "missing from the answer", section(row === "spend" ? "spending" : row, state && { state }), ["unchecked", "unchecked", "unavailable", "unavailable"][i]])),
];

const says = (row, health) => ({ needs: "1 thing needs you", checking: "Checking…", unchecked: `Not checked: ${labels[row]}`, unavailable: "Nothing needs you", fine: "Nothing needs you" })[health];
for (const harness of Object.keys(targets)) {
  test(`a healthy start ends in "Nothing needs you" in ${harness}`, () => {
    const { headline, tone, items } = describe(healthy(harness));
    assert.deepEqual([headline, tone, items.filter(item => item.health !== "fine")], ["Nothing needs you", "ok", []]);
  });
  test(`every row stands where the table says, and the headline follows, in ${harness}`, () => {
    for (const [row, known, change, stands, own] of table) {
      const health = stands[harness] ?? stands;
      const state = healthy(harness);
      change(state);
      // Spending proves Claude Code's Gateway. Without it, something else has to.
      if (row === "spend" && harness === "claude-code") state.live.gateway.state = "ready";
      const { headline, items } = describe(state), item = items.find(i => i.id === row), others = items.filter(i => i.id !== row && !["fine", "unavailable"].includes(i.health));
      assert.equal(item?.health, health, `${row}, ${known}`);
      if (others.length === 0) assert.equal(headline, own ?? says(row, health), `${row}, ${known}`);
      else assert.notEqual(headline, "Nothing needs you", `${row}, ${known}`);
      if (health !== "needs" && !own) assert.ok(!["warn", "bad"].includes(item.tone), `${row}, ${known}: no alarm on a row that needs nothing`);
      if (health !== "fine") assert.notEqual(item.tone, "ok", `${row}, ${known}: not green`);
    }
  });
  test(`what is wrong comes before what is unknown, and nothing is fine while hep still answers, in ${harness}`, () => {
    const state = healthy(harness);
    mcp({ state: "unknown" })(state); section("approvals", undefined)(state);
    assert.equal(describe(state).headline, "Not checked: Approvals, hepm");
    mcp({ state: "failed" })(state);
    assert.equal(describe(state).headline, "1 thing needs you");
    for (const part of ["report", "overview"]) assert.equal(describe({ ...healthy(harness), [part]: undefined }).headline, "Checking…");
  });
}

// Every fact that report.ts takes from hep, as "state reason", and how the row stands with it alone. A new one without a
// decision here fails. A string says why no row uses the check, and that is tested too.
const native = "only the running harness knows it, and live says it", access = "the overview says what this person may use";
const gone = s => { s.overview.workspace = undefined; }, unset = gateway({ state: "missing", ours: false });
// How hep says that it asked nobody, or got no answer that counts.
const open = ["skipped probe_not_requested", "unavailable no_cached_access", "stale session_changed", "unavailable probe_timeout", "unknown workspace_unconfirmed", "unavailable unsupported_by_service"];
const unread = ["unavailable requires_running_harness", "skipped configuration_unconfirmed", "unavailable unknown_auth_mode", "unavailable credential_unreadable", "stale key_changed", "unavailable invalid_report", "unknown no_report", "unknown invalid_report_time"];
const wrong = ["skipped no_cli_session", "failed credential_refused", "failed permission_denied", "unavailable service_unreachable", "failed missing_key", "failed invalid_key"];
const decisions = {
  "cli.session": { setup: gone, row: "workspace", needs: ["unavailable credential_unreadable", "failed signed_out"], unchecked: ["ok credential_present"] },
  "cli.workspace": { setup: gone, row: "workspace", needs: ["failed credential_refused", "failed permission_denied"], unchecked: [...open, "skipped no_cli_session", "unavailable service_unreachable", "ok authenticated", "unavailable invalid_origin", "unknown ambiguous_workspace"] },
  "cli.product.gateway": access, "cli.product.hepm": access, "cli.product.registry": access, "cli.product.brain": access,
  "plugin.registration": "the panel runs, so the plugin does", "plugin.loaded": native,
  "gateway.config": { setup: unset, row: "gateway", fine: ["unavailable different_config_root", "failed configuration_changed", "failed not_installed"], needs: ["pending install_incomplete", "ok configured"], unchecked: ["unavailable manifest_unreadable"] },
  "gateway.provider": native, "gateway.selection": native, "gateway.turn": "hep never asks a model",
  // With spending that answers. What a try found is in gateway.catalog.
  // OpenCode has a sign-in of its own, so neither hep's nor its spending proves that one.
  "gateway.session": { setup: gateway({ state: "unchecked" }), row: "gateway", fine: ["ok uses_cli_session"], opencode: { "ok uses_cli_session": "unchecked" },
    unchecked: [...open, ...unread, ...wrong, "ok authenticated", "ok key_present", "unknown reported_signed_in", "stale reported_signed_in", "unknown reported_signed_out", "stale reported_signed_out"] },
  "gateway.workspace": { row: "workspace", fine: [...open, ...unread, ...wrong, "ok authenticated", "unknown last_catalog_workspace", "stale last_catalog_workspace"] },
  // The Gateway plugin in OpenCode is the only one that says there how the last listing went. After an hour a good one
  // still counts while nothing failed since, and a bad one does not.
  "gateway.catalog": { setup: probe(undefined), row: "gateway", opencode: { "unknown reported_models_listed": "fine", "stale reported_models_listed": "fine", "unknown reported_empty_catalog": "needs", "unknown reported_catalog_failure": "needs" }, fine: ["ok models_listed"], needs: [...wrong, "ok empty", "failed catalog_refused"],
    unchecked: [...open, ...unread, "skipped no_signed_in_report", "pending awaiting_catalog_report", ...["reported_catalog_failure", "reported_models_listed", "reported_empty_catalog"].flatMap(reason => [`unknown ${reason}`, `stale ${reason}`])] },
  "gateway.comparison": "gateway.workspace says which one",
  "hepm.stdio": native, "hepm.registration": native, "hepm.session": native, "hepm.workspace": native, "hepm.discovery": native, "hepm.read": native,
  "registry.installs": { row: "registry", fine: ["ok empty", "ok installed"], needs: ["pending install_incomplete"], unchecked: ["unavailable manifest_unreadable"] }, "registry.loaded": native,
  "brain.config": { row: "brain", fine: ["unavailable no_accessible_checkout", "skipped not_configured", "skipped turned_off", "ok configured"], needs: ["failed invalid_configuration"], unchecked: ["unavailable checkout_unreadable"] },
  "brain.render": { row: "brain", fine: ["skipped no_managed_block", "ok managed_block_present"], needs: ["failed invalid_managed_block"], unchecked: ["skipped configuration_unconfirmed", "unavailable output_unreadable"] },
  // Whether a read asks first is the person's choice. The details tell it.
  "brain.access": { row: "brain", fine: ["unavailable manifest_unreadable", "pending install_incomplete", "unavailable different_config_root", "unavailable settings_unreadable", "skipped restricted_by_rule", "failed configuration_changed", "skipped approval_required", "ok preapproved"] },
  "brain.loaded": native,
};
test("every state and reason hep can give has a decision, and the row follows it", () => {
  assert.deepEqual(Object.keys(decisions).sort(), Object.keys(facts).sort());
  for (const [id, list] of Object.entries(facts)) {
    const { row, setup, opencode = {}, ...by } = decisions[id], given = list.map(([state, reason]) => `${state} ${reason}`);
    if (typeof decisions[id] !== "string") assert.deepEqual(Object.values(by).flat().sort(), [...given].sort(), `${id}: each fact has one decision`);
    for (const harness of Object.keys(targets)) for (const [state, reason, source] of list) {
      const now = healthy(harness), told = `${id}: ${state} ${reason} in ${harness}`;
      setup?.(now);
      now.report.checks.delete(id);
      const without = describe(now);
      now.report.checks.set(id, { state, reason, source, ...(reason === "last_catalog_workspace" ? { workspace_id: beta } : {}), ...(reason.startsWith("reported_") ? { age_seconds: state === "stale" ? 5 * 3600 : 5 } : {}) });
      const { headline, items } = describe(now);
      if (row === undefined) { assert.deepEqual({ headline, items }, { headline: without.headline, items: without.items }, `${told}: a row uses it`); continue; }
      const health = (harness === "opencode" && opencode[`${state} ${reason}`]) || Object.keys(by).find(health => by[health].includes(`${state} ${reason}`));
      assert.equal(items.find(i => i.id === row).health, health, told);
      assert.equal(headline === "Nothing needs you", health === "fine", `${told}, ${headline}`);
    }
  }
});
test("a check that hep answers in words of a newer version is not checked, and never fine", () => {
  const read = { "gateway.workspace": "another workspace is no fault", "brain.access": "the person's choice" };
  for (const [id, { row, setup }] of Object.entries(decisions)) for (const harness of Object.keys(targets)) {
    if (row === undefined || read[id]) continue;
    const state = healthy(harness);
    setup?.(state);
    check(id, { state: "unknown", reason: "unread", source: "cli" })(state);
    const { headline, items } = describe(state);
    assert.deepEqual([items.find(i => i.id === row).health, headline], ["unchecked", `Not checked: ${labels[row]}`], `${id} in ${harness}`);
  }
  // As hep reports it, beside what else the row could rest on: live, that hepos is not set up, and spending.
  const report = (harness, ...rows) => readReport({ code: 0, stdout: JSON.stringify({ schema_version: 1, observed_at: "2026-01-01T00:00:00Z", harness, environment: "prod", profile: targets[harness].profile, checks: rows }) }, targets[harness], false, 0);
  const rest = harness => [...healthy(harness).report.checks].filter(([id]) => !["gateway.session", "gateway.catalog"].includes(id)).map(([id, fact]) => ({ id, source: facts[id].find(([, reason]) => reason === fact.reason)[2], ...fact }));
  const session = { id: "gateway.session", state: "ok", reason: "uses_cli_session", source: "credential_store" };
  for (const [harness, setup, ...rows] of [["omp", unset, { id: "gateway.config", state: "skipped", reason: "future", source: "settings" }], ["pi", unset, { id: "gateway.config", state: "skipped", reason: "future", source: "settings" }],
    ["claude-code", () => {}, session, { id: "gateway.catalog", state: "failed", reason: "future", source: "gateway" }], ["claude-code", () => {}, session, { id: "gateway.config", state: "skipped", reason: "future", source: "settings" }]]) {
    const state = healthy(harness);
    setup(state);
    state.report = report(harness, ...rest(harness), ...rows);
    const { headline, items } = describe(state), row = items.find(i => i.id === "gateway");
    assert.deepEqual([state.report.status, headline, row.value, row.brief], ["ok", "Not checked: Gateway", "Not checked", undefined], harness);
  }
  // Claude Code does not say itself whether its settings are intact, so listed models are no all-clear either.
  const listed = healthy("claude-code");
  check("gateway.catalog", ok("models_listed"))(listed); check("gateway.config", { state: "unknown", reason: "unread" })(listed);
  assert.equal(describe(listed).headline, "Not checked: Gateway");
  // Refused, but whether it is a key or hep's sign-in is unread: no advice to sign in.
  const refused = healthy("claude-code");
  check("gateway.catalog", bad("credential_refused"))(refused); check("gateway.session", { state: "unknown", reason: "unread" })(refused);
  assert.equal(describe(refused).headline, "Not checked: Gateway");
});
test("the table above has every row, and every state that a harness or a section can have", () => {
  const rows = Object.keys(targets).flatMap(harness => describe(healthy(harness)).items.map(item => item.id)), changed = table.map(([row, , change]) => { const state = healthy("omp"); change(state); return { row, state }; });
  assert.deepEqual([...new Set([...rows, "todo"])].filter(id => !table.some(([row]) => row === id)), []);
  const seen = pick => new Set(changed.map(({ row, state }) => pick(row, state)));
  assert.deepEqual(mcpStates.filter(state => !seen((row, s) => row === "hepm" && s.live.mcp.state).has(state)), []);
  assert.deepEqual(gatewayStates.filter(state => !seen((row, s) => row === "gateway" && s.live.gateway.state).has(state)), []);
  for (const [row, id] of [["spend", "spending"], ["approvals", "approvals"], ["todo", "todo"], ["brain", "brain"]]) {
    assert.deepEqual(sectionStates.filter(state => !seen((r, s) => r === row && s.overview?.[id]?.state).has(state)), [], row);
  }
});
test("on another computer only what the harness knows there is told, and what it cannot know is no alarm", () => {
  const state = { ...healthy("opencode"), away: true, report: undefined, overview: undefined };
  const { headline, scope, items } = describe(state);
  assert.deepEqual([headline, scope, items.map(({ id, health }) => `${id} ${health}`)], ["Nothing needs you in OpenCode", "OpenCode on another computer", ["spend unavailable", "gateway fine", "hepm fine"]]);
  assert.match(items[0].detail, /runs on another computer\. Its spending, approvals, decisions, workspace and Brain are only known there/);
  assert.equal(items.filter(item => /known there/.test(`${item.value} ${item.detail}`)).length, 1, "one row says it");
  unset(state);
  const { action, command, facts } = describe(state).items.find(item => item.id === "gateway");
  assert.deepEqual([action, command, facts.slice(-2)], [undefined, undefined, ["To add them, run on that computer:", "hep install gateway --harness opencode --env prod"]]);
  gateway({ state: "unchecked", ours: true, why: "Not known there." })(state);
  assert.equal(describe(state).headline, "Not checked: Gateway");
});
test("the newest answer of hepos decides over OpenCode's Gateway, and older proof only while nothing failed since", () => {
  const minute = 60_000, day = 24 * hour, now = 100 * day, note = (reason, age) => ({ state: age >= hour ? "stale" : "unknown", reason, age_seconds: age / 1000 }), limit = (...used) => used.map(n => ({ name: "x", own: true, least: false, used: n }));
  const listed = age => check("gateway.catalog", note("reported_models_listed", age)), last = (age, failed) => gateway({ last: { at: now - age, failed } }), spending = (state, more) => section("spending", { state, today: 1, month: 2, budgets: [], ...more });
  const elsewhere = s => { s.live.gateway.last.away = true; }, keyed = reason => s => { s.keyed = true; gateway({ key: true })(s); check("gateway.catalog", { state: "unknown", reason })(s); };
  const gone = "needs", open = "unchecked", good = "fine";
  for (const [told, health, says, action, ...changes] of [
    ["an answer just now", good, /available\.$/, "Choose a model", last(minute)], ["a list just now", good, /available\.$/, "Choose a model", listed(minute)],
    ["a refused message after a good list", gone, /because a budget is used up/, "See spending", listed(5 * minute), last(minute, "budget")],
    ["a budget that is still used up", gone, /because a budget is used up/, "See spending", last(minute, "budget"), spending("ok", { budgets: limit(45, 100) })],
    ["a budget that was raised since", open, /failed 1 min ago/, "Choose a model", last(minute, "budget"), spending("ok", { budgets: limit(45) })],
    ["a refused sign-in", gone, /did not accept the sign-in/, "Sign in", listed(5 * minute), last(minute, "sign-in")],
    ["a refused sign-in, and a list with it since", open, /failed 5 min ago/, "Choose a model", listed(minute), last(5 * minute, "sign-in")],
    ["a refused sign-in with a key, which hep tries", open, /failed 1 min ago/, "Choose a model", last(minute, "sign-in"), gateway({ key: true })],
    ["a refused model", gone, /you cannot use this model/, "Choose a model", last(minute, "model")],
    ["another failure", open, /failed 1 min ago\. The session says why/, "Choose a model", listed(5 * minute), last(minute, "other")],
    ["another failure, in another session", open, /failed 1 min ago in another session\. That session says why/, "Choose a model", last(minute, "other"), elsewhere],
    ["a budget, in another session", gone, /refused your last message in another session, because a budget/, "See spending", last(minute, "budget"), elsewhere],
    ["a refused sign-in, in another session", gone, /with your last message in another session\./, "Sign in", last(minute, "sign-in"), elsewhere],
    ["a refused model, in another session", gone, /refused your last message in another session, because you/, "Choose a model", last(minute, "model"), elsewhere],
    ["messages that OpenCode did not give", open, /did not give its messages/, "Choose a model", listed(minute), gateway({ last: null })],
    ["a refused key after a good answer", gone, /workspace key does not work/, "Try again", last(2 * day), keyed("credential_refused")],
    ["a refused key after a 401", gone, /workspace key does not work/, "Try again", last(minute, "sign-in"), keyed("credential_refused")],
    ["a good key, and a message that failed", open, /failed 1 min ago/, "Choose a model", last(minute, "other"), keyed("models_listed")],
    ["a good key, and an old failure", good, /needs no sign-in/, "Choose a model", last(5 * hour, "other"), keyed("models_listed")],
    ["an old failure", open, /failed 5 h ago/, "Choose a model", listed(9 * hour), last(5 * hour, "budget")], ["an old failure, and a list since", good, /5 h ago, and nothing failed since/, "Choose a model", listed(5 * hour), last(9 * hour, "budget")],
    ["an answer yesterday", good, /last answered OpenCode 1 day ago, and nothing failed since/, "Choose a model", last(day)],
    ["a list last week", open, /last answered OpenCode 8 days ago/, "Choose a model", listed(8 * day)],
    ["a sign-in renewed a minute ago after an old list", good, /available\.$/, "Choose a model", listed(8 * day), check("gateway.session", note("reported_signed_in", minute))],
    ["an old answer while hepos does not answer now", open, /no answer right now/, "Choose a model", last(day), spending("unavailable")],
    ["a failed list after an answer", gone, /did not list them/, "Try again", last(5 * minute), check("gateway.catalog", note("reported_catalog_failure", minute))],
    ["an answer after a failed list", good, /available\.$/, "Choose a model", last(minute), check("gateway.catalog", note("reported_catalog_failure", 5 * minute))],
    ["nothing at all", open, /nobody could check/, "Choose a model"],
    ["another provider, whatever hepos said", good, /outside hepos/, "Choose a model", last(minute, "budget"), gateway({ ours: false, provider: "other", model: "pickle", id: "pickle" })],
    ["another provider, and nothing known", good, /outside hepos/, "Choose a model", gateway({ ours: false, provider: "other", model: "pickle", id: "pickle" })],
  ]) {
    const state = { ...healthy("opencode"), now };
    gateway({ state: "unchecked" })(state); check("gateway.session")(state);
    for (const change of changes) change(state);
    const { headline, items } = describe(state), row = items.find(item => item.id === "gateway");
    assert.deepEqual([row.health, row.action], [health, action], told);
    assert.match(row.detail, says, told);
    assert.equal(/Gateway/.test(headline), health === "unchecked" && !/reached/.test(headline), `${told}: ${headline}`);
    if (health !== "fine") assert.notEqual(row.tone, "ok", told);
  }
});
test("without its server OpenCode's rows are not known, and ask for nothing", () => {
  const state = healthy("opencode");
  state.live = { lost: true, mcp: { state: "unknown" }, gateway: { ...state.live.gateway, state: "unchecked" } };
  const { headline, items } = describe(state), [gatewayRow, hepmRow] = ["gateway", "hepm"].map(id => items.find(item => item.id === id));
  assert.equal(headline, "Not checked: Gateway, hepm");
  for (const { action, command, detail, tone } of [gatewayRow, hepmRow]) assert.deepEqual([action, command, tone, detail], [undefined, undefined, "off", "OpenCode lost its server and tries to reach it again."]);
  assert.equal(hepmRow.value, "Not known");
});
test("a Brain that the repository turned off asks for nothing, also before hep answers", () => {
  for (const harness of Object.keys(targets)) for (const report of [undefined, { status: "failed", checks: new Map() }, { status: "missing", checks: new Map() }]) {
    const { items } = describe({ ...healthy(harness), report, overview: undefined, brainOff: true });
    const { value, detail, health, action, facts } = items.find(item => item.id === "brain");
    assert.deepEqual([value, health, action, facts], ["Off in this repository", "fine", undefined, undefined], harness);
    assert.equal(detail, ".brain.yaml turns Brain off here; remove enabled: false from it to turn it on again.");
    const told = healthy(harness);
    check("brain.config", { state: "skipped", reason: "turned_off" })(told);
    const row = describe(told).items.find(item => item.id === "brain");
    assert.deepEqual([row.value, row.detail, row.health, row.action], [value, detail, health, action], "also when hep is the one to say so");
  }
});
test("without a model the row says so and leads to a hepos one", () => {
  for (const [state, action] of [["missing", "Set up"], ["signed_out", "Sign in"], ["ready", "Choose a model"], ["expired", "Sign in"]]) {
    const pi = healthy("pi");
    none({ state, count: state === "ready" ? 20 : 0 })(pi);
    const { headline, start, items } = describe(pi), row = items.find(item => item.id === "gateway");
    assert.deepEqual([row.value, row.action, row.group, headline, start], ["No model chosen", action, "needs", "1 thing needs you", "gateway"]);
    assert.match(row.detail, /^Pi has no model to work with\. \S/);
    assert.doesNotMatch(row.detail, /unknown|undefined|No hepos models yet/);
  }
  const claude = healthy("claude-code"); claude.live.gateway.model = claude.live.gateway.id = undefined;
  assert.equal(describe(claude).items.find(item => item.id === "gateway").value, "Model not known");
});
test("nobody waits for ever: what still has no answer after twelve seconds is named", () => {
  const state = healthy("pi");
  mcp({ state: "connecting" })(state); gateway({ state: "pending" })(state);
  assert.equal(describe({ ...state, since: now - patience + 1 }).headline, "Checking…");
  assert.equal(describe({ ...state, since: now - patience }).headline, "Not checked: Gateway, hepm");
  assert.notEqual(describe({ ...healthy("pi"), overview: undefined, since: now - patience }).headline, "Checking…");
});
test("an answer of hep keeps what it leaves open: a project it could not look up, an own budget without a share", () => {
  const { brain, spending } = readOverview(JSON.stringify({ schema: "hep.overview/v1", env: "prod", brain: { state: "ok", entries: 1, project: { slug: "x" } },
    spending: { state: "ok", budgets: [{ name: "Yours", kind: "own", period: "month", limit_usd: "100", unpriced_requests: 3 }, { name: "Shared", kind: "shared" }] } }), "prod", 0);
  assert.deepEqual(brain.project, { slug: "x", exists: undefined });
  assert.deepEqual(spending.budgets.map(b => [b.own, b.used, b.limit]), [[true, undefined, 100]]);
  const state = healthy("omp"); state.overview.spending = spending;
  assert.equal(describe(state).items[0].spending.budgets[0].text.at(-2), "use not known of $100.00");
});
test("changed settings say so, with the command that puts them back", () => {
  for (const harness of Object.keys(targets)) {
    const state = healthy(harness);
    gateway({ state: "unchecked" })(state); check("gateway.session", { state: "skipped", reason: "configuration_unconfirmed" })(state); check("gateway.config", bad("configuration_changed"))(state);
    const row = () => describe(state).items.find(i => i.id === "gateway");
    assert.match(row().detail, /settings changed since hep installed them/);
    assert.match(row().facts.join("\n"), new RegExp(`hep install gateway --harness ${harness} --env prod.* --force`));
    state.overview.spending = { state: "unsupported" };
    assert.match(row().detail, /--force/);
  }
});
test("a new row that does not say where it stands is named as not checked", () => {
  const row = { id: "new", label: "New row", value: "All good", tone: "ok", group: "connections", detail: "" };
  assert.equal(describe({ ...healthy("omp"), extra: row }).headline, "Not checked: New row");
  assert.equal(describe({ ...healthy("omp"), extra: { ...row, health: "splendid" } }).headline, "Not checked: New row");
});
