// How Claude Code's mod starts hep, reads files and takes the panel's steps. Claude Code finds every $ call in the
// source, so $ is only ever passed to a function of its own, never stored.
import type { EngineInterface, RenderSurface } from "claude-code";
import { brainHere, type Checkout } from "./brain-setup.ts";
import { asksTmux, clipboardTools, remote, type Copied } from "./clipboard.ts";
import { deferred, type StartHep } from "./hep-tools.ts";
import { readGateway, readMcp, type Gateways } from "./claude-live.ts";
import type { Item, Live, Mcp } from "./hub.ts";
import { hepCommands, hepVersion, installedPlugin, newerPlugin, type Target } from "./panel-state.ts";
import { releases, type Actions, type Control, type Extra } from "./panel-steps.ts";
import type { Result } from "./report.ts";

export function after($: EngineInterface, ms: number): Promise<void> {
  return new Promise(resolve => { $.clock.after(ms, resolve); });
}

// scripts/apart runs what must outlive a reload and Claude Code itself. Windows has no process groups and no such script.
async function apart($: EngineInterface, options: string[], command: string[]): Promise<string[]> {
  const [{ platform }, { CLAUDE_PLUGIN_ROOT: root }] = await Promise.all([$.session.info(), $.process.hookEnv()]);
  return platform === "windows" ? command : ["sh", `${root}/scripts/apart`, ...options, ...command];
}

// A switch of the workspace leaves a file here until it ends: switching-<its process ID>. Sessions can overlap.
async function data($: EngineInterface): Promise<string> {
  return (await $.process.hookEnv()).CLAUDE_PLUGIN_DATA!;
}

// A switch that an earlier panel started, before a reload or in another session, and that hep has not finished.
export async function unfinished($: EngineInterface): Promise<{ exited: Promise<void> } | undefined> {
  const folder = await data($);
  const running = async () => {
    for (const { name } of await $.fs.list(folder).catch(() => [])) {
      const pid = /^switching-(\d+)$/.exec(name)?.[1], stat = pid && await $.fs.stat(`${folder}/${name}`).catch(() => undefined);
      // The number can be another process's by now. No switch takes five minutes.
      if (!stat) continue;
      if (Date.now() - stat.mtimeMs > 5 * 60_000) { await $.process.run(["rm", "-f", `${folder}/${name}`]).catch(() => {}); continue; }
      if (await $.process.run(["sh", "-c", 'kill -0 "$1"', "sh", pid]).then(({ exitCode }) => exitCode === 0, () => false)) return true;
    }
    return false;
  };
  if (!await running()) return;
  return { exited: (async () => { do await after($, 500); while (await running()); })() };
}

// hep gets one SIGTERM, never a second signal and never SIGKILL: it may be storing a sign-in that Accounts already
// rotated. So this waits for its exit, however long that takes.
export function startHep($: EngineInterface, args: Parameters<StartHep>): ReturnType<StartHep> {
  const [argv, cwd, signal, timeout, input, { heard, line = false } = {}] = args;
  const outcome = deferred<Result>(), ended = deferred<void>();
  const settle = (code: number, stdout = "") => outcome.resolve(signal.aborted ? { code: 130, stdout: "" } : { code, stdout });
  const run = async () => {
    const mark = argv[0] === "workspaces" && argv[1] === "use" ? ["--mark", `${await data($)}/switching`] : [];
    const command = await apart($, mark, ["hep", ...argv]);
    if (signal.aborted) return settle(130);
    const child = await $.process.open({ argv: command, cwd }).catch((error: unknown) => String(error));
    if (typeof child === "string") return settle(child.includes("ENOENT") ? -1 : -2);
    const { token } = child;
    let stdout = "", stopped = false;
    const stop = (code: number) => {
      settle(code);
      if (!stopped) void $.process.signal({ token, signal: "SIGTERM", to: "child" }).catch(() => {});
      stopped = true;
    };
    const abort = () => stop(130);
    signal.addEventListener("abort", abort, { once: true });
    const timer = $.clock.after(timeout, () => stop(-2));
    try {
      if (signal.aborted) abort();
      if (input) await $.process.send({ token, text: input }).catch(() => {});
      await $.process.end({ token }).catch(() => {});
      for (;;) {
        const piece = await $.process.read({ token });
        // 127: there is no hep.
        if ("exit" in piece) return settle(piece.exit.code === 127 ? -1 : piece.exit.code ?? -2, piece.exit.code === 0 ? stdout : "");
        if (!("text" in piece)) continue;
        if (piece.stream === "stderr") heard?.(piece.text);
        else stdout += piece.text;
        // One line is the whole answer. hep may live on to store a renewed sign-in, and nobody waits for that.
        if (line && stdout.includes("\n")) { settle(0, stdout.slice(0, stdout.indexOf("\n"))); timer.cancel(); }
        else if (stdout.length > 512 * 1024) stop(-2);
      }
    } finally {
      timer.cancel();
      signal.removeEventListener("abort", abort);
    }
  };
  void run().catch(() => settle(-2)).finally(ended.resolve);
  return { result: outcome.promise, exited: ended.promise };
}

