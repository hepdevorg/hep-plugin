// The panel in a Node.js harness, omp or Pi: hep as a child process, files and Git on this computer, and the
// harness's own overlay to draw in.
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { checkout } from "./checkout.ts";
import { clipboardTools, type Copied } from "./clipboard.ts";
import { askHep, brainWorkspace, brainWorkspaceId, diagnose, guardsWorkspace, runHep, startHep } from "./diagnostics.ts";
import { createPanel, type Actions, type Extras, type PanelContext as Context, type PanelHost } from "./panel-steps.ts";
import type { Target } from "./panel-state.ts";
import { view, type Custom } from "./panel-view.ts";

export type { Actions, Control, Extras, Lesson, PanelHost, Saved } from "./panel-steps.ts";
export interface PanelContext extends Context { ui: Context["ui"] & { custom?: Custom } }

async function copy(text: string, terminalCopy?: (text: string) => Promise<boolean>): Promise<Copied | undefined> {
  const { env, platform, stdout } = process;
  const tools = clipboardTools({ platform: platform === "darwin" ? "macos" : platform === "win32" ? "windows" : "linux", ssh: Boolean(env.SSH_CONNECTION || env.SSH_CLIENT || env.SSH_TTY),
    wsl: Boolean(env.WSL_DISTRO_NAME), wayland: Boolean(env.WAYLAND_DISPLAY), x11: Boolean(env.DISPLAY) });
  for (const [file, ...args] of tools) {
    const took = await new Promise<boolean>(resolve => {
      // xclip and wl-copy stay behind to hand the text out. They must not hold a pipe of ours.
      const child = spawn(file!, args, { stdio: ["pipe", "ignore", "ignore"], timeout: 3000 });
      child.on("error", () => resolve(false)).on("exit", code => resolve(code === 0));
      child.stdin.on("error", () => {}).end(text);
    });
    if (took) return "copied";
  }
  if (!stdout.isTTY) return;
  if (terminalCopy) return await terminalCopy(text) ? "sent" : undefined;
  stdout.write(`\x1b]52;c;${Buffer.from(text).toString("base64")}\x07`);
  return "sent";
}

export function registerPanel<C extends PanelContext>(host: PanelHost<C>, name: string, target: Target, actions: Actions<C>,
  measure: () => Promise<(s: string) => number>, extras: Extras<C>) {
  return createPanel(host, name, target, actions, {
    hep: { askHep, brainWorkspace, brainWorkspaceId, guardsWorkspace, runHep, startHep }, diagnose, checkout, delay, copy: text => copy(text, actions.terminalCopy),
    async show({ ui }) {
      const cells = await measure();
      if (!ui.custom) return;
      return (model, signal) => ui.custom!(view(model, cells, signal), target.harness === "pi"
        ? { signal, overlay: true, overlayOptions: { width: "100%", anchor: "bottom-center" } }
        : { signal, overlay: true });
    },
  }, extras);
}
