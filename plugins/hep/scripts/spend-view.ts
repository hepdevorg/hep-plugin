// Lays out the spending: three lines on the first screen, and a table behind Enter. It only places text; ink colors it.
import type { Ink, Line, Role, Span } from "./ink.ts";
import { signs } from "./ink.ts";
import { fit, type Cells } from "./panel-state.ts";

// What two payers paid, side by side. Nothing here adds them up. An absent amount was not used or not told.
export interface Costs { hepos?: string; byok?: string; workspace?: boolean }
// Without a percentage nobody knows how much of it is used.
export interface Budget { label: string; percent?: number; text: string[] }
export interface Spending {
  // The month the amounts are of, and since when if hepos knows only a part of it.
  month: string;
  today?: Costs & { load?: string[] }; total?: Costs & { load?: string[] };
  // An older Gateway tells only what hepos charged.
  partial: boolean;
  models: (Costs & { name: string; tokens: number; amount: string })[];
  budgets: Budget[];
  notes: string[];
}

const start = (s: string, width: number, cells: Cells) => s + " ".repeat(Math.max(0, width - cells(s)));
const end = (s: string, width: number, cells: Cells) => " ".repeat(Math.max(0, width - cells(s))) + s;
// A "+" hangs over the edge, so that the digits stay in line.
const hang = (s: string | undefined, list: (string | undefined)[]) => s && !s.endsWith("+") && list.some(other => other?.endsWith("+")) ? `${s} ` : s;
const widest = (list: (string | undefined)[], cells: Cells) => Math.max(0, ...list.map(s => cells(s ?? "")));
export const length = (line: Line, cells: Cells) => line.reduce((sum, [s]) => sum + cells(s), 0);
// A last resort for a screen narrower than the amounts.
export function clip(line: Line, room: number, cells: Cells): Line {
  let left = room;
  return length(line, cells) <= room ? line : line.map(([s, ...style]): Span => { const cut = fit(s, left, cells); left -= cells(cut); return [cut, ...style]; });
}
const bar = (percent: number, size = 10) => "▰".repeat(Math.min(size, Math.round(percent / 100 * size))).padEnd(size, "▱");
const unknown = "not known";
const amount = (s: string, role: Role): Span => s.trim() === unknown || s.trim() === "cost not known" ? [s, "faint"] : [s, role, true];

// The label column of the first screen's lines.
const label = 8;
export function summary({ today, total, partial, budgets: [budget] }: Spending, tone: Role, session: string[] | undefined, room: number, cells: Cells, ink: Pick<Ink, "sign">): Line[] {
  const lines: Line[] = [];
  const costs: [string, Costs | undefined][] = [["Today", today], ...(budget ? [] : [["Month", total] as [string, Costs | undefined]])];
  const known = costs.filter(([, c]) => c?.hepos || c?.byok).map(([name, c]): [string, Costs] => [name, { hepos: hang(c!.hepos, costs.map(([, c]) => c?.hepos)), byok: hang(c!.byok, costs.map(([, c]) => c?.byok)) }]);
  // Without the day, the month is all there is to say.
  if (!known.length && total?.hepos) known.push(["Month", total]);
  const first = widest(known.map(([, c]) => c.hepos), cells), second = widest(known.map(([, c]) => c.byok), cells);
  const who = partial ? "charged by hepos " : "hepos ", key = `${ink.sign(signs.byok!)}BYOK `;
  // "cost not known" where it fits.
  const spare = room - label - cells(who) - first - 3 - cells(key) - second >= 5;
  for (const [name, c] of known) {
    const line: Line = [[name.padEnd(label), "quiet"], [c.hepos || !c.byok ? who : " ".repeat(cells(who))], amount(end(c.hepos ?? "", first, cells), "hepos")];
    if (c.byok) line.push(["   "], [key], amount(end(spare && c.byok.trim() === unknown ? "cost not known" : c.byok, second, cells), "byok"));
    lines.push(line);
  }
  if (budget) {
    const { percent } = budget, left = budget.label.split(" ")[0]!, words = budget.text.find(s => label + (percent === undefined ? 0 : 12) + cells(s) <= room) ?? budget.text.at(-1)!;
    lines.push([[left.padEnd(label), "quiet"], ...(percent === undefined ? [] : [[`${bar(percent)}  `, tone === "ok" ? "hepos" : tone]] as Line), [words, tone === "ok" ? undefined : tone, tone !== "ok"]]);
  }
  if (session) lines.push([["Session".padEnd(label), "quiet"], [session.find(s => label + cells(s) <= room) ?? session.at(-1)!, "quiet"]]);
  return lines;
}

