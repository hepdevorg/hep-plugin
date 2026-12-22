import { stripVTControlCharacters } from "node:util";

export type Row = {
  label: string; value: string; detail: string; action: string;
  warning?: boolean; evidence: string[]; command?: string; reload?: boolean; lesson?: boolean;
};
// A list only picks one of its rows: there is no session to verify or refresh.
export type Screen = { title: string; scope: string; rows: Row[]; notice?: string; list?: boolean };
export type Intent = "refresh" | "probe" | "switch" | "stage" | "reload" | "lesson" | "close";
type Theme = { fg(color: string, text: string): string; bold(text: string): string };
type Keys = { keysFor?(action: string): string[]; getKeys?(action: string): string[] };
type Terminal = { requestRender(): void; size?(): { rows: number }; terminal?: { rows: number } };
type Cells = (s: string) => number;
type Factory = (terminal: Terminal, theme: Theme, keys: Keys, done: (intent: Intent) => void) => {
  render(width: number): string[]; handleInput(data: string): void; invalidate(): void; dispose(): void;
};
export type Custom = (factory: Factory, options: { overlay: boolean; signal: AbortSignal }) => Promise<Intent | undefined>;

// Host text can contain control strings, directional overrides or newlines. Keep grapheme joins.
export function text(s: string) {
  return stripVTControlCharacters(s).replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, " ").trim();
}
const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" });
function fit(s: string, width: number, cells: Cells) {
  if (width <= 0) return "";
  if (cells(s) <= width) return s;
  let left = "", right = "";
  const parts = Array.from(segments.segment(s), part => part.segment);
  let room = width - 1;
  for (let i = parts.length - 1; i >= 0; i--) {
    const w = cells(parts[i]);
    if (room - w < width * .6) break;
    right = parts[i] + right;
    room -= w;
  }
  for (const part of parts) {
    room -= cells(part);
    if (room < 0) break;
    left += part;
  }
  return left + "…" + right;
}
function wrap(value: string, width: number, cells: Cells) {
  const lines = [];
  let line = "", used = 0;
  for (const word of value.split(" ")) {
    if (line && used + 1 + cells(word) > width) {
      lines.push(line); line = ""; used = 0;
    }
    if (line) { line += " "; used++; }
    if (cells(word) <= width) { line += word; used += cells(word); continue; }
    for (const { segment } of segments.segment(word)) {
      const n = cells(segment);
      if (used + n > width) { lines.push(line); line = ""; used = 0; }
      line += segment; used += n;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// omp hands rows raw input, not the parsed KeyEvent expected by its keybindings manager.
function chord(data: string): string {
  if (data === "\x1b[A" || data === "\x1bOA") return "up";
  if (data === "\x1b[B" || data === "\x1bOB") return "down";
  if (data === "\r" || data === "\n") return "enter";
  if (data === "\x1b") return "escape";
  if (data.length === 1 && data.charCodeAt(0) < 27) return `ctrl+${String.fromCharCode(data.charCodeAt(0) + 96)}`;
  const m = /^\x1b\[(\d+)(?:;(\d+)(?::[12])?)?u$/.exec(data);
  if (!m || +m[1] > 0x10ffff) return data;
  const name = String.fromCodePoint(+m[1]);
  return m[2] === "5" ? `ctrl+${name}` : !m[2] || m[2] === "1" ? chord(name) : data;
}

export function view(screen: Screen, focus: { index: number }, cells: Cells, signal: AbortSignal, busy = false): Factory {
  return (terminal, theme, keys, done) => {
    const color = !process.env.NO_COLOR;
    const paint = (tone: string, s: string) => color ? theme.fg(tone, s) : s;
    const bold = (s: string) => color ? theme.bold(s) : s;
    const accent = (s: string) => paint("accent", bold(s));
    const muted = (s: string) => paint("muted", s);
    const binding = (action: string, fallback: string) => {
      const key = `tui.select.${action}`;
      return [...(keys.keysFor?.(key) ?? keys.getKeys?.(key) ?? []), fallback];
    };
    const up = binding("up", "up"), down = binding("down", "down");
    const enter = binding("confirm", "enter"), esc = binding("cancel", "escape");
    let review = false, scroll = 0, maxScroll = 0;
    const close = () => done("close");
    signal.addEventListener("abort", close, { once: true });
    return {
      invalidate() {},
      dispose() { signal.removeEventListener("abort", close); },
      handleInput(data) {
        const key = chord(data);
        if (esc.includes(key) || key === "ctrl+c") {
          if (!review || key === "ctrl+c") return close();
          review = false;
        } else if (busy) return;
        else if (down.includes(key) || up.includes(key)) {
          const step = down.includes(key) ? 1 : -1;
          if (review) scroll = Math.max(0, Math.min(maxScroll, scroll + step));
          else focus.index = (focus.index + step + screen.rows.length) % screen.rows.length;
        } else if (enter.includes(key)) {
          const row = screen.rows[focus.index];
          if (!review) { review = true; scroll = 0; }
          else if (row.lesson) return done("lesson");
          else if (row.command) return done("stage");
          else if (row.action === "Switch") return done("switch");
          else if (row.action === "Verify") return done("probe");
          else review = false;
        } else if (key === "r" && !screen.list) return done("refresh");
        else if (key === "v" && !review && !screen.list) return done("probe");
        else if (key === "l" && review && screen.rows[focus.index].reload) return done("reload");
        else return;
        terminal.requestRender();
      },
      render(cols) {
        if (cols < 28) return [fit("Widen panel · Esc Back", cols, cells)];
        const width = Math.min(cols - 2, 88);
        const height = Math.max(6, (terminal.size?.().rows ?? terminal.terminal?.rows ?? 24) - 3);
        const compact = width < 57 || height < 16;
        const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - cells(s)));
        const head = review ? screen.rows[focus.index].label : screen.title;
        const scope = fit(screen.scope, width - cells(head) - 2, cells);
        const lines = [accent(head) + muted(" " + "─".repeat(Math.max(0, width - cells(head) - cells(scope) - 2)) + " " + scope)];
        const row = screen.rows[focus.index];
        if (!compact) lines.push("");
        if (review) {
          const instructions = [row.value, row.detail, ...row.evidence].flatMap(value => wrap(text(value), width, cells));
          const reload = row.reload;
          const count = Math.max(1, height - lines.length - (reload ? 3 : 2));
          maxScroll = Math.max(0, instructions.length - count);
          scroll = Math.min(maxScroll, scroll);
          lines.push(...instructions.slice(scroll, scroll + count).map((s, i) => i + scroll ? s : bold(s)));
          if (reload) lines.push(muted("l Reload Pi when idle"));
          const verb = row.command ? "Prepare command" : row.lesson || ["Switch", "Verify"].includes(row.action) ? row.action : "Back";
          const hint = `${maxScroll ? "↑↓ Scroll  " : ""}Enter ${verb}  Esc Back`;
          lines.push("", muted(cells(hint) > width ? "↑↓  Enter  Esc Back" : hint));
        } else {
          if (screen.notice) lines.push(paint("warning", fit(screen.notice, width, cells)));
          const start = lines.length;
          let anchor = start;
          for (const [i, item] of screen.rows.entries()) {
            const active = i === focus.index;
            const label = (active ? "> " : "  ") + pad(item.label, 11);
            const action = compact ? "" : pad("", 11 - cells(item.action)) + item.action;
            const room = width - cells(label) - cells(action);
            const value = fit(text(item.value), room, cells);
            if (active) anchor = lines.length;
            lines.push((active ? accent(label) : i === 0 ? bold(label) : muted(label)) +
              (item.warning ? paint("warning", value) : active || i === 0 ? bold(value) : value) +
              (compact ? "" : pad("", room - cells(value)) + (active ? accent(action) : muted(action))));
            if (active) {
              const indent = compact ? "    " : "             ";
              const detail = wrap(text(item.detail), width - indent.length, cells);
              const limit = compact ? 2 : 3;
              if (detail.length > limit) detail[limit - 1] = fit(detail.slice(limit - 1).join(" "), width - indent.length, cells);
              for (const s of detail.slice(0, limit)) lines.push(indent + muted(s));
              if (compact) lines.push(indent + accent(item.action));
            }
            if (!compact && i === 0) lines.push("");
          }
          const keys = busy ? "Esc Cancel" : screen.list ? "↑↓ Move  Enter Review  Esc Stop" : compact ? "↑↓ Move  Enter Review  r Refresh  Esc Back" : "↑↓ Move    Enter Review    v Verify    r Refresh    Esc Back";
          const gap = lines.length + 2 <= height;
          const overflow = lines.length + 1 - height;
          if (overflow > 0) {
            lines.splice(start, Math.min(overflow, anchor - start));
            lines.length = Math.min(lines.length, height - 1);
          }
          if (gap) lines.push("");
          lines.push(muted(cells(keys) <= width ? keys : screen.list ? "↑↓  Enter  Esc Stop" : "↑↓  Enter  r  Esc Back"));
        }
        return lines.map(line => " " + line);
      },
    };
  };
}
