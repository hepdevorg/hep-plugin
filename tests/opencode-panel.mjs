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
const signIn = "https://hepm.example/authorize?state=private", gatewaySignIn = "https://id.example/authorize?state=private";
const problems = [], names = ["PATH", "HOME", "TMPDIR", "DISPLAY", "WAYLAND_DISPLAY", "WSL_DISTRO_NAME", "SSH_CONNECTION", "SSH_CLIENT", "SSH_TTY", "TMUX", "STY", "ZELLIJ", "NO_COLOR", "TERM", "LC_ALL", "XDG_CONFIG_HOME"];
const before = names.map(name => [name, process.env[name]]), temporary = tmpdir();
let loads = 0;
afterEach(() => { effects.clear(); assert.deepEqual(problems.splice(0), []); });
const strict = (target, path) => new Proxy(target, { get(value, name) {
  if (typeof name === "string" && !(name in value)) { problems.push(`unexpected call: ${path}.${name}`); throw new Error("unexpected call"); }
  return value[name] && Object.getPrototypeOf(value[name]) === Object.prototype ? strict(value[name], `${path}.${String(name)}`) : value[name];
} });
const list = ({ reason, age = 5 }) => `,{"id":"gateway.catalog","state":"${age < 3600 ? "unknown" : "stale"}","reason":"${reason}","source":"extension_report","age_seconds":${age}}`;

