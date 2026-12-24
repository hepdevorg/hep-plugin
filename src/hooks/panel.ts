// /{{plugin}} in Claude Code: the panel omp and Pi have, drawn in a pane of Claude Code's own. Optional: where mods
// are off, Claude Code skips this file and the rest of the plugin works. Claude Code reads $ calls from the source,
// so $ is never stored or renamed.
import type { EngineInterface, EventOf, On, RenderSurface } from "claude-code";
import { after, brainProject, claudeActions, claudeCheckout, claudeExtra, copy, startHep, unfinished, type Session } from "../scripts/claude-host.ts";
import { deferred, hepTools } from "../scripts/hep-tools.ts";
import { brandName, inks, type Role, type Span } from "../scripts/ink.ts";
import { layout, matching, wording, type Address, type Layout, type Model, type Page, type Row } from "../scripts/panel-layout.ts";
import { graphemes, sections } from "../scripts/panel-state.ts";
import { createPanel, type PanelContext } from "../scripts/panel-steps.ts";

const PANE = "{{plugin}}";
const pane = { id: PANE, title: "hepos", focus: true, closeOnEscape: true, rows: 28, columns: 72 } as const;
const target = { harness: "claude-code" as const, environment: "{{env}}" as const, provider: "{{provider}}", server: "{{hepm}}", plugin: "{{plugin}}" };
const gateways = { prod: "{{gateway_prod}}", qa: "{{gateway_qa}}" };
{{#if versioned}}
const loaded: string | undefined = "{{version}}";
{{else}}
const loaded: string | undefined = undefined;
{{/if}}
// The first Claude Code this was tested on. The one before it gives the facts as text. Older ones cannot start hep.
const drawable = "2.1.337", readable = "2.1.336";

// Claude Code gives no width, so this follows Unicode: wide letters and emoji take two cells.
const wide = /^(?:\p{Emoji_Presentation}|[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}])|\ufe0f/u;
const cells = (s: string) => /^[ -~]*$/.test(s) ? s.length : graphemes(s).reduce((n, g) => n + (wide.test(g) ? 2 : 1), 0);

// What the panel's colors are called in Claude Code's themes. The brand's green is not one of them.
const colors: Record<Exclude<Role, "hepos">, string> = { focus: "suggestion", quiet: "inactive", faint: "subtle", rule: "subtle", ok: "success", warn: "warning", bad: "error", byok: "ide" };
const green: Record<string, string> = { dark: "#86d489", "dark-daltonized": "#86d489", light: "#008e32", "light-daltonized": "#008e32" };

interface Shown { model: Model; screen: Layout; brand: string; page?: Page; scrolled: string; surface: RenderSurface; low: boolean; settled: boolean; below: number; columns: number; alone: boolean; close(): void }
let shown: Shown | undefined;
let drawn = deferred<void>();
let interactive = false;

// Draws in the open pane until the panel or the person closes it.
async function show($: EngineInterface): Promise<(model: Model, signal: AbortSignal) => Promise<void>> {
  const [themes, all, type, lang, none, term, { platform }] = await Promise.all([$.config.list(), $.env.get("LC_ALL"), $.env.get("LC_CTYPE"), $.env.get("LANG"), $.env.get("NO_COLOR"), $.env.get("TERM"), $.session.info()]);
  const theme = themes.find(row => row.key === "theme")?.value;
  const plain = { fg: (_: string, s: string) => s, bold: (s: string) => s };
  const ink = inks(plain, { LC_ALL: all, LC_CTYPE: type, LANG: lang, NO_COLOR: none, TERM: term }, platform === "linux" || platform === "wsl" ? "linux" : platform);
  return (model, signal) => new Promise<void>(resolve => {
    const close = () => {
      if (shown?.model === model) shown = undefined;
      model.render = () => {};
      resolve();
      void $.ui.close({ id: PANE }).catch(() => {});
    };
    model.render = () => {
      // An address below the panel needs the lines that the panel has.
      const low = model.page?.address?.shown === "below";
      if (shown?.model === model && shown.low !== low) {
        shown.low = low;
        shown.settled = false;
        void $.ui.open({ ...pane, rows: low ? 3 : pane.rows }).catch(() => {});
      }
      $.ui.invalidate("ui.render");
    };
    model.close = close;
    signal.addEventListener("abort", close, { once: true });
    // A theme that follows the terminal tells neither light nor dark. Its own green is readable on both.
    shown = { model, screen: layout(cells, ink), brand: green[String(theme)] ?? "success", scrolled: "", surface: "terminal", low: false, settled: false, below: 0, columns: 80, alone: false, close };
    drawn.resolve();
    model.render();
  });
}

function draw($: EngineInterface, e: EventOf["ui.render"] & { component: "Pane" }, now: Shown) {
  const { Box, Button, Input, Link, Text } = $.ui.resolve(e);
  const { bodyColumns: width, scroll: { bodyRows: height } } = e.props;
  const { model, screen, brand } = now, { page } = model, terminal = e.surface === "terminal", address = page?.address;
  now.surface = e.surface;
  // The lines below a pane above the prompt are known once that pane is low.
  if (now.low && !now.settled && (height <= 3 || !terminal || e.props.placement === "dock")) {
    now.settled = true;
    model.render();
  }
  // What Claude Code can spare below the panel once that is low: half of the window, less the prompt and the
  // low panel. The band below says it exactly, once it is drawn.
  now.below = e.viewport?.isFullscreen ? Math.floor(e.viewport.rows / 2) - (e.props.placement === "dock" ? 7 : 14) : Infinity;
  now.columns = e.viewport?.columns ?? 80;
  if (e.props.placement === "full") {
    now.alone = true;
    // Here only Esc works, and no key reaches the panel.
    return Box({ flexDirection: "column", children: (address?.shown === "alone" ? [page?.head ?? "", " ", "Open the address below.", " "] : [page?.head ?? wording(model.hub.notice)[0] ?? model.hub.headline, " ", "Esc Back"])
      .map(s => Text({ children: [s] })).concat(address?.shown === "alone" ? [Text({ children: [Link({ href: address.url })] })] : []) });
  }
  if (now.alone) {
    // Back from there, and the keys are in the prompt.
    now.alone = false;
    if (address) address.shown = undefined;
    void $.ui.open(pane).catch(() => {});
    model.render();
  }
  // A pane keeps its scroll across pages and sizes: each has to open on its first line.
  const size = `${width}x${height}`;
  if (now.page !== page || now.scrolled !== size) {
    now.page = page;
    now.scrolled = size;
    void $.ui.scroll({ in: PANE, to: "start" }).catch(() => {});
  }
  const spans = (line: Span[]) => line.flatMap(([text, role, strong]) => text.split(brandName).flatMap((s, i) => s ? [Text({
    ...(strong && { bold: true }), ...(i % 3 === 2 || role === "hepos" ? { color: brand } : role ? { color: colors[role] } : {}), children: [s],
  })] : []));
  const press = (id: string) => () => {
    if (!page) { model.focus = id; return model.act(id); }
    page.done(id);
  };
  const button = (key: string, label: string, onPress: () => void, children = [Text({ children: [label] })]) => Button({ key, label, plain: true, onPress, children });
  const line = (row: Row, i: number) => {
    if (row.choices) return Box({ flexDirection: "row", columnGap: 2, children: row.choices.map(({ id, label, on }) =>
      button(`choice-${id}`, label, press(id), [Text({ ...(on && { bold: true, color: colors.focus }), children: [`${on ? "›" : " "} ${label}`] })])) });
    if (row.search && !terminal && page) return Input({ key: "search", label: "Search", value: "", onInput: value => { page.filter = value; page.index = 0; model.render(); }, onSubmit: () => page.done(matching(page)[page.index ?? 0]?.id) });
    const label = row.line.map(([s]) => s).join("").trim();
    return Box({ key: `line-${i}`, children: row.id !== undefined ? [button(`row-${row.id}`, label || "Choose", press(row.id), spans(row.line))] : row.line.length ? spans(row.line) : [Text({ children: [" "] })] });
  };
  // Another app has no keys for these. In the terminal the last line names the keys.
  const extra = terminal ? [] : page ? [...(page.spending ? page.options ?? [] : []).map(o => button(`choice-${o.id}`, o.label, press(o.id))), ...(address ? [button("show", address.shown ? "Hide address" : "Show address", () => void reveal($, now, address)), ...(address.copied ? [button("copy", "Copy again", () => address.copy())] : [])] : []),
    button("back", page.busy ? "Cancel" : "Back", () => page.done())]
    : [button("details", "Details", () => model.more(model.focus)), button("refresh", "Refresh", () => model.refresh())];
  return Box({ flexDirection: "column", children: [...screen.pane(model, width, height).map(line),
    // Only a press may ask for the whole window. A key that the panel takes itself is none, so a hidden button has it.
    ...(terminal && address ? [Box({ display: "none", children: [Button({ key: "show", label: "Show address", plain: true, hotkey: "a", onPress: () => reveal($, now, address) })] })] : []),
    ...(extra.length ? [Box({ flexDirection: "row", columnGap: 2, children: extra })] : [])] });
}

// Below the panel's frame, or alone in the window where there is no room for all of it: never a part, never the frame.
async function reveal($: EngineInterface, now: Shown, address: Address) {
  const { model } = now, at = () => model.page?.address === address ? address.shown : undefined;
  if (address.shown === "below") address.shown = undefined;
  else if (!address.shown && now.below > Math.ceil(address.url.length / (now.columns - 5))) address.shown = "below";
  else address.shown = "alone";
  model.render();
  if (address.shown === "below") await after($, 300);
  // The band can have refused meanwhile.
  if (!at() || at() === "below") return;
  address.shown = "alone";
  await $.ui.open({ id: PANE, title: pane.title, focus: true, placement: "full" }).catch(() => {});
  await after($, 300);
  if (at() !== "alone" || now.alone) return;
  address.shown = "nowhere";
  model.render();
}

// The keys omp's panel has. Those not named here are Claude Code's, such as the pane's own scrolling.
function key(now: Shown, name: string, shift = false): boolean {
  const { model } = now, { page, hub } = model;
  const step = name === "down" || (name === "tab" && !shift) ? 1 : name === "up" || name === "tab" ? -1 : 0;
  if (page) {
    if (name === "escape" || (name === "left" && page.filter === undefined && !page.options?.some(o => o.id === "no"))) { page.done(); return true; }
    if (page.address && name === "c") { page.address.copy(); return true; }
    if (page.address && name === "a") return false;
    // Tab never leaves the choices: Claude Code would highlight one that Enter does not choose.
    if (page.busy) return name === "tab";
    const options = matching(page), by = step || (page.filter === undefined && page.options?.some(o => o.id === "no") ? name === "right" ? 1 : name === "left" ? -1 : 0 : 0);
    if (by && options.length > 1) page.index = ((page.index ?? 0) + by + options.length) % options.length;
    else if (name === "return") page.done(options[page.index ?? 0]?.id);
    else if (page.filter === undefined || by) return name === "tab";
    else {
      if (name === "backspace") page.filter = graphemes(page.filter).slice(0, -1).join("");
      else if (name === "space") page.filter += " ";
      else if (graphemes(name).length === 1) page.filter = (page.filter + name).slice(0, 80);
      else return false;
      page.index = 0;
    }
  } else if (step) model.focus = hub.items[(hub.items.findIndex(item => item.id === model.focus) + step + hub.items.length) % hub.items.length]!.id;
  else if (name === "return") model.act(model.focus);
  else if (name === "right" || name === "d") model.more(model.focus);
  else if (name === "r") model.refresh();
  else return false;
  model.render();
  return true;
}

// Claude Code has a highlight of its own, and presses what it is on. In the terminal the panel's choice is the only
// one, so that highlight stays off. In another app it is the only one, so the choice follows it.
function follows(now: Shown, element: string | undefined): boolean {
  if (now.surface === "terminal") return false;
  const { model } = now, { page } = model, id = element?.replace(/^(?:row|choice)-/, "");
  if (id === undefined || id === element) return true;
  if (!page) model.focus = id;
  else page.index = Math.max(0, matching(page).findIndex(option => option.id === id));
  model.render();
  return true;
}

type Context = PanelContext & { placed: boolean };
const session: Session = { refocus: async () => {} };
let open: ((args: string, ctx: Context) => Promise<void>) | undefined;

export function register(on: On) {
  on("session.start", async ($, e, next) => {
    interactive = e.isInteractive;
    // A reload keeps the old module's panel open with nothing to draw it.
    await $.ui.close({ id: PANE });
    session.refocus = () => $.ui.open(pane);
    const run = (...args: Parameters<ReturnType<typeof hepTools>["startHep"]>) => startHep($, args);
    const hep = hepTools(run);
    // One panel for the whole session: it remembers a switch that hep has not finished.
    ({ open } = createPanel<Context>({ registerCommand() {} }, "{{plugin}}", target, claudeActions<Context>($, target, gateways, session), {
      hep, diagnose: hep.diagnose, checkout: claudeCheckout($), delay: ms => after($, ms), copy: (text, signal) => copy($, text, signal, shown?.surface ?? "terminal"), unfinished: () => unfinished($), show: async ({ placed }) => placed ? show($) : undefined,
    }, { project: cwd => brainProject($, cwd), extra: claudeExtra<Context>($, target, loaded, run) }));
    // Taken by a command of the person's own: theirs stays.
    await $.command.register({
      name: "{{plugin}}", description: "Your hepos at a glance · " + target.environment.toUpperCase(),
      argumentHint: `[${sections.join(" | ")}]`, ...(interactive && { immediate: true }),
    }).catch(error => $.ui.log(String(error), { to: "debug" }));
    return next(e);
  });

  on("command.run", { command: "{{plugin}}" }, async ($, e) => {
    if (shown) {
      // Asked again while it is open: the keys go back to it.
      await $.ui.open(pane);
      return {};
    }
    const told: string[] = [];
    // A transcript line of a mod is never sent to the model.
    const say = (text: string) => { told.push(text); if (interactive) for (const line of text.split("\n")) $.ui.log(line); };
    // Only what the person's own command opens is drawn at any width.
    const { version } = await $.session.version(), since = (other: string) => version.localeCompare(other, "en", { numeric: true }) >= 0;
    if (!since(readable)) say(`/{{plugin}} needs Claude Code ${drawable} or later. This is ${version}. To update it, run in a terminal: claude update`);
    const placed = since(drawable) && (await $.ui.open(pane)).isPlaced;
    if (!since(readable)) return told.length && !interactive ? { text: told.join("\n"), isTextDisplayOnly: true as const } : {};
    if (!placed) await $.ui.close({ id: PANE });
    drawn = deferred<void>();
    const done = open!(e.args, {
      placed, cwd: await $.session.cwd(), mode: "tui", hasUI: true, isIdle: () => true,
      ui: { notify: say, setStatus() {}, getEditorText: () => "", setEditorText() {} },
    });
    if (interactive) return {};
    // Without a pane it ends by itself, with the facts as text. In another app the pane can be open all the while.
    await Promise.race([done, drawn.promise]);
    return told.length ? { text: told.join("\n"), isTextDisplayOnly: true as const } : {};
  });

  // Esc goes back one level. On the panel's first screen it is Claude Code's, which closes the pane, as the pane's
  // own mark and key do from every page.
  on("ui.key", { component: "Pane" }, ($, e, next) => {
    if (e.requestId !== PANE || !shown || e.ctrl || e.meta || (e.key === "escape" && !shown.model.page)) return next(e);
    return key(shown, e.key, e.shift) ? {} : next(e);
  });

  on("ui.focus", { component: "Pane" }, ($, e, next) => e.requestId === PANE && shown && !follows(shown, e.element) ? {} : next(e));

  // How a sign-in to a server went is only told in the conversation.
  on("session.append", { door: "notice" }, ($, e, next) => {
    session.heard?.(e.message.content.map(part => part.type === "text" ? part.text : "").join(" "));
    return next(e);
  });

  on("ui.close", ($, e, next) => {
    if (e.id === PANE) shown?.close();
    return next(e);
  });

  // Below the panel's frame, and one text: a selection over its lines is then one address again.
  on("ui.render", { component: "AbovePrompt" }, ($, e, next) => {
    const address = shown?.model.page?.address;
    if (!shown || !address?.shown) return next(e);
    // Where it does not fit after all, or the person folded this place away, reveal goes elsewhere.
    const fits = !e.props.isCollapsed && 1 + Math.ceil(address.url.length / e.props.bodyColumns) <= e.props.maxRows;
    if (address.shown === "below" && shown.settled && !fits) {
      address.shown = "nowhere";
      shown.model.render();
    }
    if (address.shown !== "below") return next(e);
    const { Box, Link, Text } = $.ui.resolve(e);
    return Box({ flexDirection: "column", children: [
      // Claude Code puts its own mark on the first row.
      Text({ children: [" "] }), Text({ children: [Link({ href: address.url })] }),
    ] });
  });

  on("ui.render", { component: "Pane" }, ($, e, next) => e.requestId === PANE && shown ? draw($, e, shown) : next(e));
}
