// The Claude Code panel (plugins/hep-qa/hooks/panel.ts, as generated) in a fake mods API. Any call the
// fake does not list throws, so a test that passes made no model request and submitted no prompt.
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as turn } from "node:timers/promises";
import { readLive } from "../src/scripts/claude-live.ts";
import { hepVersion, newerPlugin, summarize, text } from "../src/scripts/panel-state.ts";

const A = "99999999-1111-2222-3333-444444444444", B = "99999999-1111-2222-3333-555555555555";
const spaces = [{ id: A, current: true, name: "Studio" }, { id: B, current: false, name: "Studio" }];
const tools = ["mcp__plugin_hep-qa_hepm__authenticate", "mcp__plugin_hep-qa_hepm__complete_authentication"];
let loads = 0;

async function session({ hep = {}, draft = "", version = "2.1.353", interactive = true, height = 20, width = 76, workspaces = spaces, taken = false } = {}) {
  const { register } = await import(`../plugins/hep-qa/hooks/panel.ts?${++loads}`);
  const hooks = {}, commands = [], timeouts = [], logs = [], timers = [];
  let open = false, ring, box = draft, switched = false;
  const answers = {
    doctor(args) {
      const checks = [{ id: "cli.session", state: "ok", reason: "credential_present", source: "credential_store" },
        { id: "brain.access", state: "skipped", reason: "approval_required", source: "settings" }, { id: "future.check", state: "private" }];
      if (args.includes("--probe")) {
        checks.push({ id: "cli.workspace", state: "ok", reason: "authenticated", source: "accounts", workspace_id: switched ? B : A });
      }
      return JSON.stringify({ schema_version: 1, harness: "claude-code", environment: "qa", observed_at: new Date().toISOString(), checks });
    },
    list: () => JSON.stringify({ env: "qa", workspaces: workspaces.map(w => switched ? { ...w, current: w.id === B } : w) }),
    use: () => { switched = true; return ""; },
    version: () => '{"version":"v0.1.15","latest":"v0.1.16","update_available":true,"upgrade_command":"rm -rf private"}',
    ...hep,
  };
  const element = type => props => ({ type, ...props });
  const api = {
    session: { version: async () => ({ version }), model: async () => "claude-test" },
    env: { get: async name => ({ HOME: "/home/u", ANTHROPIC_BASE_URL: "https://gw.llm.qa.hep.dev/" })[name] },
    tool: { list: async () => tools.map(name => ({ name })) },
    clock: { now: async () => Date.now(), after(_, fn) { const timer = { fn, cancel() { timer.fn = undefined; } }; timers.push(timer); return timer; } },
    process: {
      async run([file, ...args], { timeoutMs }) {
        commands.push([file, ...args].join(" "));
        timeouts.push(timeoutMs);
        const name = args[0] === "workspaces" ? args[1] : args[0];
        const stdout = await answers[name](args, file);
        return { exitCode: 0, stdout, stderr: "private" };
      },
    },
    command: { async register(spec) { if (taken) throw new Error("taken"); assert.equal(spec.name, "hep-qa"); assert.equal(spec.immediate, interactive || undefined); } },
    prompt: { read: async () => ({ text: box, cursor: box.length }), async fill({ text, mode }) { assert.equal(mode, "insert"); box += text; return { isFilled: true }; } },
    ui: {
      log(line, { to } = {}) { if (to !== "debug") logs.push(line); },
      invalidate() {},
      resolve: () => Object.fromEntries(["Box", "Button", "Input", "Text"].map(type => [type, element(type)])),
      async open() { open = interactive; return { isPlaced: open }; },
      async close() { open = false; },
      async focus({ key }) { await turn(); if (find(n => n.key === key)) { ring = key; return {}; } return { deny: "not drawn" }; },
    },
  };
  const strict = (target, path) => new Proxy(target, { get(value, name) {
    if (!(name in value)) throw new Error(`unexpected call: ${path}.${String(name)}`);
    return typeof value[name] === "object" ? strict(value[name], `${path}.${String(name)}`) : value[name];
  } });
  const $ = strict(api, "$");
  register((name, ...rest) => { hooks[name] = rest.at(-1); return { catch() {} }; });
  const draw = () => hooks["ui.render"]($, { component: "Pane", surface: "terminal", requestId: "hep-qa", props: { bodyColumns: width, scroll: { offset: 0, bodyRows: height } } }, () => undefined);
  const walk = function* (node, shown = true) {
    if (!node) return;
    if (typeof node === "string") { if (shown) yield { type: "string", text: node }; return; }
    const visible = shown && node.display !== "none";
    yield { ...node, shown: visible };
    for (const child of node.children ?? []) yield* walk(child, visible);
  };
  const nodes = () => [...walk(draw())];
  const find = match => nodes().find(match);
  await hooks["session.start"]($, { isInteractive: interactive }, async e => e);
  const settle = async () => { for (let i = 0; i < 40; i++) await turn(); };
  return {
    commands, timeouts, logs, nodes, settle,
    run: async (args = "") => { const result = await hooks["command.run"]($, { args }); await settle(); return result; },
    async press(key) { const node = find(n => n.key === key && n.shown); assert.ok(node, `${key} is not drawn`); node.onPress(); await settle(); },
    async type(value) { find(n => n.key === "pick-filter").onInput(value); await settle(); },
    async escape() { const result = await hooks["ui.close"]($, { id: "hep-qa", origin: { kind: "person" } }, async () => { open = false; return "closed"; }); await settle(); return result; },
    async expire() { for (const timer of timers) timer.fn?.(); await settle(); },
    get screen() { return nodes().filter(n => n.type === "string").map(n => n.text).join("\n"); },
    get open() { return open; }, get ring() { return ring; }, get draft() { return box; },
  };
}
const switches = s => s.commands.filter(c => c.includes("workspaces use"));