async function fixture(t, { plugin = "hep-qa", env = {}, server = { status: "needs_auth", error: "" }, config = [], connections = [], listed = "", installed = true, far } = {}) {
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
  const overview = { schema: "hep.overview/v1", env: "qa", workspace: { id: acme, name: "Acme" }, brain: { state: "ok", entries: 128 }, todo: { state: "unsupported" }, approvals: { state: "ok", waiting: 2, items: [{ id: "a", title: "First", url: "https://approvals.qa.hep.dev/a" }, { id: "b", title: "Second", url: "https://approvals.qa.hep.dev/b" }] },
    spending: { state: "ok", today_usd: "1.23", month_usd: "45.6", usage: { today: { own_connection_estimate: { micros: 4750000, unknown: 0 } }, month: { own_connection_estimate: { micros: 98800000, unknown: 0 } }, models: [] } } };
  program("hep", `here=$(basename "$PWD"); echo "$here: $*" >> ${dir}/log
case "$1 $2" in
"overview "*) [ -f ${dir}/slow-$here ] && { trap 'echo TERM >> ${dir}/signals; exit 1' TERM; sleep 1 & wait; }; [ $here = second ] && { echo '${JSON.stringify(overview).replace("Acme", "Second")}'; exit; }; echo '${JSON.stringify(overview)}';;
"doctor "*) echo '{"schema_version":1,"observed_at":"'$(date -u +%FT%TZ)'","harness":"opencode","environment":"qa","checks":[{"id":"cli.session","state":"ok","reason":"credential_present","source":"credential_store"},{"id":"brain.config","state":"ok","reason":"configured","source":"checkout"},{"id":"brain.render","state":"ok","reason":"managed_block_present","source":"checkout"},{"id":"registry.installs","state":"ok","reason":"empty","source":"manifest"}'"$(cat ${dir}/listed)"']}';;
"install gateway") case "$*" in *--dry-run*) echo '{"files":["~/.config/opencode/plugins/x/index.ts"]}';; *) touch ${dir}/installed; echo '{}';; esac;;
esac`);

  // The app: its state, its server, its dialog and its keys.
  const app = {
    folder: file("repo"), session: undefined, server: { name: hepm, integrationID: "mcp-hepm", status: server }, config, installed, connections, chosen: { providerID: "other", modelID: "pickle" }, messages: [], attempts: {}, calls: [], toasts: [], dispatched: [], mode: "dark",
    models: [{ id: "pickle", name: "Big Pickle", providerID: "other", status: "active" }], width: 80, height: 50, busy: undefined,
  };
  let layers = [], dialog, resize = [];
  const listeners = {}, changed = () => { for (const run of [...effects]) run(); }, emit = event => { for (const run of [...listeners[event] ?? []]) run(); changed(); };
  const collection = values => ({ sync: async () => { await app.busy; }, list: () => values() });
  const color = name => name, state = name => ({ base: name });
  const api = {
    // Not every field is there, so this one is not strict.
    get location() { return Object.assign(Object.create(null), { directory: app.folder }); },
    theme: { surface: () => ({ text: { base: "base", muted: "muted", faint: "faint", feedback: { success: state("success"), warning: state("warning"), error: state("error"), info: state("info") } }, hue: { accent: { 200: color("accent") } }, background: { raised: { high: "raised" } } }) },
    get themeMode() { return app.mode; },
    renderer: { get width() { return app.width; }, get height() { return app.height; }, on: (_, run) => resize.push(run), off: (_, run) => { resize = resize.filter(r => r !== run); }, getSelection: () => null, copyToClipboardOSC52(text) { app.calls.push(["osc52", text]); return true; } },
    client: {
      server: { info: async () => { if (far === "gone") throw new Error("no answer"); return { hostname: far === "renamed" ? "elsewhere" : hostname() }; } },
      file: { list: async ({ path }) => { if (far === "other files") throw new Error("Directory not found"); return { data: readdirSync(path).map(name => ({ path: `../tmp/${name}` })) }; } },
      config: { get: async () => app.config },
      integration: { oauth: {
        async connect({ integrationID, methodID, location }) { app.calls.push(["connect", integrationID, methodID, location.directory]); await app.busy; app.attempts.a1 = { integrationID, status: "pending" }; return { data: { attemptID: "a1", url: integrationID === provider ? gatewaySignIn : signIn, instructions: integrationID === provider ? "Enter code ABCD-EFGH at https://id.example" : "", mode: "auto" } }; },
        async status({ attemptID }) { return { data: { status: app.attempts[attemptID].status } }; },
        async cancel({ attemptID }) { app.calls.push(["cancel", attemptID]); app.attempts[attemptID].status = "canceled"; },
      } },
      experimental: { mcp: { async connect({ server }) { app.calls.push(["reconnect", server]); app.server.status = app.next ?? { status: "connected" }; } } },
    },
    data: {
      on(event, run) { (listeners[event] ??= new Set()).add(run); return () => listeners[event].delete(run); },
      session: { get: id => id === app.session?.id ? app.session : undefined, cost: () => 4.58, message: { list: () => app.messages } },
      location: {
        default: () => ({ directory: file("repo") }), model: collection(() => app.models), mcp: { server: collection(() => app.server ? [app.server] : []) },
        integration: collection(() => [{ id: "mcp-hepm", methods: [{ type: "oauth", id: "oauth" }], connections: [] }, ...(app.installed || existsSync(file("installed")) ? [{ id: provider, methods: [{ type: "oauth", id: "device" }], connections: app.connections }] : [])]),
      },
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

test("the Gateway's row rests on an answer: one in this session, or what its plugin noted last", async t => {
  const own = [{ id: "gpt-5.6", name: "gpt-5.6", providerID: provider, status: "active" }], hours = 5 * 3600;
  for (const [known, row, change = () => {}] of [
    [{ reason: "reported_models_listed" }, /● +Gateway +gpt-5\.6 · hepos/],
    [{ reason: "reported_models_listed", age: hours }, /· +Gateway +gpt-5\.6 · hepos/],
    [{ reason: "reported_catalog_failure" }, /▲? +✕? *Gateway +gpt-5\.6 · hepos +(?:⏎ )?Try again/],
    [{ reason: "reported_models_listed", age: hours }, /● +Gateway +gpt-5\.6 · hepos/, app => { app.messages = [{ type: "assistant", model: { providerID: provider }, time: { completed: Date.now() - 60_000 } }]; }],
    [{ reason: "reported_models_listed", age: hours }, /· +Gateway +gpt-5\.6 · hepos/, app => { app.messages = [{ type: "assistant", model: { providerID: provider }, error: {}, time: { completed: Date.now() } }]; }],
    [{ reason: "reported_models_listed" }, /✕ +Gateway +gpt-5\.6 · hepos +(?:⏎ )?Sign in/, app => { app.connections = [{ status: { status: "needs_auth" } }]; }],
    [{ reason: "reported_models_listed" }, /▲ +Gateway +gpt-5\.6/, app => { app.models = [{ ...own[0], status: "deprecated" }, { ...own[0], id: "other" }]; }],
  ]) {
    const f = await fixture(t, { server: { status: "connected" }, connections: [{}], listed: list(known) });
    Object.assign(f.app, { models: own, chosen: { providerID: provider, modelID: "gpt-5.6" }, session: { id: "s", location: { directory: join(f.dir, "repo") } } });
    change(f.app);
    await f.ready();
    await f.until(row);
    await f.key("escape");
  }
});

test("on another computer it runs no hep, reads no file and says what it cannot know", async t => {
  for (const far of ["other files", "renamed"]) {
    const f = await fixture(t, { far });
    await f.run();
    const shown = await f.until(/Workspace +Not known from here/);
    assert.match(shown, /^hepos · QA · OpenCode on another computer\n/);
    assert.match(shown, /Spend +Only known on the computer OpenCode runs on/);
    assert.doesNotMatch(shown, /Acme|\$1\.23|🧠|📝/u);
    await f.key("r");
    await f.to("Workspace");
    await f.key("return");
    await f.until(/run on that computer:\s+hep overview --env qa/);
    await f.key("escape");
    // A browser here would come back to the wrong computer, so OpenCode's own dialogs do it.
    await f.to("hepm");
    await f.key("return");
    await sleep(20);
    await f.run();
    await f.to("Gateway");
    assert.match(f.shown(), /⏎ Sign in/);
    await f.key("return");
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
  await f.key("return");
  await sleep(20);
  assert.deepEqual([f.app.dispatched, f.app.calls], [["mcp.list"], []]);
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
    [{ status: "connected" }, own({ type: "remote", url, headers: { Custom: "private" } }), /hepm +Connected/],
  ]) {
    const f = await fixture(t, { server, config });
    if (!server) f.app.server = undefined;
    await f.ready();
    await f.until(row);
    assert.doesNotMatch(f.shown(), /private/);
    await f.key("escape");
  }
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
  const f = await fixture(t);
  await f.ready();
  assert.equal(f.app.centered, false);
  f.resize(48, 24);
  assert.equal(f.app.centered, true);
  assert.ok(f.shown().split("\n").length <= 22 && f.shown().split("\n").every(line => Bun.stringWidth(line) <= 44));
  const press = label => { const { child } = f.box(); child.onMouseUp({ y: child.y + f.shown().split("\n").findIndex(line => line.includes(label)) }); };
  press("At a glance");
  assert.match(f.shown(), /At a glance/);
  press("Approvals");
  await f.until(/First/);
  press("Second");
  for (let i = 0; i < 100 && !f.read("opened"); i++) await sleep(10);
  assert.equal(f.read("opened"), "https://approvals.qa.hep.dev/b\n");
});
