// The Claude Code panel (plugins/*/hooks/panel.ts, as generated) in a fake mods API. A call the fake does
// not list, such as a model request or a submitted prompt, fails the test even where the panel catches it.
import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { setImmediate as turn } from "node:timers/promises";
import { readLive } from "../src/scripts/claude-live.ts";
import { hepVersion, newerPlugin, summarize, text } from "../src/scripts/panel-state.ts";

const A = "99999999-1111-2222-3333-444444444444", B = "99999999-1111-2222-3333-555555555555";
const C = "88888888-1111-2222-3333-666666666666";
const spaces = [{ id: A, current: true, name: "Studio" }, { id: B, current: false, name: "Studio" }];
const tools = ["mcp__plugin_hep-qa_hepm__authenticate", "mcp__plugin_hep-qa_hepm__complete_authentication"];
let loads = 0;
const problems = [];
afterEach(() => assert.deepEqual(problems.splice(0), []));

async function session({ plugin = "hep-qa", env = {}, files = {}, hep = {}, draft = "", version = "2.1.353", interactive = true, height = 20, width = 76, workspaces = spaces, taken = false } = {}) {
  const { register } = await import(`../plugins/${plugin}/hooks/panel.ts?${++loads}`);
  const environment = plugin === "hep" ? "prod" : "qa";
  const hooks = {}, commands = [], timeouts = [], logs = [], timers = [];
  let open = false, starts = 0, ring, box = draft, switched = false;
  const answers = {
    doctor(args) {
      const checks = [{ id: "cli.session", state: "ok", reason: "credential_present", source: "credential_store" },
        { id: "brain.access", state: "skipped", reason: "approval_required", source: "settings" }, { id: "future.check", state: "private" }];
      if (args.includes("--probe")) {
        checks.push({ id: "cli.workspace", state: "ok", reason: "authenticated", source: "accounts", workspace_id: switched ? B : A });
      }
      return JSON.stringify({ schema_version: 1, harness: "claude-code", environment, observed_at: new Date().toISOString(), checks });
    },
    list: () => JSON.stringify({ env: environment, workspaces: workspaces.map(w => switched ? { ...w, current: w.id === B } : w) }),
    use: () => { switched = true; return ""; },
    version: () => '{"version":"v0.1.15","latest":"v0.1.16","update_available":true,"upgrade_command":"rm -rf private"}',
    ...hep,
  };
  const element = type => props => ({ type, ...props });
  const api = {
    session: { version: async () => ({ version }), model: async () => "claude-test" },
    env: { get: async name => ({ HOME: "/home/u", ANTHROPIC_BASE_URL: "https://gw.llm.qa.hep.dev/", ...env })[name] },
    tool: { list: async () => tools.map(name => ({ name })) },
    clock: { now: async () => Date.now(), after(_, fn) { const timer = { fn, cancel() { timer.fn = undefined; } }; timers.push(timer); return timer; } },
    fs: {
      list: async dir => Object.keys(files).map(path => { assert.ok(path.startsWith(`${dir}/`)); return { name: path.slice(dir.length + 1).split("/")[0] }; }),
      async read(path) { if (!(path in files)) throw new Error("ENOENT"); return files[path]; },
    },
    process: {
      hookEnv: async () => ({ CLAUDE_PLUGIN_DATA: "/data" }),
      async run([file, ...args], { timeoutMs }) {
        commands.push([file, ...args].join(" "));
        timeouts.push(timeoutMs);
        const name = args[0] === "workspaces" ? args[1] : args[0];
        const stdout = await answers[name](args, file);
        return { exitCode: 0, stdout, stderr: "private" };
      },
    },
    command: { async register(spec) { if (taken) throw new Error("taken"); assert.equal(spec.name, plugin); assert.equal(spec.immediate, interactive || undefined); } },
    prompt: { read: async () => ({ text: box, cursor: box.length }), async fill({ text, mode }) { assert.equal(mode, "insert"); box += text; return { isFilled: true }; } },
    ui: {
      log(line, { to } = {}) { if (to !== "debug") logs.push(line); else if (!taken) problems.push(line); },
      invalidate() {},
      resolve: () => Object.fromEntries(["Box", "Button", "Input", "Text"].map(type => [type, element(type)])),
      async open() { open = interactive; return { isPlaced: open }; },
      async close() { open = false; },
      async scroll({ in: id, to }) { assert.deepEqual([id, to], [plugin, "start"]); starts++; return {}; },
      async focus({ key }) { await turn(); if (find(n => n.key === key)) { ring = key; return {}; } return { deny: "not drawn" }; },
    },
  };
  const strict = (target, path) => new Proxy(target, { get(value, name) {
    if (!(name in value)) { problems.push(`unexpected call: ${path}.${String(name)}`); throw new Error("unexpected call"); }
    return typeof value[name] === "object" ? strict(value[name], `${path}.${String(name)}`) : value[name];
  } });
  const $ = strict(api, "$");
  register((name, ...rest) => { hooks[name] = rest.at(-1); return { catch() {} }; });
  const draw = () => hooks["ui.render"]($, { component: "Pane", surface: "terminal", requestId: plugin, props: { bodyColumns: width, scroll: { offset: 0, bodyRows: height } } }, () => undefined);
  const walk = function* (node, shown = true) {
    if (!node) return;
    if (typeof node === "string") { if (shown) yield { type: "string", text: node }; return; }
    const visible = shown && node.display !== "none";
    yield { ...node, shown: visible };
    for (const child of node.children ?? []) yield* walk(child, visible);
  };
  const nodes = () => [...walk(draw())];
  // The pane's lines, top to bottom: each Text of a page is one line, each row Box another.
  const layout = node => typeof node === "string" ? [node] : node.display === "none" ? [] : [
    ...Array(node.marginTop ?? 0).fill(""),
    ...(node.type === "Text" || node.type === "Button" || node.flexDirection === "row" ? [node.children.flatMap(layout).join(" ")] : node.children.flatMap(layout)),
  ];
  const find = match => nodes().find(match);
  await hooks["session.start"]($, { isInteractive: interactive }, async e => e);
  const settle = async () => { for (let i = 0; i < 40; i++) await turn(); };
  return {
    commands, timeouts, logs, nodes, settle, lines: () => layout(draw()),
    run: async (args = "") => { const result = await hooks["command.run"]($, { args }); await settle(); return result; },
    async press(key) { const node = find(n => n.key === key && n.shown); assert.ok(node, `${key} is not drawn`); node.onPress(); await settle(); },
    async type(value) { find(n => n.key === "pick-filter").onInput(value); await settle(); },
    async escape() { const result = await hooks["ui.key"]($, { component: "Pane", key: "escape", requestId: plugin }, () => this.close()); await settle(); return result; },
    async close() { const result = await hooks["ui.close"]($, { id: plugin, origin: { kind: "person" } }, async () => { open = false; return "closed"; }); await settle(); return result; },
    async expire() { for (const timer of timers) timer.fn?.(); await settle(); },
    get screen() { return nodes().filter(n => n.type === "string").map(n => n.text).join("\n"); },
    resize(rows) { height = rows; draw(); return starts; },
    get starts() { return starts; }, get open() { return open; }, get ring() { return ring; }, get draft() { return box; },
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
  assert.match(s.screen, /Not allowed in advance/);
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
    assert.match(s.screen, /No model request\s+or sign-in/);
    assert.equal(s.commands.some(c => c.includes("list")), false, "asked before contacting Accounts");
    await s.press("verify-act");
    await s.press("row-0");
    await s.press("review-act");
    await s.type("5555");
    await s.press(B);
    assert.equal(s.ring, "confirm-back");
    for (const id of [A, B]) assert.ok(s.screen.includes(id), "equal names show their full IDs");
    assert.match(s.screen, /Gateway and hepm keep their own workspace\./);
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

const toConfirm = ["verify", "verify-act", "row-0", "review-act", B, "confirm-act"];

test("a canceled or late switch forgets the workspace and lets nothing else list or switch until it ends", async () => {
  for (const leave of ["escape", "expire", "close"]) {
    const late = Promise.withResolvers();
    const s = await session({ hep: { use: () => late.promise } });
    await s.run("workspace");
    for (const key of toConfirm) await s.press(key);
    await s[leave]();
    if (leave === "close") await s.run("workspace");
    else assert.match(s.screen, /Switch unconfirmed · Check before retrying/);
    const contacts = () => s.commands.filter(c => /workspaces|--probe/.test(c)).length;
    const before = contacts();
    assert.doesNotMatch(s.screen, /44444444|55555555|Verified/, leave);
    for (const stage of ["verify", "row-0"]) {
      await s.press(stage);
      if (stage === "row-0") await s.press("review-act");
      assert.match(s.screen, /Still finishing the last switch \(10 min max\)/, `${leave} ${stage}`);
    }
    assert.equal(contacts(), before, "one switch at a time, across panels");
    late.resolve("");
    await s.settle();
    assert.match(s.screen, /The last switch ended · Verify the workspace/);
    assert.doesNotMatch(s.screen, /44444444|55555555|Verified/, "its result is not claimed");
    for (const key of ["verify", "verify-act"]) await s.press(key);
    assert.match(s.screen, /Verified/);
    assert.equal(switches(s).length, 1);
  }
});

test("the end of a late switch is still said after a page that hid it, until the person moves on", async () => {
  const late = Promise.withResolvers();
  const s = await session({ hep: { use: () => late.promise } });
  await s.run("workspace");
  for (const key of toConfirm) await s.press(key);
  await s.escape();
  await s.press("row-3");
  late.resolve("");
  await s.settle();
  assert.doesNotMatch(s.screen, /The last switch ended/);
  await s.escape();
  assert.match(s.screen, /The last switch ended · Verify the workspace/);
  await s.press("row-3");
  await s.escape();
  assert.doesNotMatch(s.screen, /The last switch ended/);
});

test("the question tells the target from every workspace of its name, not only the current one", async () => {
  const s = await session({ height: 6, width: 44, workspaces: [{ ...spaces[0], name: "Home" }, spaces[1], { id: C, current: false, name: "Studio" }, { id: C.replace("88888888", "77777777"), current: false, name: "Sandbox" }] });
  await s.run("workspace");
  for (const key of toConfirm.slice(0, -1)) await s.press(key);
  assert.match(s.screen.replaceAll("\n", " "), /from Home to Studio · 55555555\?/);
  await s.escape();
  for (const key of ["row-0", "review-act", C.replace("88888888", "77777777")]) await s.press(key);
  assert.match(s.screen.replaceAll("\n", " "), /from Home to Sandbox\?/);
});

test("very long names stay cheap to draw", async () => {
  const s = await session({ width: 44, height: 6, workspaces: [0, 1, 2, 3].map(i => ({ id: i ? `${A.slice(0, -1)}${i}` : A, current: !i, name: `${i} ${"long name ".repeat(100)}${i}` })) });
  await s.run("workspace");
  for (const key of ["verify", "verify-act", "row-0", "review-act", `${A.slice(0, -1)}1`]) await s.press(key);
  const { segment } = Intl.Segmenter.prototype;
  let read = 0;
  Intl.Segmenter.prototype.segment = function (value) { read += value.length; return segment.call(this, value); };
  try { s.lines(); } finally { Intl.Segmenter.prototype.segment = segment; }
  // Characters measured, not milliseconds: reading each name about ten times over is enough.
  assert.ok(read < 60_000, `${read} characters`);
});

test("canceling the check after a switch does not claim that nothing changed", async () => {
  let lists = 0;
  const s = await session({ hep: { list: () => ++lists < 3 ? JSON.stringify({ env: "qa", workspaces: spaces }) : new Promise(() => {}) } });
  await s.run("workspace");
  for (const key of toConfirm) await s.press(key);
  await s.escape();
  assert.match(s.screen, /Switch unverified · Check before retrying/);
  assert.doesNotMatch(s.screen, /44444444|Verified/);
});

test("verifying and canceling again and again leaves one listing", async () => {
  const s = await session({ hep: { list: () => new Promise(() => {}) } });
  await s.run();
  for (const key of ["verify", "verify-act"]) await s.press(key);
  await s.escape();
  for (let i = 0; i < 4; i++) {
    await s.press("verify");
    assert.match(s.screen, /Still finishing the last check \(10 min max\)/);
  }
  assert.equal(s.commands.filter(c => c.includes("workspaces list")).length, 1);
});

test("the picker starts with an empty search each time", async () => {
  const s = await session({ workspaces: [...spaces, { id: C, current: false, name: "Beta" }] });
  await s.run("workspace");
  for (const key of ["verify", "verify-act", "row-0", "review-act"]) await s.press(key);
  await s.type("beta");
  assert.equal(s.nodes().find(n => n.key === B).shown, false);
  await s.escape();
  for (const key of ["row-0", "review-act"]) await s.press(key);
  assert.equal(s.nodes().find(n => n.key === B).shown, true);
});

test("the pane's own close works from an inner page; Esc goes back one level first", async () => {
  const s = await session();
  await s.run();
  await s.press("row-3");
  assert.notEqual(await s.escape(), "closed");
  assert.ok(s.open);
  await s.press("row-3");
  assert.equal(await s.close(), "closed");
  assert.equal(s.open, false);
});

test("Refresh asks for updates again", async () => {
  let version = "v0.1.15";
  const s = await session({ hep: { version: () => JSON.stringify({ version, latest: "v0.1.16", update_available: version !== "v0.1.16" }) } });
  await s.run();
  assert.match(s.screen, /hep v0\.1\.16 available/);
  version = "v0.1.16";
  await s.press("refresh");
  assert.match(s.screen, /hep v0\.1\.16 is current/);
});

test("production finds a newer plugin release in any of the session start's caches", async () => {
  const files = { "/data/startup-a/updates": "1 99.0.1 -\n", "/data/startup-b/updates": "1 99.0.0 -\n", "/data/startup-c/other": "", "/data/sessions/updates": "1 99.9.9 -\n" };
  const s = await session({ plugin: "hep", files });
  await s.run();
  assert.match(s.screen, /Plugin 99\.0\.1 and hep v0\.1\.16/);
  assert.ok(s.commands.includes("hep doctor --harness claude-code --env prod --json"));
  await s.press("row-6");
  await s.press("review-act");
  assert.equal(s.draft, "/plugin update hep@hepos");
});

test("a session on another cloud does not claim hepos Gateway for a leftover base URL", async () => {
  for (const [name, cloud] of [["BEDROCK", "Amazon Bedrock"], ["MANTLE", "Amazon Bedrock"], ["VERTEX", "Google Cloud"], ["ANTHROPIC_GOOGLE_CLOUD", "Google Cloud"], ["FOUNDRY", "Microsoft Foundry"], ["ANTHROPIC_AWS", "Claude Platform on AWS"]]) {
    const s = await session({ env: { [`CLAUDE_CODE_USE_${name}`]: "1" } });
    await s.run();
    assert.ok(s.screen.includes(`Uses ${cloud}`), name);
    await s.press("row-2");
    assert.ok(s.screen.replaceAll("\n", " ").includes(`This session sends claude-test to ${cloud}, not to hepos Gateway.`));
  }
  const off = await session({ env: { CLAUDE_CODE_USE_BEDROCK: "0" } });
  await off.run();
  assert.doesNotMatch(off.screen, /Uses Amazon/);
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
  const older = await session({ version: "2.1.336" });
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

test("a question and its effect come uncut before the buttons in the smallest panes, IDs after them", async () => {
  const long = "Département de l'Ingénierie 世界一長いワークスペース名 — Plateforme & Observabilité 2026";
  const wide = line => [...line.normalize("NFC")].reduce((n, c) => n + (/[\u3000-\u9fff]/.test(c) ? 2 : 1), 0);
  for (const names of [["Studio", "Sandbox"], ["Studio", "Studio"], [long, "Customer Success Workspace Number 1 (Europe)"], [long, long], [`${long} A ${long}`, `${long} B ${long}`]]) {
    // The body Claude Code gives at 48x16, then 48x24, 80x24 and 80x40.
    for (const [width, height] of [[44, 3], [44, 6], [76, 7], [76, 20]]) {
      const s = await session({ width, height, workspaces: spaces.map((w, i) => ({ ...w, name: names[i] })) });
      const where = `${width}x${height} ${names.map(n => n.slice(0, 9))}`;
      await s.run("workspace");
      await s.press("row-0");
      await s.press("review-act");
      const asked = s.lines().findIndex(line => line.includes("[ Verify ]"));
      assert.ok(asked < height && s.lines().slice(0, asked).includes("Verify QA workspace access?"), where);
      if (height > 3) assert.ok(s.lines().slice(0, asked).join(" ").includes("Read Accounts memberships and CLI-managed Gateway access. No model request or sign-in."), where);
      for (const key of ["verify-act", "row-0", "review-act", B]) await s.press(key);
      const lines = s.lines(), buttons = lines.findIndex(line => line.includes("[ Cancel ]"));
      assert.ok(lines.every(line => wide(line) <= width), where);
      assert.match(lines[buttons], /\[ Switch every QA terminal \]/);
      assert.ok(buttons < height, `${where}: buttons on line ${buttons + 1}`);
      const above = lines.slice(0, buttons).join(" ");
      assert.match(above, /Switch every QA CLI terminal from .+ to .+\?/, where);
      const effect = lines.indexOf("Gateway and hepm keep their own workspace.");
      assert.equal(effect, height === 3 ? buttons + 1 : buttons - (height === 20 ? 2 : 1), where);
      const alike = names[0] === names[1] || height === 3 && names[0].length > 100;
      if (alike) assert.match(above, /44444444 to .*55555555\?/, where);
      if (names[0] === "Studio" && !alike) assert.match(above, /from Studio to Sandbox\?/);
      const details = lines.slice(buttons).join("");
      for (const id of [A, B]) assert.ok(details.includes(id) && !above.includes(id), where);
      assert.equal(s.ring, "confirm-back");
    }
  }
});

test("each page, and a resized pane, opens on its first line; a redraw leaves the scroll alone", async () => {
  const s = await session({ height: 6 });
  await s.run("workspace");
  await s.press("row-0");
  s.lines();
  const reviewed = s.starts;
  await s.press("review-act");
  assert.equal(s.starts, reviewed + 1);
  assert.equal(s.resize(6), reviewed + 1);
  assert.equal(s.resize(3), reviewed + 2);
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
  assert.ok(s.screen.replace(/\s/g, "").includes(`To ${name} (${B})`.replace(/\s/g, "")));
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
  assert.equal(rows[5].value, "Allowed in your settings");
  assert.match(rows[5].detail, /^Your user settings allow Brain reads\. Project or organization rules can differ\./, "only what the check proves");
  assert.equal(rows[6].command, "/plugin update hep@hepos");
  assert.match(rows[6].detail, /plugin update needs \/reload-plugins\. Settings that hep changes do not/);
});

test("text from outside keeps no control sequence", () => {
  assert.equal(text("\x1b[31mred\x1b]8;;https://x\x07link\x1b\\ \u202eend\n\x9b1m"), "redlink  end");
});