test("/hep-qa opens on the one repair without a model request, a prompt or text for the model", async () => {
  const s = await session();
  assert.deepEqual(await s.run(), {});
  assert.equal(s.ring, "row-3");
  assert.match(s.screen, /Needs sign-in/);
  assert.match(s.screen, /Authenticate plugin:hep-qa:hepm in \/mcp/);
  assert.match(s.screen, /claude-test/);
  assert.match(s.screen, /Asks before reads/);
  assert.match(s.screen, /hep v0\.1\.16 available/);
  assert.deepEqual(s.commands.toSorted(), ["hep doctor --harness claude-code --env qa --json", "hep version --json --check"]);
  assert.deepEqual(s.logs, []);
  await s.press("row-6");
  assert.doesNotMatch(s.screen, /private/);
});

test("a workspace switch names its effect, starts on Cancel and runs only on its own button", async () => {
  for (const leave of ["button", "escape", "accept"]) {
    const s = await session({ draft: "unsent" });
    await s.run("workspace");
    await s.press("verify");
    assert.match(s.screen, /No model request or sign-in/);
    assert.equal(s.commands.some(c => c.includes("list")), false, "asked before contacting Accounts");
    await s.press("verify-act");
    await s.press("row-0");
    await s.press("review-act");
    await s.type("5555");
    await s.press(B);
    assert.equal(s.ring, "confirm-back");
    for (const id of [A, B]) assert.ok(s.screen.includes(id), "equal names show their full IDs");
    assert.match(s.screen, /Changes every QA CLI terminal\. Gateway and hepm keep their grants/);
    if (leave === "button") await s.press("confirm-back");
    else if (leave === "escape") assert.notEqual(await s.escape(), "closed", "Esc goes back one level");
    else await s.press("confirm-act");
    assert.deepEqual(switches(s), leave === "accept" ? [`hep workspaces use ${B} --env qa`] : []);
    assert.match(s.screen, leave === "accept" ? /CLI workspace changed · Recheck other grants/ : /Canceled · CLI workspace unchanged/);
    assert.equal(s.draft, "unsent");
    assert.equal(await s.escape(), "closed");
  }
});

test("a selection that moved after the question is not switched", async () => {
  let lists = 0;
  const s = await session({ hep: { list: () => JSON.stringify({ env: "qa", workspaces: ++lists > 1 ? spaces.map(w => ({ ...w, current: !w.current })) : spaces }) } });
  await s.run("workspace");
  for (const key of ["verify", "verify-act", "row-0", "review-act", B, "confirm-act"]) await s.press(key);
  assert.deepEqual(switches(s), []);
  assert.match(s.screen, /Selection changed · Verify again/);
});

