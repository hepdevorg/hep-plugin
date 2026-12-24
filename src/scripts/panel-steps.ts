// Every step the panel takes, in every harness: what it asks, runs and says. How it starts hep, reads files and
// draws comes from the harness. No runtime import of its own: Claude Code loads this file into a mod, which has no Node.js.
import { brainHere, setupBrain, type Checkout } from "./brain-setup.ts";
import { deferred, type HepTools } from "./hep-tools.ts";
import { apps, describe, gatewayProof, patience, readOverview, unanswered, type Can, type Item, type Live, type Mcp, type Notice, type Overview, type State } from "./hub.ts";
import { directory, flags, forget, hepCommands, sameChoice, sections, switchDetail, switchEffect, switchQuestion, switchTitle, text, verified, type Target } from "./panel-state.ts";
import { support, type Address, type Model, type Page } from "./panel-layout.ts";
import type { Copied } from "./clipboard.ts";
import type { Report } from "./report.ts";
import type { SessionUsage } from "./session-usage.ts";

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
    getEditorText(): string | Promise<string>;
    setEditorText(command: string): void | Promise<void>;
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
// The steps a row can take inside the panel.
export interface Control {
  signal: AbortSignal;
  // Shows a page and resolves the chosen option, or undefined when the person goes back.
  page(page: Omit<Page, "done">): Promise<string | undefined>;
  // Starts on Cancel, so that a second Enter never agrees to anything.
  ask(title: string, lines: string[], yes: string, short?: Page["short"]): Promise<boolean>;
  // Runs work behind a page that says so. Esc aborts the signal and resolves undefined at once.
  run<T>(title: string, work: (signal: AbortSignal, say: (head: string, lines?: string[], address?: Address) => void) => Promise<T>): Promise<T | undefined>;
  // Opens a page the person chose, or helps them to do it by hand.
  open(url: string): Promise<void>;
  // Closes the panel while the harness's own dialog has the screen.
  outside<T>(work: () => Promise<T>): Promise<T>;
}
// A receipt stays while the panel is open. A row lasts until the next refresh.
export type Saved = { receipt?: Item; row?: Item; notice?: string };
// Only omp has a side turn to draft with, so only its extension passes this.
export interface Lesson<C> {
  row(ctx: C): Item;
  save(ctx: C, control: Control): Promise<Saved>;
}
// What the harness lets the panel do. A missing step leaves the row with a prepared command.
export interface Actions<C> {
  can(ctx: C): Can;
  // True when the harness works on another computer. The panel then neither runs hep nor reads a file here: both
  // would answer for the wrong computer.
  away?(ctx: C): boolean;
  // Only reads what the harness knows. It never connects or restarts a server.
  live(ctx: C, reload?: AbortSignal): Promise<Live>;
  reconnectMcp?(ctx: C, signal: AbortSignal): Promise<Mcp>;
  // note is what the person has to do after the browser.
  signInMcp?(ctx: C, signal: AbortSignal, opened: (url: string, note?: string) => void): Promise<Mcp>;
  // A sign-in that goes on after Esc, or a server that still connects: what became of it, if anything.
  laterMcp?(ctx: C, signal: AbortSignal): Promise<Mcp | undefined>;
  // False when nothing here can list them again. "failed" where the harness's rows do not show that by themselves.
  refreshModels?(ctx: C, signal: AbortSignal): Promise<void | false | "failed">;
  // instructions is what the provider tells the person, with the code to confirm if there is one.
  signInGateway?(ctx: C, signal: AbortSignal, opened: (url: string, instructions?: string) => void): Promise<void>;
  // facts says in a few words what a model costs and takes.
  models?(ctx: C): { id: string; name: string; facts?: string }[];
  useModel?(ctx: C, id: string): Promise<boolean>;
  // False when no browser opened here.
  openPage?(url: string): Promise<boolean>;
  // Asks the terminal to copy, where the harness keeps the terminal for itself. False when it cannot.
  terminalCopy?(text: string): Promise<boolean>;
  session?(ctx: C): SessionUsage | undefined;
  // Runs an extension's command as if the person typed it. False when the harness has no such command: it would
  // go to the model as a prompt.
  send?(command: string): boolean;
  // Runs one of the harness's own commands. Without it the command waits in the prompt for the person.
  command?(ctx: C, command: string): Promise<void>;
  // What every request of this session cost, from a harness that tells no tokens.
  cost?(ctx: C): Promise<State["cost"]>;
}
// A row or a choice that only one harness has.
export interface Extra<C> {
  item?(ctx: C, signal: AbortSignal): Promise<Item | undefined>;
  act?(ctx: C, control: Control, item: Item): Promise<string | undefined>;
  choice?(id: string, report: Report | undefined): { label: string; run(control: Control, cwd: string): Promise<void> } | undefined;
}
export interface Extras<C> {
  project(cwd: string): string | undefined | Promise<string | undefined>;
  extra?: Extra<C>;
  beforeReload?(ctx: C): void;
  lesson?: Lesson<C>;
}
export interface Tools<C> {
  hep: Omit<HepTools, "diagnose">;
  diagnose: HepTools["diagnose"];
  checkout: Checkout;
  delay(ms: number): Promise<unknown>;
  // Replaces what the person has in the clipboard: only for a step they agreed to. Undefined when nothing took it.
  copy(text: string, signal: AbortSignal): Promise<Copied | undefined>;
  // Draws the panel until it closes. Absent where nothing can be drawn: then the facts are told as text.
  // A switch that an earlier panel started and that hep has not finished.
  unfinished?(): Promise<{ exited: Promise<void> } | undefined>;
  show(ctx: C): Promise<((model: Model, signal: AbortSignal) => Promise<unknown>) | undefined>;
}
export const releases = "https://github.com/hepdevorg/hep-cli/releases/latest";

