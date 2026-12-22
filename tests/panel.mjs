import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { registerPanel } from "../src/scripts/panel.ts";
import { directory, summarize } from "../src/scripts/panel-state.ts";
import { view } from "../src/scripts/panel-view.ts";

const target = { harness: "omp", profile: "work", provider: "hep-qa-infra", server: "hep-qa:hepm", environment: "qa" };
const live = { model: "Catalog pending", modelDetail: "No model selected.", gatewayLoaded: true, catalogSize: 0,
  mcp: "No tools listed yet", mcpDetail: "Pending.", mcpReady: false };
const a = "99999999-1111-2222-3333-444444444444", b = "99999999-1111-2222-3333-555555555555";
const spaces = [{ id: a, current: true, name: "Studio" }, { id: b, current: false, name: "Studio" }];
const theme = { fg: (_, s) => s, bold: s => s };
const terminal = { requestRender() {}, size: () => ({ rows: 16 }) };
const width = s => Array.from(s.replace(/\p{Mark}/gu, "").replace(/界/g, "xx")).length;

test("duplicate names, hostile labels and conflicting grants never turn into an install", () => {
  const hostile = [{ ...spaces[0], name: "\x1b[31m世界\n\u202e" + "界e\u0301".repeat(40) }, spaces[1]];
  const result = directory(JSON.stringify({ env: "qa", workspaces: hostile }), "qa");
  assert.doesNotMatch(result[0].name, /[\n\x1b\u202e]/);
  assert.equal(directory(JSON.stringify({ env: "prod", workspaces: spaces }), "qa"), undefined);
  const checks = new Map([["cli.workspace", { state: "ok", workspace_id: a, reason: "authenticated" }],
    ["gateway.workspace", { state: "ok", workspace_id: b, reason: "authenticated" }]]);
  const screen = summarize(target, { status: "ok", checks }, live, result);
  assert.match(screen.rows[2].value, /Different workspace/);
  assert.doesNotMatch(JSON.stringify(screen.rows), /hep install|brain sync/);
  const focus = { index: 2 };
  const panel = view(screen, focus, width, new AbortController().signal)(terminal, theme, {}, assert.fail);
  for (const size of [48, 80, 120, 48]) {
    const lines = panel.render(size);
    assert.ok(lines.every(line => width(line) <= size));
    assert.ok(lines.some(line => line.includes("> Gateway")));
    assert.match(lines.join("\n"), /44444444/);
  }
  panel.handleInput("\r");
  assert.match(panel.render(80).join("\n"), /55555555/);
  panel.handleInput("\x1b");
  assert.match(panel.render(80).join("\n"), /> Gateway/);
});

function fixture(t, inputs, harness = target, observe = async () => live) {
  const cwd = mkdtempSync(join(tmpdir(), "hep-panel-"));
  const path = process.env.PATH;
  process.env.PATH = cwd;
  t.after(() => { process.env.PATH = path; rmSync(cwd, { recursive: true, force: true }); });
  writeFileSync(join(cwd, "hep"), `#!/bin/sh
echo "$@" >> log
if [ "$1" = doctor ]; then
  workspace=''
  case " $* " in *" --probe "*)
    if [ ! -f renewed ]; then
      workspace=',{"id":"cli.workspace","state":"unavailable","reason":"no_cached_access","source":"credential_store"}'
    else
      id=${a}
      if [ -f switched ]; then id=${b}; fi
      workspace=',{"id":"cli.workspace","state":"ok","reason":"authenticated","source":"accounts","workspace_id":"'$id'"}'
    fi;;
  esac
  echo '{"schema_version":1,"observed_at":"'$(/bin/date -u +%FT%TZ)'","harness":"${harness.harness}",${harness.profile ? '"profile":"work",' : ''}"environment":"qa","checks":[{"id":"cli.session","state":"ok","reason":"credential_present","source":"credential_store"}'"$workspace"']}'
elif [ "$2" = list ]; then
  : > renewed
  if [ -f switched ]; then echo '${JSON.stringify({env: "qa", workspaces: spaces.map(w => ({ ...w, current: !w.current }))})}'; else echo '${JSON.stringify({ env: "qa", workspaces: spaces })}'; fi
elif [ "$2" = use ]; then : > switched; fi\n`, { mode: 0o700 });
  let cmd, status, draft = "unsent text";
  const screens = [], notices = [], confirmations = [];
  const host = { registerCommand(_, config) { cmd = config; } };
  const { reset } = registerPanel(host, "hep-qa", harness, observe, async () => width);
  const ui = {
    notify(msg) { notices.push(msg); }, setStatus(_, value) { status = value; },
    getEditorText: () => draft, setEditorText(s) { draft = s; },
    async custom(factory) {
      const { promise, resolve } = Promise.withResolvers();
      const component = factory(terminal, theme, {}, resolve);
      const lines = component.render(80).join("\n");
      screens.push(lines);
      if (!lines.includes("Esc Cancel")) {
        for (const key of inputs.shift() ?? ["\x1b"]) component.handleInput(key);
      }
      try { return await promise; } finally { component.dispose(); }
    },
    async confirm() { return confirmations.shift(); },
    async searchSelect(_, source) { return (await source.search("5555")).items[0].value; },
  };
  const ctx = { cwd, ui, hasUI: true, mode: "tui" };
  return { ctx, cmd, reset, screens, notices, confirmations, get draft() { return draft; }, get status() { return status; }, log: () => readFileSync(join(cwd, "log"), "utf8") };
}