test("canceling a check drops its late answer; a slow hep is left to finish, never killed", async () => {
  const slow = Promise.withResolvers();
  const s = await session({ hep: { list: () => slow.promise } });
  await s.run();
  await s.press("verify");
  await s.press("verify-act");
  assert.match(s.screen, /Verifying workspace access/);
  await s.escape();
  assert.match(s.screen, /Canceled · Nothing changed/);
  slow.resolve(JSON.stringify({ env: "qa", workspaces: spaces }));
  await s.settle();
  assert.doesNotMatch(s.screen, /44444444/);
  assert.equal(s.commands.some(c => c.includes("--probe")), false);

  const stuck = await session({ hep: { doctor: () => new Promise(() => {}) } });
  await stuck.run();
  await stuck.expire();
  assert.match(stuck.screen, /Check failed/);
  assert.ok([...s.timeouts, ...stuck.timeouts].every(ms => ms === 600_000), "Claude Code's own deadline would end in SIGKILL");
});

test("a switch whose answer is late says so instead of claiming nothing changed", async () => {
  const s = await session({ hep: { use: () => new Promise(() => {}) } });
  await s.run("workspace");
  for (const key of ["verify", "verify-act", "row-0", "review-act", B, "confirm-act"]) await s.press(key);
  await s.escape();
  assert.match(s.screen, /Switch unconfirmed · Check before retrying/);
});

test("a repair is prepared in an empty prompt and never replaces a draft", async () => {
  for (const [draft, after] of [["", "/mcp"], ["unsent", "unsent"]]) {
    const s = await session({ draft });
    await s.run();
    await s.press("row-3");
    await s.press("review-act");
    assert.equal(s.draft, after);
    assert.equal(s.open, Boolean(draft));
    if (draft) assert.match(s.screen, /Draft kept · Run \/mcp separately/);
  }
});

test("hep in ~/.local/bin is found, and only a missing file is tried twice", async () => {
  const missing = file => { if (file === "hep") throw new Error("failed to start: ENOENT"); return '{"schema_version":2}'; };
  const s = await session({ hep: { doctor: (_, file) => missing(file) } });
  await s.run();
  assert.equal(s.commands.filter(c => c.includes("doctor")).at(-1), "/home/u/.local/bin/hep doctor --harness claude-code --env qa --json");
  assert.match(s.screen, /Incompatible report/);
  const failing = await session({ hep: { doctor: () => { throw new Error("aborted"); } } });
  await failing.run();
  assert.equal(failing.commands.filter(c => c.includes("doctor")).length, 1);
});

