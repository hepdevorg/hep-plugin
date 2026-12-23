// /{{plugin}} in OpenCode's terminal app: the panel omp and Pi have, drawn in a dialog of OpenCode's own. OpenCode loads
// this file only there, and gives it these modules. Without a terminal only server.ts runs.
// Only the host API it calls is typed here, so the plugin needs no host package.
// @ts-ignore: resolved by OpenCode at run time
import { BoxRenderable, RGBA, StyledText, TextAttributes, TextRenderable } from "@opentui/core";
// @ts-ignore: resolved by OpenCode at run time
import { createEffect } from "solid-js";
import { brainHere } from "./scripts/brain-setup.ts";
import { brandName, colored, inks, type Role, type Span } from "./scripts/ink.ts";
import { near, openCodeActions, type OpenCode, type OpenCodeContext } from "./scripts/opencode-live.ts";
import { copy, local as computer } from "./scripts/panel.ts";
import type { Model, Row } from "./scripts/panel-layout.ts";
import { createPanel } from "./scripts/panel-steps.ts";
import { screen, type Terminal } from "./scripts/panel-view.ts";

const target = { harness: "opencode" as const, environment: "{{env}}" as const, provider: "{{provider}}", server: "{{hepm}}" };

type Color = object;
interface Theme {
  text: { base: Color; muted: Color; faint: Color; feedback: Record<"success" | "warning" | "error" | "info", { base: Color }> };
  hue: { accent: Record<number, Color> };
  background: { raised: { high: Color } };
}
interface Key { name: string; sequence: string; ctrl: boolean; meta: boolean; shift: boolean }
interface Context extends OpenCode {
  readonly renderer: { width: number; height: number; on(event: "resize", run: () => void): void; off(event: "resize", run: () => void): void; suspend(): Promise<void>; resume(): Promise<void>;
    copyToClipboardOSC52(text: string): boolean; getSelection(): { getSelectedText(): string } | null };
  readonly theme: { surface(name: "dialog"): Theme };
  readonly themeMode: "dark" | "light";
  readonly keymap: OpenCode["keymap"] & { layer(factory: () => { mode: string; priority?: number; commands: object[] }): void };
  readonly ui: OpenCode["ui"] & {
    dialog: { show(render: () => object, onClose: () => void): void; set(options: { size: "large"; centered: boolean }): void; clear(): void };
    toast: { show(options: { title: string; message: string; variant: "info" | "warning" | "error"; duration: number }): void };
    router: { current(): { type: string; sessionID?: string } };
  };
}

// The names panel-view.ts has for keys. A letter comes as it was typed.
const keys: Record<string, string> = { return: "enter", linefeed: "enter", kpenter: "enter", pagedown: "\x1b[6~", pageup: "\x1b[5~", space: " " };
const green = { dark: "#86d489", light: "#008e32" };
const cells = (s: string): number => Bun.stringWidth(s);
declare const Bun: { stringWidth(s: string): number };
// When OpenCode unloaded this part under an open panel, as it does while its server starts again. The next one opens it.
let left = 0;

