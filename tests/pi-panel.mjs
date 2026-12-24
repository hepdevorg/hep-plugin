// Pi's panel as a person drives it: a Pi that behaves as 1.10.0 does, a fake hep, a fake browser and clipboard, and the real screen.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { registerPanel } from "../src/scripts/panel.ts";
import { piActions } from "../src/scripts/pi-live.ts";

const provider = "hep", server = "hepm", url = "https://gw.mcp.hep.dev/", namespace = { name: "mcp__hepm", aliases: [server] };
const acme = "99999999-1111-2222-3333-aaaaaaaaaaaa", beta = "99999999-1111-2222-3333-bbbbbbbbbbbb";
Object.assign(process.env, { LC_ALL: "C", TERM: "xterm-256color" });
delete process.env.NO_COLOR;
const ours = (id, more) => ({ provider, id, name: id.toUpperCase(), cost: { input: 0, output: 0 }, contextWindow: 128_000, input: ["text"], ...more });
const refused = "OAuth refresh failed for hep: hepos Gateway: the sign-in has ended; sign in again", needsSignIn = "it needs a sign-in (/mcp login hepm)";

function pi(t, { error, reload = false, checks = "", installed = true, connection } = {}) {
  const root = mkdtempSync(join(tmpdir(), "pi-panel-")), bin = join(root, "bin"), cwd = join(root, "repo");
  mkdirSync(bin); mkdirSync(cwd);
  const saved = Object.fromEntries(["PATH", "PI_CODING_AGENT_DIR", "PI_OFFLINE", "DISPLAY", "WAYLAND_DISPLAY", "WSL_DISTRO_NAME", "SSH_CONNECTION", "SSH_CLIENT", "SSH_TTY"].map(name => [name, process.env[name]]));
  for (const name in saved) delete process.env[name];
  Object.assign(process.env, { PATH: `${bin}:/usr/bin:/bin`, PI_CODING_AGENT_DIR: join(root, "agent"), DISPLAY: ":77" });
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  execFileSync("git", ["init", "-q", cwd]);
  const program = (name, script) => writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`, { mode: 0o700 });
  const read = name => existsSync(join(root, name)) ? readFileSync(join(root, name), "utf8") : "";
  for (const name of ["xdg-open", "open"]) program(name, `echo "$1" >> ${root}/opened`);
  for (const name of ["xclip", "pbcopy"]) program(name, `cat > ${root}/clipboard`);
  const overview = { schema: "hep.overview/v1", env: "prod", workspace: { id: acme, name: "Acme" }, spending: { state: "ok", today_usd: "1", month_usd: "2" }, brain: { state: "ok", entries: 1 },
    approvals: { state: "ok", waiting: 0, items: [], url: "https://approvals.hep.dev/" }, todo: { state: "unsupported" } };
  program("hep", `case "$1 $2" in
"overview "*) echo '${JSON.stringify(overview)}';;
"doctor "*) echo '{"schema_version":1,"observed_at":"'$(date -u +%FT%TZ)'","harness":"pi","environment":"prod","checks":[{"id":"cli.session","state":"ok","reason":"credential_present","source":"credential_store"},{"id":"brain.config","state":"ok","reason":"configured","source":"checkout"},{"id":"brain.render","state":"ok","reason":"managed_block_present","source":"checkout"},{"id":"registry.installs","state":"ok","reason":"empty","source":"manifest"}'"$(case " $* " in *--probe*) cat ${root}/probe;; *) cat ${root}/checks; [ -f ${root}/listed ] && echo ',{"id":"gateway.catalog","state":"unknown","reason":"'$(cat ${root}/listed)'","source":"extension_report","age_seconds":'$(($(date +%s) - $(date -r ${root}/listed +%s)))'}';; esac)"']}'; echo "$@" >> ${root}/log;;
"install gateway") echo '{"files":["~/.pi/x"]}';;
esac`);
  // hep can read a file at any moment, so each one changes at once.
  const put = (name, text) => { writeFileSync(join(root, `${name}.new`), text); renameSync(join(root, `${name}.new`), join(root, name)); };
  put("checks", checks); put("probe", "");

  // Pi: a namespace is pending while it connects without tools, and forgotten the moment that ends.
  const sent = [], models = [ours("gpt-5.6", { cost: { input: 1.25, output: 10 }, contextWindow: 400_000, input: ["text", "image"] }), ours("glm-5")];
  const commands = [{ name: "mcp", source: "extension", sourceInfo: { path: "builtin:mcp" } }, { name: "hep", source: "extension", sourceInfo: { path: "/x/hep.ts" } }];
  const inputs = [], results = [], registered = {}, state = { error, idle: true, connection, reloads: 0, listings: 0, tools: 0, prompts: [], schema: {} };
  let pending;
  const connect = () => {
    // With tools from before there is no promise, only new definitions of the tools once hepm listed them again.
    if (state.tools) { if (!state.connection) setImmediate(() => { state.schema = {}; }); return; }
    const refusal = state.connection, ready = new Promise((resolve, reject) => setImmediate(() => { if (refusal) return reject(new Error(refusal)); state.tools = 14; resolve(); }));
    pending = { namespace, ready };
    ready.then(() => { pending = undefined; }, () => { pending = undefined; });
  };
  const host = {
    registerCommand(name, config) { registered[name] = config; }, on(event, handler) { if (event === "input") inputs.push(handler); else if (event === "tool_result") results.push(handler); },
    getMcpServers: () => [{ name: server, config: { url } }], getPendingNamespaces: () => pending ? [pending] : [], getActiveTools: () => ["codemode"],
    getAllTools: () => Array.from({ length: state.tools }, (_, i) => ({ name: `mcp__hepm__t${i}`, namespace, exposure: "codemode", parameters: state.schema })),
    // The shortcut's context keeps the model it was made with.
    setModel: async () => !state.stuck, getCommands: () => commands,
    sendUserMessage(text, options) {
      sent.push(text);
      const name = text.slice(1).split(" ")[0];
      if (options?.expandPromptTemplates && commands.some(c => c.name === name)) {
        if (text.startsWith("/mcp reconnect")) connect();
        if (name === "hep") void registered.hep.handler("", { ...ctx, async reload() { state.reloads++; } });
      } else if (!inputs.some(handler => handler({ source: "extension", text })?.action === "handled")) state.prompts.push(text);
    },
  };
  let component, prompt = "", size = { rows: 26, cols: 90 };
  const notices = [];
  const ctx = {
    cwd, hasUI: true, mode: "tui", isIdle: () => state.idle, model: models[0], ...(reload ? { async reload() { state.reloads++; } } : {}),
    modelRegistry: {
      getProvider: id => installed && id === provider ? {} : undefined, getProviderAuthStatus: () => ({ configured: true, source: "stored" }), getRegisteredProviderConfig: () => state.keyed ? { } : { refreshModels() {} }, getAll: () => installed ? models : [],
      // hep's extension notes each list. With a key there is no extension, and Pi says nothing.
      async refresh() { state.listings++; if (!state.quiet) put("listed", state.error ? "reported_catalog_failure" : "reported_models_listed"); return { aborted: false, errors: new Map(state.error ? [[provider, new Error(state.error)]] : []) }; },
    },
    ui: {
      notify: message => notices.push(message), setStatus() {}, getEditorText: () => prompt, setEditorText(s) { prompt = s; },
      async custom(factory, { signal }) {
        const { promise, resolve } = Promise.withResolvers();
        signal.addEventListener("abort", resolve, { once: true });
        component = factory({ requestRender() {}, size: () => size }, { fg: (_, s) => s, bg: (_, s) => s, bold: s => s }, {}, resolve);
        try { return await promise; } finally { component.dispose(); component = undefined; }
      },
    },
  };
  const actions = piActions(host, provider, server, url, false, "prod");
  const panel = registerPanel(host, "hep", { harness: "pi", environment: "prod", provider, server }, actions, async () => s => s.length, { project: () => "launch", beforeReload() {} });
  if (connection !== undefined) connect();
  actions.watch();
  const shown = () => component?.render(size.cols).join("\n") ?? "";
  const until = async pattern => {
    for (let i = 0; i < 400; i++) { if (pattern.test(shown())) { await sleep(2); return shown(); } await sleep(10); }
    assert.match(shown(), pattern);
  };
  const press = (...keys) => { for (const key of keys) component.handleInput({ up: "\x1b[A", down: "\x1b[B", right: "\x1b[C", enter: "\r", esc: "\x1b" }[key] ?? key); };
  return { ctx, state, sent, commands, inputs, put, result: event => results.forEach(handler => handler(event)), notices, registered, panel, actions, program, read, shown, until, press, root, size: (cols, rows) => { size = { cols, rows }; }, prompt: () => prompt, isOpen: () => component !== undefined,
    open: () => registered.hep.handler("", ctx),
    async focus(label) { await until(/Connections/); for (let i = 0; i < 12 && !new RegExp(`› . ${label}`).test(shown()); i++) press("down"); await until(new RegExp(`› . ${label}`)); },
    async closed() { for (let i = 0; i < 100 && component; i++) await sleep(5); assert.equal(component, undefined); } };
}

test("a stored Gateway sign-in counts as fine only after Pi listed the models with it", async t => {
  const f = pi(t, { connection: "" });
  let release;
  const { refresh } = f.ctx.modelRegistry;
  f.ctx.modelRegistry.refresh = async options => { await new Promise(resolve => { release = resolve; }); return refresh(options); };
  const done = f.open();
  await f.until(/Workspace +Acme/);
  assert.match(f.shown(), /◌ Checking…[^]*◌ Gateway/);
  release();
  await f.until(/● Nothing needs you[^]*● Gateway +GPT-5\.6 · hepos/i);
  assert.equal(f.state.listings, 1);
  f.press("esc"); await done;
});

for (const [name, error, says, action] of [
  ["an ended sign-in", refused, /Could not refresh: the sign-in expired/, "Sign in"],
  ["a refused sign-in", "hepos Gateway: https://gw refused the sign-in (HTTP 401)", /the sign-in expired/, "Sign in"],
  ["no answer", "hepos Gateway: could not reach https://gw", /hepos did not answer/, "Refresh"],
  ["a server error", "hepos Gateway: listing models at https://gw failed (HTTP 503)", /hepos did not answer/, "Refresh"],
  ["a refused list", "hepos Gateway: https://gw denied the model list (HTTP 403)", /this account may not list its models/, "Refresh"],
  ["another answer", "hepos Gateway: https://gw answered an invalid model list secret-canary", /an answer that Pi could not use/, "Refresh"],
]) test(`${name} from Pi's own model refresh needs the person, with the fix on Enter`, async t => {
  const f = pi(t, { connection: "", error }), done = f.open();
  await f.until(new RegExp(`1 thing needs you[^]*› . Gateway[^\\n]*⏎ ${action}`));
  assert.match(f.shown().replace(/\n +/g, " "), says);
  assert.doesNotMatch(f.shown(), /canary|Nothing needs you/);
  if (action === "Sign in") {
    f.press("enter"); await done;
    assert.deepEqual([f.prompt(), f.sent, f.notices], ["/login hep", [], ["Press Enter to run /login hep"]]);
  } else {
    f.state.error = undefined;
    f.press("enter"); await f.until(/Nothing needs you/);
    // Pressing r tries again what worked before.
    f.state.error = refused; f.press("r"); await f.until(/⏎ Sign in/);
    f.press("esc"); await done;
  }
});