test("headless, older and refused sessions get text or silence, never a model turn", async () => {
  const headless = await session({ interactive: false });
  const { text: lines, isTextDisplayOnly } = await headless.run();
  assert.equal(isTextDisplayOnly, true);
  assert.match(lines, /^Claude Code · QA\nWorkspace: Not verified\nCLI: Credential stored/);
  assert.match((await headless.run("bogus")).text, /^\/hep-qa \[doctor \| setup/);
  const older = await session({ version: "2.1.309" });
  assert.deepEqual(await older.run(), {});
  assert.equal(older.open, false);
  assert.match(older.logs.join("\n"), /hepm: Needs sign-in[\s\S]*needs Claude Code 2\.1\.337/);
  await session({ taken: true });
});

test("short panes keep the neighbours of the active row, within their height", async () => {
  for (const [width, height] of [[44, 3], [44, 4], [76, 6], [76, 9]]) {
    const s = await session({ width, height });
    await s.run();
    const rows = s.nodes().filter(n => n.key?.startsWith("row-"));
    assert.equal(rows.length, 7, "hidden rows stay in the keyboard's order");
    const shown = rows.filter(n => n.shown).map(n => n.key);
    assert.ok(["row-2", "row-3", "row-4"].every(key => shown.includes(key)), `${width}x${height}: ${shown}`);
    const controls = s.nodes().some(n => n.key === "verify") ? 1 : 0;
    const detail = /Authenticate plugin/.test(s.screen) ? 1 : 0;
    assert.ok(shown.length + controls + detail <= height, `${width}x${height}: ${shown}`);
  }
});

test("a long workspace list is searched, and the confirmation keeps the full name", async () => {
  const name = `${"界e\u0301".repeat(40)} end`;
  const many = [spaces[0], ...Array.from({ length: 30 }, (_, i) => ({ id: `${String(i).padStart(8, "0")}-1111-2222-3333-555555555555`, name: `Team ${i}`, current: false })), { ...spaces[1], name }];
  const s = await session({ workspaces: many, width: 44, height: 5 });
  await s.run("workspace");
  assert.equal(s.nodes().some(n => n.key === "verify"), true);
  for (const key of ["verify", "verify-act", "row-0", "review-act"]) await s.press(key);
  assert.ok(s.nodes().filter(n => n.shown && /^\d{8}-/.test(n.key)).length <= 3);
  await s.type("end");
  await s.press(B);
  assert.ok(s.screen.includes(`To ${name} (${B})`));
});

test("the Gateway row tells this session's base URL from what hep configured", () => {
  const target = { harness: "claude-code", environment: "prod", provider: "hep", server: "plugin:hep:hepm", plugin: "hep" };
  const gateways = { prod: "https://gw.llm.hep.dev", qa: "https://gw.llm.qa.hep.dev" };
  const row = (baseUrl, config) => {
    const report = { status: "ok", checks: new Map([["gateway.config", config]]) };
    return summarize(target, report, readLive({ baseUrl, model: "opus\x1b[31m\u202e", tools: [] }, target, gateways, report)).rows[2];
  };
  const configured = { state: "ok", reason: "configured", source: "settings" };
  const absent = { state: "failed", reason: "not_installed", source: "manifest" };
  assert.deepEqual([row("https://gw.llm.hep.dev", configured).value, row("https://gw.llm.hep.dev", configured).command], ["opus", "/model"]);
  assert.equal(row("https://gw.llm.hep.dev.evil.example", configured).value, "Not in this session");
  assert.match(row("https://api.anthropic.com", configured).detail, /hep claude --direct/);
  assert.equal(row("https://gw.llm.qa.hep.dev", configured).value, "Uses QA");
  assert.equal(row(undefined, absent).value, "Not set up");
  assert.match(row("not a url", absent).evidence.join("\n"), /applies changed settings by itself[\s\S]*Restart Claude Code only if/);
});

test("updates keep only version numbers and tell a plugin reload from a settings change", () => {
  const target = { harness: "claude-code", environment: "prod", provider: "hep", server: "plugin:hep:hepm", plugin: "hep" };
  const report = { status: "ok", checks: new Map([["brain.access", { state: "ok", reason: "preapproved", source: "settings" }]]) };
  const live = readLive({ model: "m", tools: ["mcp__plugin_hep_hepm__brain_recall"] }, target, { prod: "https://a.example", qa: "https://b.example" }, report);
  assert.deepEqual(hepVersion({ code: 0, stdout: '{"version":"v0.1.2; private","latest":"$(private)","update_available":true}' }), { hep: undefined, checked: false, newHep: undefined });
  assert.equal(newerPlugin("0.5.9", "1766000000 0.5.10 -\n"), "0.5.10");
  for (const cached of ["1766000000 0.5.9 -", "1766000000 - v0.2.0", "1766000000 9;private -", ""]) assert.equal(newerPlugin("0.5.9", cached), undefined);
  const { rows } = summarize(target, report, live, undefined, { hep: "v0.1.15", checked: true, plugin: "0.5.0", newPlugin: "0.6.0" });
  assert.equal(rows[3].value, "1 tool listed");
  assert.equal(rows[5].value, "Reads allowed");
  assert.equal(rows[6].command, "/plugin update hep@hepos");
  assert.match(rows[6].detail, /plugin update needs \/reload-plugins\. Settings that hep changes do not/);
});

test("text from outside keeps no control sequence", () => {
  assert.equal(text("\x1b[31mred\x1b]8;;https://x\x07link\x1b\\ \u202eend\n\x9b1m"), "redlink  end");
});
