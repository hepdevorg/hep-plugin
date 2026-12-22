// Draws the omp and Pi panel in the harness's own theme and turns keys into choices.
import type { Hub, Item, Tone } from "./hub.ts";
import { fit, text, wrap, type Cells } from "./panel-state.ts";

// keep leaves things as they are: a search never finds it.
export interface Option { id: string; label: string; note?: string; keep?: boolean }
// One step over the panel: a question, a list to pick from, facts, or work under way.
export interface Page {
  title: string;
  head?: string;
  tone?: Tone;
  lines?: string[];
  options?: Option[];
  // Typing narrows the options.
  filter?: string;
  busy?: boolean;
  index?: number;
  done(choice?: string): void;
}
export interface Model {
  hub: Hub;
  focus: string;
  page?: Page;
  render(): void;
  act(id: string): void;
  more(id: string): void;
  refresh(): void;
  close(): void;
}
type Theme = { fg(color: string, text: string): string; bg?(color: string, text: string): string; bold(text: string): string };
type Keys = { keysFor?(action: string): string[]; getKeys?(action: string): string[] };
type Terminal = { requestRender(): void; size?(): { rows: number }; terminal?: { rows: number } };
type Factory = (terminal: Terminal, theme: Theme, keys: Keys, done: (result: "close") => void) => {
  render(width: number): string[]; handleInput(data: string): void; invalidate(): void; dispose(): void;
};
export type Custom = (factory: Factory, options: { overlay: boolean; signal: AbortSignal }) => Promise<"close" | undefined>;