export function claudeCheckout($: EngineInterface): Checkout {
  const limit = 1024 * 1024;
  return {
    async git(cwd, ...args) {
      const done = await $.process.run(["git", ...args], { cwd, timeoutMs: 60_000 }).catch(() => undefined);
      return done?.exitCode === 0 && !done.isStdoutTruncated ? done.stdout : undefined;
    },
    exists: path => $.fs.exists(path),
    async small(path, most = limit, link = false) {
      let stat = await $.fs.stat(path).catch(() => undefined);
      if (link && stat?.isLink) {
        const target = await $.process.run(["readlink", "-f", path], { timeoutMs: 5_000 }).catch(() => undefined);
        path = target?.exitCode === 0 ? target.stdout.replace(/\n$/, "") : "";
        stat = path ? await $.fs.stat(path).catch(() => undefined) : undefined;
      }
      return stat?.kind === "file" && !stat.isLink && stat.size <= most ? $.fs.read(path).catch(() => "") : "";
    },
    async stamp(path) {
      const stat = await $.fs.stat(path).catch(() => undefined);
      return stat ? `${stat.size} ${stat.mtimeMs} ${stat.version ?? ""}` : "";
    },
    async configuration() {
      const [base, home] = await Promise.all([$.env.get("XDG_CONFIG_HOME"), $.env.get("HOME")]);
      return `${base?.startsWith("/") ? base : `${home}/.config`}/hep`;
    },
  };
}

// The checkout's Brain project, from the repository's own text: only a valid slug is taken from it.
export async function brainProject($: EngineInterface, cwd: string): Promise<string | undefined> {
  return (await brainHere(claudeCheckout($), cwd)).project;
}

// hep's own rules: not over SSH, and on Linux only with a screen. A browser that did not refuse within two seconds
// counts as open. xdg-open can be the browser itself, so it gets no time limit and no signal.
async function browse($: EngineInterface, address: string): Promise<boolean> {
  const [client, tty, x, wayland, { platform }] = await Promise.all([$.env.get("SSH_CONNECTION"), $.env.get("SSH_TTY"), $.env.get("DISPLAY"), $.env.get("WAYLAND_DISPLAY"), $.session.info()]);
  if (client || tty || (platform === "linux" && !x && !wayland)) return false;
  const argv = platform === "macos" ? ["open", address] : platform === "windows" ? ["rundll32", "url.dll,FileProtocolHandler", address] : ["xdg-open", address];
  const opened = $.process.run(await apart($, ["--leave"], argv)).then(({ exitCode }) => exitCode === 0, () => false);
  return Promise.race([opened, after($, 2000).then(() => true)]);
}

