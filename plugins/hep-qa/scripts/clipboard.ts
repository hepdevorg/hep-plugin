// Which programs put text on this computer's clipboard, in the order to try them. They read it from their input:
// arguments are visible to every other program. No runtime import: Claude Code loads this file into a mod.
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
