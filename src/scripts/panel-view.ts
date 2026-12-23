// Turns keys into choices, and draws the omp and Pi panel in the harness's own theme.
import { inks, type Ink, type Theme } from "./ink.ts";
import { layout, matching, type Model, type Page, type Row } from "./panel-layout.ts";
import { fit, text, type Cells } from "./panel-state.ts";

export { matching };
export type { Model, Option, Page } from "./panel-layout.ts";
type Keys = { keysFor?(action: string): string[]; getKeys?(action: string): string[] };
// omp lends the terminal to a program with suspend. Pi stops and starts.
export type Terminal = { requestRender(force?: boolean): void; size?(): { rows: number }; terminal?: { rows: number }; suspend?<T>(work: () => Promise<T>): Promise<T>; stop?(): void; start?(): void };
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

// The address on a screen of its own, which the terminal wraps by itself: only then is a selection over several lines
// one address again. Nothing of it stays on the screen or in the scrollback.
async function alone(terminal: Terminal, model: Model, page: Page, signal: AbortSignal) {
  const { stdin, stdout } = process, render = model.render;
  const show = async () => {
    const { promise, resolve } = Promise.withResolvers<void>(), end = () => resolve();
    model.render = () => { if (model.page !== page) end(); };
    signal.addEventListener("abort", end, { once: true });
    stdout.write(`\x1b[?1049h\x1b[2J\x1b[H${page.busy && page.head ? `${text(page.head)}\r\n\r\n` : ""}Open the address below.\r\n\r\n${text(page.address!.url)}\r\n\r\nEnter Back`);
    stdin.setRawMode?.(true);
    stdin.once("data", end);
    stdin.resume();
    try { await promise; } finally {
      stdin.off("data", end);
      stdin.pause();
      stdin.setRawMode?.(false);
      signal.removeEventListener("abort", end);
      stdout.write("\x1b[?1049l");
      model.render = render;
    }
  };
  if (terminal.suspend) await terminal.suspend(show);
  else {
    try { terminal.stop?.(); await show(); } finally { terminal.start?.(); }
  }
  terminal.requestRender(true);
}

// The panel's rows and what a key does to them, for every harness that draws in a terminal by itself.
export function screen(model: Model, cells: Cells, ink: Pick<Ink, "sign">, terminal: Terminal, close: () => void, signal: AbortSignal, binding = (_: string, fallback: string) => [fallback]) {
  const { hub, step } = layout(cells, ink);
  const up = binding("up", "up"), down = binding("down", "down");
  const enter = binding("confirm", "enter"), esc = binding("cancel", "escape");
  let scroll = 0, maxScroll = 0, shown: Page | undefined;
  return {
    key(key: string) {
      if (key === "ctrl+c") return close();
      const { page, hub } = model;
      if (page) {
        if (esc.includes(key) || (key === "left" && page.filter === undefined)) return page.done();
        if (page.address && key === "c") return page.address.copy();
        if (page.address && key === "a") return void alone(terminal, model, page, signal).catch(() => {
          if (page.address) page.address.words = "The address cannot be shown here. Press c to copy it.";
          terminal.requestRender(true);
        });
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
    rows(width: number, height: number): Row[] {
      if (model.page !== shown) { shown = model.page; scroll = 0; }
      const drawn = model.page ? step(model, model.page, width, height, scroll) : { rows: hub(model, width, height), scroll: 0, maxScroll: 0 };
      ({ scroll, maxScroll } = drawn);
      return drawn.rows;
    },
  };
}

export function view(model: Model, cells: Cells, signal: AbortSignal): Factory {
  return (terminal, theme, keys, done) => {
    const ink = inks(theme);
    const close = () => done("close");
    const { key, rows } = screen(model, cells, ink, terminal, close, signal, (action, fallback) => {
      const name = `tui.select.${action}`;
      return [...(keys.keysFor?.(name) ?? keys.getKeys?.(name) ?? []), fallback];
    });
    signal.addEventListener("abort", close, { once: true });
    model.render = () => terminal.requestRender();
    model.close = close;

    return {
      invalidate() {},
      dispose() { signal.removeEventListener("abort", close); model.render = () => {}; },
      handleInput: data => key(chord(data)),
      render(cols) {
        if (cols < 28) return [fit("Widen the panel · Esc Close", cols, cells)];
        const tall = terminal.size?.().rows ?? terminal.terminal?.rows ?? 24;
        return rows(Math.min(cols - 2, 96), Math.max(5, tall - 3, Math.min(tall, 8))).map(({ line, on }) => ` ${on ? ink.selected(ink.line(line)) : ink.line(line)}`);
      },
    };
  };
}