// surface is the app that draws the panel. Each but the terminal has its own clipboard, and answers for it.
export async function copy($: EngineInterface, text: string, signal: AbortSignal, surface: RenderSurface): Promise<Copied | undefined> {
  if (surface === "terminal") {
    const [client, tty, wayland, x, { platform }] = await Promise.all([$.env.get("SSH_CONNECTION"), $.env.get("SSH_TTY"), $.env.get("WAYLAND_DISPLAY"), $.env.get("DISPLAY"), $.session.info()]);
    const [tmux, screen, zellij] = await Promise.all([$.env.get("TMUX"), $.env.get("STY"), $.env.get("ZELLIJ")]);
    const says = tmux ? await $.process.run(asksTmux, { timeoutMs: 1000 }).then(({ stdout }) => stdout, () => undefined) : undefined;
    const tools = clipboardTools({ platform: platform === "macos" || platform === "windows" ? platform : "linux", ssh: remote({ ssh: client || tty, tmux, other: screen || zellij }, says), wsl: platform === "wsl", wayland: Boolean(wayland), x11: Boolean(x) });
    for (const tool of tools) {
      if (signal.aborted) return;
      // xclip and wl-copy stay behind to hand the text out. They must not hold the pipes that Claude Code reads.
      const argv = platform === "windows" ? tool : ["sh", "-c", 'exec "$@" > /dev/null 2>&1', "sh", ...tool];
      if (await $.process.run(argv, { stdin: text, timeoutMs: 3000 }).then(({ exitCode }) => exitCode === 0, () => false)) return "copied";
    }
  }
  if (signal.aborted) return;
  const { isCopied } = await $.ui.copy({ text, surface });
  return !isCopied ? undefined : surface === "terminal" ? "sent" : "copied";
}

async function cloud($: EngineInterface): Promise<string | undefined> {
  const names = ["Amazon Bedrock", "Amazon Bedrock", "Google Cloud", "Google Cloud", "Microsoft Foundry", "Claude Platform on AWS"];
  const flags = await Promise.all([
    $.env.get("CLAUDE_CODE_USE_BEDROCK"), $.env.get("CLAUDE_CODE_USE_MANTLE"), $.env.get("CLAUDE_CODE_USE_VERTEX"),
    $.env.get("CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD"), $.env.get("CLAUDE_CODE_USE_FOUNDRY"), $.env.get("CLAUDE_CODE_USE_ANTHROPIC_AWS"),
  ]);
  return names[flags.findIndex(flag => /^(?:1|true|yes|on)$/i.test(flag ?? ""))];
}

const hepm = (plugin: string) => `mcp__plugin_${plugin}_hepm__`;
async function mcp($: EngineInterface, plugin: string): Promise<Mcp> {
  return readMcp((await $.tool.list()).map(tool => tool.name), hepm(plugin));
}
// hep writes the models of the workspace into the person's settings: the three families, and a row for each other one.
interface Settings { env?: Record<string, unknown>; modelPicker?: { options?: unknown }; apiKeyHelper?: unknown }
function heposModels({ env = {}, modelPicker }: Settings): string[] {
  const listed = Array.isArray(modelPicker?.options) ? modelPicker.options.map((row: { model?: unknown } | null) => row?.model) : [];
  const mapped = ["OPUS", "SONNET", "HAIKU"].map(name => env[`ANTHROPIC_DEFAULT_${name}_MODEL`]);
  return [...new Set([...mapped, ...listed].filter(model => typeof model === "string" && model !== ""))] as string[];
}
async function heposSettings($: EngineInterface, environment: string): Promise<{ setUp?: string; models: string[]; login: boolean }> {
  const settings = await $.settings.read({ source: "user" }) as Settings, { env = {}, apiKeyHelper: helper } = settings;
  const base = env.ANTHROPIC_BASE_URL;
  // hep's command names the environment and where the token comes from. A token of the person's own goes before it.
  const login = typeof helper === "string" && / gateway token /.test(helper) && helper.includes(` --env ${environment} `) && / --auth login\b/.test(helper) && !env.ANTHROPIC_AUTH_TOKEN && !env.ANTHROPIC_API_KEY;
  return { login, setUp: typeof base === "string" ? base : undefined, models: heposModels(settings) };
}
// Runs the session start's refresh of the models: false where hep may not write them or it cannot start here. Otherwise it tells what changed.
// hep writes the settings, and /model follows them without a restart. Neither closing the panel nor a reload ends it.
async function refreshModels($: EngineInterface, environment: string): Promise<{ added: number; gone: number } | "failed" | false> {
  const known = async () => (await heposSettings($, environment)).models;
  const [{ CLAUDE_PLUGIN_DATA, CLAUDE_PLUGIN_ROOT: root }, before, own, home] = await Promise.all([$.process.hookEnv(), known(), $.env.get("CLAUDE_CONFIG_DIR"), $.env.get("HOME")]);
  // With CLAUDECODE, as in a hook, hep knows that this environment can hold older settings.
  const argv = ["env", "CLAUDECODE=1", `CLAUDE_PLUGIN_DATA=${CLAUDE_PLUGIN_DATA}`, "sh", `${root}/scripts/session-start`, "claude-code", "models"];
  const code = await $.process.run(await apart($, ["--leave"], argv)).then(({ exitCode }) => exitCode, () => undefined);
  if (code !== 0) return code === 4 && "failed";
  // Claude Code reads a changed file about a second later. Until then /model shows the old ones too.
  const now: string[] = await $.fs.read(`${own || `${home}/.claude`}/settings.json`).then(text => heposModels(JSON.parse(text))).catch(() => before);
  for (let i = 0; i < 20 && String(await known()) !== String(now); i++) await after($, 250);
  return { added: now.filter(model => !before.includes(model)).length, gone: before.filter(model => !now.includes(model)).length };
}