// omp hands rows raw input, not the parsed KeyEvent expected by its keybindings manager.
function chord(data: string): string {
  const arrow = /^\x1b(?:\[|O)([ABCD])$/.exec(data);
  if (arrow) return { A: "up", B: "down", C: "right", D: "left" }[arrow[1]]!;
  if (data === "\r" || data === "\n") return "enter";
  if (data === "\x1b") return "escape";
  if (data === "\x7f" || data === "\b") return "backspace";
  if (data.length === 1 && data.charCodeAt(0) < 27) return `ctrl+${String.fromCharCode(data.charCodeAt(0) + 96)}`;
  const m = /^\x1b\[(\d+)(?:;(\d+)(?::[12])?)?u$/.exec(data);
  if (!m || +m[1] > 0x10ffff) return data;
  const name = String.fromCodePoint(+m[1]);
  return m[2] === "5" ? `ctrl+${name}` : !m[2] || m[2] === "1" ? chord(name) : data;
}

// Shape and color say the same, so either one is enough.
const marks: Record<Tone, [string, string]> = {
  ok: ["●", "success"], wait: ["◆", "accent"], warn: ["▲", "warning"], bad: ["✕", "error"],
  note: ["○", "accent"], off: ["·", "dim"], busy: ["◌", "muted"],
};
const headings = { glance: "At a glance", connections: "Connections" };

export function matching(page: Page): Option[] {
  const needle = page.filter?.trim().toLowerCase();
  return (page.options ?? []).filter(o => !needle || (!o.keep && `${o.label} ${o.note ?? ""}`.toLowerCase().includes(needle)));
}

export function view(model: Model, cells: Cells, signal: AbortSignal): Factory {
  return (terminal, theme, keys, done) => {
    const color = !process.env.NO_COLOR;
    const paint = (tone: string, s: string) => color ? theme.fg(tone, s) : s;
    const bold = (s: string) => color ? theme.bold(s) : s;
    const accent = (s: string) => paint("accent", bold(s));
    const muted = (s: string) => paint("muted", s);
    const mark = (tone: Tone) => paint(marks[tone][1], marks[tone][0]);
    const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - cells(s)));
    const binding = (action: string, fallback: string) => {
      const key = `tui.select.${action}`;
      return [...(keys.keysFor?.(key) ?? keys.getKeys?.(key) ?? []), fallback];
    };
    const up = binding("up", "up"), down = binding("down", "down");
    const enter = binding("confirm", "enter"), esc = binding("cancel", "escape");
    let scroll = 0, maxScroll = 0, shown: Page | undefined;
    const close = () => done("close");
    signal.addEventListener("abort", close, { once: true });
    model.render = () => terminal.requestRender();
    model.close = close;

    // A footer names only keys that do something now, and drops the least useful first.
    const footer = (hints: [string, string][], width: number) => {
      const kept = [...hints];
      const line = () => kept.map(([key, does]) => `${key} ${does}`).join("   ");
      while (cells(line()) > width && kept.length > 2) kept.splice(-2, 1);
      return kept.map(([key, does]) => `${bold(key)} ${muted(does)}`).join("   ");
    };
    const row = (item: Item, active: boolean, width: number, name: number) => {
      const value = text(item.brief && cells(text(item.value)) > width - 4 - name ? item.brief : item.value);
      const room = width - 4 - name;
      const strong = active || item.group === "needs" || item.group === "spend";
      const action = item.action && (active ? `⏎ ${item.action}` : item.group === "needs" ? item.action : "");
      const tail = action && cells(value) + cells(action) + 3 <= room ? action : "";
      const main = fit(value, room, cells);
      const line = `${active ? accent("›") : " "} ${mark(item.tone)} ${active ? accent(pad(item.label, name)) : strong ? bold(pad(item.label, name)) : muted(pad(item.label, name))}` +
        (item.tone === "off" ? muted(main) : strong ? bold(main) : main) + (tail ? `   ${active ? accent(tail) : paint("accent", tail)}` : "");
      const full = line + " ".repeat(Math.max(0, width - 4 - name - cells(main) - (tail ? 3 + cells(tail) : 0)));
      return active && color && theme.bg ? theme.bg("selectedBg", full) : full;
    };
    // The bar, its words and this session, always under the amounts.
    const spend = (item: Item, active: boolean, width: number, name: number, indent: number) => {
      const lines = [row(item, active, width, name)], room = width - indent, left = " ".repeat(indent);
      if (item.meter) {
        const { percent, text: long, brief } = item.meter;
        const words = cells(long) + 12 <= room ? long : fit(brief, room - 12, cells);
        const tone = item.tone === "ok" ? "success" : marks[item.tone][1];
        const bar = "▰".repeat(Math.min(10, Math.round(percent / 10))).padEnd(10, "▱");
        lines.push(`${left}${paint(tone, bar)}  ${item.tone === "ok" ? words : paint(tone, bold(words))}`);
      }
      if (item.session) {
        const { used, apart } = item.session;
        // A wide terminal has room for both on one line.
        const both = apart && `${used[0]}. ${apart}`;
        const shown = both && cells(both) <= room ? [both] : [used.find(s => cells(s) <= room) ?? used.at(-1)!, ...(apart ? [apart] : [])];
        lines.push(...shown.map(s => left + muted(fit(s, room, cells))));
      }
      return lines;
    };
    const top = (width: number) => {
      const { hub } = model;
      const name = `hepos · ${hub.env}`;
      return accent(name) + muted(fit(` · ${hub.scope}`, width - cells(name), cells));
    };

    // One column: the spending, what needs the person, the rest. Spending never gives way to a short screen.
    const hub = (width: number, height: number) => {
      const { hub: { items, headline, tone, notice }, focus } = model;
      const narrow = width < 57, name = narrow ? 11 : 12, indent = narrow ? 4 : 4 + name;
      const active = items.find(i => i.id === focus);
      // The row, its action and the way out stay on any screen: a very short one drops the session first, then the bar.
      const fixed = [top(width), ...spend(items[0], focus === items[0].id, width, name, indent)].slice(0, Math.max(2, height - 3));
      const beside = notice !== undefined && cells(headline) + cells(notice) + 5 <= width;
      const state = [`${mark(tone)} ${bold(headline)}${beside ? muted(`   ${notice}`) : ""}`, ...(notice && !beside ? [muted(`  ${fit(notice, width - 2, cells)}`)] : [])];
      // Not even both lines fit: the notice is the news.
      if (state.length > 1 && fixed.length + 4 > height) state.shift();
      // What to give up first when it does not fit: the air, then the healthy connections, then the headings.
      const body = (air: boolean, connections: boolean, titles: boolean) => {
        const lines: string[] = [];
        let anchor = 0, group = "needs";
        const folded = connections || active?.group === "connections" ? [] : items.filter(i => i.group === "connections");
        for (const item of items.slice(1)) {
          if (folded.includes(item)) continue;
          if (item.group !== group) {
            group = item.group;
            if (air) lines.push("");
            if (titles && (item.group === "glance" || item.group === "connections")) lines.push(muted(headings[item.group]));
          }
          if (item.id === focus) anchor = lines.length;
          lines.push(row(item, item.id === focus, width, name));
          if (item.id === focus) for (const s of clamp(wrap(text(item.detail), width - indent, cells), 3, width - indent)) lines.push(" ".repeat(indent) + muted(s));
        }
        if (folded.length) lines.push(...(air ? [""] : []), fold(folded, width));
        return { lines, anchor };
      };
      const room = height - fixed.length - state.length - 1;
      let gaps = 3, { lines: rest, anchor } = body(true, true, true);
      for (const [air, connections, titles] of [[false, true, true], [true, false, true], [false, false, true], [false, false, false]]) {
        if (rest.length + gaps <= room) break;
        ({ lines: rest, anchor } = body(air, connections, titles));
        gaps = air ? 3 : rest.length + 2 <= room ? 2 : 0;
      }
      const space = Math.max(1, room - Math.min(gaps, Math.max(0, room - rest.length)));
      // On a very short screen the rows around the focused one stay.
      const start = Math.max(0, Math.min(anchor - Math.floor(space / 3), rest.length - space));
      return [fixed[0], ...(gaps > 2 ? [""] : []), ...fixed.slice(1), ...(gaps ? [""] : []), ...state, ...rest.slice(start, start + space), ...(gaps ? [""] : []),
        footer([["↑↓", "Move"], ["⏎", active?.action ?? "Details"], ...(active?.action && active.id !== "spend" ? [["→", "Details"] as [string, string]] : []), ["r", "Refresh"], ["Esc", "Close"]], width)];
    };
    const fold = (items: Item[], width: number) => {
      const words = items.map(i => i.label);
      const line = fit(`${words.join(", ")}: nothing to do`, width - 4, cells);
      return `  ${mark("ok")} ${muted(line)}`;
    };
    const clamp = (list: string[], limit: number, width: number) =>
      list.length <= limit ? list : [...list.slice(0, limit - 1), fit(list.slice(limit - 1).join(" "), width, cells)];

    const step = (page: Page, width: number, height: number) => {
      const from = `hepos · ${model.hub.env} › `;
      const air = height < 9 ? [] : [""];
      const lines = [`${muted(from)}${accent(fit(page.title, width - cells(from), cells))}`, ...air];
      const head = page.head ? wrap(text(page.head), width - 2, cells) : [];
      lines.push(...head.map((s, i) => `${i ? "  " : `${mark(page.busy ? "busy" : page.tone ?? "note")} `}${bold(s)}`));
      const facts = (page.lines ?? []).flatMap(line => line ? wrap(text(line), width - 2, cells) : [""]);
      const options = matching(page);
      const index = page.index = Math.max(0, Math.min(page.index ?? 0, options.length - 1));
      const gap = air.length, tail = 1 + gap + (page.filter === undefined ? 0 : 1 + gap);
      const most = Math.max(1, Math.min(options.length, Math.max(gap ? 3 : 2, height - lines.length - tail - Math.min(facts.length, 6) - gap)));
      const room = Math.max(gap, height - lines.length - tail - (options.length ? most + gap : 0));
      maxScroll = Math.max(0, facts.length - room);
      scroll = Math.min(scroll, maxScroll);
      lines.push(...facts.slice(scroll, scroll + room).map(s => `  ${s}`));
      if (page.filter !== undefined) lines.push(...air, `  ${muted("Search")} ${page.filter}${accent("▏")}${options.length ? "" : muted("  No match")}`);
      if (options.length) {
        lines.push(...air);
        const first = Math.max(0, Math.min(index - Math.floor(most / 2), options.length - most));
        for (const [i, option] of options.slice(first, first + most).entries()) {
          const active = first + i === index;
          const label = fit(text(option.label), width - 4, cells);
          const note = option.note && width - 6 - cells(label) > 8 ? `  ${fit(text(option.note), width - 6 - cells(label), cells)}` : "";
          const line = `${active ? accent("›") : " "}   ${active ? accent(label) : label}${muted(note)}`;
          const full = line + " ".repeat(Math.max(0, width - 4 - cells(label) - cells(note)));
          lines.push(active && color && theme.bg ? theme.bg("selectedBg", full) : full);
        }
      }
      const hints: [string, string][] = page.busy ? [["Esc", "Cancel"]] : options.length > 1 || page.filter !== undefined ? [["↑↓", "Move"], ["⏎", "Choose"], ["Esc", "Back"]]
        : options.length ? [["⏎", options[0].label], ["Esc", "Back"]] : [["Esc", "Back"]];
      if (maxScroll) hints.splice(-1, 0, ["PgDn", "More"]);
      lines.push(...air, footer(hints, width));
      // A long heading gives way to the choices under it.
      return lines.length > height ? [lines[0], ...lines.slice(lines.length - height + 1)] : lines;
    };

    return {
      invalidate() {},
      dispose() { signal.removeEventListener("abort", close); model.render = () => {}; },
      handleInput(data) {
        const key = chord(data);
        if (key === "ctrl+c") return close();
        const { page, hub } = model;
        if (page) {
          if (esc.includes(key) || (key === "left" && page.filter === undefined)) return page.done();
          if (page.busy) return;
          const options = matching(page);
          if (down.includes(key) || up.includes(key)) {
            const by = down.includes(key) ? 1 : -1;
            if (options.length > 1) page.index = ((page.index ?? 0) + by + options.length) % options.length;
            else scroll = Math.max(0, Math.min(maxScroll, scroll + by));
          } else if (key === "\x1b[6~" || key === "\x1b[5~") scroll = Math.max(0, Math.min(maxScroll, scroll + (key === "\x1b[6~" ? 5 : -5)));
          else if (enter.includes(key)) return page.done(options[page.index ?? 0]?.id);
          else if (page.filter !== undefined) {
            if (key === "backspace") page.filter = page.filter.slice(0, -1);
            else if (!/[\p{Cc}]/u.test(key)) page.filter = (page.filter + key).slice(0, 80);
            else return;
            page.index = 0;
          } else return;
        } else if (esc.includes(key)) return close();
        else if (down.includes(key) || up.includes(key)) {
          const at = hub.items.findIndex(item => item.id === model.focus);
          model.focus = hub.items[(at + (down.includes(key) ? 1 : -1) + hub.items.length) % hub.items.length].id;
        } else if (enter.includes(key)) return model.act(model.focus);
        else if (key === "right" || key === "d") return model.more(model.focus);
        else if (key === "r") return model.refresh();
        else return;
        terminal.requestRender();
      },
      render(cols) {
        if (cols < 28) return [fit("Widen the panel · Esc Close", cols, cells)];
        const width = Math.min(cols - 2, 96);
        const rows = terminal.size?.().rows ?? terminal.terminal?.rows ?? 24;
        const height = Math.max(5, rows - 3, Math.min(rows, 8));
        if (model.page !== shown) { shown = model.page; scroll = 0; }
        const lines = model.page ? step(model.page, width, height) : hub(width, height);
        return lines.map(line => " " + line);
      },
    };
  };
}
