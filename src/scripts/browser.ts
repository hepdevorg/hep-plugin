// Opens an address in the person's browser from a Node.js harness.
import { spawn } from "node:child_process";

// The harnesses' own openers do not tell when they failed, and hep's extension and hep itself open nothing where
// nobody would see it. So this follows hep's rules: not over SSH, on Linux only with a screen, and a
// browser that did not refuse within two seconds counts as open. windows is the harness's own way there.
export async function openBrowser(address: string, windows: () => Promise<boolean>): Promise<boolean> {
  const { env, platform } = process;
  if (env.SSH_CONNECTION || env.SSH_CLIENT || env.SSH_TTY) return false;
  if (platform === "linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY && !env.WSL_DISTRO_NAME) return false;
  if (platform === "win32") return windows();
  return started(platform === "darwin" ? "open" : "xdg-open", address);
}

export function started(command: string, ...args: string[]): Promise<boolean> {
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const child = spawn(command, args, { stdio: "ignore", detached: true });
  const timer = setTimeout(() => resolve(true), 2000);
  child.on("error", () => resolve(false)).on("exit", code => resolve(code === 0)).unref();
  return promise.finally(() => clearTimeout(timer));
}
