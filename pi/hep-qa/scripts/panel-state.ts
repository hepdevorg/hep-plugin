// What a hepos panel shows and asks, in every harness: only the drawing and the live state are each
// harness's own. No runtime import: Claude Code loads this file into a mod, which has no Node.js.
import type { Report, Result, Scope } from "./report.ts";

// plugin is the plugin's name in its marketplace, where the harness has one row for updates.
export type Target = Scope & { provider: string; server: string; plugin?: string };
export type Workspace = { id: string; name: string; current: boolean };
export type Updates = { hep?: string; newHep?: string };

export const sections = ["doctor", "setup", "workspace", "registry", "brain"];

// Host text can contain control strings, directional overrides or newlines. Keep grapheme joins.
const sequences = /(?:\x1b\]|\x9d)[^\x07\x1b\x9c]*(?:\x07|\x1b\\|\x9c)?|(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]?|\x1b[ -/]*[0-~]?/g;
export function text(s: string) {
  return s.replace(sequences, "").replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, " ").trim();
}

// The repository's own .brain.yaml can turn Brain off. Nobody is then asked to set it up or repair it.
export const brainOff = { value: "Off in this repository", detail: ".brain.yaml turns Brain off here; remove enabled: false from it to turn it on again." };

// How many terminal cells a text takes: each harness measures it its own way.
export type Cells = (s: string) => number;
const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export const graphemes = (s: string) => Array.from(segments.segment(s), part => part.segment);
export function fit(s: string, width: number, cells: Cells) {
  if (width <= 0) return "";
  if (cells(s) <= width) return s;
  let left = "", right = "";
  const parts = graphemes(s);
  let room = width - 1;
  for (let i = parts.length - 1; i >= 0; i--) {
    const w = cells(parts[i]!);
    if (room - w < width * .6) break;
    right = parts[i]! + right;
    room -= w;
  }
  for (const part of parts) {
    room -= cells(part);
    if (room < 0) break;
    left += part;
  }
  return left + "…" + right;
}
export function wrap(value: string, width: number, cells: Cells) {
  const lines: string[] = [];
  let line = "", used = 0;
  for (const word of value.split(" ")) {
    if (line && used + 1 + cells(word) > width) {
      lines.push(line); line = ""; used = 0;
    }
    if (line) { line += " "; used++; }
    if (cells(word) <= width) { line += word; used += cells(word); continue; }
    for (const segment of graphemes(word)) {
      const n = cells(segment);
      if (used + n > width) { lines.push(line); line = ""; used = 0; }
      line += segment; used += n;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// The only other hep commands a panel runs, and how long it waits for each.
export const hepCommands = {
  list: (env: string) => ({ args: ["workspaces", "list", "--json", "--env", env], timeout: 5000 }),
  use: (env: string, id: string) => ({ args: ["workspaces", "use", id, "--env", env], timeout: 6000 }),
  version: { args: ["version", "--json", "--check"], timeout: 5000 },
};

export function directory(stdout: string, environment: string): Workspace[] | undefined {
  let data;
  try { data = JSON.parse(stdout); } catch { return; }
  if (data?.env !== environment || !Array.isArray(data.workspaces)) return;
  const result: Workspace[] = [];
  const ids = new Set<string>();
  for (const w of data.workspaces) {
    if (typeof w?.name !== "string" || !text(w.name) || typeof w.current !== "boolean" ||
        typeof w.id !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(w.id) ||
        ids.has(w.id) || /^0{8}-(?:0{4}-){3}0{12}$/.test(w.id)) return;
    ids.add(w.id);
    result.push({ id: w.id, name: text(w.name), current: w.current });
  }
  if (!result.length || result.filter(w => w.current).length === 1) return result;
}

// Only version numbers leave hep's answer: never its upgrade command.
const release = /^v?\d+\.\d+\.\d+$/;
export function hepVersion({ code, stdout }: Result): Updates {
  let data;
  try { data = code === 0 ? JSON.parse(stdout) : undefined; } catch { /* no version */ }
  const version = (value: unknown) => typeof value === "string" && release.test(value) ? value : undefined;
  return { hep: version(data?.version), newHep: data?.update_available === true ? version(data.latest) : undefined };
}

// The session start keeps "<epoch> <plugin release> <hep release>" of its last check.
export function newerPlugin(current: string, cached: string): string | undefined {
  const latest = cached.trim().split(" ")[1] ?? "";
  if (release.test(latest) && latest.localeCompare(current, "en", { numeric: true }) > 0) return latest;
}

// The newest installed copy of the plugin, when it is newer than the one this session runs.
export function installedPlugin(stdout: string, id: string, loaded: string): string | undefined {
  let list: unknown;
  try { list = JSON.parse(stdout); } catch { return; }
  let newest = loaded;
  for (const entry of Array.isArray(list) ? list : []) if (entry?.id === id) newest = newerPlugin(newest, `0 ${entry.version} -`) ?? newest;
  return newest === loaded ? undefined : newest;
}

export const switchTitle = (env: string) => `Switch CLI workspace · ${env.toUpperCase()}`;
// The other harnesses have a sign-in of their own for the Gateway. Claude Code asks hep for a token every ten minutes.
const kept = (harness: Scope["harness"], report?: Report) => {
  if (harness !== "claude-code") return "Gateway and hepm keep their grants.";
  const reason = report?.checks.get("gateway.session")?.reason, follows = "Claude Code's Gateway follows within 10 minutes";
  return `${reason === "uses_cli_session" ? `${follows}. ` : reason === "authenticated" ? `${follows}, unless it uses a workspace key. ` : reason === "key_present" ? "The Gateway keeps its key's workspace. " : ""}hepm keeps its own workspace.`;
};
export const switchDetail = (env: string, from: Workspace, to: Workspace, harness: Scope["harness"], report?: Report) => [
  `From ${from.name} (${from.id})`, `To ${to.name} (${to.id})`,
  `Changes every ${env.toUpperCase()} CLI terminal. ${kept(harness, report)}`,
];
export const switchEffect = kept;

// The same switch as one question. room is the most cells a name may take: names shorten, never the
// effect. A name that then reads like another workspace's gets its short ID.
export function switchQuestion(env: string, workspaces: Workspace[], to: Workspace, room: number, cells: Cells) {
  const names = workspaces.map(w => ({ id: w.id, name: fit(w.name, room, cells) }));
  const label = (id: string) => {
    const { name } = names.find(w => w.id === id)!;
    return names.some(w => w.id !== id && w.name === name) ? `${name} · ${id.slice(-8)}` : name;
  };
  return `Switch every ${env.toUpperCase()} CLI terminal from ${label(workspaces.find(w => w.current)!.id)} to ${label(to.id)}?`;
}

// A listing counts only when Doctor verified the same current workspace. expected is the one a switch chose.
export function verified(report: Report, values: Workspace[] | undefined, expected?: string): { workspaces?: Workspace[]; notice?: string } {
  const current = values?.find(w => w.current)?.id;
  const grant = report.checks.get("cli.workspace");
  const trusted = values?.length && !(grant?.workspace_id && current !== grant.workspace_id) && grant?.state !== "stale";
  const workspaces = trusted ? values : undefined;
  if (expected) return { workspaces, notice: trusted && current === expected ? "CLI workspace changed · Recheck other grants" : "Switch unverified · Check before retrying" };
  return { workspaces, notice: !values ? "Workspace list unavailable" : !values.length ? "No workspace memberships" : trusted ? undefined : "Workspace changed · Verify again" };
}

// What a verification said about workspaces is no longer known once a switch may have happened.
export function forget({ status, checks }: Report): Report {
  return { status, checks: new Map([...checks].filter(([id]) => !/^(?:cli\.(?!session$)|gateway\.(?!config$))/.test(id))) };
}

// Nothing moved between the question and the answer.
export function sameChoice(before: Workspace[], fresh: Workspace[] | undefined, choice: Workspace) {
  return Boolean(fresh?.some(w => w.current && before.some(old => old.current && w.id === old.id)) &&
    fresh.some(w => w.id === choice.id && w.name === choice.name));
}

export function flags(scope: Scope) {
  return `--harness ${scope.harness} --env ${scope.environment}` + (scope.profile ? ` --omp-profile ${scope.profile}` : "");
}
