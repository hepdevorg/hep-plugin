// Draws the omp and Pi panel in the harness's own theme and turns keys into choices.
import { inks, type Theme } from "./ink.ts";
import { layout, matching, type Model, type Page } from "./panel-layout.ts";
import { fit, type Cells } from "./panel-state.ts";

export { matching };
export type { Model, Option, Page } from "./panel-layout.ts";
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

export function view(model: Model, cells: Cells, signal: AbortSignal): Factory {
  return (terminal, theme, keys, done) => {
    const ink = inks(theme);
    const { hub, step } = layout(cells, ink);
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
        const drawn = model.page ? step(model, model.page, width, height, scroll) : { rows: hub(model, width, height), scroll: 0, maxScroll: 0 };
        ({ scroll, maxScroll } = drawn);
        return drawn.rows.map(({ line, on }) => ` ${on ? ink.selected(ink.line(line)) : ink.line(line)}`);
      },
    };
  };
}
