import { diagnose, runHep } from "./diagnostics.ts";
import {
  conflicted, directory, firstRow, flags, hepCommands, sameChoice, sections, summarize, summary, switchDetail, switchTitle, verified, verifyQuestion,
  type Live, type Screen, type Target, type Workspace,
} from "./panel-state.ts";
import { view, type Custom } from "./panel-view.ts";

interface Dialog { signal: AbortSignal }
export interface PanelContext {
  cwd: string;
  mode: string;
  hasUI: boolean;
  agent?: { kind: string };
  isIdle(): boolean;
  reload?(): Promise<void>;
  ui: {
    notify(message: string, level: "info" | "warning" | "error"): void;
    setStatus(key: string, message: string | undefined): void;
    custom?: Custom;
    getEditorText(): string;
    setEditorText(command: string): void;
    select(title: string, options: string[], dialog: Dialog): Promise<string | undefined>;
    input(title: string, placeholder: string, dialog: Dialog): Promise<string | undefined>;
    searchSelect?(title: string, source: {
      noun: string; debounceMs: number;
      search(query: string): Promise<{ items: { label: string; value: string }[] }>;
    }, dialog: Dialog): Promise<string | undefined>;
    confirm(title: string, detail: string, dialog: Dialog): Promise<boolean>;
  };
}
export interface PanelHost<C extends PanelContext> {
  registerCommand(name: string, config: {
    description: string;
    getArgumentCompletions(prefix: string): { value: string; label: string }[] | null;
    handler(args: string, ctx: C): Promise<void>;
  }): void;
  registerShortcut?(shortcut: string, config: { description: string; handler(ctx: C): Promise<void> }): void;
}

async function choose(ctx: PanelContext, target: Target, values: Workspace[], signal: AbortSignal) {
  const current = values.find(w => w.current)!;
  const choices = values.filter(w => !w.current).map(w => ({ label: `${w.name} · ${w.id}`, value: w.id }));
  const title = switchTitle(target.environment);
  const search = async (query: string) => {
    const needle = query.trim().toLowerCase();
    return { items: choices.filter(item => item.label.toLowerCase().includes(needle)) };
  };
  let id: string | undefined;
  if (ctx.ui.searchSelect) {
    id = await ctx.ui.searchSelect(title, { noun: "workspaces", debounceMs: 0, search }, { signal });
  } else {
    // Pi's standard selector has no filter. Narrow a long list using its native input.
    let items = choices;
    while (!signal.aborted) {
      const filter = "Search by name or ID…";
      const labels = items.map(item => item.label);
      if (choices.length > 6) labels.unshift(filter);
      else if (choices.length > 1) labels.push(filter);
      const selected = await ctx.ui.select(items.length ? title : "No matches", labels, { signal });
      if (selected !== filter || signal.aborted) {
        id = items.find(item => item.label === selected)?.value;
        break;
      }
      const query = await ctx.ui.input(title, "Name or ID · empty shows all", { signal });
      if (query !== undefined) items = (await search(query)).items;
    }
  }
  const next = values.find(w => w.id === id && !w.current);
  if (!next || signal.aborted) return;
  const confirmed = await ctx.ui.confirm(`${title}?`, switchDetail(target.environment, current, next).join("\n"), { signal });
  if (confirmed === true && !signal.aborted) return next;
}

