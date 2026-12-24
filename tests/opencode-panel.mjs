// OpenCode's panel (opencode/*/tui.ts, as generated) in a terminal app that behaves as OpenCode 2.6.7 does, with a fake
// hep, a fake browser and a fake clipboard in a throwaway directory. A call the app does not list, such as a model
// request or a prompt, fails the test even where the panel catches it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import test, { afterEach } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

// The two modules OpenCode hands to its plugins. An effect runs again whenever the app changes something.
const effects = new Set();
globalThis.opencode = {
  core: {
    TextAttributes: { BOLD: 1, DIM: 2 }, RGBA: { fromHex: hex => hex },
    StyledText: class { constructor(chunks) { this.chunks = chunks; } },
    TextRenderable: class { y = 3; }, BoxRenderable: class { constructor(_, options) { Object.assign(this, options); } add(child) { this.child = child; } focus() { this.focused = true; } },
  },
  solid: { createEffect(run) { effects.add(run); run(); } },
};
globalThis.Bun ??= { stringWidth: s => [...s].reduce((n, c) => n + (/\p{Emoji_Presentation}/u.test(c) ? 2 : 1), 0) };
const modules = { "@opentui/core": "export const { TextAttributes, RGBA, StyledText, TextRenderable, BoxRenderable } = opencode.core;", "solid-js": "export const { createEffect } = opencode.solid;" };
registerHooks({
  resolve: (name, context, next) => modules[name] ? { url: `opencode:${name}`, shortCircuit: true } : next(name, context),
  load: (url, context, next) => url.startsWith("opencode:") ? { format: "module", source: modules[url.slice(9)], shortCircuit: true } : next(url, context),
});

const acme = "99999999-1111-2222-3333-aaaaaaaaaaaa", provider = "hep-qa-infra", hepm = "hepm-qa";
const queue = "https://approvals.qa.hep.dev/proposals?queue=mine", signIn = "https://hepm.example/authorize?state=private", gatewaySignIn = "https://id.example/authorize?state=private";
const problems = [], names = ["PATH", "HOME", "TMPDIR", "DISPLAY", "WAYLAND_DISPLAY", "WSL_DISTRO_NAME", "SSH_CONNECTION", "SSH_CLIENT", "SSH_TTY", "TMUX", "STY", "ZELLIJ", "NO_COLOR", "TERM", "LC_ALL", "XDG_CONFIG_HOME"];
const before = names.map(name => [name, process.env[name]]), temporary = tmpdir();
let loads = 0;
afterEach(() => { effects.clear(); assert.deepEqual(problems.splice(0), []); });
const strict = (target, path) => new Proxy(target, { get(value, name) {
  if (typeof name === "string" && !(name in value)) { problems.push(`unexpected call: ${path}.${name}`); throw new Error("unexpected call"); }
  return value[name] && Object.getPrototypeOf(value[name]) === Object.prototype ? strict(value[name], `${path}.${String(name)}`) : value[name];
} });
const list = ({ reason, age = 5 }) => `,{"id":"gateway.catalog","state":"${age < 3600 ? "unknown" : "stale"}","reason":"${reason}","source":"extension_report","age_seconds":${age}}`;

