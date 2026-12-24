// What the panel's screens say and where, as colored text without escape codes. panel-view.ts draws it in a
// terminal, and Claude Code's panel turns it into its own elements.
import type { Hub, Item, Notice, Tone } from "./hub.ts";
import { signs, type Ink, type Line, type Role, type Span } from "./ink.ts";
import { fit, text, wrap, type Cells } from "./panel-state.ts";
import { clip, length, summary, table, type Spending } from "./spend-view.ts";

// keep leaves things as they are: a search never finds it.
export interface Option { id: string; label: string; note?: string; keep?: boolean }
// An address to open by hand. It is long, so it is in the clipboard, and shown only when asked for.
export interface Address {
  url: string;
  // What became of the copy. Empty until that is known.
  words: string;
  copied: boolean;
  copy(): void;
  // Where it stands now: below the panel, alone in the window, or nowhere because there was no room.
  shown?: "below" | "alone" | "nowhere";
}
// One step over the panel: a question, a list to pick from, facts, or work under way.
export interface Page {
  title: string;
  head?: string;
  tone?: Tone;
  lines?: string[];
  address?: Address;
  options?: Option[];
  // The spending, in place of a heading and lines.
  spending?: Spending;
  // Typing narrows the options.
  filter?: string;
  busy?: boolean;
  index?: number;
  // A question in the few lines that a pane can have: what it asks, with the most cells a name may take, and what
  // that does. Its other lines follow the choices there, or rest where they would say the same again.
  short?: { lead?(room: number, cells: Cells): string; effect: string; rest?: string[] };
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

// A line of the screen. id is the row or the choice that a press on it takes; on is where the keys act.
export interface Row { line: Line; id?: string; on?: boolean; search?: boolean; choices?: { id: string; label: string; on: boolean }[] }

// Shape and color say the same, so either one is enough.
export const marks: Record<Tone, [string, Role]> = {
  ok: ["●", "ok"], wait: ["◆", "focus"], warn: ["▲", "warn"], bad: ["✕", "bad"], note: ["○", "focus"], off: ["·", "faint"], busy: ["◌", "quiet"],
};
// What a page is about, told from its title. The first match wins.
const topics: [RegExp, string][] = [[/\b(?:lesson|entries|compare)\b/i, signs.lesson!], [/\bspend\b/i, signs.spend!], [/\bbrain\b|guidance/i, signs.brain!], [/approvals/i, signs.approvals!], [/decisions/i, signs.todo!]];
export const wording = (notice?: Notice): string[] => !notice ? [] : typeof notice === "string" ? [notice] : notice.words;
// A page that opens is what the person just asked for, so it is no quiet note. The words say a failure without the color too.
const noted = (notice?: Notice, other?: Role): Role | undefined => typeof notice === "object" ? notice.failed ? "warn" : undefined : other;
// The heading over what only helps somebody who looks for a fault.
export const support = "For support:";
const headings = { glance: "At a glance", connections: "Connections" };

export function matching(page: Page): Option[] {
  const needle = page.filter?.trim().toLowerCase();
  return (page.options ?? []).filter(o => !needle || (!o.keep && `${o.label} ${o.note ?? ""}`.toLowerCase().includes(needle)));
}

export type Layout = ReturnType<typeof layout>;
export function layout(cells: Cells, ink: Pick<Ink, "sign">) {
  const muted = (s: string): Span => [s, "quiet"], accent = (s: string): Span => [s, "focus", true];
  const mark = (tone: Tone): Span => [...marks[tone]];
  const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - cells(s)));
  const longest = (list: string[], room: number) => list.find(s => cells(s) <= room) ?? list.at(-1)!;
  const plain = (line: Line): Row => ({ line });

  // A footer names only keys that do something now, and drops the least useful first.
  const footer = (hints: [string, string][], width: number): Line => {
    const kept = [...hints];
    const line = () => kept.map(([key, does]) => `${key} ${does}`).join("   ");
    while (cells(line()) > width && kept.length > 1) kept.splice(-2, 1);
    return kept.flatMap(([key, does], i): Line => [...(i ? [["   "] as Span] : []), [key, undefined, true], [" "], muted(does)]);
  };
  const aid = ({ address }: Page) => !address ? "" : address.shown === "below" ? "Open the address below."
    : address.shown === "nowhere" ? address.copied ? "Press c to copy the address, or make this window larger to see it." : "Make this window larger to see the address." : address.words;
  // Esc comes last and never goes. Next to go is copying, which the panel did by itself.
  const keys = ({ address }: Page, ...own: [string, string][]): [string, string][] =>
    [...(address ? [["a", address.shown === "below" ? "Hide address" : "Show address"], ...(address.copied ? [["c", "Copy again"]] : [])] as [string, string][] : []), ...own];
  // One row: its shape, signpost and name, then what it says.
  const row = (item: Item, active: boolean, width: number, name: number, line?: Line): Row => {
    const room = width - 4 - name;
    const strong = active || item.group === "needs" || item.group === "spend";
    const value = line ? "" : fit(longest([item.value, ...(item.brief ?? [])].map(text), room), room, cells);
    const main: Line = line ?? [[value, item.tone === "off" ? "quiet" : undefined, strong && item.tone !== "off"]];
    const used = length(main, cells);
    const action = item.action && (active ? `⏎ ${item.action}` : item.group === "needs" ? item.action : "");
    const tail = action && used + cells(action) + 3 <= room ? action : "";
    const label = pad(`${signs[item.id] ? ink.sign(signs[item.id]!) : " ".repeat(cells(ink.sign(signs.spend!)))}${item.label}`, name);
    const drawn: Line = [active ? accent("›") : [" "], [" "], mark(item.tone), [" "], active ? accent(label) : [label, strong ? undefined : "quiet", strong], ...main,
      ...(tail ? [["   "], [tail, "focus", active]] as Line : [])];
    return { line: active ? [...drawn, [" ".repeat(Math.max(0, room - used - (tail ? 3 + cells(tail) : 0)))]] : drawn, id: item.id, on: active };
  };
  // The amounts beside the name where they fit, or else under it.
  const spend = (item: Item, active: boolean, width: number, name: number, indent: number): Row[] => {
    const left: Span = [" ".repeat(indent)];
    if (!item.spending) return [row(item, active, width, name), ...(item.session ? [plain([left, muted(fit(longest(item.session.map(s => `Session ${s}`), width - indent), width - indent, cells))])] : [])];
    const draw = (room: number) => summary(item.spending!, marks[item.tone][1], item.session, room, cells, ink);
    const beside = draw(width - 4 - name);
    if (beside.every(line => length(line, cells) <= width - 4 - name)) return [row(item, active, width, name, beside[0]), ...beside.slice(1).map(line => plain([[" ".repeat(4 + name)], ...line]))];
    return [row(item, active, width, name, []), ...draw(width - indent).map(line => plain([left, ...clip(line, width - indent, cells)]))];
  };
  const top = ({ hub }: Model, width: number): Line => {
    const name = `hepos · ${hub.env}`;
    return [[name, undefined, true], muted(fit(` · ${hub.scope}`, width - cells(name), cells))];
  };
  const clamp = (list: string[], limit: number, width: number) =>
    list.length <= limit ? list : [...list.slice(0, limit - 1), fit(list.slice(limit - 1).join(" "), width, cells)];
  const names = (width: number) => {
    const narrow = width < 57, name = (narrow ? 11 : 12) + cells(ink.sign(signs.spend!));
    return { name, indent: narrow ? 4 : 4 + name };
  };

  // The rule that begins a section, after its first words. It carries no meaning: where the terminal may not draw it,
  // the rows around it do.
  const dots = ink.sign("┈").trim();
  const ruled = (line: Line, width: number): Row => {
    const left = width - length(line, cells) - (line.length ? 1 : 0);
    return plain(dots && left > 3 ? [...line, ...(line.length ? [[" "]] as Line : []), [dots.repeat(left), "rule"]] : line);
  };
  // One column: the spending, what needs the person, the rest. Spending never gives way to a short screen.
  const hub = (model: Model, width: number, height: number): Row[] => {
    const { hub: { items, headline, tone, notice }, focus } = model;
    const { name, indent } = names(width);
    const active = items.find(i => i.id === focus);
    // The row, its action and the way out stay on any screen: a very short one drops the session first, then the bar.
    const fixed = [plain(top(model, width)), ...spend(items[0]!, focus === items[0]!.id, width, name, indent)].slice(0, Math.max(2, height - 3));
    const said = notice ? longest(wording(notice), width - 2) : undefined, beside = said !== undefined && cells(headline) + cells(said) + 5 <= width;
    const role = noted(notice, "quiet");
    const state: Row[] = [plain([mark(tone), [" "], [headline, undefined, true], ...(beside ? [[`   ${said}`, role] as Span] : [])]), ...(said && !beside ? [plain([[`  ${fit(said, width - 2, cells)}`, role]])] : [])];
    // Not even both lines fit: the notice is the news.
    if (state.length > 1 && fixed.length + 4 > height) state.shift();
    state[0] = ruled(state[0]!.line, width);
    const body = (connections: boolean, titles: boolean) => {
      const lines: Row[] = [], starts: number[] = [];
      let anchor = 0, group = "needs";
      const folded = connections || active?.group === "connections" ? [] : items.filter(i => i.group === "connections");
      for (const item of items.slice(1)) {
        if (folded.includes(item)) continue;
        if (item.group !== group) {
          group = item.group;
          starts.push(lines.length);
          if (titles && (item.group === "glance" || item.group === "connections")) lines.push(ruled([[`${ink.sign(signs[item.group]!)}${headings[item.group]}`, "quiet", true]], width));
        }
        if (item.id === focus) anchor = lines.length;
        lines.push(row(item, item.id === focus, width, name));
        if (item.id === focus) for (const s of clamp(wrap(text(item.detail), width - indent, cells), 3, width - indent)) lines.push(plain([[" ".repeat(indent)], muted(s)]));
      }
      // Without a rule: the one over the keys comes right after it.
      if (folded.length) starts.push(lines.push(plain(fold(folded, width))) - 1);
      return { lines, starts, anchor };
    };
    const room = height - fixed.length - state.length - 1;
    let { lines: rest, starts, anchor } = body(true, true);
    // Space between the sections is worth more than a list of healthy connections, so those are folded first. The
    // titles go last, and only for a row.
    const space = 2 + starts.length;
    if (rest.length + space > room) ({ lines: rest, starts, anchor } = body(false, true));
    if (rest.length > room) ({ lines: rest, starts, anchor } = body(false, false));
    // On a very short screen the rows around the focused one stay.
    const first = Math.max(0, Math.min(anchor - Math.floor(room / 3), rest.length - room));
    // The rows left keep the sections apart: a blank row over each from the top, then the rule over the keys.
    const air = plain([]), sections = [0, ...starts.map(() => 0)];
    let spare = room - rest.length;
    const some = (rows: Row[]) => spare-- > 0 ? rows : [];
    const [over, ...apart] = sections.map(() => some([air])), last = some([ruled([], width)]), head = some([air]);
    return [fixed[0]!, ...head, ...fixed.slice(1), ...over!, ...state, ...rest.slice(first, first + Math.max(1, room)).flatMap((line, i) => [...apart[starts.indexOf(first + i)] ?? [], line]), ...last, plain(hints(active, width))];
  };
  const hints = (active: Item | undefined, width: number) =>
    footer([["↑↓", "Move"], ["⏎", active?.action ?? "Details"], ...(active?.action && active.id !== "spend" ? [["→", "Details"] as [string, string]] : []), ["r", "Refresh"], ["Esc", "Close"]], width);
  const fold = (items: Item[], width: number): Line => {
    const names = (list: Item[], what: string) => list.length ? [`${list.map(i => i.label).join(", ")}: ${what}`] : [];
    const busy = items.filter(i => i.health === "checking"), fine = items.filter(i => i.health === "fine" || i.health === "unavailable"), unknown = items.filter(i => !busy.includes(i) && !fine.includes(i));
    // What nobody checked comes first: a narrow screen cuts the end.
    const words = [...names(unknown, "not checked"), ...names(busy, "checking"), ...names(fine, "nothing to do")].join(" · ");
    return [["  "], mark(unknown.length ? "off" : busy.length ? "busy" : "ok"), [" "], muted(fit(words, width - 4, cells))];
  };

  // scroll is the first fact to show; the answer holds the one shown and the last there is.
  const crumb = (model: Model, page: Page, width: number): Row => {
    const from = `hepos · ${model.hub.env} › `;
    const month = page.spending?.month ?? "", about = topics.find(([words]) => words.test(page.title))?.[1];
    const title = fit(`${about ? ink.sign(about) : ""}${page.title}`, width - cells(from) - (month ? cells(month) + 2 : 0), cells);
    return plain([muted(from), [title, undefined, true], ...(month ? [[" ".repeat(width - cells(from) - cells(title) - cells(month))], muted(month)] as Line : [])]);
  };
  const step = (model: Model, page: Page, width: number, height: number, scroll = 0) => {
    const air = height < 9 ? [] : [plain([])];
    const lines: Row[] = [crumb(model, page, width), ...air];
    const head = page.head ? wrap(text(page.head), width - 2, cells) : [];
    lines.push(...head.map((s, i) => plain([...(i ? [["  "]] as Line : [mark(page.busy ? "busy" : page.tone ?? "note"), [" "]] as Line), [s, undefined, true]])));
    const facts: Line[] = page.spending ? table(page.spending, marks[page.tone ?? "ok"][1], width - 4, cells, ink).map(line => clip(line, width - 4, cells)) : [...(page.lines ?? []), ...(aid(page) ? [...(page.lines?.length ? [""] : []), aid(page)] : [])].flatMap(line => line ? wrap(text(line), width - 2, cells) : [""]).map(line => [[line]]);
    // The parts of the spending, and the last part of the details, are sections too.
    const fact = (line: Line): Row => {
      const own = page.spending ? !line.length : line[0]?.[0] === support;
      return own ? plain([["  "], ...ruled(page.spending ? [] : [[support.slice(0, -1), "quiet", true]], width - 4).line]) : plain([["  "], ...line]);
    };
    const options = matching(page);
    const listed = page.spending ? 0 : options.length;
    const index = page.index = Math.max(0, Math.min(page.index ?? 0, options.length - 1));
    const gap = air.length, tail = 1 + gap + (page.filter === undefined ? 0 : 1 + gap);
    // The footer names the one thing Enter does here.
    const most = Math.max(1, Math.min(listed, Math.max(gap ? 3 : 2, height - lines.length - tail - Math.min(facts.length, 6) - gap)));
    const room = Math.max(gap, height - lines.length - tail - (listed ? most + gap : 0));
    const maxScroll = Math.max(0, facts.length - room);
    const first = Math.min(scroll, maxScroll);
    lines.push(...facts.slice(first, first + room).map(fact));
    if (page.filter !== undefined) lines.push(...air, { line: [["  "], muted("Search"), [" "], [page.filter], accent("▏"), ...(options.length ? [] : [muted("  No match")])], search: true });
    if (listed) {
      lines.push(...air);
      const top = Math.max(0, Math.min(index - Math.floor(most / 2), options.length - most));
      for (const [i, option] of options.slice(top, top + most).entries()) lines.push(choice(option, top + i === index, width));
    }
    const hints = page.busy ? keys(page, ["Esc", "Cancel"]) : options.length > 1 || page.filter !== undefined ? [["↑↓", "Move"], ["⏎", "Choose"], ["Esc", "Back"]]
      : options.length ? [["⏎", options[0]!.label], ["Esc", "Back"]] : keys(page, ["Esc", "Back"]);
    if (maxScroll) hints.splice(-1, 0, ["PgDn", "More"]);
    lines.push(...(gap ? [ruled([], width)] : []), plain(footer(hints as [string, string][], width)));
    // A long heading gives way to the choices under it.
    return { rows: lines.length > height ? [lines[0]!, ...lines.slice(lines.length - height + 1)] : lines, scroll: first, maxScroll, whole: lines.length <= height && !maxScroll && listed <= most };
  };
  const choice = (option: Option, active: boolean, width: number): Row => {
    const label = fit(text(option.label), width - 4, cells);
    const note = option.note && width - 6 - cells(label) > 8 ? `  ${fit(text(option.note), width - 6 - cells(label), cells)}` : "";
    return { line: [active ? accent("›") : [" "], ["   "], active ? accent(label) : [label], muted(note), [" ".repeat(Math.max(0, width - 4 - cells(label) - cells(note)))]], id: option.id, on: active };
  };

  // Claude Code can give its pane three lines. What does not fit there would hide what a choice does, so a pane too
  // short for the screens above has its own: the row the keys act on and the ones beside it, or the question, what it
  // does and its choices, and everything else below them.
  const pane = (model: Model, width: number, height: number): Row[] => {
    const { page } = model;
    if (!page) return height >= 11 ? hub(model, width, height) : beside(model, width, height);
    const { rows, whole } = step(model, page, width, height);
    if (whole) return rows;
    if (page.filter !== undefined || (page.options?.length ?? 0) > 3) return list(page, width, height);
    const told = question(page, width, height);
    // A question names itself. Other pages do where there is room.
    return page.head && told.length + 2 <= height ? [crumb(model, page, width), plain([]), ...told] : told;
  };
  // The amounts in one line, or as much of them as fits.
  const amounts = (item: Item, room: number): Line | undefined => {
    const { today, total, partial } = item.spending ?? {};
    const [when, c] = today?.hepos || today?.byok ? ["Today ", today] : ["Month ", total];
    if (!c) return;
    const line: Line = [...(c.hepos ? [[partial ? "charged by hepos " : "hepos "], [c.hepos, "hepos", true]] as Line : []), ...(c.byok ? [[c.hepos ? " · BYOK " : "BYOK "], [c.byok, "byok", true]] as Line : [])];
    return [[[when, "quiet"], ...line] as Line, line].find(l => length(l, cells) <= room);
  };
  const beside = (model: Model, width: number, height: number): Row[] => {
    const { hub: { items, env, headline, tone, notice }, focus } = model;
    const { name, indent } = names(width);
    const at = Math.max(0, items.findIndex(i => i.id === focus)), active = items[at]!;
    const title = `hepos · ${env}`;
    const head = height < 5 ? [] : [plain([[title, undefined, true], ["   "], mark(tone), [" "], [fit(longest(notice ? wording(notice) : [headline], width - cells(title) - 5), width - cells(title) - 5, cells), noted(notice), !notice]])];
    const foot = height < 6 ? [] : [plain(hints(active, width))];
    const one = (item: Item) => row(item, item === active, width, name, item.spending && amounts(item, width - 4 - name));
    // The spending stays on top while the keys are on another row.
    const top = head.length && at ? [one(items[0]!)] : [], list = top.length ? items.slice(1) : items;
    const left = height - head.length - foot.length - top.length;
    const words = wrap(text(active.detail), width - indent, cells);
    const said = clamp(words, Math.max(1, Math.min(words.length, left - 3)), width - indent);
    const room = active.detail && left > 3 ? said.length : 0, count = Math.max(1, left - room);
    const first = Math.max(0, Math.min(list.indexOf(active) - 1, list.length - count));
    return [...head, ...top, ...list.slice(first, first + count).flatMap(item => [one(item), ...(item === active && room ? said.map(s => plain([[" ".repeat(indent)], muted(s)])) : [])]), ...foot];
  };
  const list = (page: Page, width: number, height: number): Row[] => {
    const options = matching(page), index = page.index = Math.max(0, Math.min(page.index ?? 0, options.length - 1));
    const searching = page.filter !== undefined;
    const title = plain([[fit(page.title, width, cells), undefined, true]]);
    const search: Row = { line: [["Search "], [page.filter ?? ""], accent("▏"), ...(options.length ? [] : [muted("  No match")])], search: true };
    const head = [...(height >= 4 || !searching ? [title] : []), ...(searching ? [search] : [])];
    const count = Math.max(1, height - head.length), first = Math.max(0, Math.min(index - 1, options.length - count));
    return [...head, ...options.slice(first, first + count).map((option, i) => choice(option, first + i === index, width))];
  };
  const question = (page: Page, width: number, height: number): Row[] => {
    const split = (s: string) => s ? wrap(text(s), width, cells) : [""];
    const { short, busy } = page, said = page.lines ?? [], asks = page.options?.some(o => o.id === "no");
    // A title says what is asked. On other pages the heading says what is known.
    const lead = short?.lead ?? ((room: number) => fit(text(asks ? page.title : page.head ?? page.title), room, cells));
    const aided = aid(page), does = aided || (short?.effect ?? said[0] ?? "");
    const effects = does ? split(does) : [];
    const rest: Line[] = page.spending ? table(page.spending, marks[page.tone ?? "ok"][1], width, cells, ink).map(line => clip(line, width, cells))
      : (short?.rest ?? (short ? said.filter(s => s !== does) : aided ? said : said.slice(1))).flatMap(split).map(s => [[s, "quiet"]]);
    const options = page.options ?? [], order = [...options.filter(o => o.id === "no"), ...options.filter(o => o.id !== "no")];
    const chosen = options[Math.max(0, Math.min(page.index ?? 0, options.length - 1))]?.id;
    const choices = order.map(o => ({ id: o.id, label: `[ ${fit(text(o.label), width - 8, cells)} ]`, on: o.id === chosen }));
    // Side by side where they fit, or else one under the other.
    const across = choices.reduce((n, c) => n + cells(c.label) + 4, 0) <= width;
    const buttons: Row[] = busy || page.address ? [plain(footer(keys(page, ["Esc", busy ? "Cancel" : "Back"]), width))] : !choices.length ? [] : across ? [{ line: [], choices }] : choices.map(c => ({ line: [], choices: [c] }));
    const most = Math.max(2, height - buttons.length - effects.length);
    // The names in the question get the most cells they can have. Halving finds it: one cell at a time is slow.
    let asked = wrap(lead(width * most, cells), width, cells);
    if (asked.length > most) {
      asked = wrap(lead(1, cells), width, cells);
      for (let low = 1, high = width * most; high - low > 1;) {
        const room = (low + high) >> 1, shorter = wrap(lead(room, cells), width, cells);
        if (shorter.length > most) high = room;
        else { low = room; asked = shorter; }
      }
    }
    const fits = asked.length + effects.length + buttons.length <= height, consequence = effects.map(s => plain([[s]]));
    return [...asked.map(s => plain([[s, undefined, true]])), ...(fits ? consequence : []), ...buttons, ...(fits ? [] : consequence), ...rest.map(plain)];
  };

  return { hub, step, pane };
}
