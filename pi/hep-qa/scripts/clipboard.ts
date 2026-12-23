// Which programs put text on this computer's clipboard, in the order to try them. They read it from their input:
// arguments are visible to every other program. No runtime import: Claude Code loads this file into a mod.
// Whether the person sits at another computer. tmux keeps the environment it started in, so there only its own word on
// the terminal it is attached to counts. Unclear is yes: the terminal's clipboard is then the right one.
export function remote(env: { ssh?: string; tmux?: string; other?: string }, says?: string): boolean {
  return env.tmux ? !says?.startsWith("-SSH_CONNECTION") : Boolean(env.ssh || env.other);
}
export const asksTmux = ["tmux", "show-environment", "SSH_CONNECTION"];

export interface Desktop { platform: "macos" | "windows" | "linux"; ssh: boolean; wsl: boolean; wayland: boolean; x11: boolean }
// copied: a program took the text. sent: the terminal was asked to, and does not tell whether it did.
export type Copied = "copied" | "sent";

export function clipboardTools({ platform, ssh, wsl, wayland, x11 }: Desktop): string[][] {
  // Over SSH they would fill the clipboard of the wrong computer.
  if (ssh) return [];
  if (platform === "macos") return [["pbcopy"]];
  if (platform === "windows") return [["clip.exe"]];
  return [...(wsl ? [["clip.exe"]] : []), ...(wayland ? [["wl-copy"]] : []), ...(x11 ? [["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"]] : [])];
}