test("offline, the stored sign-in is named as not checked", async t => {
  const f = pi(t, { connection: "" });
  process.env.PI_OFFLINE = "1";
  const done = f.open();
  await f.until(/Not checked: Gateway[^]*· Gateway/);
  assert.equal(f.state.listings, 0);
  f.press("esc"); await done;
});

test("a refused hepm sign-in from the session start asks once, starting on Cancel, then runs Pi's own sign-in", async t => {
  const f = pi(t, { connection: needsSignIn });
  await sleep(5);
  let done = f.open();
  await f.until(/1 thing needs you[^]*› ▲ hepm +Signed out +⏎ Sign in/);
  f.press("enter"); await f.until(/Sign in to hepm\?[^]*› +Cancel/);
  f.press("enter"); await f.until(/needs you/);
  assert.deepEqual(f.sent, []);
  // After Esc nothing starts either: not Pi's sign-in, which opens the browser itself, and no page of ours.
  f.press("enter"); await f.until(/› +Cancel/); f.press("up", "esc"); await f.until(/needs you/); await sleep(20);
  assert.deepEqual([f.sent, f.prompt(), f.read("opened")], [[], "", ""]);
  f.press("enter"); await f.until(/› +Cancel/);
  f.state.idle = false; f.press("up", "enter"); await f.until(/Pi is busy/);
  assert.deepEqual(f.sent, []);
  f.state.idle = true;
  f.press("enter"); await f.until(/› +Cancel/); f.press("up", "enter"); await done; await sleep(5);
  assert.deepEqual([f.sent, f.state.prompts, f.isOpen()], [["/mcp login hepm"], [], false]);
  // Pi has tools from hepm only once it connected.
  f.state.tools = 14;
  done = f.open();
  await f.until(/Nothing needs you[^]*● hepm +14 tools ready/);
  f.press("esc"); await done;
});