export function createPanel<C extends PanelContext>(host: PanelHost<C>, name: string, target: Target, actions: Actions<C>,
  { hep, diagnose, checkout, delay, copy, unfinished, show }: Tools<C>, { project, beforeReload, lesson, extra }: Extras<C>) {
  const env = target.environment, app = apps[target.harness];
  const skill = target.harness === "claude-code" ? `/${name}:brain-init` : `${target.harness === "opencode" ? "@" : "/skill:"}${name}-brain-init`;
  const { askHep, runHep, startHep } = hep;
  let active: AbortController | undefined;
  // A switch hep has not finished, kept when the panel closes: until its process ends, a listing could still name the old workspace.
  let switching: Promise<void> | undefined;
  const hold = (exited: Promise<void>) => {
    const ended = exited.then(() => { if (switching === ended) switching = undefined; });
    switching = ended;
  };
  // What the next run of this panel's own command does instead of opening the panel. Only a command may reload Pi.
  let resume: ((ctx: C) => Promise<void>) | undefined;
  function reset() {
    active?.abort();
    active = resume = undefined;
  }

  async function open(args: string, ctx: C, reloaded = false) {
    if (!ctx.hasUI || ctx.mode !== "tui" || ctx.agent?.kind === "sub" || active) return;
    const { ui, cwd } = ctx;
    const section = args.trim().toLowerCase() || "doctor";
    if (!sections.includes(section)) return ui.notify(`/${name} ${sections.join(" | ")}`, "info");
    if (target.harness === "omp" && !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(target.profile ?? "")) {
      return ui.notify("Check the running omp profile before opening the panel.", "warning");
    }
    const controller = active = new AbortController();
    const { signal } = controller, away = actions.away?.(ctx) === true;
    try {
      const draw = await show(ctx), earlier = switching ? undefined : await unfinished?.();
      if (earlier) hold(earlier.exited);
      const state: State = { target, away, live: await actions.live(ctx, reloaded ? signal : undefined), can: actions.can(ctx), now: Date.now(),
        lesson: lesson?.row(ctx), session: actions.session?.(ctx), cost: await actions.cost?.(ctx), switching: switching !== undefined, notice: reloaded ? "Pi reloaded" : undefined };
      const readBrain = async () => (await brainHere(checkout, cwd)).off === true;
      state.brainOff = !away && await readBrain();
      if (signal.aborted) return;
      const askOverview = async (): Promise<Overview | null> => {
        const slug = await project(cwd);
        const { code, stdout } = await startHep(["overview", "--env", env, ...(slug ? ["--project", slug] : []), "--json"], cwd, signal, 8000, undefined, { line: true }).result;
        // Only a hep that does not know the command, or no hep at all, has no overview.
        return code === 2 || code === -1 ? null : (code === 0 ? readOverview(stdout, env, Date.now()) : undefined) ?? unanswered(Date.now());
      };
      if (!draw) {
        [state.report, state.overview] = await Promise.all([diagnose(target, cwd, signal), askOverview()]);
        const { headline, scope, items } = describe(state);
        return ui.notify([`hepos · ${env.toUpperCase()} · ${scope}`, headline, ...items.flatMap(item => [`${item.label}: ${item.value}`, ...(item.session ? [`This session: ${item.session[0]}`] : [])])].join("\n"), "info");
      }
      const none = () => {};
      // Every open page and step ends with the panel.
      const closed = deferred<undefined>();
      signal.addEventListener("abort", () => closed.resolve(undefined), { once: true });
      const model: Model = { hub: describe(state), focus: "", render: none, act: none, more: none, refresh: none, close: none };
      // The person's own focus wins over a repair that turns up while the panel loads.
      let moved = reloaded || (section !== "doctor" && section !== "setup"), chosen = reloaded ? "gateway" : moved ? section : model.hub.start;
      model.focus = chosen;
      const update = (change: Partial<State> = {}) => {
        if (signal.aborted) return;
        Object.assign(state, change, { now: Date.now() });
        if (model.focus !== chosen) moved = true;
        model.hub = describe(state);
        if (!moved || !model.hub.items.some(item => item.id === model.focus)) model.focus = model.hub.start;
        chosen = model.focus;
        model.render();
      };
      const control: Control = {
        signal,
        page(page) {
          const { promise, resolve } = deferred<string | undefined>();
          model.page = { ...page, done(choice) { model.page = undefined; resolve(choice); model.render(); } };
          model.render();
          return Promise.race([promise, closed.promise]);
        },
        async ask(title, lines, yes, short) {
          return await control.page({ title, lines, short, index: 1, options: [{ id: "yes", label: yes }, { id: "no", label: "Cancel" }] }) === "yes";
        },
        async run(title, work) {
          const step = new AbortController();
          const page: Page = { title, busy: true, head: "Working…", done() { step.abort(); canceled.resolve(undefined); } };
          const canceled = deferred<undefined>();
          const both = AbortSignal.any([signal, step.signal]);
          model.page = page;
          model.render();
          try {
            const running = work(both, (head, lines, address) => { Object.assign(page, { head, lines, address }); model.render(); });
            // Canceled work can still fail later. Nobody is waiting for it then.
            running.catch(none);
            return await Promise.race([running, canceled.promise, closed.promise]);
          } finally {
            if (model.page === page) model.page = undefined;
            model.render();
          }
        },
        open: url => openHere(url),
        async outside(work) {
          const back = deferred<void>();
          hidden = back.promise;
          model.close();
          try { return await work(); } finally { hidden = undefined; back.resolve(); }
        },
      };
      let hidden: Promise<void> | undefined;

      const stage = async (command: string) => {
        if (actions.command) {
          controller.abort();
          return actions.command(ctx, command);
        }
        if (await ui.getEditorText()) return update({ notice: `Your draft is kept. Run ${command} yourself` });
        await ui.setEditorText(command);
        controller.abort();
        if (target.harness === "pi") ui.notify(`Press Enter to run ${command}`, "info");
      };
      const busy = "Pi is busy. Try again when it is idle";
      // Pi's own command takes the screen or answers in the chat, so the panel closes first.
      const leave = async (command: string) => {
        if (!ctx.isIdle()) return update({ notice: busy });
        controller.abort();
        await delay(0);
        if (!ctx.isIdle() || !actions.send!(command)) ui.notify(`Pi did not run ${command}. Type it when Pi is idle.`, "warning");
      };
      // Says at once what opens. The address is copied too, for another browser than the one that opens.
      // The result is whether the address has to be shown, because nothing else has it.
      let opening: { url: string; notice: Notice } | undefined, copying: Promise<unknown> = Promise.resolve();
      // The page whose address may have reached nobody. Whoever opens it again gets the address itself.
      let owed: string | undefined;
      const tabs = new Map<string, { at: number; pending: boolean; opened: Promise<boolean> }>();
      const browse = (url: string) => {
        const last = tabs.get(url);
        // One tab is enough for two quick presses, and for a browser that is still starting.
        if (last && (last.pending || Date.now() - last.at < 1500)) return last.opened;
        const tab = { at: Date.now(), pending: true, opened: Promise.resolve(actions.openPage?.(url)).catch(() => false).then(opened => {
          tab.pending = false;
          // What failed can be tried again at once.
          if (!opened) tabs.delete(url);
          return !!opened;
        }) };
        tabs.set(url, tab);
        return tab.opened;
      };
      const openPage = async (url: string, name = "the page") => {
        const before = tabs.get(url)?.opened, opened = browse(url);
        if (opened === before && opening?.url === url) { update({ notice: opening.notice }); return false; }
        const now = opening = { url, notice: "" as Notice };
        let refused = false;
        const say = (failed: boolean, ...words: string[]) => update({ notice: now.notice = { words, failed } });
        say(false, `Opening ${name} in your browser`, `Opening ${name}`);
        // One after the other, so that the clipboard ends with the last address.
        const copied = copying = copying.then(() => copy(text(url), signal)).catch(() => undefined).then(how => {
          if (how && !refused && state.notice === now.notice) say(false, `Opening ${name} in your browser · address ${how}${how === "sent" ? " to your clipboard" : ""}`, `Opening ${name} · address ${how}`);
          return how;
        });
        // A page that the person chose after this one tells how it went.
        const over = () => signal.aborted || opening !== now;
        if (await opened || over()) return false;
        refused = true;
        // A clipboard can take seconds to answer.
        say(true, "No browser opened here");
        const how = await copied;
        if (over()) return false;
        // A terminal does not say whether it copied.
        const unseen = !how || owed === url;
        owed = how === "copied" ? undefined : url;
        if (!unseen) say(true, `No browser opened here. The address ${how === "copied" ? "is in" : "was sent to"} your clipboard`, `No browser · address ${how === "copied" ? "in your" : "sent to"} clipboard`);
        return unseen;
      };
      const showAddress = async (url: string) => {
        update({ notice: undefined });
        await control.page({ title: "Open this page", head: "No browser could be opened from here.", tone: "note", address: byHand(url, signal) });
      };
      const openHere = async (url: string, name?: string) => { if (await openPage(url, name)) await showAddress(url); };
      // From a row: the panel stays usable while the browser starts.
      const openBeside = ({ url, name }: { url: string; name: string }) => void openPage(url, name)
        .then(unseen => unseen && (acting ? update({ notice: { words: [`No browser opened here. Open ${name} again for the address`, "No browser · open it again for the address"], failed: true } }) : start(() => showAddress(url))))
        .catch(() => update({ notice: "That did not work. Try again" }));
      // For where no browser opened, or not the right one: the address is in the clipboard before anybody asks.
      const byHand = (url: string, step: AbortSignal, lead = ""): Address => {
        const put = async (again: boolean) => {
          const how = await copy(address.url, step).catch(() => undefined);
          if (step.aborted) return;
          address.copied ||= how !== undefined;
          address.words = how === "copied" ? again ? "Copied again. Paste it in a browser." : `${lead}The address is in your clipboard: paste it in a browser.`
            : how ? again ? "Sent again to your terminal's clipboard. Paste it in a browser." : `${lead}The address was sent to your terminal's clipboard: paste it in a browser.`
            : again ? "It could not be copied. Show the address and open it yourself." : `${lead}Show the address and open it yourself.`;
          model.render();
        };
        const address: Address = { url: text(url), words: "", copied: false, copy: () => void put(true) };
        void put(false);
        return address;
      };
      // The browser step of every sign-in: what to do, the code to confirm, and a way without that browser.
      const waiting = (step: AbortSignal, say: (head: string, lines?: string[], address?: Address) => void) => {
        let address: Address | undefined;
        return (url: string, instructions = "", note = "This panel continues by itself.") => {
          // Too late: the person went back, and the clipboard is theirs.
          if (step.aborted) return;
          if (address?.url !== text(url)) address = byHand(url, step, "Nothing opened? ");
          const code = /\bcode ([A-Z0-9-]{1,32})\b/.exec(instructions)?.[1];
          say(code ? `Confirm the code ${code} in your browser` : "Finish the sign-in in your browser",
            [...(!code && /\bcode\b/i.test(instructions) ? [instructions, ""] : []), note], address);
        };
      };

      // Each reading replaces what an older one said, and only while it is the newest.
      let reading = 0;
      // Until then the rows keep what they said. Only a switch makes that wrong, and clears it itself.
      const readHep = async (probe = false) => {
        if (away) return;
        const turn = ++reading;
        const newest = () => turn === reading && !signal.aborted;
        if (switching) {
          update({ switching: true, since: undefined });
          await switching;
          if (!newest()) return;
          state.switching = false;
        }
        // From now "Checking…" ends by itself, whatever still has no answer. A switch takes the time it needs.
        update({ since: Date.now() });
        void delay(patience).then(() => { if (turn === reading) update(); }).catch(none);
        void readBrain().then(off => { if (newest()) update({ brainOff: off }); }, none);
        const overview = askOverview();
        void overview.then(value => {
          if (!newest()) return;
          // Another terminal can switch too. The newer answer wins.
          const moved = value?.workspace && value.workspace.id !== state.workspaces?.find(w => w.current)?.id;
          update({ overview: value, ...(moved ? { workspaces: undefined } : {}) });
        });
        const report = await diagnose(target, cwd, signal);
        if (!newest()) return;
        state.keyed = report.checks.get("gateway.session")?.reason === "key_present";
        // The overview can prove more than the report, so the row waits for it.
        state.report = report;
        update({ probing: unproven() });
        if (state.probing) {
          // Spending proves nothing about a key. For the rest, both together stay within the patience above.
          if (!state.keyed) await Promise.race([overview, delay(6500)]);
          if (!newest()) return;
          state.probing = false;
          await probeGateway();
          if (!newest()) return;
          update();
        }
        // An older hep has no overview. Then the person asks for the workspace on its row.
        if (probe && !(await overview)?.workspace && newest()) await checkWorkspace();
      };
      // This session uses the Gateway, and neither the harness nor a report says whether it works. Then hep tries it.
      const unproven = () => state.can.gatewayProbe === true && state.live.gateway.state === "unchecked" && gatewayProof(state) === undefined &&
        ["key_present", "uses_cli_session"].includes(state.report?.checks.get("gateway.session")?.reason ?? "");
      // What is known about a key without a try. While that stays the same, so does what the last try found.
      let tried: string | undefined;
      const setup = ({ checks }: Report) => JSON.stringify([{ ...state.live.gateway, last: undefined }, checks.get("gateway.config"), checks.get("gateway.session")]);
      const probeGateway = async () => {
        if (state.probing || !unproven()) return;
        const turn = reading, untried = state.report!;
        update({ probing: true });
        const report = await diagnose(target, cwd, signal, true), counts = turn === reading && report.status === "ok";
        update({ probing: false, ...(counts ? { report } : {}) });
        tried = counts && gatewayProof(state) ? setup(untried) : undefined;
      };
      const checkWorkspace = async (expected?: string) => {
        if (switching) return update({ notice: "hep is still finishing the last switch" });
        const turn = reading;
        const done = await control.run("Workspace", async (step, say) => {
          say("Asking hepos which workspace this is…");
          // Listing can renew hep's access. The check that follows only uses it.
          const { args, timeout } = hepCommands.list(env);
          const listing = await runHep(args, cwd, step, timeout);
          return { values: listing.code === 0 ? directory(listing.stdout, env) : undefined, report: await diagnose(target, cwd, step, true) };
        });
        if (!done || turn !== reading) return;
        const { workspaces } = verified(done.report, done.values);
        const now = workspaces?.find(w => w.current);
        update({ report: done.report, workspaces, checkedAt: Date.now(), notice: expected ? now?.id === expected ? `Now in ${now.name}` : "The switch is not confirmed"
          : now ? undefined : done.values ? "The workspace changed meanwhile. Check again" : "hep could not list your workspaces" });
      };

      const switchWorkspace = async () => {
        const { args, timeout } = hepCommands.list(env);
        if (switching) return update({ notice: "hep is still finishing the last switch" });
        const before = await control.run("Switch workspace", async (step, say) => {
          say("Reading your workspaces…");
          const { code, stdout } = await runHep(args, cwd, step, timeout);
          return { list: code === 0 ? directory(stdout, env) : undefined };
        });
        if (!before) return;
        const current = before.list?.find(w => w.current);
        const others = before.list?.filter(w => !w.current) ?? [];
        if (!before.list || !current) return update({ notice: "hep could not list your workspaces" });
        if (!others.length) return void await control.page({ title: "Switch workspace", head: `${current.name} is your only workspace.`, tone: "ok" });
        const id = await control.page({ title: switchTitle(env), filter: "", lines: [`Now: ${current.name}`],
          options: others.map(w => ({ id: w.id, label: w.name, note: w.id.slice(-8) })) });
        const next = others.find(w => w.id === id);
        if (!next || !await control.ask(`${switchTitle(env)}?`, switchDetail(env, current, next, target.harness, state.report), "Switch",
          { lead: (room, cells) => switchQuestion(env, before.list!, next, room, cells), effect: switchEffect(target.harness, state.report), rest: switchDetail(env, current, next, target.harness).slice(0, 2) })) return;
        const outcome = await control.run("Switch workspace", async (step, say) => {
          say(`Switching to ${next.name}…`);
          const fresh = await runHep(args, cwd, step, timeout);
          if (!sameChoice(before.list!, fresh.code === 0 ? directory(fresh.stdout, env) : undefined, next)) return "changed";
          if (step.aborted) return;
          // From here on nothing known about workspaces holds.
          ++reading;
          if (state.report) update({ report: forget(state.report), overview: undefined, workspaces: undefined, since: undefined });
          const use = hepCommands.use(env, next.id);
          const { result, exited } = startHep(use.args, cwd, step, use.timeout);
          hold(exited);
          return (await result).code === 0 ? "switched" : "unsure";
        });
        if (outcome === "changed") return update({ notice: "Your workspaces changed. Choose again" });
        if (!switching && !outcome) return;
        if (outcome !== "switched") {
          void readHep(true);
          return update({ notice: "The switch is not confirmed" });
        }
        await switching;
        await checkWorkspace(next.id);
        void readHep();
      };

      const signInHep = async () => {
        if (!await control.ask("Sign hep in to hepos?", [`Opens your browser. The sign-in serves every ${env.toUpperCase()} terminal.`], "Sign in")) return;
        const done = await control.run("Sign hep in to hepos", async (step, say) => {
          say("Starting the sign-in…");
          let heard = "";
          const wait = waiting(step, say);
          // hep opens the page itself, where a browser can reach the person. The panel must not open it again.
          return startHep(["login", "--env", env], cwd, step, 15 * 60_000, undefined, { heard: chunk => {
            heard = (heard + chunk).slice(-4096);
            const [, url, how] = /(https:\/\/\S+)\s+and (confirm the code [A-Z0-9-]+)/i.exec(heard) ?? [];
            if (url) wait(url, how);
          } }).result;
        });
        if (!done) return update({ notice: "Sign-in canceled" });
        update({ notice: done.code === 0 ? "hep is signed in" : "hep could not sign in" });
        void readHep();
      };

      // A server that connects is read again when it has. It can still load its tools then, so not at once.
      let following = false;
      const follow = () => {
        const { pending } = state.live.mcp;
        if (!pending || following) return;
        following = true;
        void pending.catch(none).then(() => delay(250)).then(() => { following = false; if (!signal.aborted) return readLive(); }).catch(none);
      };
      let awaiting = false;
      const later = () => {
        if (awaiting || !actions.laterMcp) return;
        awaiting = true;
        void actions.laterMcp(ctx, signal).then(mcp => {
          if (!mcp) return;
          const news = mcp.state === "connected" && state.live.mcp.state === "signed_out";
          update({ live: { ...state.live, mcp }, ...(news ? { notice: "hepm is connected" } : {}) });
        }).catch(none).finally(() => { awaiting = false; });
      };
      const readLive = async () => {
        update({ live: await actions.live(ctx) });
        // Whether hepos accepts OpenCode's sign-in is in hep's report, and the last one is older than this change.
        if (target.harness === "opencode" && state.report && !state.probing && !state.live.lost && state.live.gateway.state === "unchecked") {
          const turn = reading, report = await diagnose(target, cwd, signal);
          if (turn === reading && !state.probing && report.status === "ok" && setup(report) !== tried) {
            update({ report, keyed: report.checks.get("gateway.session")?.reason === "key_present" });
            await probeGateway();
          }
        }
        follow();
      };
      const hint = target.harness === "omp" ? ["omp may ask your model once for a one-line hint about the new tools."] : [];
      const reconnectMcp = async () => {
        if (!actions.reconnectMcp) return;
        const { state: was, tools } = state.live.mcp, again = was === "connected" ? "Reconnect" : was === "unknown" ? "Test" : "Try again";
        // Only offered for a connection that failed, so nothing stops.
        if (target.harness === "opencode") return connectMcp();
        if (target.harness === "pi") {
          if (!await control.ask("Connect to hepm again?", ["No model call.", ...(tools ? ["A hepm request that is running stops. Pi reports the result in its chat."] : [])], again)) return;
          // Pi tells the panel how a connection went only while it has no tools from it.
          if (tools) return leave(`/mcp reconnect ${target.server}`);
          if (!ctx.isIdle()) return update({ notice: busy });
          return connectMcp();
        }
        if (!await control.ask("Connect to hepm again?", ["omp restarts this connection, also for your other omp sessions. A hepm request that is running there or here stops.", ...hint], again)) return;
        await connectMcp();
      };
      const connectMcp = async () => {
        const mcp = await control.run("hepm", async (step, say) => {
          say("Connecting…");
          return actions.reconnectMcp!(ctx, step);
        });
        if (mcp) update({ live: { ...state.live, mcp }, notice: mcp.state === "signed_out" ? "hepm still needs a sign-in" : undefined });
        else await readLive();
      };
      const signInMcp = async () => {
        if (target.harness === "pi") {
          if (await control.ask("Sign in to hepm?", ["Pi opens your browser and keeps the sign-in.", "Your agent gets hepos tools in this session. No model call."], "Sign in",
            { effect: "Pi opens your browser and keeps the sign-in." })) await leave(`/mcp login ${target.server}`);
          return;
        }
        // Another omp session can have signed in already. Then connecting is enough.
        const choice = await control.page({ title: "Sign in to hepm?", index: 2, lines: [`Opens your browser. ${app} keeps the sign-in.`, "Your agent gets hepos tools in this session, without a restart.", ...hint],
          short: { effect: `Opens your browser. ${app} keeps the sign-in.` },
          options: [...(actions.reconnectMcp ? [{ id: "check", label: "Check again", note: `if you signed in in another ${app} session` }] : []), { id: "yes", label: "Sign in" }, { id: "no", label: "Cancel" }] });
        if (choice === "check") return connectMcp();
        if (choice !== "yes") return;
        const mcp = await control.run("Sign in to hepm", async (step, say) => {
          say("Asking hepm how to sign in…");
          const wait = waiting(step, say);
          return actions.signInMcp!(ctx, step, (url, note) => wait(url, undefined, note));
        });
        if (!mcp) {
          later();
          return update({ notice: "Sign-in canceled" });
        }
        update({ live: { ...state.live, mcp }, notice: mcp.state === "connected" ? "hepm is connected" : mcp.state === "signed_out" ? mcp.why : undefined });
      };
      // In OpenCode only a newer hep can list them again, and the first try tells. Until then nothing offers it.
      let lists = target.harness !== "opencode";
      const refreshModels = async (quietly = false, opening = false) => {
        if (!actions.refreshModels) return;
        const ask = async (step: AbortSignal) => await actions.refreshModels!(ctx, step) ?? "listed";
        const done = quietly ? await ask(signal) : await control.run("Gateway", (step, say) => { say("Refreshing the hepos model list…"); return ask(step); });
        if (done !== undefined) lists = done !== false;
        // What an earlier list brought is no news any more.
        if (done === false) update({ live: { ...state.live, gateway: { ...state.live.gateway, news: undefined } } });
        if (!done) return;
        await readLive();
        const news = done === "listed" ? state.live.gateway.news : opening ? undefined : "Could not refresh the hepos models";
        if (news) update({ notice: news });
        await probeGateway();
      };
      // hep's provider renews an expired sign-in while it lists the models, so trying again can repair it.
      // A tool keeps its list for hours, so models added in the workspace show only after a new one. Without a
      // provider or a sign-in there is nothing to list.
      const listable = () => state.can.gatewayRefresh && !["off", "missing", "signed_out"].includes(state.live.gateway.state);
      const signInGateway = async () => {
        if (!await control.ask("Sign in to the Gateway?", [`Opens your browser. ${app} keeps the sign-in.`, "No request goes to a model."], "Sign in")) return;
        const failed = await control.run("Sign in to the Gateway", async (step, say) => {
          say("Starting the sign-in…");
          return actions.signInGateway!(ctx, step, waiting(step, say)).then(() => "done", () => "failed");
        });
        update({ notice: !failed ? "Sign-in canceled" : failed === "done" ? "The Gateway is signed in" : "The sign-in did not finish" });
        await readLive();
      };
      const chooseModel = async () => {
        const list = actions.models!(ctx), now = state.live.gateway.model, pi = target.harness === "pi";
        // Every choice below the first one switches the model, so a second Enter keeps it.
        const id = await control.page({ title: "Choose a hepos model", filter: "",
          lines: pi ? ["Price per million tokens in/out · context · images", "This session only. For new ones too: /model, then Ctrl+S."] : undefined,
          options: [{ id: "", label: now ? `Keep ${now}` : "Not now", keep: true },
            ...list.map(m => ({ id: m.id, label: m.name, note: m.facts ?? (m.name === m.id ? undefined : m.id) }))] });
        if (!id) return;
        const name = list.find(m => m.id === id)?.name ?? id;
        update({ notice: !await actions.useModel!(ctx, id) ? `${app} could not switch the model` : pi ? `Now ${name}. New sessions: /model, Ctrl+S` : `This session now uses ${name}` });
        await readLive();
      };
      const install = async () => {
        const base = ["install", "gateway", "--harness", target.harness, "--env", env, ...(target.profile ? ["--omp-profile", target.profile] : []), "--json"];
        const plan = await control.run("Set up hepos models", async (step, say) => { say("Checking what would change…"); return runHep([...base, "--dry-run"], cwd, step, 30_000); });
        if (!plan) return;
        const files = plan.code === 0 ? changedFiles(plan.stdout) : undefined;
        if (!files) return void await control.page({ title: "Set up hepos models", tone: "warn", head: "hep could not prepare this.", lines: ["Nothing changed. To see why, run in a terminal:", `hep install gateway ${flags(target)}`] });
        const pi = target.harness === "pi", effect = target.harness === "claude-code" ? "This session and new ones then send their models through hepos." : "You sign in and choose a model afterwards.";
        if (!await control.ask("Set up hepos models?", ["hep writes:", ...files, "", effect], "Set up", { effect })) return;
        const done = await control.run("Set up hepos models", async (step, say) => { say("Writing the files…"); return runHep([...base, "--yes"], cwd, step, 60_000); });
        const [head, next] = target.harness === "claude-code" ? ["Done. Choose a model next.", "Claude Code reads its changed settings by itself. Restart it only if this panel still shows no hepos models."]
          : pi ? ["Done. Pi loads the models when it reloads.", "This panel then opens again, so that you can sign in. No model call."]
          : target.harness === "opencode" ? ["Done. OpenCode loads the models by itself.", "The Gateway row then offers the sign-in. No model call."] : ["Done. Restart to load the models.", "omp loads them when it starts. Then open this panel to sign in."];
        const choice = await control.page({ ...(pi && done?.code === 0 ? { index: 1, options: [{ id: "reload", label: "Reload Pi now" }, { id: "no", label: "Later" }] } : {}),
           title: "Set up hepos models", tone: done?.code === 0 ? "ok" : "warn", head: done?.code === 0 ? head : "hep did not confirm this.", lines: [done?.code === 0 ? next! : "Refresh to see what is installed."] });
        if (choice === "reload") await reloadPi(true);
        if (signal.aborted) return;
        await readLive();
        void readHep();
      };
      const reloadPi = async (agreed = false) => {
        if (!ctx.isIdle()) return update({ notice: busy });
        if (!agreed && !await control.ask("Reload Pi?", ["Pi loads its extensions, project context and the hepos models again. No model call."], "Reload")) return;
        if (!ctx.isIdle()) return update({ notice: busy });
        const reload = async (own: C) => { beforeReload?.(own); controller.abort(); await own.reload!(); };
        if (ctx.reload) return reload(ctx);
        // A shortcut or a reload opened this panel, and Pi gives neither a way to reload. Our own command has one.
        controller.abort();
        resume = reload;
        if (actions.send?.(`/${name}`)) return;
        resume = undefined;
        ui.notify("Pi did not reload. Type /reload when Pi is idle.", "warning");
      };

      const checkFiles = async (update_ = false) => {
        const check = update_ ? { code: 4, said: "" } : await control.run("Brain", async (step, say) => {
          say("Comparing this checkout with Brain…");
          return askHep(["brain", "sync", "--check", "--env", env], cwd, step, 30_000);
        });
        if (!check) return;
        if (check.code === 0) return void await control.page({ title: "Brain", tone: "ok", head: "This checkout is up to date.", lines: ["Its guidance matches what Brain holds now."] });
        if (check.code !== 4) return void await control.page({ title: "Brain", tone: "warn", head: "Brain could not be compared.", lines: [check.code === 5 ? "Brain refused hep's sign-in or key. Check the Workspace row." : "Nothing changed.", ...(check.said ? [`hep: ${check.said}`] : [])] });
        await setupBrain(control, { hep: { ...hep, diagnose }, checkout, app, skill, cwd, env, project: await project(cwd), sync: true });
        void readHep();
      };
      const startBrain = async () => {
        const overview = state.overview;
        const url = overview?.brain?.state === "ok" ? overview.brain.url : undefined;
        await setupBrain(control, { hep: { ...hep, diagnose }, checkout, app, skill, cwd, env, create: url && actions.openPage ? () => openHere(url, "hepos Brain") : undefined });
        void readHep();
      };
      const facts = async (item: Item) => {
        const page = item.opens && item.action !== "Open" ? [{ id: "open", label: "Open in the browser" }] : [];
        if (item.spending) {
          if (await control.page({ title: "Spend", tone: item.tone, spending: item.spending, options: page })) openBeside(item.opens!);
          return;
        }
        const checks = state.report?.checks, off = item.id === "brain" && state.brainOff, own = off ? undefined : extra?.choice?.(item.id, state.report);
        const ids = { workspace: ["cli.session", "cli.workspace"], gateway: ["gateway.config", "gateway.session", "gateway.workspace", "gateway.catalog"], brain: ["brain.config", "brain.render", "brain.access"], registry: ["registry.installs"] }[item.id] ?? [];
        const checked = off ? [] : ids.flatMap(id => { const c = checks?.get(id); return c ? [`${id}: ${c.reason.replaceAll("_", " ")}`] : []; });
        const options = [
          ...(item.action && item.id !== "spend" ? [{ id: "act", label: item.action }] : []),
          ...(item.also ? [{ id: "also", label: item.also }] : []),
          ...(item.id === "gateway" && state.can.gatewayRefresh && lists && actions.refreshModels && item.action !== "Refresh" && state.live.gateway.state !== "missing" ? [{ id: "refresh", label: "Refresh the model list" }] : []),
          ...(item.id === "gateway" && target.harness === "pi" && item.action !== "Reload Pi" ? [{ id: "reload", label: "Reload Pi" }] : []),
          ...(item.id === "workspace" && item.action !== "Check" && state.report?.checks.has("cli.session") ? [{ id: "check", label: "Check again" }] : []),
          ...(own ? [{ id: "own", label: own.label }] : []),
          ...page,
        ];
        const choice = await control.page({ title: item.label, head: item.value, tone: item.tone, lines: [...(item.detail ? [item.detail, ""] : []), ...(item.facts ?? []), ...(checked.length ? ["", support, ...checked] : [])], options });
        if (choice === "act") await act(item.id);
        else if (choice === "also") await act(item.id, item.also);
        else if (choice === "refresh") await refreshModels();
        else if (choice === "reload") await reloadPi();
        else if (choice === "check") await checkWorkspace();
        else if (choice === "own") { await own!.run(control, cwd); void readHep(); }
        else if (choice) openBeside(item.opens!);
      };

      // OpenCode's own list can stand on another server or provider, and a second Enter would choose that one.
      const openList = async (title: string, choose: string, { command }: Item) => {
        if (await control.ask(title, [`${app}'s own list opens. ${choose}`, "It takes the address that your browser ends on, also from another computer."], "Open the list")) await stage(command!);
      };
      const act = async (id: string, step?: string): Promise<void> => {
        const item = model.hub.items.find(i => i.id === id), action = step ?? item?.action;
        if (!item) return;
        if (action === "Open" && item.opens) return openBeside(item.opens);
        if (id === "lesson" && item.action && lesson) {
          if (item.command) return stage(item.command);
          const saved = await lesson.save(ctx, control);
          receipt = saved.receipt ?? receipt;
          return update({ lesson: saved.receipt ?? saved.row ?? state.lesson, notice: saved.notice });
        }
        if (id === "extra") {
          const notice = await extra!.act!(ctx, control, item);
          if (notice) await readExtra();
          return update(notice ? { notice } : {});
        }
        if (id === "registry") return void await control.page({ title: "Registry", head: item.detail, tone: item.tone,
          lines: ["hep picks them in a terminal, because it asks about each one there. Run:", "", item.command!, "", "Nothing is installed before you confirm."] });
        switch (`${id} ${action}`) {
        case "hepm Sign in": if (target.harness === "opencode" && !state.can.mcpSignIn) return openList("Sign in to hepm?", `Choose ${target.server}.`, item);
          return (actions.signInMcp || target.harness === "pi") && (state.can.mcpSignIn ?? state.can.mcp) ? signInMcp() : stage(item.command!);
        case "hepm Try again": case "hepm Reconnect": return reconnectMcp();
        case "hepm Test": return actions.reconnectMcp && state.can.mcp ? reconnectMcp() : stage(item.command!);
        case "gateway See spending": return act("spend");
        case "gateway Sign in": if (target.harness === "opencode" && item.command) return openList("Sign in to the Gateway?", "Type hep and choose hepos Gateway.", item);
          return item.command ? stage(item.command) : signInGateway();
        case "gateway Reload Pi": return reloadPi();
        case "gateway Try again": return readHep();
        case "gateway Refresh": return item.command ? stage(item.command) : refreshModels();
        case "gateway Choose a model": return item.command ? stage(item.command) : chooseModel();
        case "gateway Set up": return install();
        case "workspace Open the install page": return openBeside({ url: releases, name: "the install page" });
        case "workspace Sign in": return signInHep();
        case "workspace Switch": return switchWorkspace();
        case "workspace Check": return checkWorkspace();
        case "brain Set up": return startBrain();
        case "brain Check files": return checkFiles();
        case "brain Write guidance": return checkFiles(true);
        }
        return item.command ? stage(item.command) : facts(item);
      };
      let receipt: Item | undefined;
      // One step at a time. A failure says so and leaves the panel usable.
      let acting = false;
      const start = (work: () => Promise<void>) => {
        moved = true;
        if (acting) return;
        acting = true;
        if (state.notice) update({ notice: undefined });
        void work().catch(() => update({ notice: "That did not work. Try again" })).finally(() => { acting = false; });
      };
      model.act = id => start(() => act(id));
      model.more = id => start(async () => { const item = model.hub.items.find(i => i.id === id); if (item) await facts(item); });
      const readExtra = async () => {
        if (!extra?.item && !actions.cost) return;
        const [item, cost] = await Promise.all([extra?.item?.(ctx, signal), actions.cost?.(ctx)]);
        update({ extra: item, cost });
      };
      // Reads beside the steps, so every row stays usable while a slow service answers.
      let refreshing = false;
      model.refresh = () => {
        moved = true;
        if (refreshing) return;
        refreshing = true;
        const busy = "Refreshing…";
        update({ notice: busy, lesson: receipt ?? lesson?.row(ctx), session: actions.session?.(ctx) });
        void Promise.all([readHep(), readExtra(), readLive().then(() => listable() ? refreshModels(true) : undefined)])
          .then(() => state.live.lost ? `${app}'s server does not answer` : undefined, () => "That did not work. Try again")
          .then(notice => { refreshing = false; if (notice || state.notice === busy) update({ notice }); });
      };

      // After the first paint: nothing here blocks the panel, and closing it stops the reads.
      void readHep().catch(none);
      void readExtra().catch(none);
      follow();
      later();
      if (listable()) void refreshModels(true, true).catch(none);

      while (!signal.aborted) {
        await draw(model, signal);
        if (!hidden) return;
        await hidden;
      }
    } catch {
      if (!signal.aborted) ui.notify(`Panel unavailable. Terminal: hep doctor ${flags(target)}`, "warning");
    } finally {
      controller.abort();
      if (active === controller) active = undefined;
    }
  }
  const description = `Your hepos at a glance · ${env.toUpperCase()}`;
  host.registerCommand(name, {
    description,
    getArgumentCompletions(prefix) {
      const items = sections.filter(value => value.startsWith(prefix.trim().toLowerCase())).map(value => ({ value, label: value }));
      return items.length ? items : null;
    },
    handler(args, ctx) {
      const next = resume;
      resume = undefined;
      return next ? next(ctx) : open(args, ctx);
    },
  });
  host.registerShortcut?.(name === "hep" ? "ctrl+alt+h" : "ctrl+alt+j", { description, handler: ctx => open("", ctx) });
  return { reset, open };
}

// The files an install plan names, wherever its report lists them.
function changedFiles(stdout: string): string[] | undefined {
  const files = new Set<string>();
  const visit = (value: unknown, key = ""): void => {
    if (typeof value === "string" && key === "files") files.add(value);
    else if (Array.isArray(value)) for (const item of value) visit(item, key);
    else if (value && typeof value === "object") for (const [name, item] of Object.entries(value)) visit(item, name);
  };
  try { visit(JSON.parse(stdout)); } catch { return; }
  return files.size ? [...files] : undefined;
}
