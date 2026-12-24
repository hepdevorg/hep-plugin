// The panel's colors, brand name and signposts. Every string it draws goes through here once, after it was measured.
type Tint = (color: string, text: string) => string;
export interface Theme {
  fg: Tint; bg?: Tint; bold(text: string): string;
  // omp's theme tells its color depth, background and symbols. Pi names the first two differently.
  depth?: "truecolor" | "256" | "16"; dark?: boolean; symbols?: { preset?: string };
  getColorMode?(): "truecolor" | "256color"; appearance?: "dark" | "light";
}

// What each color says. Everything but the brand is a token of the person's own theme.
const roles = {
  focus: "accent", // where the keys act, and what waits for the person
  quiet: "muted", // labels, notes and other words around the facts
  faint: "dim", // not known, or off
  rule: "dim", // the line between two sections, less than any word
  ok: "success", warn: "warning", bad: "error", // a status, always beside a shape or in words
  byok: "mdLink", // the person's own keys and subscriptions, and the workspace's key
};
// hepos is what hepos charged. It has the brand's green, which is never a status.
export type Role = keyof typeof roles | "hepos";
export type Span = [text: string, role?: Role, strong?: boolean];
export type Line = Span[];

// hep-design-system's --brand-os, in sRGB and as the nearest of 256 colors.
const brand = { light: ["2;0;142;50", "5;28"], dark: ["2;134;212;137", "5;114"] };
function green(theme: Theme): (text: string) => string {
  const depth = theme.depth ?? theme.getColorMode?.();
  if (!depth) return s => theme.fg(roles.ok, s);
  const [full, near] = brand[(theme.dark ?? theme.appearance !== "light") ? "dark" : "light"];
  const code = depth === "truecolor" ? `38;${full}` : depth === "16" ? "32" : `38;${near}`;
  return s => `\x1b[${code}m${s}\x1b[39m`;
}

// The name in text, not in a path, an address or another name.
// The text around it, and the os, in turns of three: before, hep, os.
export const brandName = /(?<![\w./@-])(hep)(os)(?![\w/@-]|\.\w)/;

export interface Ink {
  (text: string, role?: Role, strong?: boolean): string;
  line(line: Line): string;
  // On the row the keys act on.
  selected(text: string): string;
  // An emoji and its space, or nothing where the terminal may not draw one.
  sign(emoji: string): string;
}
type Env = Record<string, string | undefined>;
// Claude Code loads this file too, and there is no process there: it passes both.
const host = (globalThis as { process?: { env: Env; platform: string } }).process;
export const colored = (env: Env) => !env.NO_COLOR && env.TERM !== "dumb";
export function inks(theme: Theme, env: Env = host?.env ?? {}, platform = host?.platform ?? ""): Ink {
  const color = colored(env);
  // Without a locale, macOS and Windows still use UTF-8, and Linux does not.
  const locale = env.LC_ALL || env.LC_CTYPE || env.LANG;
  const emoji = color && theme.symbols?.preset !== "ascii" && (locale ? /utf-?8/i.test(locale) : platform !== "linux");
  const os = green(theme);
  const ink = (text: string, role?: Role, strong = false) => {
    if (!color || !text) return text;
    // Bold goes on each piece: closing a color must not close it, and the brand keeps the weight around it.
    const piece = (s: string, tint?: (s: string) => string) => {
      if (!s) return "";
      const thick = strong ? theme.bold(s) : s;
      return tint ? tint(thick) : thick;
    };
    // Themes have no color for something less than their least words, so the rule is that one, drawn faint.
    const around = role === "hepos" ? os : role === "rule" ? (s: string) => `\x1b[2m${theme.fg(roles.rule, s)}\x1b[22m` : role && ((s: string) => theme.fg(roles[role], s));
    return text.split(brandName).map((s, i) => piece(s, i % 3 === 2 ? os : around)).join("");
  };
  return Object.assign(ink, {
    line: (line: Line) => line.map(span => ink(...span)).join(""),
    selected: (text: string) => color && theme.bg ? theme.bg("selectedBg", text) : text,
    sign: (sign: string) => emoji ? `${sign} ` : "",
  });
}

// One signpost for each payer, each place with something to look at and each titled section. A connection has none of its
// own: its shape says it all.
// All are two cells wide on their own, without a variation selector.
export const signs: Record<string, string> = {
  spend: "💰", byok: "🔑", company: "🏢", approvals: "📝", todo: "💬", brain: "🧠", lesson: "💡", glance: "📊", connections: "🔌",
};