test("a hepm that failed connects again inside the panel, which says how it went", async t => {
  const f = pi(t, { connection: "MCP HTTP request failed with status 503: secret-canary" });
  await sleep(5);
  const done = f.open();
  await f.until(/› ▲ hepm +hepm is not answering +⏎ Try again/);
  assert.doesNotMatch(f.shown(), /canary/);
  const again = async () => { f.press("enter"); await f.until(/Connect to hepm again\?[^]*› +Cancel/); f.press("up", "enter"); };
  f.state.connection = "MCP HTTP request failed with status 403"; await again();
  await f.until(/▲ hepm +This account has no access/);
  f.state.connection = ""; await again();
  await f.until(/● hepm +14 tools, connected just now +⏎ Reconnect/);
  assert.deepEqual([f.sent, f.state.prompts], [["/mcp reconnect hepm", "/mcp reconnect hepm"], []]);
  await again(); await done; await sleep(20);
  let next = f.open();
  await f.until(/Nothing needs you[^]*● hepm +14 tools, connected just now/);
  // Pi reports a failure only in its chat. The old connection then proves nothing, and nobody is asked to test in a loop.
  await f.focus("hepm");
  f.state.connection = "MCP HTTP request failed with status 503"; await again(); await next; await sleep(20);
  next = f.open();
  await f.until(/Not checked: hepm[^]*· hepm +14 tools, see Pi's chat/);
  assert.doesNotMatch(f.shown(), /Test/);
  await f.focus("hepm"); assert.match(f.shown(), /⏎ Reconnect[^]*Pi reports the result in its chat/);
  // The agent's own calls settle it: an error does not, an answer does.
  f.result({ toolName: "mcp__hepm__brain_recall", isError: true }); f.press("r"); await f.until(/see Pi's chat/);
  f.result({ toolName: "mcp__hepm__brain_recall", isError: false }); f.press("r");
  await f.until(/Nothing needs you[^]*● hepm +14 tools, connected just now/);
  f.press("esc"); await next;
});

test("a hepm connection from over an hour ago is not fine any more, until the agent hears from it again", async t => {
  const f = pi(t, { connection: "" });
  await sleep(20);
  const { now } = Date;
  t.after(() => { Date.now = now; });
  Date.now = () => now() + 3_601_000;
  const done = f.open();
  await f.until(/Not checked: hepm[^]*· hepm +14 tools, connected 1 h ago/);
  f.result({ toolName: "mcp__hepm__todo_ready", isError: false }); f.press("r");
  await f.until(/Nothing needs you[^]*● hepm +14 tools, connected just now/);
  f.press("esc"); await done;
});

const keyed = `,{"id":"gateway.session","state":"ok","reason":"key_present","source":"credential_store"}`;
const tried = (state, reason) => ["session", "catalog"].map(id => `,{"id":"gateway.${id}","state":"${state}","reason":"${reason}","source":"gateway"}`).join("");
test("a Gateway key, for which Pi lists nothing, counts only after hep tried it", async t => {
  const f = pi(t, { connection: "", checks: keyed });
  f.state.keyed = true;
  f.put("probe", tried("failed", "credential_refused"));
  const done = f.open();
  await f.until(/1 thing needs you[^]*✕ Gateway +[^\n]*⏎ Try again/);
  assert.match(f.shown().replace(/\n +/g, " "), /its workspace key does not work/);
  f.put("probe", tried("unavailable", "service_unreachable")); f.press("enter");
  await f.until(/▲ Gateway/);
  f.put("probe", `${keyed},{"id":"gateway.catalog","state":"ok","reason":"models_listed","source":"gateway"}`); f.press("enter");
  await f.until(/Nothing needs you[^]*● Gateway/);
  f.put("probe", keyed); f.press("r");
  await f.until(/Not checked: Gateway[^]*· Gateway/);
  f.press("esc"); await done;
});

test("a refresh that another one replaced is no result: the panel asks once more, and then says that it does not know", async t => {
  const f = pi(t, { connection: "" });
  f.state.quiet = true;
  f.put("listed", "reported_catalog_failure");
  const done = f.open();
  await f.until(/Not checked: Gateway/);
  assert.equal(f.state.listings, 2);
  f.state.quiet = false; f.press("r");
  await f.until(/Nothing needs you/);
  f.press("esc"); await done;
});

test("a doctor without an answer takes back no list that Pi just got, and changed settings do not either", async t => {
  const f = pi(t, { connection: "", checks: `,{"id":"gateway.config","state":"failed","reason":"configuration_changed","source":"settings"},{"id":"gateway.session","state":"skipped","reason":"configuration_unconfirmed","source":"manifest"}` });
  f.state.quiet = true;
  let done = f.open();
  await f.until(/Nothing needs you[^]*● Gateway/);
  await f.focus("Gateway"); assert.match(f.shown().replace(/\n +/g, " "), /settings changed since hep installed them/);
  f.press("esc"); await done;
  f.program("hep", "exec sleep 9");
  done = f.open();
  await f.until(/● Gateway/);
  f.press("esc"); await done;
});

test("closing the panel stops waiting for the list, but never the list itself", async t => {
  const f = pi(t, { connection: "" });
  const given = [], release = Promise.withResolvers(), { refresh } = f.ctx.modelRegistry;
  f.ctx.modelRegistry.refresh = async options => { given.push(options.signal); await release.promise; return refresh(options); };
  const done = f.open();
  await f.until(/◌ Gateway/);
  f.press("esc"); await done;
  const next = f.open();
  await f.until(/◌ Gateway/);
  assert.deepEqual(given.map(signal => signal.aborted), [false], "one list for both, still running");
  release.resolve();
  await f.until(/● Gateway/);
  f.press("esc"); await next;
});

test("no command is sent that Pi could take for a prompt", async t => {
  const f = pi(t, { connection: needsSignIn });
  await sleep(5);
  f.commands[0].sourceInfo.path = "/somebody/else.ts";
  let done = f.open();
  await f.until(/▲ hepm +Signed out/);
  assert.doesNotMatch(f.shown(), /Signed out +⏎/);
  await f.focus("hepm");
  f.press("enter"); await f.until(/› hepm\n/);
  assert.deepEqual([f.sent, f.prompt()], [[], ""]);
  f.press("esc", "esc"); await done;
  for (const command of ["/mcp login hepm", "/login hep", "/nothing", "/hep-qa"]) assert.equal(f.actions.send(command), false, command);
  assert.deepEqual([f.sent, f.state.prompts], [[], []]);
  // Pi loses the command between its list and the message: the input event still ends it.
  f.commands[0].sourceInfo.path = "builtin:mcp";
  const { sourceInfo } = f.commands[0];
  Object.defineProperty(f.commands[0], "sourceInfo", { get() { f.commands.shift(); return sourceInfo; } });
  assert.equal(f.actions.send("/mcp login hepm"), true);
  assert.deepEqual([f.sent, f.state.prompts], [["/mcp login hepm"], []]);
  // The person's own prompt with the same words is theirs.
  assert.equal(f.inputs[0]({ source: "interactive", text: "/mcp login hepm" }), undefined);
});

test("a panel without a way to reload, from the shortcut or a reload, reloads through its own command", async t => {
  const f = pi(t, { connection: "" });
  const done = f.open();
  await f.focus("Gateway"); f.press("right"); await f.until(/Reload Pi/);
  while (!/› +Reload Pi/.test(f.shown())) f.press("down");
  f.press("enter"); await f.until(/Reload Pi\?[^]*› +Cancel/);
  f.state.idle = false; f.press("up", "enter"); await f.until(/Pi is busy/);
  assert.equal(f.state.reloads, 0);
  f.state.idle = true;
  f.press("right"); await f.until(/Reload Pi/); while (!/› +Reload Pi/.test(f.shown())) f.press("down");
  f.press("enter"); await f.until(/› +Cancel/); f.press("up", "enter"); await done;
  assert.deepEqual([f.sent, f.state.reloads, f.state.prompts], [["/hep"], 1, []]);
  await f.closed();
  // The command opens the panel again afterwards, and the panel after a reload starts on the Gateway.
  const next = f.open(); await f.until(/Workspace +Acme/); f.press("esc"); await next;
  const after = f.panel.open("doctor", f.ctx, true);
  await f.until(/Pi reloaded[^]*› ● Gateway/);
  f.press("esc"); await after;
});

test("setting up hepos models ends with the reload it needs, on Later first, and the row keeps offering it", async t => {
  const f = pi(t, { connection: "", installed: false, reload: true });
  const done = f.open();
  await f.focus("Gateway"); await f.until(/⏎ Set up/);
  f.press("right"); await f.until(/For support|Set up/);
  assert.doesNotMatch(f.shown(), /Refresh the model list/);
  f.press("esc"); await f.until(/⏎ Set up/);
  const install = async () => { f.press("enter"); await f.until(/Set up hepos models\?[^]*› +Cancel/); f.press("up", "enter"); await f.until(/Done\. Pi loads the models when it reloads\.[^]*› +Later/); };
  await install(); f.press("enter"); await f.until(/Connections/);
  assert.equal(f.state.reloads, 0);
  await f.focus("Gateway"); await install(); f.press("up", "enter"); await done;
  assert.equal(f.state.reloads, 1);
  const g = pi(t, { connection: "", installed: false, checks: `,{"id":"gateway.config","state":"ok","reason":"configured","source":"settings"}` }), opened = g.open();
  await g.until(/▲ Gateway +[^\n]*⏎ Reload Pi[^]*hepos models are set up/);
  g.press("esc"); await opened;
});

test("pages open in the browser, or else the address is in the clipboard and the panel says so", async t => {
  const f = pi(t, { connection: "" }), done = f.open();
  await f.focus("Approvals"); f.press("enter");
  await f.until(/Opening hepos Approvals in your browser · address copied/);
  assert.deepEqual([f.read("opened"), f.read("clipboard")], ["https://approvals.hep.dev/\n", "https://approvals.hep.dev/"]);
  for (const name of ["xdg-open", "open"]) f.program(name, "exit 3");
  // A little later, so that it is not the second of two quick presses.
  await sleep(1600); f.press("enter"); await f.until(/No browser opened here\. The address is in your clipboard[^]*Connections/);
  f.press("esc"); await done;
});

test("choosing a model shows price, context and images, names the current one and how to keep it", async t => {
  const f = pi(t, { connection: "" }), done = f.open();
  await f.focus("Gateway"); await f.until(/⏎ Choose a model/); f.press("enter");
  await f.until(/› +Keep GPT-5\.6/i);
  assert.match(f.shown(), /This session only\. For new ones too: \/model, then Ctrl\+S\.[^]*GPT-5\.6 +\$1\.25\/\$10 · 400k · images\s*\n +GLM-5 +128k\s*\n/);
  f.press("g", "l", "m", "enter"); await f.until(/Now GLM-5\. New sessions: \/model, Ctrl\+S[^]*› ● Gateway +glm-5 · hepos/i);
  f.state.stuck = true; f.press("enter"); await f.until(/› +Keep GLM-5/); f.press("g", "p", "t", "enter"); await f.until(/Pi could not switch the model[^]*glm-5 · hepos/i);
  f.press("esc"); await done;
});

test("another workspace on purpose is a fact on the row, not something that needs the person", async t => {
  const seen = (state, age) => `,{"id":"gateway.workspace","state":"${state}","reason":"last_catalog_workspace","source":"extension_report","age_seconds":${age},"workspace_id":"${beta}"}`;
  const f = pi(t, { connection: "", checks: seen("unknown", 60) }), done = f.open();
  await f.until(/Nothing needs you[^]*○ Workspace +Acme · Gateway last seen in another workspace/);
  await f.focus("Workspace"); assert.match(f.shown().replace(/\n +/g, " "), /To move the Gateway to Acme too, run \/login hep\./);
  f.press("esc"); await done;
  const g = pi(t, { connection: "", checks: seen("stale", 7200) }), old = g.open();
  await g.until(/Nothing needs you[^]*○ Workspace +Acme · Gateway last seen in another workspace/);
  g.press("esc"); await old;
});

test("an empty Pi has no model, not one called unknown, and the row leads to a hepos one", async t => {
  const nobody = { id: "unknown", name: "unknown", provider: "unknown" };
  let f = pi(t, { connection: "", installed: false });
  f.ctx.model = nobody; f.ctx.modelRegistry.getAvailable = () => [];
  let done = f.open();
  await f.until(/▲ 1 thing needs you\s+› ▲ Gateway +No model chosen +⏎ Set up/);
  assert.match(f.shown(), /Pi has no model to work with\. hepos models are not set up in Pi\./);
  assert.doesNotMatch(f.shown(), /unknown/);
  f.press("esc"); await done;
  // Another provider is ready: the person has something to work with.
  f.ctx.modelRegistry.getAvailable = () => [{ provider: "anthropic", id: "opus" }];
  done = f.open();
  await f.until(/● Nothing needs you[^]*○ Gateway +No model chosen/);
  f.press("esc"); await done;
  f = pi(t, { connection: "" });
  f.ctx.model = nobody; f.ctx.modelRegistry.getAvailable = () => f.ctx.modelRegistry.getAll();
  done = f.open();
  await f.until(/› ▲ Gateway +No model chosen +⏎ Choose a model/);
  f.press("enter"); await f.until(/› +Not now/);
  f.press("g", "l", "m", "enter"); await f.until(/● Nothing needs you[^]*● Gateway +glm-5 · hepos/i);
  f.press("esc"); await done;
});