export default {
  id: "hepos.panel.{{plugin}}",
  setup(context: Context) {
    const { data, keymap, renderer, ui } = context, { env, platform } = process;
    const color = colored(env), ink = inks({ fg: (_, s) => s, bold: s => s }, env, platform);
    const actions = openCodeActions(context, target, "{{hepm_url}}", async text => renderer.copyToClipboardOSC52(text));

    // The folder that OpenCode works in now, and the session if there is one.
    const here = () => {
      const route = ui.router.current(), session = route.type === "session" ? route.sessionID : undefined;
      const info = session === undefined ? undefined : data.session.get(session);
      return { session, location: info?.location ?? context.location ?? data.location.default(), subpath: info?.subpath };
    };
    const place = () => { const { location: { directory, workspaceID }, session, subpath } = here(); return JSON.stringify([directory, workspaceID, session, subpath]); };

    // Until the person closes the panel. turn tells an opening that a newer one took its place, and at is where it reads.
    let wanted = false, turn = 0, at = "";
    async function open(): Promise<void> {
      if (wanted) return;
      const own = ++turn;
      wanted = true;
      at = place();
      const { session, location, subpath } = here(), local = await near(context, location).catch(() => undefined);
      if (own !== turn) return;
      if (local === undefined) {
        wanted = false;
        return ui.toast.show({ title: "hepos", message: "OpenCode's server does not answer. Try again in a moment.", variant: "warning", duration: 8000 });
      }
      await panel.open("", {
        session, location, away: !local, cwd: subpath ? `${location.directory}/${subpath}` : location.directory, mode: "tui", hasUI: true, isIdle: () => true,
        ui: { notify: (message, variant) => ui.toast.show({ title: "hepos", message, variant, duration: 8000 }), setStatus() {}, getEditorText: () => "", setEditorText() {} },
      });
      if (own === turn) wanted = false;
    }
    // What was read belongs to another folder or another connection now. The panel begins again there.
    async function again(): Promise<void> {
      if (!wanted) return;
      wanted = false;
      panel.reset();
      return open();
    }

    function draw(model: Model, signal: AbortSignal, close: () => void) {
      const body = new TextRenderable(renderer, { wrapMode: "none" });
      const box = new BoxRenderable(renderer, { focusable: true, paddingBottom: 1, onKeyDown: ({ name, sequence, ctrl, meta, shift }: Key) =>
        key(ctrl || meta ? `${ctrl ? "ctrl" : "meta"}+${name}` : keys[name] ?? (/^[^\p{Cc}]$/u.test(sequence) ? sequence : shift && name.length === 1 ? name.toUpperCase() : name)) });
      const terminal: Terminal = { requestRender: () => paint(), async suspend(work) {
        await renderer.suspend();
        try { return await work(); } finally { await renderer.resume(); }
      } };
      const { key, rows } = screen(model, cells, ink, terminal, close, signal);
      let drawn: Row[] = [];
      function paint() {
        const { width, height } = renderer, pad = width < 60 ? 1 : 2;
        // OpenCode leaves a quarter of the window over a dialog. A small window needs it.
        const centered = height < 40;
        ui.dialog.set({ size: "large", centered });
        box.paddingLeft = box.paddingRight = pad;
        drawn = rows(Math.min(88, width - 2) - 2 * pad, Math.max(5, (centered ? height : height - Math.floor(height / 4)) - 2));
        const { text, hue, background } = context.theme.surface("dialog"), { success, warning, error, info } = text.feedback;
        const colors: Record<Role, Color> = { focus: hue.accent[200]!, quiet: text.muted, faint: text.faint, rule: text.faint, ok: success.base, warn: warning.base, bad: error.base, byok: info.base, hepos: RGBA.fromHex(green[context.themeMode]) };
        const span = ([words, role, strong]: Span, on = false) => words.split(brandName).flatMap((s, i) => s ? [{
          __isChunk: true, text: s, fg: !color || (i % 3 !== 2 && !role) ? text.base : colors[i % 3 === 2 ? "hepos" : role!], ...(on && color && { bg: background.raised.high }),
          attributes: color ? (strong ? TextAttributes.BOLD : 0) | (role === "rule" ? TextAttributes.DIM : 0) : 0,
        }] : []);
        body.content = new StyledText(drawn.flatMap(({ line, on }, i) => [...(i ? [{ __isChunk: true, text: "\n" }] : []), ...line.flatMap(part => span(part, on))]));
      }
      model.render = paint;
      // A press on a row does what Enter does there. After a selection it is only the end of that.
      body.onMouseUp = ({ y }: { y: number }) => {
        const id = drawn[y - body.y]?.id;
        if (id === undefined || renderer.getSelection()?.getSelectedText()) return;
        if (model.page) return model.page.done(id);
        model.focus = id;
        model.act(id);
      };
      box.add(body);
      // Esc goes back one level. On the first screen it is OpenCode's, which closes the dialog.
      keymap.layer(() => ({ mode: "modal", priority: 1, commands: [{ bind: "escape", title: "Back", group: "hepos", run() {
        if (!model.page || renderer.getSelection()) return false;
        model.page.done();
      } }] }));
      // Also draws again with another theme.
      createEffect(paint);
      createEffect(() => { if (place() !== at) queueMicrotask(again); });
      queueMicrotask(() => box.focus());
      return box;
    }

    const panel = createPanel<OpenCodeContext>({
      // Without arguments: with them OpenCode needs a second Enter to run a command.
      registerCommand(name, { description }) {
        keymap.layer(() => ({ mode: "global", commands: [{ id: `hepos.panel.${name}`, title: description, group: "hepos", palette: true, slash: { name }, run: () => open() }] }));
      },
    }, "{{plugin}}", target, actions, {
      ...computer, copy: (text, signal) => copy(text, signal, actions.terminalCopy),
      show: async () => (model, signal) => {
        let shown = true;
        actions.watch(signal);
        const { promise, resolve } = Promise.withResolvers<void>(), close = () => { if (shown) ui.dialog.clear(); }, paint = () => model.render();
        model.close = close;
        signal.addEventListener("abort", close, { once: true });
        renderer.on("resize", paint);
        ui.dialog.show(() => draw(model, signal, close), () => {
          shown = false;
          renderer.off("resize", paint);
          signal.removeEventListener("abort", close);
          model.render = () => {};
          resolve();
        });
        return promise;
      },
    }, { project: async cwd => (await brainHere(computer.checkout, cwd)).project });
    const stop = data.on("server.connected", again);
    if (Date.now() - left < 30_000) void open();
    left = 0;
    return () => {
      if (wanted) left = Date.now();
      turn++;
      stop();
      actions.stop();
      panel.reset();
    };
  },
};