// Runs one of Claude Code's own commands, once the session is idle. A draft in the prompt stays.
async function command($: EngineInterface, line: string): Promise<void> {
  const [name = "", ...rest] = line.replace(/^\//, "").split(" ");
  await $.command.run({ command: name, args: rest.join(" ") }).catch(() => { $.ui.toast(`Run ${line} in the prompt`); });
}

// heard gets each notice Claude Code writes into the conversation. refocus gives the keys back to the panel.
export interface Session { heard?: (notice: string) => void; refocus(): Promise<unknown> }
export function claudeActions<C extends { placed: boolean }>($: EngineInterface, target: Target & { plugin: string }, gateways: Gateways, session: Session): Actions<C> {
  // Claude Code still waits for the browser, or for the answer to its own question. That goes on after Esc.
  let started = false;
  // A server that has no tools yet still connects, until it was given its time.
  let waited = false;
  // After a No it starts no other one for a plugin. This says so on the hepm row.
  let answered = false, own: string | undefined;
  // What the last refresh changed on the list of hepos models.
  let news: string | undefined;
  // Ends when the tools are there, or when Claude Code says how the sign-in went and they are not. A No to its own
  // question ends a sign-in like that, and nothing else tells.
  const outcome = async (signal: AbortSignal): Promise<Mcp> => {
    let told = 0;
    session.heard = notice => { if (notice.includes(target.server)) told ||= 1; };
    // Ten minutes: Claude Code gives no word when nobody signs in.
    for (let i = 0; i < 600 && !signal.aborted; i++) {
      const now = await mcp($, target.plugin);
      if (now.state === "connected" || told > 3) {
        started = false;
        answered = now.state !== "connected";
        session.heard = undefined;
        // Its question took the keys, and left them in the prompt.
        await session.refocus().catch(() => {});
        return now.state === "connected" ? now : { state: "signed_out", why: "The sign-in did not finish" };
      }
      if (told) told++;
      await after($, 1000);
    }
    if (!signal.aborted) started = false;
    return { state: "signed_out", why: signal.aborted ? undefined : "The sign-in did not finish" };
  };
  return {
    can: () => ({ mcp: false, mcpSignIn: true, gatewayRefresh: true, gatewayProbe: true, gatewaySignIn: true, models: false }),
    async live({ placed }): Promise<Live> {
      const [state, model, other, baseUrl, set] = await Promise.all([mcp($, target.plugin), $.session.model(), cloud($), $.env.get("ANTHROPIC_BASE_URL"), heposSettings($, target.environment)]);
      return { mcp: state.state === "signed_out" ? { ...state, own } : state.state === "unknown" && placed && !waited ? { state: "connecting" } : state, gateway: { ...readGateway({ model, cloud: other, baseUrl, ...set }, target.environment, gateways), news } };
    },
    async refreshModels() {
      const changed = await refreshModels($, target.environment);
      news = undefined;
      if (!changed || changed === "failed") return changed;
      const { added, gone } = changed, are = (n: number) => n === 1 ? "is" : "are";
      const models = (n: number, word: string) => `${n} ${word}hepos model${n === 1 ? "" : "s"} ${are(n)}`;
      news = added ? `${models(added, "new ")} in /model${gone ? `, ${gone} ${are(gone)} gone` : ""}` : gone ? `${models(gone, "")} gone from /model` : undefined;
    },
    async signInMcp(_, signal, opened) {
      // Claude Code's own tool for this. It answers with the address and finishes the sign-in when the browser comes back.
      const answer = await $.tool.call({ tool: `${hepm(target.plugin)}authenticate` as `mcp__${string}__authenticate` });
      const url = (answer.result as { authUrl?: unknown } | undefined)?.authUrl;
      // Canceled meanwhile: nothing opens any more.
      if (signal.aborted) return { state: "signed_out" };
      if (typeof url !== "string" || !/^https?:$/.test(URL.canParse(url) ? new URL(url).protocol : "")) {
        own = `${answered ? "You answered No, so " : ""}Claude Code now signs in to hepm only from /mcp.`;
        return { state: "signed_out", own, why: "Sign in from /mcp" };
      }
      // It does not take the browser's word for it: somebody else's account could be on that page.
      opened(url, "Then Claude Code asks whether that was you. Choose Yes there.");
      started = true;
      void browse($, url);
      return outcome(signal);
    },
    // A server that has no tools yet can still be connecting.
    async laterMcp(_, signal) {
      if (started) return outcome(signal);
      for (let i = 0; i < 15 && !signal.aborted; i++) {
        const now = await mcp($, target.plugin);
        if (now.state !== "unknown") return now;
        await after($, 1000);
      }
      if (signal.aborted) return;
      waited = true;
      return mcp($, target.plugin);
    },
    openPage: url => browse($, url),
    command: (_, line) => command($, line),
    cost: async () => (await $.session.usage()).cost,
  };
}

// Claude Code's copy of the hepos marketplace, and how a terminal names it. Its own update of that copy looks the
// commit up in a repository of 40-character IDs. Ours have 64, so it refuses every copy that is not the newest.
async function marketplace($: EngineInterface): Promise<{ path: string; pull: string }> {
  const [own, home] = await Promise.all([$.env.get("CLAUDE_CONFIG_DIR"), $.env.get("HOME")]), folder = "plugins/marketplaces/hepos";
  return { path: `${own || `${home}/.claude`}/${folder}`, pull: `git -C ${own ? "${CLAUDE_CONFIG_DIR:-~/.claude}" : "~/.claude"}/${folder} pull --ff-only` };
}

// A newer plugin or hep, and the choice to let the agent read Brain without asking.
export function claudeExtra<C>($: EngineInterface, target: Target & { plugin: string }, loaded: string | undefined, run: (...args: Parameters<StartHep>) => ReturnType<StartHep>): Extra<C> {
  const id = `${target.plugin}@hepos`;
  // The newest plugin release the session start has seen, and the one that waits for a reload.
  let newer: string | undefined, installed: string | undefined;
  const base = { id: "extra", label: "Updates", health: "fine" as const, group: "glance" as const, tone: "note" as const };
  return {
    async item(_, signal): Promise<Item | undefined> {
      if (installed) return { ...base, tone: "wait", value: `Plugin ${installed} is installed`, detail: "Claude Code loads it as soon as this session is idle. Then open the panel again.", facts: [] };
      const { args, timeout } = hepCommands.version;
      const { hep, newHep } = hepVersion(await run(args, "/", signal, timeout).result);
      newer = undefined;
      if (loaded) {
        const { CLAUDE_PLUGIN_DATA: data } = await $.process.hookEnv();
        for (const { name } of await $.fs.list(data!)) {
          if (!name.startsWith("startup-")) continue;
          newer = newerPlugin(newer ?? loaded, await $.fs.read(`${data}/${name}/updates`).catch(() => "")) ?? newer;
        }
      }
      if (!newer && !newHep) return;
      const told = newHep ? `hep ${newHep} is available. You have ${hep}.` : "";
      return newer ? { ...base, value: `Plugin ${newer} is ready`, action: "Update", detail: `This session runs ${loaded}.`, facts: told ? [told] : [] }
        : { ...base, value: `hep ${newHep} is ready`, action: "How to update", detail: `You have ${hep}.`, facts: [] };
    },
    async act(_, control, item) {
      if (item.action !== "Update") return void await control.open(releases);
      const effect = "Claude Code installs the new version and loads it. The conversation goes on.";
      if (!await control.ask("Update the hepos plugin?", [effect, "", "Runs git pull in Claude Code's copy of the hepos plugins,", `claude plugin update ${id} and /reload-plugins.`], "Update", { effect })) return;
      const title = "Update the hepos plugin", { path, pull } = await marketplace($);
      let installing = false;
      const done = await control.run(title, async (signal, say) => {
        say("Looking for the new version…");
        try {
          // A folder that is no checkout can lie in one, such as the person's dotfiles. That one is not ours to pull.
          if (!await $.fs.exists(`${path}/.git`)) return { stale: "Claude Code's copy of the hepos plugins is not a git checkout." };
          // It never overwrites what somebody changed there, and never asks for a password behind the panel. Without
          // the new version the next step would install the old copy again and call that an update.
          const { exitCode } = await $.process.run(["git", "-C", path, "-c", "core.askPass=true", "-c", "core.sshCommand=ssh -o BatchMode=yes", "pull", "--ff-only"], { timeoutMs: 180_000 });
          if (signal.aborted) return;
          if (exitCode !== 0) return { stale: "Claude Code's copy of the hepos plugins did not take the new version." };
          installing = true;
          say("Installing the new version…");
          await $.process.run(["claude", "plugin", "update", id], { timeoutMs: 180_000 });
          // What is installed can be newer than the release that was seen.
          const { stdout } = await $.process.run(["claude", "plugin", "list", "--json"], { timeoutMs: 30_000 });
          return { version: installedPlugin(stdout, id, loaded!) };
        } catch { return {}; }
      });
      if (!done) return installing ? "The update can still finish. Then run /reload-plugins" : "Update canceled";
      if (done.stale) return void await control.page({ title, tone: "warn", head: "The hepos plugin could not be updated.", lines: [done.stale, "Nothing was installed. To see why, run in a terminal:", "", pull] });
      if (!done.version) return void await control.page({ title, tone: "warn", head: "Claude Code did not confirm the update.", lines: ["To see why, run in a terminal:", "", pull, `claude plugin update ${id}`] });
      installed = done.version;
      // This waits for the end of the turn, and then ends the panel: the new version has its own.
      void command($, "/reload-plugins");
      return `Plugin ${installed} is installed`;
    },
    choice(row, report) {
      const reason = report?.checks.get("brain.access")?.reason;
      if (row !== "brain" || (reason !== "approval_required" && reason !== "configuration_changed")) return;
      return { label: "Allow Brain reads", async run(control, cwd) {
        const effect = "Your agent then reads Brain without asking, and still asks before it writes. hep adds the rules to your Claude Code user settings.";
        const scope = ["--harness", "claude-code", "--env", target.environment];
        if (!await control.ask("Allow Brain reads?", [effect, "", "They cover four read tools and hep brain recall, and hold in every project. Project or organization rules can still differ.", `To take them out: hep uninstall brain ${scope.join(" ")}`], "Allow", { effect })) return;
        const done = await control.run("Brain reads", async (signal, say) => { say("Changing your settings…"); return run(["install", "brain", ...scope, "--yes"], cwd, signal, 30_000).result; });
        await control.page(done?.code === 0 ? { title: "Brain reads", tone: "ok", head: "Your agent can read Brain without asking.", lines: ["Claude Code reads its changed settings by itself."] }
          : { title: "Brain reads", tone: "warn", head: "hep did not confirm this.", lines: ["Refresh, then open Brain's details to see what your settings allow."] });
      } };
    },
  };
}