for (const approved of [true, false, undefined]) {
  test(`workspace switch needs explicit consent (${approved}) and rechecks the selected UUID`, async t => {
    const f = fixture(t, [["v"], ["\r", "\r"], ["\x1b"]]);
    f.confirmations.push(true, approved);
    await f.cmd.handler("workspace", f.ctx);
    assert.deepEqual(f.notices, []);
    assert.equal(f.status, undefined);
    assert.equal(f.draft, "unsent text");
    const log = f.log();
    assert.match(f.screens.at(-1), /CLI +Verified/);
    if (approved) {
      assert.equal(log.match(/workspaces use/g)?.length, 1);
      assert.ok(log.includes(`workspaces use ${b} --env qa`));
      assert.match(f.screens.at(-1), /55555555/);
    } else assert.doesNotMatch(log, /workspaces use/);
  });
}

test("older CLI guidance keeps QA and the active profile without offering the rejected doctor command", async t => {
  const f = fixture(t, [["\x1b"]]);
  writeFileSync(join(f.ctx.cwd, "hep"), "#!/bin/sh\nexit 2\n");
  await f.cmd.handler("doctor", f.ctx);
  assert.match(f.screens[0], /omp profile work.*hep status --env qa/s);
  delete f.ctx.ui.custom;
  await f.cmd.handler("doctor", f.ctx);
  assert.match(f.notices[0], /hep status --env qa/);
  assert.doesNotMatch(f.notices[0], /hep doctor|Verified/);
});

test("a panel the harness cannot draw names the terminal command instead of failing", async t => {
  const f = fixture(t, []);
  f.ctx.ui.custom = async () => { throw new Error("private"); };
  await f.cmd.handler("doctor", f.ctx);
  assert.deepEqual(f.notices, ["Panel unavailable. Terminal: hep doctor --harness omp --env qa --omp-profile work"]);
  assert.equal(f.status, undefined);
});

test("native test preparation preserves a draft, headless modes make no calls", async t => {
  const f = fixture(t, [["\r", "\r"], ["\x1b"]]);
  for (const mode of ["rpc", "print", "json"]) await f.cmd.handler("doctor", { ...f.ctx, mode });
  assert.deepEqual(f.screens, []);
  await f.cmd.handler("doctor", f.ctx);
  assert.deepEqual(f.notices, []);
  assert.match(f.screens.at(-1), /Draft kept.*\/mcp test hep-qa:hepm/);
  assert.equal(f.draft, "unsent text");
  assert.equal(f.log().trim().split("\n").length, 1);
});

test("late Pi discovery updates hepm in place without losing focus or rerunning Doctor", async t => {
  const ready = Promise.withResolvers();
  let connected = false;
  const f = fixture(t, [], { ...target, harness: "pi", profile: undefined }, async () => connected
    ? { ...live, mcp: "Tools via Code Mode", mcpReady: true }
    : { ...live, mcp: "Connecting", mcpPending: ready.promise });
  f.ctx.ui.custom = async factory => {
    const render = Promise.withResolvers();
    const component = factory({ ...terminal, requestRender() { if (connected) render.resolve(); } }, theme, {}, assert.fail);
    assert.match(component.render(80).join("\n"), /Connecting/);
    component.handleInput("\x1b[A");
    connected = true;
    ready.resolve();
    await render.promise;
    const updated = component.render(80).join("\n");
    assert.match(updated, /Tools via Code Mode/);
    assert.match(updated, /> Gateway/);
    component.dispose();
    return "close";
  };
  await f.cmd.handler("doctor", f.ctx);
  assert.deepEqual(f.notices, []);
  assert.equal(f.log().trim().split("\n").length, 1);
});

test("Pi rechecks idle after confirmation and never reloads on dismissal", async t => {
  const pi = { harness: "pi", environment: "qa", provider: "hep-qa-infra", server: "hepm-qa" };
  const keys = ["\x1b[A", "\r", "l"];
  const f = fixture(t, [keys, ["\x1b"], keys, keys], pi);
  let reloads = 0;
  f.ctx.reload = async () => { reloads++; };
  let idle = true;
  f.ctx.isIdle = () => idle;
  f.confirmations.push(false, { then(resolve) { idle = false; resolve(true); } }, true);
  await f.cmd.handler("doctor", f.ctx);
  await f.cmd.handler("doctor", f.ctx);
  assert.equal(reloads, 0);
  assert.match(f.notices[0], /busy/);
  idle = true;
  await f.cmd.handler("doctor", f.ctx);
  assert.equal(reloads, 1);
});

test("a session switch invalidates a late confirmation", async t => {
  const f = fixture(t, [["v"], ["\r", "\r"]]);
  f.confirmations.push(true, { then(accept) { f.reset(); accept(true); } });
  await f.cmd.handler("workspace", f.ctx);
  assert.doesNotMatch(f.log(), /workspaces use/);
  assert.equal(f.status, undefined);
});