export function registerPanel<C extends PanelContext>(host: PanelHost<C>, name: string, target: Target,
  live: (ctx: C, reload?: AbortSignal) => Promise<Live>, measure: () => Promise<(s: string) => number>, beforeReload?: (ctx: C) => void) {
  let active: AbortController | undefined;
  function reset() {
    active?.abort();
    active = undefined;
  }
  const key = `${name}-doctor`;
  async function open(args: string, ctx: C, reloaded = false) {
    if (!ctx.hasUI || ctx.mode !== "tui" || ctx.agent?.kind === "sub" || active) return;
    const { ui, cwd } = ctx;
    const section = args.trim().toLowerCase() || "doctor";
    if (!sections.includes(section)) return ui.notify(`/${name} ${sections.join(" | ")}`, "info");
    if (target.harness === "omp" && !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(target.profile ?? "")) {
      return ui.notify("Check the running omp profile before opening Doctor.", "warning");
    }
    const controller = active = new AbortController();
    const { signal } = controller;
    signal.addEventListener("abort", () => ui.setStatus(key, undefined), { once: true });
    try {
      const cells = await measure();
      if (signal.aborted) return;
      const focus = { index: 0 };
      const overlay = target.harness === "pi"
        ? { signal, overlay: true, overlayOptions: { width: "100%", anchor: "bottom-center" } }
        : { signal, overlay: true };
      let screen: Screen | undefined, workspaces: Workspace[] | undefined;
      let probe = false, expected: string | undefined;
      let notice = reloaded ? "Pi reloaded · Session checked again" : undefined;
      const list = async () => {
        const { args, timeout } = hepCommands.list(target.environment);
        const result = await runHep(args, cwd, signal, timeout);
        return result.code === 0 ? directory(result.stdout, target.environment) : undefined;
      };
      while (!signal.aborted) {
        ui.setStatus(key, probe ? "hepos · Verifying workspaces…" : "hepos · Checking session…");
        // Listing can renew CLI access. Doctor only probes the cached grant.
        const memberships = probe ? list() : undefined;
        const reportAfterList = memberships
          ? memberships.then(() => diagnose(target, cwd, signal, true))
          : diagnose(target, cwd, signal);
        const request = Promise.all([reportAfterList, live(ctx, reloaded && !screen ? signal : undefined), memberships] as const);
        if (probe && screen && ui.custom) {
          const busy = view({ ...screen, notice: "Verifying workspace access…" }, focus, cells, signal, true);
          const result = await ui.custom((term, theme, keys, done) => {
            const component = busy(term, theme, keys, done);
            const finish = () => { if (!signal.aborted) done("refresh"); };
            void request.then(finish, finish);
            return component;
          }, overlay);
          if (result !== "refresh") { controller.abort(); return; }
        }
        const [report, session, values] = await request;
        if (signal.aborted) return;
        ui.setStatus(key, undefined);
        workspaces = undefined;
        if (probe) {
          const outcome = verified(report, values, expected);
          workspaces = outcome.workspaces;
          notice = outcome.notice ?? notice;
          expected = undefined;
        }
        const next = summarize(target, report, session, workspaces);
        if (section === "setup") next.title = "hepos · Setup";
        if (!screen) focus.index = reloaded ? 2 : firstRow(section, next.rows, session);
        else if (conflicted(next.rows)) focus.index = 2;
        screen = next;
        screen.notice = notice;
        if (!ui.custom) {
          ui.notify(summary(screen), "info");
          return;
        }
        notice = undefined;
        probe = false;
        for (;;) {
          const render = view(screen, focus, cells, signal);
          let visible = true;
          const intent = await ui.custom((term, theme, keys, done) => {
            const component = render(term, theme, keys, done);
            // A slow namespace can outlive the reload deadline. Keep the
            // current review and cursor rather than reopening the panel.
            if (session.mcpPending) {
              const update = async () => {
                if (!visible || signal.aborted) return;
                const latest = await live(ctx);
                if (!visible || signal.aborted) return;
                next.rows[3] = summarize(target, report, latest, workspaces).rows[3];
                term.requestRender();
              };
              void session.mcpPending.then(update, update).catch(() => {
                if (visible && !signal.aborted) ui.notify("Check hepm in /mcp.", "warning");
              });
            }
            return component;
          }, overlay);
          visible = false;
          if (!intent || intent === "close" || signal.aborted) return;
          if (intent === "refresh") break;
          if (intent === "probe") {
            const { title, detail } = verifyQuestion(target.environment);
            const consent = await ui.confirm(title, detail, { signal });
            if (signal.aborted) return;
            if (consent !== true) continue;
            probe = true;
            break;
          }
          if (intent === "stage") {
            const command = screen.rows[focus.index].command;
            if (!command) continue;
            if (ui.getEditorText()) {
              screen.notice = `Draft kept · Run ${command} separately`;
              continue;
            }
            ui.setEditorText(command);
            return;
          }
          if (intent === "reload" && target.harness === "pi") {
            if (!ctx.reload || !ctx.isIdle()) {
              screen.notice = "Use /reload when Pi is idle";
              continue;
            }
            const consent = await ui.confirm("Reload Pi extensions?", "Reload extensions and project context, then refresh this Gateway catalog. No model call.", { signal });
            if (signal.aborted) return;
            if (consent !== true) continue;
            if (ctx.isIdle()) {
              beforeReload?.(ctx);
              await ctx.reload();
            } else ui.notify("Pi is busy. Use /reload when idle.", "info");
            return;
          }
          if (intent !== "switch" || !workspaces) continue;
          const candidate = await choose(ctx, target, workspaces, signal);
          if (signal.aborted) return;
          if (!candidate) { screen.notice = "Canceled · CLI workspace unchanged"; continue; }
          ui.setStatus(key, "hepos · Rechecking selection…");
          const fresh = await list();
          if (signal.aborted) return;
          if (!sameChoice(workspaces, fresh, candidate)) {
            notice = "Selection changed · Verify again";
            break;
          }
          ui.setStatus(key, "hepos · Switching CLI workspace…");
          const { args, timeout } = hepCommands.use(target.environment, candidate.id);
          const result = await runHep(args, cwd, signal, timeout);
          if (result.code === 0) expected = candidate.id;
          else notice = "Switch unconfirmed · Check before retrying";
          probe = true;
          break;
        }
      }
    } catch {
      if (!signal.aborted) ui.notify(`Panel unavailable. Terminal: hep doctor ${flags(target)}`, "warning");
    } finally {
      if (active === controller) { active = undefined; ui.setStatus(key, undefined); }
    }
  }
  const description = `Check and repair hepos · ${target.environment.toUpperCase()}`;
  host.registerCommand(name, {
    description,
    getArgumentCompletions(prefix) {
      const items = sections.filter(value => value.startsWith(prefix.trim().toLowerCase())).map(value => ({ value, label: value }));
      return items.length ? items : null;
    },
    handler: open,
  });
  host.registerShortcut?.(name === "hep" ? "ctrl+alt+h" : "ctrl+alt+j", { description, handler: ctx => open("", ctx) });
  return { reset, open };
}