export function table({ today, total, models, budgets, notes }: Spending, tone: Role, room: number, cells: Cells, ink: Pick<Ink, "sign">): Line[] {
  const rows = [today, total, ...models];
  const paid = rows.map(r => r?.hepos), other = rows.map(r => r?.byok);
  const mark = ink.sign(signs.company!) || "* ";
  const cost = (c: Costs | undefined) => c?.byok && `${c.workspace ? mark : ""}${hang(c.byok, other)}`;
  const heads = { hepos: "hepos", byok: `${ink.sign(signs.byok!)}BYOK` };
  const first = Math.max(cells(heads.hepos), widest(paid.map(s => hang(s, paid)), cells));
  const second = rows.some(r => r?.byok) ? Math.max(cells(heads.byok), widest(rows.map(cost), cells)) : 0;
  const size = widest(models.map(m => m.amount), cells);
  const names = widest(models.map(m => m.name), cells);
  const apart = names + 2 + size + 3 + first + (second && second + 3) <= room ? 3 : 2, gutter = " ".repeat(apart);
  const left = room - first - (second && second + apart) - apart;
  // Bars only where the names stay whole.
  const bars = names + 2 + 10 + 2 + size <= left ? 10 : 0;
  const name = Math.min(names, left - size - 2 - (bars && bars + 2));
  // The amounts stay beside what they are for, not at the far edge.
  const wide = Math.min(left, Math.max(name + 2 + (bars && bars + 2) + size, widest([today, total].map(c => c?.load && `Today  ${c.load[0]}`), cells)));
  const costs = (c: Costs | undefined): Line => [[gutter], amount(end(hang(c?.hepos, paid) ?? "", first, cells), "hepos"), ...(second ? [[gutter], amount(end(cost(c) ?? "", second, cells), "byok")] as Line : [])];
  const lines: Line[] = [[[" ".repeat(wide + apart)], [end(hang(heads.hepos, paid)!, first, cells)], ...(second ? [[gutter], [end(hang(heads.byok, other)!, second, cells), "byok"]] as Line : [])]];
  for (const [title, c] of [["Today", today], ["Month", total]] as const) {
    if (c) lines.push([[start(title, 7, cells), undefined, true], [start(fit(c.load?.find(s => cells(s) <= wide - 7) ?? c.load?.at(-1) ?? "", wide - 7, cells), wide - 7, cells), "quiet"], ...costs(c)]);
  }
  if (models.length) {
    lines.push([]);
    const most = Math.max(...models.map(m => m.tokens), 1);
    for (const m of models) {
      const share = "▰".repeat(Math.max(1, Math.round(m.tokens / most * 10)));
      // hepos and BYOK can share only the last row, the sum of the rest.
      const color: Role = m.hepos && m.byok ? "quiet" : m.byok ? "byok" : m.hepos ? "hepos" : "faint";
      const gap = wide - name - 2 - (bars && bars + 2) - size;
      // No room for a name beside its amounts.
      if (name < 8) { lines.push([[fit(m.name, room, cells)]], costs(m)); continue; }
      lines.push([[start(fit(m.name, name, cells), name + 2, cells)], ...(bars ? [[share.padEnd(bars + 2), color]] as Line : []), [" ".repeat(gap)], [end(m.amount, size, cells), "quiet"], ...costs(m)]);
    }
  }
  if (budgets.length) lines.push([]);
  const labels = widest(budgets.map(b => b.label), cells);
  for (const [i, b] of budgets.entries()) {
    const words = b.text.find(s => labels + 14 + cells(s) <= room) ?? b.text.at(-1)!, role = i ? "ok" : tone;
    lines.push([[start(b.label, labels + 2, cells), "quiet"], ...(b.percent === undefined ? [] : [[`${bar(b.percent)}  `, role === "ok" ? "hepos" : role]] as Line), [words, role === "ok" ? undefined : role]]);
  }
  const said = [...notes, ...(models.some(m => m.workspace) ? [`${mark}the workspace's key`] : [])];
  // An empty line is where another part begins. The note is about the ones above, so it only gets some space.
  if (said.length) lines.push([[""]]);
  // As few lines as they fit on.
  let note = "";
  for (const s of said) {
    if (note && cells(note) + 3 + cells(s) > room) { lines.push([[note, "quiet"]]); note = ""; }
    note += `${note && " · "}${s}`;
  }
  if (note) lines.push([[note, "quiet"]]);
  return lines;
}
