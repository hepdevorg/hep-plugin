// Sets Brain up for a checkout from the panel, by the brain-init skill's rules: hep writes every file,
// an existing .brain.yaml is never replaced, and nothing is written before the person agrees.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { promisify } from "node:util";
import { runHep } from "./diagnostics.ts";
import type { Control } from "./panel.ts";

const run = promisify(execFile);
const slugs = /^[a-z0-9][a-z0-9-]{0,62}$/;
const git = (cwd: string, ...args: string[]) => run("git", args, { cwd, maxBuffer: 4 * 1024 * 1024 }).then(({ stdout }) => stdout, () => undefined);

// "XY path" entries, with a rename's old name dropped.
async function dirty(root: string) {
  const status = await git(root, "status", "--porcelain", "-z", "--untracked-files=all");
  const files = new Map<string, string>();
  const parts = status?.split("\0") ?? [];
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    files.set(parts[i].slice(3), parts[i].slice(0, 2));
    if (/^[RC]/.test(parts[i])) i++;
  }
  return files;
}
const contents = (root: string, file: string) => { try { return readFileSync(join(root, file)).toString("base64"); } catch { return ""; } };

export async function setupBrain(control: Control, { cwd, env, workspace, create, sync = false }: {
  cwd: string; env: "prod" | "qa"; workspace?: string; create?: () => Promise<void>; sync?: boolean;
}): Promise<void> {
  const title = "Set up Brain";
  const stop = async (head: string, ...lines: string[]) => { await control.page({ title, tone: "warn", head, lines }); };
  const root = (await git(cwd, "rev-parse", "--show-toplevel"))?.replace(/\n$/, "");
  if (!root) return stop("This is not a Git repository.", "Brain keeps a repository's guidance in its files. Open omp inside one, or run git init first.");
  const exists = () => existsSync(join(root, ".brain.yaml"));
  if (!sync && exists()) return stop("This repository already has .brain.yaml.", "It is left as it is. Refresh the panel to see its state.");

  if (!sync) {
    const listing = await control.run(title, async (signal, say) => {
      say("Reading the Brain projects you can use…");
      return runHep(["brain", "scope", "tree", "--json", "--env", env], root, signal, 20_000);
    });
    if (!listing) return;
    if (listing.code === 5) return stop("hep is signed out, or has no Brain access.", "Sign in on the Workspace row, then try again. Nothing changed.");
    const projects = listing.code === 0 ? readProjects(listing.stdout) : undefined;
    if (!projects) return stop("Brain did not list its projects.", "Try again later. Nothing changed.");

    // The repository's own names, best first.
    const origin = (await git(root, "remote", "get-url", "origin"))?.trim().replace(/\/+$/, "").replace(/\.git$/, "").split(/[/:]/).at(-1);
    const names = [origin, basename(root)].flatMap(name => name ? [name.toLowerCase()] : []);
    const rank = (slug: string) => { const at = names.indexOf(slug); return at < 0 ? names.length : at; };
    projects.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    const options = [...projects.map(slug => ({ id: `/projects/${slug}`, label: slug, note: names.includes(slug) ? "matches this repository" : undefined })),
      { id: "none", label: "None of these fits", note: create ? "Create one in the browser" : undefined }];
    const choice = await control.page({ title: "Which Brain project is this repository?", filter: "", lines: [root, ...(projects.length ? [] : ["You cannot read any Brain project in this workspace."])], options });
    if (!choice) return;
    if (choice === "none") {
      if (create) return create();
      return stop("Brain needs a project first.", "Create it in the hepos Brain console, then come back here. Nothing changed.");
    }
    const slug = choice.slice("/projects/".length);
    const ignored = /(?:^|\n)\/\.brain\.local\.yaml\n\/CLAUDE\.local\.md\n$/.test(existsSync(join(root, ".gitignore")) ? readFileSync(join(root, ".gitignore"), "utf8") : "");
    if (!await control.ask(`Set up Brain with ${slug}?`, [
      ...(workspace ? [`Workspace: ${workspace}`] : []), `Repository: ${root}`, "", "hep writes:",
      "- .brain.yaml: a new file that names the project and your company",
      ...(ignored ? [] : ["- .gitignore: two more lines, so personal Brain files stay out of Git"]),
      "- AGENTS.md, LEARNINGS.md, .claude/rules/brain/, docs/: only the parts Brain has guidance for",
      "", "Your own text in those files stays. Everyone who can read the repository can read them. You commit them yourself.",
    ], "Set up")) return;
    // The question stayed open for a while: another tool may have set Brain up meanwhile.
    if (exists()) return stop("This repository has a .brain.yaml now.", "It is left as it is.");
    const before = await snapshot(root);
    const done = await control.run(title, async (signal, say) => {
      say("Creating .brain.yaml…");
      return runHep(["brain", "init", "--project", slug, "--env", env], root, signal, 30_000);
    });
    if (done?.code !== 0) {
      if (exists()) return stop(done ? "hep did not confirm the setup." : "Canceled. .brain.yaml was already written.", "Check the new files with git status before you go on.");
      return stop(done ? "hep could not set Brain up." : "Canceled.", done?.code === 3 ? `Brain no longer finds ${slug}.` : done?.code === 5 ? "Sign in on the Workspace row, then try again." : "Nothing was set up.");
    }
    return render(before, slug);
  }
  if (!await control.ask("Update this checkout's guidance?", [`Repository: ${root}`, "", "hep rewrites only the parts of these files that Brain manages:", "AGENTS.md, LEARNINGS.md, .claude/rules/brain/ and docs/", "", "You commit them yourself."], "Update")) return;
  return render(await snapshot(root));

  async function render(before: Map<string, string>, slug?: string): Promise<void> {
    for (;;) {
      const done = await control.run(title, async (signal, say) => {
        say("Writing the guidance…");
        return runHep(["brain", "sync", "--env", env], root!, signal, 60_000);
      });
      const files = [...await dirty(root!)].filter(([file, state]) => before.get(file) !== `${state} ${contents(root!, file)}`).map(([file]) => file).sort();
      const shown = files.length > 12 ? [...files.slice(0, 11), `and ${files.length - 11} more`] : files;
      if (done?.code === 0) {
        const lines = files.length ? ["Review and commit:", ...shown, "", ...(slug ? ["Your agent sees this from its next session. Automatic recall is a separate choice: ask for it with the brain-init skill."] : [])]
          : ["Nothing changed. The guidance was already current."];
        await control.page({ title, tone: "ok", head: slug ? `Brain is set up with ${slug}.` : "This checkout is up to date.", lines });
        return;
      }
      const choice = await control.page({ title, tone: "warn", head: slug ? "Brain is set up, but its guidance is not written yet." : "The guidance was not updated.",
        lines: files.length ? ["Changed so far:", ...shown] : [], options: [{ id: "again", label: "Try again" }, { id: "later", label: "Later" }] });
      if (choice !== "again") return;
    }
  }
}

async function snapshot(root: string) {
  const files = await dirty(root);
  for (const [file, state] of files) files.set(file, `${state} ${contents(root, file)}`);
  return files;
}

function readProjects(stdout: string): string[] | undefined {
  let scopes: unknown;
  try { scopes = JSON.parse(stdout)?.scopes; } catch { return; }
  if (!Array.isArray(scopes)) return;
  const found = new Set<string>();
  for (const { path } of scopes) {
    const slug = typeof path === "string" && path.startsWith("/projects/") ? path.slice("/projects/".length) : "";
    if (slugs.test(slug)) found.add(slug);
  }
  return [...found];
}
