import { diagnose, runHep } from "./diagnostics.ts";
import { directory, flags, summarize, type Live, type Target, type Workspace } from "./panel-state.ts";
import { view, type Custom, type Screen } from "./panel-view.ts";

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
const sections = ["doctor", "setup", "workspace", "registry", "brain"];

async function choose(ctx: PanelContext, target: Target, values: Workspace[], signal: AbortSignal) {
  const current = values.find(w => w.current)!;
  const choices = values.filter(w => !w.current).map(w => ({ label: `${w.name} · ${w.id}`, value: w.id }));
  const title = `Switch CLI workspace · ${target.environment.toUpperCase()}`;
  const selected = ctx.ui.searchSelect ? undefined : await ctx.ui.select(title, choices.map(item => item.label), { signal });
  const id = ctx.ui.searchSelect ? await ctx.ui.searchSelect(title, {
    noun: "workspaces", debounceMs: 0,
    async search(query) {
      const needle = query.toLowerCase();
      return { items: choices.filter(item => item.label.toLowerCase().includes(needle)) };
    },
  }, { signal }) : choices.find(item => item.label === selected)?.value;
  const next = values.find(w => w.id === id && !w.current);
  if (!next || signal.aborted) return;
  const confirmed = await ctx.ui.confirm(`${title}?`,
    `From ${current.name} (${current.id})\nTo ${next.name} (${next.id})\nChanges every ${target.environment.toUpperCase()} CLI terminal. Gateway and hepm keep their grants.`, { signal });
  if (confirmed === true && !signal.aborted) return next;
}

export function registerPanel<C extends PanelContext>(host: PanelHost<C>, name: string, target: Target,
  live: (ctx: C) => Promise<Live>, measure: () => Promise<(s: string) => number>) {
  let active: AbortController | undefined;
  function reset() {
    active?.abort();
    active = undefined;
  }
  const key = `${name}-doctor`;
  async function open(args: string, ctx: C) {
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
      let screen: Screen | undefined, workspaces: Workspace[] | undefined;
      let probe = false, expected: string | undefined;
      let notice: string | undefined;
      const list = async () => {
        const result = await runHep(["workspaces", "list", "--json", "--env", target.environment], cwd, signal, 5000);
        return result.code === 0 ? directory(result.stdout, target.environment) : undefined;
      };
      while (!signal.aborted) {
        ui.setStatus(key, probe ? "hepos · Verifying workspaces…" : "hepos · Checking session…");
        const request = Promise.all([diagnose(target, cwd, signal, probe), live(ctx), probe ? list() : undefined] as const);
        if (probe && screen && ui.custom) {
          const busy = view({ ...screen, notice: "Verifying workspace access…" }, focus, cells, signal, true);
          const result = await ui.custom((term, theme, keys, done) => {
            const component = busy(term, theme, keys, done);
            const finish = () => { if (!signal.aborted) done("refresh"); };
            void request.then(finish, finish);
            return component;
          }, { overlay: true, signal });
          if (result !== "refresh") { controller.abort(); return; }
        }
        const [report, session, values] = await request;
        if (signal.aborted) return;
        ui.setStatus(key, undefined);
        const current = values?.find(w => w.current)?.id;
        const grant = report.checks.get("cli.workspace");
        if (probe && (!values || !values.length || (grant?.workspace_id && current !== grant.workspace_id) || grant?.state === "stale")) {
          notice = !values ? "Workspace list unavailable" : !values.length ? "No workspace memberships" : "Workspace changed · Verify again";
          workspaces = undefined;
        } else workspaces = values;
        if (expected) {
          notice = current === expected && workspaces ? "CLI workspace changed · Recheck other grants" : "Switch unverified · Check before retrying";
          expected = undefined;
        }
        const next = summarize(target, report, session, workspaces);
        if (section === "setup") next.title = "hepos · Setup";
        if (!screen) {
          const index = section === "workspace" ? 0 : section === "registry" ? 4 : section === "brain" ? 5 :
            next.rows[1].warning ? 1 : !session.mcpReady ? 3 : !session.gatewayLoaded ? 2 : 0;
          focus.index = index;
        }
        if (next.rows[2].action === "Review" && next.rows[2].warning) focus.index = 2;
        screen = next;
        screen.notice = notice;
        if (!ui.custom) {
          ui.notify([screen.scope, ...screen.rows.map(r => `${r.label}: ${r.value}`), `Terminal: hep doctor ${flags(target)}`].join("\n"), "info");
          return;
        }
        notice = undefined;
        probe = false;
        for (;;) {
          const intent = await ui.custom(view(screen, focus, cells, signal), { overlay: true, signal });
          if (!intent || intent === "close" || signal.aborted) return;
          if (intent === "refresh") break;
          if (intent === "probe") {
            const consent = await ui.confirm(`Verify ${target.environment.toUpperCase()} workspace access?`,
              "Read Accounts memberships and CLI-managed Gateway access. No model request or sign-in.", { signal });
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
            const consent = await ui.confirm("Reload Pi extensions?", "Reload all extensions and project context for this session.", { signal });
            if (signal.aborted) return;
            if (consent !== true) continue;
            if (ctx.isIdle()) await ctx.reload();
            else ui.notify("Pi is busy. Use /reload when idle.", "info");
            return;
          }
          if (intent !== "switch" || !workspaces) continue;
          const candidate = await choose(ctx, target, workspaces, signal);
          if (signal.aborted) return;
          if (!candidate) { screen.notice = "Canceled · CLI workspace unchanged"; continue; }
          ui.setStatus(key, "hepos · Rechecking selection…");
          const fresh = await list();
          if (signal.aborted) return;
          if (!fresh?.some(w => w.current && workspaces?.some(old => old.current && w.id === old.id)) ||
              !fresh.some(w => w.id === candidate.id && w.name === candidate.name)) {
            notice = "Selection changed · Verify again";
            break;
          }
          ui.setStatus(key, "hepos · Switching CLI workspace…");
          const result = await runHep(["workspaces", "use", candidate.id, "--env", target.environment], cwd, signal, 6000);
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
  return reset;
}
