// /{{plugin}} in Claude Code: a panel that shows what hep and this session report, and one next repair,
// without a model turn. Optional: where mods are off, Claude Code skips this file and the rest of
// the plugin works. Claude Code reads $ calls from the source, so $ is never stored or renamed.
import type { EngineInterface, EventOf, On } from "claude-code";
import { readLive } from "../scripts/claude-live.ts";
import {
  conflicted, directory, firstRow, fit, flags, forget, graphemes, hepCommands, hepVersion, newerPlugin, sameChoice, sections, summarize, summary,
  switchDetail, switchEffect, switchQuestion, switchTitle, verified, verifyQuestion, wrap, type Live, type Row, type Screen, type Target, type Updates, type Workspace,
} from "../scripts/panel-state.ts";
import { doctor, readReport, type Report, type Result } from "../scripts/report.ts";

const PANE = "{{plugin}}";
const pane = { id: PANE, title: "hepos", focus: true, closeOnEscape: true, rows: 20, columns: 64 } as const;
const target: Target = { harness: "claude-code", environment: "{{env}}", provider: "{{provider}}", server: "{{hepm}}", plugin: "{{plugin}}" };
const gateways = { prod: "{{gateway_prod}}", qa: "{{gateway_qa}}" };
{{#if versioned}}
const loaded: string | undefined = "{{version}}";
{{else}}
const loaded: string | undefined = undefined;
{{/if}}
const usage = `/{{plugin}} [${sections.join(" | ")}]`;
const unavailable = `Panel unavailable. Terminal: hep doctor ${flags(target)}`;

type Stage = "list" | "review" | "verify" | "pick" | "confirm";
interface Panel {
  section: string;
  stage: Stage;
  focus: number;
  query: string;
  // The running check. A result whose check is no longer this one is dropped.
  check?: { label: string; canceled: string };
  notice?: string;
  report?: Report;
  live?: Live;
  workspaces?: Workspace[];
  updates: Updates;
  choice?: Workspace;
  // The page and pane size drawn last.
  drawn?: string;
}
// The first Claude Code whose buttons can hold a row. Older ones get the summary as text.
const drawable = "2.1.337";
let panel: Panel | undefined;
let interactive = false;
// hep may still be storing a sign-in or a workspace after a panel stopped waiting for it, so nothing
// else lists or switches until it ends, in this panel or the next. Claude Code ends it at ten minutes.
let running: "check" | "switch" | undefined;
// Such a switch ended. Said on the list until the person moves on from there.
let ended = false;
const finishing = () => running && `Still finishing the last ${running} (10 min max)`;

// Nothing awaits a press or a check. The error itself goes to the debug log only.
function attempt($: EngineInterface, p: Panel, work: Promise<unknown>) {
  void work.catch(error => {
    $.ui.log(String(error), { to: "debug" });
    p.check = undefined;
    p.notice = unavailable;
    $.ui.invalidate("ui.render");
  });
}

// Claude Code kills a command at its deadline, two seconds after SIGTERM, and hep may be storing a
// sign-in that Accounts already rotated. So stop waiting instead: hep has bounds of its own.
async function hep($: EngineInterface, { args, timeout }: { args: string[]; timeout: number }, alone?: typeof running, awaited = () => true): Promise<Result> {
  const run = async (): Promise<Result> => {
    for (const file of ["hep", `${await $.env.get("HOME")}/.local/bin/hep`]) {
      try {
        const { exitCode, stdout } = await $.process.run([file, ...args], { timeoutMs: 600_000 });
        return { code: exitCode, stdout };
      } catch (error) {
        // Only a missing file permits a second attempt.
        if (!String(error).includes("ENOENT")) return { code: -2, stdout: "" };
      }
    }
    return { code: -1, stdout: "" };
  };
  if (alone) running = alone;
  return new Promise(resolve => {
    const timer = $.clock.after(timeout, () => resolve({ code: -2, stdout: "" }));
    void run().catch(() => ({ code: -2, stdout: "" })).then(result => {
      timer.cancel();
      if (alone) {
        running = undefined;
        // Nobody waited for this one: say that it ended, not what it did.
        if (alone === "switch" && !awaited()) ended = true;
        $.ui.invalidate("ui.render");
      }
      resolve(result);
    });
  });
}

// Claude Code sends its models here instead, whatever ANTHROPIC_BASE_URL says.
async function provider($: EngineInterface) {
  const names = ["Amazon Bedrock", "Amazon Bedrock", "Google Cloud", "Google Cloud", "Microsoft Foundry", "Claude Platform on AWS"];
  const flags = await Promise.all([
    $.env.get("CLAUDE_CODE_USE_BEDROCK"), $.env.get("CLAUDE_CODE_USE_MANTLE"), $.env.get("CLAUDE_CODE_USE_VERTEX"),
    $.env.get("CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD"), $.env.get("CLAUDE_CODE_USE_FOUNDRY"), $.env.get("CLAUDE_CODE_USE_ANTHROPIC_AWS"),
  ]);
  return names[flags.findIndex(flag => /^(?:1|true|yes|on)$/i.test(flag ?? ""))];
}

async function read($: EngineInterface, probe: boolean) {
  const request = doctor(target, probe);
  const started = await $.clock.now();
  const report = readReport(await hep($, request), target, probe, started);
  const [cloud, baseUrl, model, tools] = await Promise.all([provider($), $.env.get("ANTHROPIC_BASE_URL"), $.session.model(), $.tool.list()]);
  return { report, live: readLive({ cloud, baseUrl, model, tools: tools.map(tool => tool.name) }, target, gateways, report) };
}

async function list($: EngineInterface) {
  const { code, stdout } = await hep($, hepCommands.list(target.environment), "check");
  return code === 0 ? directory(stdout, target.environment) : undefined;
}

function start($: EngineInterface, p: Panel, label: string, canceled = "Canceled · Nothing changed") {
  const check = p.check = { label, canceled };
  p.stage = "list";
  p.notice = undefined;
  void focus($, p.report ? `row-${p.focus}` : "back");
  return () => panel === p && p.check === check;
}

async function refresh($: EngineInterface, p: Panel, probe = false, expected?: string, failed?: string) {
  if (probe && running) return showList($, p);
  const current = start($, p, probe ? "Verifying workspace access…" : "Checking hep and this session…",
    expected || failed ? "Switch unverified · Check before retrying" : undefined);
  // Listing can renew CLI access. Doctor only probes the cached grant.
  const values = probe ? await list($) : undefined;
  if (!current()) return;
  const { report, live } = await read($, probe);
  if (!current()) return;
  const outcome = probe ? verified(report, values, expected) : {};
  const first = !p.report;
  Object.assign(p, { report, live, workspaces: outcome.workspaces });
  const { rows } = screen(p)!;
  await showList($, p, outcome.notice ?? failed, first || conflicted(rows) ? firstRow(p.section, rows, live) : p.focus);
}

function findUpdates($: EngineInterface, p: Panel) {
  void readUpdates($, p).catch(error => $.ui.log(String(error), { to: "debug" }));
}

async function readUpdates($: EngineInterface, p: Panel) {
  const updates: Updates = { ...hepVersion(await hep($, hepCommands.version)), plugin: loaded };
  if (loaded) {
    const { CLAUDE_PLUGIN_DATA: data } = await $.process.hookEnv();
    for (const { name } of await $.fs.list(data)) {
      if (!name.startsWith("startup-")) continue;
      const cached = await $.fs.read(`${data}/${name}/updates`).catch(() => "");
      updates.newPlugin = newerPlugin(updates.newPlugin ?? loaded, cached) ?? updates.newPlugin;
    }
  }
  p.updates = updates;
  $.ui.invalidate("ui.render");
}

async function switchWorkspace($: EngineInterface, p: Panel, before: Workspace[], choice: Workspace) {
  if (running) return showList($, p);
  const current = start($, p, "Rechecking selection…");
  const fresh = await list($);
  if (!current()) return;
  if (!sameChoice(before, fresh, choice)) {
    p.workspaces = undefined;
    return showList($, p, "Selection changed · Verify again", 0);
  }
  const unconfirmed = "Switch unconfirmed · Check before retrying";
  // From here on, whatever happens, only a new verification says which workspace is current.
  Object.assign(p, { workspaces: undefined, report: p.report && forget(p.report) });
  const switching = start($, p, "Switching CLI workspace…", unconfirmed);
  const { code } = await hep($, hepCommands.use(target.environment, choice.id), "switch", switching);
  if (!switching()) return;
  if (running) return showList($, p, unconfirmed);
  await refresh($, p, true, code === 0 ? choice.id : undefined, code === 0 ? undefined : unconfirmed);
}

// Moves the keyboard to a control once it is drawn. Refused while the person types elsewhere: then
// it stays there.
async function focus($: EngineInterface, key: string) {
  $.ui.invalidate("ui.render");
  await $.ui.focus({ requestId: PANE, key }).catch(error => $.ui.log(String(error), { to: "debug" }));
}

// Each stage has keys of its own: focus must wait for the new page, not find the old one's button.
function go($: EngineInterface, p: Panel, stage: Stage, control: "act" | "back" | "filter") {
  if (running && (stage === "verify" || stage === "pick")) return showList($, p);
  if (stage === "pick") p.query = "";
  if (p.stage === "list") ended = false;
  p.stage = stage;
  p.notice = undefined;
  return focus($, `${stage}-${control}`);
}

function showList($: EngineInterface, p: Panel, notice?: string, row = p.focus) {
  Object.assign(p, { stage: "list", check: undefined, notice, focus: row });
  return focus($, `row-${row}`);
}

function back($: EngineInterface, p: Panel) {
  return showList($, p, p.check?.canceled ?? (p.stage === "pick" || p.stage === "confirm" ? "Canceled · CLI workspace unchanged" : undefined));
}

async function prepare($: EngineInterface, p: Panel, command: string) {
  const { text } = await $.prompt.read();
  // insert, not replace: a draft typed since the read survives too.
  const filled = !text && (await $.prompt.fill({ text: command, mode: "insert" })).isFilled;
  if (filled) return close($);
  return showList($, p, text ? `Draft kept · Run ${command} separately` : `Run ${command} in the prompt`);
}

async function close($: EngineInterface) {
  panel = undefined;
  await $.ui.close({ id: PANE });
}

function screen({ report, live, workspaces, updates, section }: Panel): Screen | undefined {
  if (!report || !live) return;
  const result = summarize(target, report, live, workspaces, updates);
  if (section === "setup") result.title = "hepos · Setup";
  return result;
}

// At most this many: a symbol that some terminals draw wide counts as two.
const cells = (s: string) => graphemes(s).reduce((n, g) => n + (/^[\0-\u10ff\u2000-\u25ff]/.test(g) ? 1 : 2), 0);

function draw($: EngineInterface, e: EventOf["ui.render"] & { component: "Pane" }, p: Panel) {
  const { Box, Button, Input, Text } = $.ui.resolve(e);
  const { bodyColumns: width, scroll: { bodyRows: height } } = e.props;
  const compact = width < 57;
  // A pane keeps its scroll across pages and resizes: a question must open on its first line.
  const drawn = `${p.stage} ${width}x${height}`;
  if (p.drawn !== drawn) {
    p.drawn = drawn;
    void $.ui.scroll({ in: PANE, to: "start" }).catch(error => $.ui.log(String(error), { to: "debug" }));
  }
  const env = target.environment.toUpperCase();
  const line = (children: string, props = {}) => Text({ wrap: "wrap", ...props, children: [children] });
  // A Box inside makes the terminal mark the focused button with a bar, which no-colour terminals show too.
  const terminal = e.surface === "terminal";
  const button = (key: string, label: string, onPress: () => Promise<unknown>, hotkey?: string) => Button({
    key, label, plain: true, onPress: () => attempt($, p, onPress()), ...(hotkey && { hotkey }),
    children: [Box({ children: [Text({ children: [terminal && !hotkey ? `[ ${label} ]` : label] })] })],
  });
  type Line = ReturnType<typeof line> | ReturnType<typeof button> | ReturnType<typeof Input> | ReturnType<typeof Box>;
  const across = (children: Line[], props = {}) => Box({ flexDirection: "row", columnGap: 2, ...props, children });
  // Hidden, not left out: the keyboard visits controls in the order they were first drawn.
  const hideable = (shown: boolean, children: Line[]) => Box({ flexDirection: "column", display: shown ? "flex" : "none", children });
  const view = screen(p);
  const scope = `Claude Code · ${env}`;
  const head = (title: string) => across([
    Text({ bold: true, color: "claude", children: [title] }),
    Text({ dimColor: true, wrap: "truncate-end", children: ["─".repeat(Math.max(0, width - title.length - scope.length - 2))] }),
    Text({ dimColor: true, children: [scope] }),
  ], { columnGap: 1 });
  // What a page asks and what that does come before its buttons, uncut; details follow and scroll. The
  // lead gets the most cells its names may take. In a pane too short for all three, the effect comes last.
  const page = (title: string, lead: (room: number) => string, effect: string, buttons: Line[], details: string[] = []) => {
    const split = (s: string) => wrap(s, width, cells);
    const effects = split(effect), rest = details.flatMap(split);
    const most = Math.max(2, height - 1 - effects.length);
    let question = split(lead(width * most));
    if (question.length > most) {
      // Halve the range: one cell at a time is slow for long names.
      question = split(lead(1));
      for (let low = 1, high = width * most; high - low > 1;) {
        const room = (low + high) >> 1, shorter = split(lead(room));
        if (shorter.length > most) high = room;
        else { low = room; question = shorter; }
      }
    }
    const needed = question.length + effects.length + 1;
    const tall = needed + 2 + (rest.length ? rest.length + 1 : 0) <= height;
    const consequence = effects.map(s => line(s));
    return Box({ flexDirection: "column", children: [
      ...(tall ? [head(title)] : []), ...question.map(s => line(s, { bold: true })),
      ...(needed <= height ? consequence : []), across(buttons, { marginTop: tall ? 1 : 0 }), ...(needed <= height ? [] : consequence),
      ...(rest.length ? [Box({ flexDirection: "column", marginTop: tall ? 1 : 0, children: rest.map(s => line(s, { dimColor: true })) })] : []),
    ] });
  };
  const cancel = button(`${p.stage}-back`, p.stage === "review" ? "Back" : "Cancel", () => back($, p));

  const row = view?.rows[p.focus];
  if (row && p.stage === "review") {
    const act = row.command ? button(`${p.stage}-act`, `Prepare ${cells(row.command) > 12 ? "command" : row.command}`, () => prepare($, p, row.command!)) :
      row.action === "Switch" ? button(`${p.stage}-act`, "Choose a workspace", () => go($, p, "pick", "filter")) :
      row.action === "Verify" ? button(`${p.stage}-act`, "Verify", () => go($, p, "verify", "act")) : undefined;
    return page(row.label, room => fit(row.value, room, cells), row.detail, act ? [act, cancel] : [cancel], row.evidence);
  }
  if (p.stage === "verify") {
    const { title, detail } = verifyQuestion(target.environment);
    return page("Verify", () => title, detail, [button(`${p.stage}-act`, "Verify", () => refresh($, p, true)), cancel]);
  }
  const from = p.workspaces?.find(w => w.current);
  if (p.workspaces && p.stage === "pick") {
    const needle = p.query.trim().toLowerCase();
    const others = p.workspaces.filter(w => !w.current);
    const found = others.filter(w => `${w.name} ${w.id}`.toLowerCase().includes(needle));
    const tall = height >= 10;
    const shown = found.slice(0, Math.max(1, Math.min(6, height - (tall ? 5 : 2))));
    return Box({ flexDirection: "column", children: [
      ...(tall ? [head(switchTitle(target.environment))] : []),
      Input({
        key: "pick-filter", label: tall ? "Search" : `Switch ${env} CLI to`, placeholder: "Name or ID", value: "", submitLabel: "first match",
        onInput: value => { p.query = value; $.ui.invalidate("ui.render"); },
        onSubmit: () => { if (shown[0]) void focus($, shown[0].id); },
      }),
      ...others.map(w => hideable(shown.includes(w), [Button({
        key: w.id, plain: true, label: `${w.name} · ${w.id}`, onPress: () => { p.choice = w; attempt($, p, go($, p, "confirm", "back")); },
        children: [across([
          Text({ wrap: "truncate-middle", children: [w.name] }),
          Box({ flexShrink: 0, children: [Text({ dimColor: true, children: [w.id.slice(-8)] })] }),
        ])],
      })])),
      ...(found.length > shown.length ? [line(`${found.length - shown.length} more. Search by name or ID.`, { dimColor: true, wrap: "truncate-end" })] :
        found.length ? [] : [line("No matches")]),
      ...(tall ? [across([cancel], { marginTop: 1 })] : []),
    ] });
  }
  if (p.workspaces && from && p.choice && p.stage === "confirm") {
    const before = p.workspaces, choice = p.choice;
    // Longer names are shortened once here, not in every measurement. The details keep them whole.
    const short = before.map(w => ({ ...w, name: fit(w.name, 160, cells) }));
    return page(switchTitle(target.environment), room => switchQuestion(target.environment, short, choice, room, cells), switchEffect,
      [cancel, button(`${p.stage}-act`, `Switch every ${env} terminal`, () => switchWorkspace($, p, before, choice))],
      switchDetail(target.environment, from, choice).slice(0, 2));
  }

  const notice = p.check?.label ?? (ended ? "The last switch ended · Verify the workspace" : p.notice ?? finishing());
  const all = view?.rows ?? [];
  const indent = compact ? 3 : 12;
  const detail = row ? [row.detail, ...(compact ? [row.action] : [])] : [];
  const wanted = detail.reduce((n, s) => n + wrap(s, width - indent, cells).length, 0);
  const tall = 3 + (notice ? 1 : 0) + all.length + wanted <= height;
  // In a short pane, draw the rows next to the active one: Up and Down move only while everything fits.
  const status = tall || height >= 5;
  const left = height - (status ? 1 : 0) - (notice ? 1 : 0);
  const room = tall ? wanted : Math.max(0, Math.min(wanted, left - 3));
  const count = tall ? all.length : Math.max(1, left - room);
  const top = Math.max(0, Math.min(p.focus - 1, all.length - count));
  const rows = all.map((item, i) => {
    const active = i === p.focus;
    const cell = across([
      Box({ width: 11, flexShrink: 0, children: [Text({ bold: active, dimColor: !active, children: [item.label] })] }),
      Box({ flexGrow: 1, flexShrink: 1, children: [Text({ bold: active, wrap: "truncate-middle", ...(item.warning && { color: "warning" }), children: [item.value] })] }),
      ...(compact ? [] : [Box({ flexShrink: 0, marginLeft: 1, children: [Text({ dimColor: !active, children: [item.action] })] })]),
    ], { columnGap: 0, width: width - 1 });
    const review = () => { p.focus = i; return go($, p, "review", item.command || item.action === "Switch" || item.action === "Verify" ? "act" : "back"); };
    const text = room === wanted ? detail.map((s, n) => line(s, { dimColor: !n })) : [line(item.detail, { dimColor: true, wrap: "truncate-end" })];
    return hideable(i >= top && i < top + count, [
      Button({ key: `row-${i}`, plain: true, label: `${item.label}: ${item.value}`, children: [cell], onPress: () => attempt($, p, review()) }),
      ...(active && room ? [Box({ paddingLeft: indent, flexDirection: "column", children: text })] : []),
    ]);
  });
  const controls = p.check ? [button("back", "Cancel", () => p.report ? back($, p) : close($))] : [
    button("verify", "Verify", () => go($, p, "verify", "act"), "v"),
    button("refresh", "Refresh", () => { findUpdates($, p); return refresh($, p); }, "r"),
  ];
  const hint = !tall ? `hepos · ${compact ? env : scope}` : !terminal ? "" : compact ? "Enter Review  Esc Close" : "↑↓ Move  Enter Review  Esc Close";
  return Box({ flexDirection: "column", children: [
    ...(tall ? [head(view?.title ?? "hepos")] : []),
    ...(notice ? [line(notice, { wrap: "truncate-end", ...(p.check ? { dimColor: true } : { color: "warning" }) })] : []),
    ...rows,
    ...(status ? [across([...controls, Text({ dimColor: true, wrap: "truncate-end", children: [hint] })], { marginTop: tall ? 1 : 0 })] : []),
  ] });
}

export function register(on: On) {
  on("session.start", async ($, e, next) => {
    interactive = e.isInteractive;
    // A reload keeps the old module's panel open with nothing to draw it.
    await $.ui.close({ id: PANE });
    // Taken by a command of the person's own: theirs stays.
    await $.command.register({
      name: "{{plugin}}", description: "Check and repair hepos · " + target.environment.toUpperCase(),
      argumentHint: `[${sections.join(" | ")}]`, ...(interactive && { immediate: true }),
    }).catch(error => $.ui.log(String(error), { to: "debug" }));
    return next(e);
  });

  on("command.run", { command: "{{plugin}}" }, async ($, e) => {
    // A transcript line of a mod is never sent to the model; a headless run prints only the text.
    const say = (text: string) => {
      if (!interactive) return { text, isTextDisplayOnly: true as const };
      for (const line of text.split("\n")) $.ui.log(line);
      return {};
    };
    const section = e.args.trim().toLowerCase() || "doctor";
    if (!sections.includes(section)) return say(usage);
    try {
      const { version } = await $.session.version();
      const old = version.localeCompare(drawable, "en", { numeric: true }) < 0;
      const p: Panel = { section, stage: "list", focus: 0, query: "", updates: {} };
      if (!old) panel = p;
      if (!old && (await $.ui.open(pane)).isPlaced) {
        attempt($, p, refresh($, p));
        findUpdates($, p);
        return {};
      }
      await close($);
      const { report, live } = await read($, false);
      return say(summary(summarize(target, report, live)) + (old ? `\nThe panel needs Claude Code ${drawable} or later.` : ""));
    } catch (error) {
      $.ui.log(String(error), { to: "debug" });
      return say(unavailable);
    }
  });

  // The detail follows the keyboard.
  on("ui.focus", async ($, e, next) => {
    const moved = await next(e);
    const row = /^row-(\d)$/.exec(e.element ?? "");
    if (panel && e.requestId === PANE && !moved.deny && row) {
      panel.focus = Number(row[1]);
      $.ui.invalidate("ui.render");
    }
    return moved;
  }).catch(($, e, next) => next(e));

  // Esc goes back one level. On the list it is Claude Code's, which closes the pane, as the pane's own
  // mark and key do from every page.
  on("ui.key", { component: "Pane", key: "escape" }, ($, e, next) => {
    if (e.requestId !== PANE || !panel?.report || !panel.check && panel.stage === "list") return next(e);
    attempt($, panel, back($, panel));
    return {};
  });

  on("ui.close", ($, e, next) => {
    if (e.id === PANE) panel = undefined;
    return next(e);
  });

  on("ui.render", { component: "Pane" }, ($, e, next) => e.requestId === PANE && panel ? draw($, e, panel) : next(e));
}