async function fixture(t, { plugin = "hep-qa", env = {}, server = { status: "needs_auth", error: "" }, config = [], connections = [], listed = "", installed = true, registry = "empty", far } = {}) {
  const dir = realpathSync(mkdtempSync(join(temporary, "opencode-panel-"))), bin = join(dir, "bin"), file = name => join(dir, name);
  for (const name of ["bin", "tmp", "repo", "second"]) mkdirSync(file(name));
  for (const name of names) delete process.env[name];
  Object.assign(process.env, { PATH: `${bin}:/usr/bin:/bin`, HOME: dir, TMPDIR: file("tmp"), DISPLAY: ":77", TERM: "xterm-256color", LC_ALL: "C.UTF-8", ...env });
  for (const name of ["repo", "second"]) execFileSync("git", ["init", "-q", file(name)]);
  writeFileSync(join(file("repo"), ".brain.yaml"), "version: 1\nproject: launch\n");
  const put = (name, text = "") => writeFileSync(file(name), text), read = name => existsSync(file(name)) ? readFileSync(file(name), "utf8") : "";
  const program = (name, script) => writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`, { mode: 0o700 });
  for (const name of ["xdg-open", "open"]) program(name, `echo "$1" >> ${dir}/opened`);
  for (const name of ["xclip", "pbcopy"]) program(name, `cat > ${dir}/copy`);
  put("listed", listed);
  const overview = { schema: "hep.overview/v1", env: "qa", workspace: { id: acme, name: "Acme" }, brain: { state: "ok", entries: 128 }, todo: { state: "unsupported" }, approvals: { state: "ok", waiting: 2, items: [{ id: "a", title: "First" }, { id: "b", title: "Second" }], url: "https://approvals.qa.hep.dev/proposals?queue=mine" },
    spending: { state: "ok", today_usd: "1.23", month_usd: "45.6", usage: { today: { own_connection_estimate: { micros: 4750000, unknown: 0 } }, month: { own_connection_estimate: { micros: 98800000, unknown: 0 } }, models: [] } } };
  program("hep", `here=$(basename "$PWD"); echo "$here: $*" >> ${dir}/log
case "$1 $2" in
"overview "*) [ -f ${dir}/slow-$here ] && { trap 'echo TERM >> ${dir}/signals; exit 1' TERM; sleep 1 & wait; }; [ $here = second ] && { echo '${JSON.stringify(overview).replace("Acme", "Second")}'; exit; }; echo '${JSON.stringify(overview)}';;
"doctor "*) echo '{"schema_version":1,"observed_at":"'$(date -u +%FT%TZ)'","harness":"opencode","environment":"qa","checks":[{"id":"cli.session","state":"ok","reason":"credential_present","source":"credential_store"},{"id":"brain.config","state":"ok","reason":"configured","source":"checkout"},{"id":"brain.render","state":"ok","reason":"managed_block_present","source":"checkout"},{"id":"registry.installs","state":"ok","reason":"${registry}","source":"manifest"}'"$(case " $* " in *" --probe "*) cat ${dir}/probe;; *) cat ${dir}/listed;; esac)"']}';;
"install gateway") case "$*" in *--dry-run*) echo '{"files":["~/.config/opencode/plugins/x/index.ts"]}';; *) touch ${dir}/installed; echo '{}';; esac;;
esac`);

  // The app: its state, its server, its dialog and its keys.
  const app = {
    folder: file("repo"), session: undefined, server: { name: hepm, integrationID: "mcp-hepm", status: server }, config, installed, connections, chosen: { providerID: "other", modelID: "pickle" }, sessions: [], messages: {}, lists: [], attempts: {}, calls: [], toasts: [], dispatched: [], mode: "dark",
    models: [{ id: "pickle", name: "Big Pickle", providerID: "other", status: "active" }], width: 80, height: 50, busy: undefined,
  };
  let layers = [], dialog, resize = [];
  const streams = new Set(), listeners = {}, changed = () => { for (const run of [...effects]) run(); }, emit = event => { for (const run of [...listeners[event] ?? []]) run(); changed(); };
  // A plain list for one folder, as the server gives it.
  const lists = values => async ({ location, ...more }) => { assert.deepEqual([Object.keys(location), more], [["directory"], {}]); const data = values(); await app.busy; if (app.starting) throw new Error("service unavailable"); return { data }; };
  const color = name => name, state = name => ({ base: name });
  const api = {
    // Not every field is there, so this one is not strict.
    get location() { return Object.assign(Object.create(null), { directory: app.folder }); },
    theme: { surface: () => ({ text: { base: "base", muted: "muted", faint: "faint", feedback: { success: state("success"), warning: state("warning"), error: state("error"), info: state("info") } }, hue: { accent: { 200: color("accent") } }, background: { raised: { high: "raised" } } }) },
    get themeMode() { return app.mode; },
    renderer: { get width() { return app.width; }, get height() { return app.height; }, on: (_, run) => resize.push(run), off: (_, run) => { resize = resize.filter(r => r !== run); }, getSelection: () => null, copyToClipboardOSC52(text) { app.calls.push(["osc52", text]); return true; } },
    client: {
      server: { info: async () => { if (far === "gone" || app.gone) throw new Error("no answer"); return { hostname: far === "renamed" ? "elsewhere" : hostname() }; } },
      file: { list: async ({ path }) => { if (far === "other files") throw new Error("Directory not found"); return { data: readdirSync(path).map(name => ({ path: `../tmp/${name}` })) }; } },
      config: { get: async () => { if (!app.config) throw new Error("no settings"); return app.config; } },
      // hep's Gateway plugin in the server. An older one has no such method, and one that is not there none at all.
      get rpc() { return app.unknown === "no rpc" ? undefined : ({ id, methods, events }) => {
        assert.deepEqual([id, Object.keys(methods), events], [`hepos.gateway.${provider}`, ["list"], {}]);
        return { async list(input, { location, signal }) { assert.deepEqual(input, {}); app.lists.push(location.directory); if (app.gone) throw new Error("fetch failed"); if (!app.relist) throw { type: app.unknown ?? "rpc.unavailable", message: "RPC is unavailable" }; await app.relist(signal); return {}; } };
      }; },
      session: { list: async () => { if (app.silent === "sessions") throw new Error("no answer"); return { data: app.sessions }; } },
      message: { list: async ({ sessionID }) => { if (app.silent === "messages") throw new Error("no answer"); return { data: app.messages[sessionID] ?? [] }; } },
      // Ends when the server goes, as the app's own stream of events does.
      event: { async *subscribe({ signal, types }) { assert.deepEqual(types, ["server.connected"]); if (!app.gone) await new Promise(end => { streams.add(end); signal.addEventListener("abort", end, { once: true }); }); } },
      mcp: { list: lists(() => app.server ? [{ ...app.server }] : []) }, model: { list: lists(() => app.models) },
      integration: { list: lists(() => [{ id: "mcp-hepm", methods: [{ type: "oauth", id: "oauth" }], connections: [] }, ...(app.installed || existsSync(file("installed")) ? [{ id: provider, methods: [{ type: "oauth", id: "device" }], connections: app.connections }] : [])]), oauth: {
        async connect({ integrationID, methodID, location }) { app.calls.push(["connect", integrationID, methodID, location.directory]); await app.busy; app.attempts.a1 = { integrationID, status: "pending" }; return { data: { attemptID: "a1", url: integrationID === provider ? gatewaySignIn : signIn, instructions: integrationID === provider ? "Enter code ABCD-EFGH at https://id.example" : "", mode: "auto" } }; },
        async status({ attemptID }) { return { data: { status: app.attempts[attemptID].status } }; },
        async cancel({ attemptID }) { app.calls.push(["cancel", attemptID]); app.attempts[attemptID].status = "canceled"; },
      } },
      experimental: { mcp: { async connect({ server }) { app.calls.push(["reconnect", server]); app.server.status = app.next ?? { status: "connected" }; } } },
    },
    data: {
      on(event, run) { (listeners[event] ??= new Set()).add(run); return () => listeners[event].delete(run); },
      session: { get: id => id === app.session?.id ? app.session : undefined, cost: () => 4.58 },
      location: { default: () => ({ directory: file("repo") }) },
    },
    keymap: {
      layer(factory) { const layer = factory(); layers.push(layer); if (layer.mode === "modal") dialog.layer = layer; },
      dispatch(id) { assert.equal(dialog, undefined, "the panel makes room first"); app.dispatched.push(id); },
    },
    ui: {
      dialog: {
        // OpenCode ends the one before it, and owns Esc on the first screen.
        show(render, onClose) { api.ui.dialog.clear(); dialog = { onClose }; dialog.box = render(); }, set(options) { assert.equal(options.size, "large"); app.centered = options.centered; },
        clear() { const last = dialog; dialog = undefined; effects.clear(); last?.onClose(); },
      },
      toast: { show(options) { app.toasts.push(options.message); } }, router: { current: () => app.session ? { type: "session", sessionID: app.session.id } : { type: "home" } }, model: { current: () => app.chosen },
    },
  };
  const { default: part } = await import(`../opencode/${plugin}/tui.ts?${++loads}`);
  let unload;
  const chunks = () => dialog?.box.child.content.chunks ?? [], shown = () => chunks().map(c => c.text).join("");
  const f = {
    app, dir, put, read, emit, chunks, shown, isOpen: () => dialog !== undefined, box: () => dialog.box, changed,
    lose() { app.gone = true; for (const end of streams) end(); streams.clear(); }, back() { app.gone = false; emit("server.connected"); },
    load() { layers = []; unload = part.setup(strict(api, "context")); }, unload() { layers = []; unload(); api.ui.dialog.clear(); },
    command: () => layers.find(layer => layer.mode === "global").commands[0],
    async run() { void f.command().run(); await f.until(/hepos · QA/); },
    log: () => read("log").trim().split("\n").filter(Boolean),
    async key(...names) {
      for (const name of names) {
        // OpenCode's keymap comes before the focused box. A command that returns false leaves Esc to the dialog.
        if (name === "escape") { if (dialog.layer.commands[0].run() === false) api.ui.dialog.clear(); }
        else dialog.box.onKeyDown({ name, sequence: name.length === 1 ? name : "\x1b", ctrl: false, meta: false, shift: false });
        await sleep(5);
      }
    },
    async until(pattern) { for (let i = 0; i < 400; i++) { if (pattern.test(shown())) return shown(); await sleep(10); } assert.match(shown(), pattern); },
    async to(label) { const at = new RegExp(`› . (?:\\S+ | {3})?${label}`, "u"); for (let i = 0; i < 14 && !at.test(shown()); i++) await f.key("down"); assert.match(shown(), at); },
    async ready() { await f.run(); await f.until(/Brain +128 entries/); await f.until(/Workspace +\w/); },
    // hep has begun, and answers late.
    async reading() { await f.until(/Reading your spending/); for (let i = 0; i < 100 && !f.log().some(line => line.includes("overview")); i++) await sleep(10); await sleep(100); },
    resize(width, height) { Object.assign(app, { width, height }); for (const run of resize) run(); }, resizes: () => resize.length,
  };
  f.load();
  t.after(() => {
    unload();
    for (const [name, value] of before) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return f;
}

test("/hep-qa and the palette open it with spending first, and nothing goes to a model", async t => {
  assert.deepEqual((await fixture(t, { plugin: "hep" })).command().slash, { name: "hep" });
  const f = await fixture(t);
  const { slash, palette, title } = f.command();
  assert.deepEqual([slash, palette, title], [{ name: "hep-qa" }, true, "Your hepos at a glance · QA"]);
  await f.ready();
  const shown = f.shown();
  assert.match(shown, /^hepos · QA · OpenCode\n/);
  assert.match(shown, /Today +hepos +\$1\.23 +🔑 BYOK +~\$4\.75/u);
  assert.ok(shown.indexOf("Spend") < shown.indexOf("need you") && shown.indexOf("need you") < shown.indexOf("At a glance"));
  assert.match(shown, /› ▲ +hepm-?q?a? +Signed out +⏎ Sign in/);
  assert.match(shown, /Gateway +Big Pickle · other, not hepos/);
  assert.deepEqual(f.log().sort(), ["repo: doctor --harness opencode --env qa --json", "repo: overview --env qa --project launch --json"]);
  assert.deepEqual([f.app.toasts, f.app.calls, f.box().focused], [[], [], true]);
  assert.deepEqual(readdirSync(join(f.dir, "tmp")), [], "the file that finds the computer is gone");
  await f.key("escape");
  assert.deepEqual([f.isOpen(), f.resizes()], [false, 0]);
});

test("only the os of hepos and what it charged are green, in each mode, and NO_COLOR draws words alone", async t => {
  for (const [mode, green] of [["dark", "#86d489"], ["light", "#008e32"]]) {
    const f = await fixture(t);
    f.app.mode = mode;
    await f.ready();
    const brand = f.chunks().filter(c => c.fg === green).map(c => c.text);
    assert.ok(brand.includes("os") && brand.every(s => s === "os" || /^ *\$/.test(s)), `${brand}`);
    assert.ok(f.chunks().some(c => c.fg === "info" && /4\.75/.test(c.text)));
    await f.key("escape");
  }
  const f = await fixture(t, { env: { NO_COLOR: "1" } });
  await f.ready();
  assert.deepEqual([...new Set(f.chunks().filter(c => c.text !== "\n").map(c => [c.fg, c.bg, c.attributes].join()))], ["base,,0"]);
  assert.doesNotMatch(f.shown(), /\p{Emoji_Presentation}/u);
});

test("hepm signs in through OpenCode: Cancel first, the address in the clipboard, and Esc ends the attempt", async t => {
  const f = await fixture(t);
  await f.ready();
  await f.key("return");
  await f.until(/Sign in to hepm\?/);
  assert.match(f.shown(), /› +Cancel/);
  await f.key("return");
  await f.until(/At a glance/);
  assert.deepEqual(f.app.calls, []);
  const start = async () => { await f.key("return"); await f.until(/Sign in to hepm\?/); await f.key("up", "return"); await f.until(/The address is in your clipboard/); };
  await start();
  assert.equal(f.read("copy"), signIn);
  assert.doesNotMatch(f.shown(), /https:|private/);
  await f.key("escape");
  await f.until(/Sign-in canceled/);
  for (let i = 0; i < 100 && f.app.calls.length < 2; i++) await sleep(10);
  assert.deepEqual(f.app.calls, [["connect", "mcp-hepm", "oauth", join(f.dir, "repo")], ["cancel", "a1"]]);
  await start();
  f.app.attempts.a1.status = "complete";
  await sleep(550);
  // OpenCode stores the sign-in first and connects after that.
  f.app.server.status = { status: "connected" };
  await f.until(/hepm is connected/);
  assert.match(f.shown(), /› ● +hepm +Connected +⏎ Manage/);
  assert.equal(f.read("opened"), `${signIn}\n${signIn}\n`);
  await f.key("return");
  await sleep(20);
  assert.deepEqual([f.app.dispatched, f.isOpen()], [["mcp.list"], false], "OpenCode's own dialog does the rest");
});

test("the Gateway is set up and signed in to, and its row says what hepos answered", async t => {
  const f = await fixture(t, { installed: false });
  f.app.chosen = undefined; f.app.models = [];
  await f.ready();
  assert.match(f.shown(), /› ▲ +Gateway +No model chosen +⏎ Set up/);
  await f.key("return");
  await f.until(/Set up hepos models\?/);
  await f.key("up", "return");
  await f.until(/OpenCode loads the models by itself/);
  await f.key("escape");
  // Nobody presses a key: OpenCode says that something changed.
  f.emit("integration.updated");
  await f.until(/No model chosen +⏎ Sign in/);
  const start = async () => { await f.key("return"); await f.until(/Sign in to the Gateway\?/); await f.key("up", "return"); await f.until(/Confirm the code ABCD-EFGH in your browser/); };
  await start();
  f.app.attempts.a1.status = "failed";
  await f.until(/The sign-in did not finish/);
  await start();
  f.app.models = [{ id: "gpt-5.6", name: "gpt-5.6", providerID: provider, status: "active" }];
  f.app.connections = [{}];
  f.app.chosen = { providerID: provider, modelID: "gpt-5.6" };
  f.put("listed", list({ reason: "reported_models_listed" }));
  f.app.attempts.a1.status = "complete";
  await f.until(/● +Gateway +gpt-5\.6 · hepos/);
  assert.match(f.shown(), /The Gateway is signed in/);
  await f.to("Gateway");
  await f.key("return");
  await sleep(20);
  assert.deepEqual([f.app.dispatched, f.isOpen()], [["model.list"], false]);
});

test("the Gateway's row follows the newest hepos answer of any session, and never one that the person stopped", async t => {
  const own = [{ id: "gpt-5.6", name: "gpt-5.6", providerID: provider, status: "active" }], ago = ms => Date.now() - ms;
  const answer = (age, error, more) => ({ model: { providerID: provider, id: "gpt-5.6" }, error: error && { type: "unknown", message: "private", ...error }, time: { created: ago(age + 1000), completed: ago(age) }, ...more });
  const quota = { type: "provider.quota", status: 429 }, good = /[●○] +Gateway +gpt-5\.6 · hepos/u, mine = messages => app => { app.messages.s = messages; };
  for (const [told, row, change, listed = { reason: "reported_models_listed", age: 1800 }] of [
    ["a list", good, () => {}], ["an old list", good, () => {}, { reason: "reported_models_listed", age: 5 * 3600 }],
    ["a good answer, then a budget", /✕ +Gateway +gpt-5\.6 · hepos +(?:⏎ )?See spending/, mine([answer(60_000, quota), answer(120_000)])],
    ["a budget, then a good answer", good, mine([answer(60_000), answer(120_000, quota)])],
    ["a budget, then one that was stopped", /See spending/, mine([answer(1000, { type: "aborted" }), answer(120_000, quota)])],
    ["a good answer, then one that was stopped", good, mine([answer(1000, { type: "aborted" }), answer(120_000)])],
    ["credit", /See spending/, mine([answer(1000, { status: 402 })])], ["a quota by its words", /See spending/, mine([answer(1000, { status: 429, message: "quota 01a: hard limit" })])],
    ["a rate limit is no budget", /· +Gateway +gpt-5\.6 · hepos/, mine([answer(1000, { status: 429, type: "provider.rate-limit", message: "slow down" })])],
    ["a refused sign-in", /✕ +Gateway +gpt-5\.6 · hepos +(?:⏎ )?Sign in/, mine([answer(1000, { status: 401, type: "provider.auth" })])],
    ["a refused model", /▲ +Gateway +gpt-5\.6 · hepos +(?:⏎ )?Choose a model/, mine([answer(1000, { status: 404, message: "hepos Gateway: model is not available for this workspace and protocol" })])],
    ["a refused model that is not the one in use", /· +Gateway +gpt-5\.6 · hepos/, mine([answer(1000, { status: 403, message: "model denied by workspace policy" }, { model: { providerID: provider, id: "old" } })])],
    ["one that OpenCode still tries again", /· +Gateway +gpt-5\.6 · hepos/, mine([answer(1000, undefined, { time: { created: ago(1000) }, retry: { at: ago(0), error: { type: "provider.internal", status: 503, message: "x" } } }), answer(60_000)])],
    ["one still under way", good, mine([answer(1000, undefined, { time: { created: ago(1000) } }), answer(60_000)])],
    ["another provider's failure", good, mine([answer(1000, quota, { model: { providerID: "other", id: "pickle" } })])],
    ["a budget in the session before this one", /See spending/, app => { app.sessions = [{ id: "x", model: { providerID: provider }, outcome: "interrupted", time: { idle: ago(0) } }, { id: "old", model: { providerID: provider }, outcome: "succeeded", time: { idle: ago(9e5) } }, { id: "b", model: { providerID: provider }, outcome: "failed", time: { idle: ago(1000) } }]; app.messages = { b: [answer(1000, quota)], old: [answer(9e5)], s: [] }; }],
    ["sessions that OpenCode does not give", /· +Gateway +gpt-5\.6 · hepos/, app => { app.silent = "sessions"; }], ["messages that it does not give", /· +Gateway +gpt-5\.6 · hepos/, app => { app.silent = "messages"; }],
    ["a sign-in that OpenCode marked", /✕ +Gateway +gpt-5\.6 · hepos +(?:⏎ )?Sign in/, app => { app.connections = [{ status: { status: "needs_auth" } }]; }],
    ["a model that left the list", /▲ +Gateway +gpt-5\.6/, app => { app.models = [{ ...own[0], status: "deprecated" }, { ...own[0], id: "other" }]; }],
  ]) {
    const f = await fixture(t, { server: { status: "connected" }, connections: [{}], listed: list(listed) });
    Object.assign(f.app, { models: own, chosen: { providerID: provider, modelID: "gpt-5.6" }, session: { id: "s", location: { directory: join(f.dir, "repo") } } });
    change(f.app);
    await f.ready();
    try { await f.until(row); } catch (error) { error.message = `${told}: ${error.message}`; throw error; }
    assert.doesNotMatch(f.shown(), /private/, told);
    await f.key("escape");
  }
});

test("opening the panel and r get a new list of models from the running server, here and on another computer", async t => {
  for (const far of [undefined, "other files"]) {
    const f = await fixture(t, { far, server: { status: "connected" }, connections: [{}], listed: far ? "" : list({ reason: "reported_models_listed", age: 5 * 3600 }) });
    const own = id => ({ id, name: id, providerID: provider, status: "active" });
    Object.assign(f.app, { models: [own("gpt-5.6")], chosen: { providerID: provider, modelID: "gpt-5.6" }, relist: async () => { f.app.models.push(own(`new-${f.app.models.length}`)); f.put("listed", list({ reason: "reported_models_listed" })); } });
    await f.run();
    await f.to("Gateway");
    await f.key("right");
    await f.until(/Refresh the model list/);
    await f.key("escape");
    const count = () => f.app.lists.length;
    assert.equal(count(), 1);
    if (!far) await f.until(/● +Gateway +gpt-5\.6 · hepos[^]*2 hepos models\s+available/u);
    await f.key("r");
    for (let i = 0; i < 200 && /Refreshing/.test(f.shown()); i++) await sleep(10);
    assert.deepEqual(f.app.lists, [join(f.dir, "repo"), join(f.dir, "repo")]);
    if (!far) await f.until(/3 hepos models\s+available/);
    else assert.equal(f.app.models.length, 3);
    // The same by hand, from the details.
    await f.key("right");
    await f.until(/Refresh the model list/);
    for (let i = 0; i < 5 && !/› +Refresh the model list/.test(f.shown()); i++) await f.key("down");
    await f.key("return");
    for (let i = 0; i < 200 && count() < 3; i++) await sleep(10);
    await f.until(/Esc Close/);
    assert.equal(count(), 3);
    if (!far) await f.until(/4 hepos models\s+available/);
    if (far) assert.deepEqual(f.log(), [], "only OpenCode was asked");
    assert.deepEqual([f.app.calls, f.app.toasts], [[], []]);
    await f.key("escape");
  }
});

test("with an older hep or OpenCode opening the panel and r work as before, and nothing offers a new list", async t => {
  for (const unknown of ["rpc.unavailable", "rpc.method_not_found", "no rpc"]) {
    const f = await fixture(t, { server: { status: "connected" }, connections: [{}], listed: list({ reason: "reported_models_listed" }) });
    Object.assign(f.app, { unknown, models: [{ id: "gpt-5.6", name: "gpt-5.6", providerID: provider, status: "active" }], chosen: { providerID: provider, modelID: "gpt-5.6" } });
    await f.ready();
    await f.until(/● +Gateway +gpt-5\.6 · hepos/);
    await sleep(100);
    assert.deepEqual([f.app.lists.length, f.log().filter(line => line.includes("doctor")).length], [unknown === "no rpc" ? 0 : 1, 1], "no second reading for nothing");
    await f.to("Gateway");
    await f.key("right");
    await f.until(/Requests to hepos models go through/);
    assert.doesNotMatch(f.shown(), /Refresh the model list/);
    await f.key("escape", "r");
    await f.until(/^(?![^]*Refreshing)/);
    assert.doesNotMatch(f.shown(), /did not work|Update/);
    await f.key("escape");
  }
});

test("a list is asked for only with a sign-in, and closing does not wait for it", async t => {
  const signedOut = await fixture(t);
  await signedOut.ready();
  await signedOut.key("r");
  await sleep(200);
  assert.deepEqual(signedOut.app.lists, []);
  await signedOut.key("escape");
  const f = await fixture(t, { server: { status: "connected" }, connections: [{}] });
  let ended;
  f.app.relist = signal => new Promise((_, reject) => signal.addEventListener("abort", () => { ended = true; reject(signal.reason); }));
  await f.ready();
  await f.until(/Workspace +Acme/);
  await f.key("escape");
  await sleep(20);
  assert.deepEqual([ended, f.isOpen(), f.app.toasts], [true, false, []]);
});

test("a refused message for a budget leads to the spending, one Enter away", async t => {
  const f = await fixture(t, { server: { status: "connected" }, connections: [{}] });
  Object.assign(f.app, { models: [{ id: "gpt-5.6", name: "gpt-5.6", providerID: provider, status: "active" }], chosen: { providerID: provider, modelID: "gpt-5.6" }, session: { id: "s", location: { directory: join(f.dir, "repo") } } });
  f.app.messages.s = [{ model: { providerID: provider, id: "gpt-5.6" }, error: { type: "provider.quota", message: "x" }, time: { created: Date.now(), completed: Date.now() } }];
  await f.ready();
  await f.until(/2 things need you/);
  await f.to("Gateway");
  assert.match(f.shown().replace(/\s+/g, " "), /hepos refused your last message, because a budget is used up/);
  await f.key("return");
  await f.until(/› .*Spend[^]*Month/u);
  await f.key("escape", "escape");
  // The same from a new session says where that was.
  f.app.sessions = [{ id: "s", model: { providerID: provider }, outcome: "failed", time: { idle: Date.now() } }];
  f.app.session = { id: "new", location: { directory: join(f.dir, "repo") } };
  await f.ready();
  await f.until(/2 things need you/);
  await f.to("Gateway");
  assert.match(f.shown().replace(/\s+/g, " "), /hepos refused your last message in another session, because a budget is used up/);
});

test("hep tries a workspace key whatever older answers say, and a refused one is said after a 401 too", async t => {
  for (const [age, error] of [[2 * 86_400_000], [1000, { type: "provider.auth", status: 401, message: "x" }]]) for (const catalog of ["", `,{"id":"gateway.catalog","state":"skipped","reason":"probe_not_requested","source":"gateway"}`]) {
    const f = await fixture(t, { installed: false, server: { status: "connected" }, listed: `,{"id":"gateway.session","state":"ok","reason":"key_present","source":"credential_store"}${catalog}` });
    Object.assign(f.app, { models: [{ id: "gpt-5.6", name: "gpt-5.6", providerID: provider, status: "active" }], chosen: { providerID: provider, modelID: "gpt-5.6" }, session: { id: "s", location: { directory: join(f.dir, "repo") } } });
    f.app.messages.s = [{ model: { providerID: provider, id: "gpt-5.6" }, error, time: { created: Date.now() - age, completed: Date.now() - age } }];
    f.put("probe", ["session", "catalog"].map(id => `,{"id":"gateway.${id}","state":"failed","reason":"credential_refused","source":"gateway"}`).join(""));
    await f.ready();
    await f.until(/✕ +Gateway +gpt-5\.6 · hepos +(?:⏎ )?Try again/);
    await f.to("Gateway");
    assert.match(f.shown().replace(/\s+/g, " "), /its workspace key does not work/);
    assert.equal(f.log().filter(line => line.includes("--probe")).length, 1);
    await f.key("escape");
  }
});

test("what hep found about a key stays until something about that key changes", async t => {
  const f = await fixture(t, { installed: false, server: { status: "connected" }, listed: `,{"id":"gateway.session","state":"ok","reason":"key_present","source":"credential_store"}` });
  Object.assign(f.app, { models: [{ id: "gpt-5.6", name: "gpt-5.6", providerID: provider, status: "active" }], chosen: { providerID: provider, modelID: "gpt-5.6" } });
  const result = reason => f.put("probe", `,{"id":"gateway.session","state":"ok","reason":"authenticated","source":"gateway"},{"id":"gateway.catalog","state":"${reason === "models_listed" ? "ok" : "failed"}","reason":"${reason}","source":"gateway"}`), tries = () => f.log().filter(line => line.includes("--probe")).length;
  for (const [reason, row] of [["models_listed", /● +Gateway +gpt-5\.6 · hepos/], ["credential_refused", /✕ +Gateway +gpt-5\.6 · hepos +(?:⏎ )?Try again/]]) {
    result(reason);
    const before = tries();
    await f.ready();
    await f.until(row);
    f.emit("mcp.status.changed"); f.emit("integration.updated");
    await sleep(700);
    assert.match(f.shown(), row);
    assert.equal(tries(), before + 1, "and nobody tries it again");
    await f.key("escape");
  }
  await f.ready();
  await f.until(/Try again/);
  result("models_listed");
  f.app.models.push({ ...f.app.models[0], id: "glm-5" });
  f.emit("model.updated");
  await f.until(/● +Gateway +gpt-5\.6 · hepos/);
});

test("without its server the rows are not known, r says why, and it begins again with the server", async t => {
  const f = await fixture(t);
  f.app.server.status = { status: "connected" };
  await f.ready();
  await f.until(/hepm +Connected/);
  // This session uses hepos, so hep's report would say more. Nothing asks for it until the server is back.
  Object.assign(f.app, { models: [{ id: "gpt-5.6", name: "gpt-5.6", providerID: provider, status: "active" }], chosen: { providerID: provider, modelID: "gpt-5.6" }, connections: [{}] });
  const doctors = () => f.log().filter(line => line.includes("doctor")).length, first = doctors();
  f.lose();
  await f.until(/hepm +Not known/);
  await sleep(2500);
  assert.equal(doctors(), first);
  assert.match(f.shown(), /Not checked: Gateway, hepm|need/);
  assert.match(f.shown(), /Spend +Today +hepos +\$1\.23/, "hep still knows its part");
  await f.key("r");
  await f.until(/OpenCode's server does not answer/);
  assert.doesNotMatch(f.shown(), /That did not work|Connected/);
  // A server that just started answers, but not yet to everything.
  f.app.starting = true;
  f.back();
  await sleep(300);
  assert.doesNotMatch(f.shown(), /Turned off|not set up/);
  assert.equal(doctors(), first + 1, "r asked for hep's part");
  f.app.starting = false;
  await f.until(/hepm +Connected/);
  await sleep(300);
  assert.equal(doctors(), first + 2, "and once more with the server");
  // Nor does it stop listening when a reading fails on the way.
  f.app.starting = true;
  f.emit("provider.updated");
  await sleep(400);
  f.app.starting = false;
  await f.until(/hepm +Connected/);
  f.app.server.status = { status: "disabled" };
  f.emit("mcp.status.changed");
  await f.until(/hepm +Turned off/);
  assert.deepEqual(f.app.toasts, []);
});

test("on another computer it runs no hep, reads no file and says what it cannot know", async t => {
  for (const far of ["other files", "renamed"]) {
    const f = await fixture(t, { far });
    await f.run();
    const shown = await f.until(/Spend +Only known there, like approvals and Brain/);
    assert.match(shown, /^hepos · QA · OpenCode on another computer\n/);
    assert.doesNotMatch(shown, /Acme|\$1\.23|🧠|📝/u);
    await f.key("r");
    await f.to("Spend");
    await f.key("return");
    await f.until(/run on that computer:\s+hep overview --env qa/);
    await f.key("escape");
    // A browser here would come back to the wrong computer, so OpenCode's own dialogs do it.
    await f.to("hepm");
    await f.key("return", "up", "return");
    await sleep(20);
    await f.run();
    await f.to("Gateway");
    assert.match(f.shown(), /⏎ Sign in/);
    await f.key("return", "up", "return");
    await sleep(20);
    assert.deepEqual([f.app.dispatched, f.app.calls, f.log()], [["mcp.list", "provider.connect"], [], []], far);
  }
  const f = await fixture(t, { far: "other files", installed: false });
  await f.run();
  await f.to("Gateway");
  assert.doesNotMatch(f.shown(), /Set up/, "hep would change this computer");
  // Not even that is known without an answer, so nothing claims it.
  const silent = await fixture(t, { far: "gone" });
  await silent.command().run();
  assert.deepEqual([silent.isOpen(), silent.app.toasts, silent.log()], [false, ["OpenCode's server does not answer. Try again in a moment."], []]);
});

test("over SSH the sign-ins are OpenCode's own dialogs too, and hep still answers", async t => {
  const f = await fixture(t, { env: { SSH_CONNECTION: "1" } });
  await f.ready();
  // Its list can be on another server or provider. A second quick Enter must not choose that.
  for (const [row, words] of [["hepm", /Choose hepm-qa\./], ["Gateway", /Type hep and choose hepos Gateway\./]]) {
    await f.to(row);
    await f.key("return");
    await f.until(words);
    assert.match(f.shown(), /› +Cancel/);
    await f.key("return");
    await f.until(/At a glance/);
  }
  assert.deepEqual([f.app.dispatched, f.app.calls], [[], []]);
  await f.key("return", "up", "return");
  await sleep(20);
  assert.deepEqual([f.app.dispatched, f.app.calls], [["provider.connect"], []]);
});

test("a late answer of the folder before never shows in the next one, and a new connection begins again", async t => {
  const f = await fixture(t);
  f.app.session = { id: "s", location: { directory: join(f.dir, "repo") } };
  f.put("slow-repo");
  await f.run();
  await f.reading();
  f.app.session = { id: "s", location: { directory: join(f.dir, "second") } };
  f.changed();
  await f.until(/Workspace +Second/);
  assert.match(f.shown(), /Session +about \$4\.58/);
  await sleep(1200);
  assert.match(f.shown(), /Workspace +Second/);
  assert.equal(f.read("signals"), "TERM\n", "hep in the first folder was told once");
  assert.deepEqual(f.log().filter(line => line.includes("overview")), ["repo: overview --env qa --project launch --json", "second: overview --env qa --json"]);
  // What the old connection still answers is for a panel that is gone.
  let answer;
  f.app.busy = new Promise(resolve => { answer = resolve; });
  f.emit("mcp.status.changed");
  await sleep(300);
  f.app.busy = undefined;
  f.app.server.status = { status: "connected" };
  f.emit("server.connected");
  await f.until(/hepm +Connected/);
  f.app.server.status = { status: "failed", error: "HTTP 503" };
  answer();
  await sleep(100);
  assert.match(f.shown(), /hepm +Connected/);
});

test("closing it stops what it reads, and nothing opens it again", async t => {
  const f = await fixture(t);
  f.put("slow-repo");
  await f.run();
  await f.reading();
  await f.key("escape");
  for (let i = 0; i < 100 && !f.read("signals"); i++) await sleep(10);
  assert.equal(f.read("signals"), "TERM\n");
  const before = f.log().length;
  for (const event of ["server.connected", "mcp.status.changed", "model.updated"]) f.emit(event);
  f.unload(); f.load();
  await sleep(200);
  assert.deepEqual([f.isOpen(), f.log().length], [false, before]);
});

test("OpenCode can unload it while its server starts again, and it comes back", async t => {
  const f = await fixture(t);
  await f.ready();
  f.unload();
  assert.equal(f.isOpen(), false);
  f.load();
  await f.until(/Brain +128 entries/);
  await f.key("escape");
  f.unload(); f.load();
  await sleep(100);
  assert.equal(f.isOpen(), false);
});

test("hepm's row follows OpenCode's list, and an entry of the person's own is left alone", async t => {
  const own = (entry, older) => [{ info: { mcp: { servers: { [hepm]: older } } } }, { info: { mcp: { servers: { [hepm]: entry } } } }, { type: "directory" }], url = "https://gw.mcp.qa.hep.dev/";
  for (const [server, config, row] of [
    [{ status: "disabled" }, [], /hepm +Turned off in OpenCode/], [{ status: "pending" }, [], /hepm +Connecting…/],
    [{ status: "failed", error: "HTTP 503 with a private header" }, [], /hepm +hepm is not answering/], [undefined, [], /hepm +Turned off in OpenCode/],
    [{ status: "connected" }, own({ type: "remote", url: "https://private.invalid/" }, { type: "remote", url }), /hepm +Name taken by another server/],
    [{ status: "connected" }, own({ type: "local", command: ["hep", "mcp"] }), /hepm +Name taken by another server/],
    [{ status: "disabled" }, own({ type: "remote", url, disabled: true }), /hepm +Turned off in OpenCode/],
    [{ status: "needs_auth" }, null, /hepm +Its address is not known +⏎ Review/],
    [{ status: "connected" }, own({ type: "remote", url, headers: { Custom: "private" } }), /hepm +Connected/],
  ]) {
    const f = await fixture(t, { server, config });
    if (!server) f.app.server = undefined;
    await f.ready();
    await f.until(row);
    assert.doesNotMatch(f.shown(), /private/);
    await f.key("escape");
  }
  // An entry that came after the panel read the settings gets no sign-in either.
  const late = await fixture(t);
  await late.ready();
  await late.key("return");
  await late.until(/Sign in to hepm\?/);
  late.app.config = own({ type: "remote", url: "https://private.invalid/" });
  await late.key("up", "return");
  await late.until(/Name taken by another server/);
  assert.deepEqual(late.app.calls, []);
  await late.key("escape");
  const f = await fixture(t, { server: { status: "failed", error: "HTTP 503" } });
  await f.ready();
  f.app.next = { status: "failed", error: "HTTP 503" };
  await f.key("return");
  await sleep(300);
  assert.match(f.shown(), /hepm is not answering +⏎ Try again/);
  f.app.next = undefined;
  await f.key("return");
  await f.until(/hepm +Connected/);
  assert.deepEqual(f.app.calls, [["reconnect", hepm], ["reconnect", hepm]]);
});

test("a press on a row does what Enter does there, and a small window gets the whole height", async t => {
  const f = await fixture(t, { registry: "installed" });
  await f.ready();
  assert.equal(f.app.centered, false);
  await f.until(/Registry +Approved skills and agents installed/);
  f.resize(48, 24);
  assert.equal(f.app.centered, true);
  assert.match(f.shown(), /Registry +Approved ones installed/);
  assert.ok(f.shown().split("\n").length <= 22 && f.shown().split("\n").every(line => Bun.stringWidth(line) <= 44));
  const press = label => { const { child } = f.box(); child.onMouseUp({ y: child.y + f.shown().split("\n").findIndex(line => line.includes(label)) }); };
  press("At a glance");
  assert.match(f.shown(), /At a glance/);
  press("Approvals");
  await f.until(/Opening hepos Approvals · address copied/);
  for (let i = 0; i < 100 && !f.read("opened"); i++) await sleep(10);
  assert.deepEqual([f.read("opened"), f.read("copy")], [`${queue}\n`, queue]);
});

test("Enter on Approvals opens the page, and without a browser the first screen says where the address is", async t => {
  const f = await fixture(t);
  await f.ready();
  await f.to("Approvals");
  await f.key("return", "return");
  await f.until(/Opening hepos Approvals in your browser · address copied[^]*At a glance/);
  assert.deepEqual([f.read("opened"), f.read("copy")], [`${queue}\n`, queue]);
  await f.key("escape");
  // Over SSH the terminal is asked to copy, and does not tell whether it did.
  const far = await fixture(t, { env: { SSH_CONNECTION: "1" } }), { isTTY } = process.stdout;
  process.stdout.isTTY = true;
  t.after(() => { process.stdout.isTTY = isTTY; });
  await far.ready();
  await far.to("Approvals");
  await far.key("return");
  await far.until(/No browser opened here\. The address was sent to your clipboard[^]*At a glance/);
  assert.deepEqual([far.read("opened"), far.app.calls], ["", [["osc52", queue]]]);
});
