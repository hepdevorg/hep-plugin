// Sets Brain up for a checkout from the panel, by the brain-init skill's rules: hep writes every file,
// an existing .brain.yaml is never replaced, and nothing is written before the person agrees.
import { wrongWorkspace, type HepTools, type Said } from "./hep-tools.ts";
import { readBrainFile } from "./brain-file.ts";
import { brainOff } from "./panel-state.ts";
import type { Control } from "./panel-steps.ts";

// The files and Git of the computer the session runs on.
export interface Checkout {
  // What it printed, or undefined when it failed.
  git(cwd: string, ...args: string[]): Promise<string | undefined>;
  exists(path: string): Promise<boolean>;
  // A text file of at most limit bytes, a megabyte without one, or "" for anything else. Follows a link only with link.
  small(path: string, limit?: number, link?: boolean): Promise<string>;
  // Changes with every write to that file, and is "" without one.
  stamp(path: string): Promise<string>;
  // hep's own configuration directory.
  configuration(): Promise<string>;
}
// What the checkout's .brain.yaml says. Every reader of it follows a link and skips a file over 16 KB.
const settings = async ({ small }: Checkout, root: string) => readBrainFile(await small(`${root}/.brain.yaml`, 16 * 1024, true));
export async function brainHere(checkout: Checkout, cwd: string): Promise<ReturnType<typeof readBrainFile>> {
  for (let root = cwd, last; root !== last; last = root, root = root.replace(/[\\/][^\\/]*$/, "")) if (root && await checkout.exists(`${root}/.git`)) return settings(checkout, root);
  return {};
}
const slugs = /^[a-z0-9][a-z0-9-]{0,62}$/;
// hep takes only plain paths here, so this needs no YAML reader.
const setting = (body: string, name: string) => new RegExp(`(?:^|[\\s{,"'])${name}["']?\\s*:\\s*["']?([\\w.][\\w./-]*)`, "m").exec(body)?.[1];

interface Places { shared: string[]; personal: string; older: string[]; unread: boolean }
// Every path hep brain sync can write or clean up in this checkout.
async function places({ git, small, configuration: home }: Checkout, root: string): Promise<Places> {
  const configuration = async (path: string) => (await small(path)).replace(/(?:^|\s)#.*$/gm, "");
  const config = await configuration(`${root}/.brain.yaml`);
  // The checkout's own personal file wins over the one for every checkout.
  const own = await Promise.all([`${root}/.brain.local.yaml`, `${await home()}/brain.yaml`].map(configuration));
  const agents = setting(config, "agents_md"), rules = setting(config, "path_rules")?.replace(/\/$/, "");
  const local = own.map(body => setting(body, "local")).find(Boolean);
  const shared = [...new Set([agents ?? "AGENTS.md", "AGENTS.md", "LEARNINGS.md", `${rules ?? ".claude/rules/brain"}/`, ".claude/rules/brain/", "docs/"])];
  // hep also takes its parts out of files that no longer hold guidance. They carry its marks.
  const marked = await git(root, "grep", "--cached", "-l", "-z", "-F", ...["agents", "file", "rule"].flatMap(kind => ["-e", `<!-- hep-brain:${kind} `]), "--", "*.md");
  const older = (marked?.split("\0") ?? []).filter(file => file && !shared.some(path => path.endsWith("/") ? file.startsWith(path) : file === path));
  return { shared, personal: local ?? "CLAUDE.local.md", older, unread: (!agents && !rules && /\boutputs\b/.test(config)) || (!local && own.some(body => /\boutputs\b/.test(body))) };
}

// What Git sees at those paths, ignored files too, each with a stamp that every write by hep changes.
// No file is read: one of them can be very large.
interface Seen { files: Map<string, string>; partial: boolean }
async function look({ git, stamp }: Checkout, root: string, { shared, personal, older }: Places): Promise<Seen> {
  const status = await git(root, "--literal-pathspecs", "status", "--porcelain", "-z", "--untracked-files=all", "--ignored=traditional", "--", ".brain.yaml", ".gitignore", ...shared, personal, ...older);
  const files = new Map<string, string>();
  const parts = status?.split("\0") ?? [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    const state = part.slice(0, 2), file = part.slice(3);
    // A rename is followed by its old name.
    if (/^[RC]/.test(state)) i++;
    files.set(file, `${state} ${await stamp(`${root}/${file}`)}`);
  }
  return { files, partial: status === undefined };
}
const some = (files: string[], most = 12) => files.length > most ? [...files.slice(0, most - 1), `and ${files.length - most + 1} more`] : files;
async function changes({ exists }: Checkout, root: string, before: Seen, after: Seen): Promise<string[]> {
  if (before.partial || after.partial) return ["This list is not complete, because Git did not list every file.", "See them all with git status --ignored."];
  const shared: string[] = [], own: string[] = [];
  for (const file of new Set([...before.files.keys(), ...after.files.keys()])) {
    const was = before.files.get(file), now = after.files.get(file);
    if (was === now) continue;
    ((now ?? was)!.startsWith("!!") ? own : shared).push(await exists(`${root}/${file}`) ? file : `${file} (removed)`);
  }
  return [...(shared.length ? ["Review and commit:", ...some(shared.sort())] : []),
    ...(own.length ? [...(shared.length ? [""] : []), "Only on this computer, Git ignores it:", ...some(own.sort())] : [])];
}

type Written = Said | { code: "moved" | "unchecked"; said: string };

export async function setupBrain(control: Control, { hep, checkout, cwd, env, app, skill, project, create, sync = false }: {
  hep: HepTools; checkout: Checkout; cwd: string; env: "prod" | "qa"; app: string; skill: string; project?: string; create?: () => Promise<void>; sync?: boolean;
}): Promise<void> {
  const { askHep, brainWorkspace, brainWorkspaceId, guardsWorkspace, runHep } = hep, { git, small } = checkout;
  const title = "Set up Brain";
  const stop = async (head: string, ...lines: string[]) => { await control.page({ title, tone: "warn", head, lines }); };
  const root = (await git(cwd, "rev-parse", "--show-toplevel"))?.replace(/\n$/, "");
  if (!root) return stop("This is not a Git repository.", `Brain keeps a repository's guidance in its files. Open ${app} inside one, or run git init first.`);
  if ((await settings(checkout, root)).off) return stop("Brain is turned off in this repository.", brainOff.detail);
  const exists = () => checkout.exists(`${root}/.brain.yaml`);
  if (!sync && await exists()) return stop("This repository already has .brain.yaml.", "It is left as it is. Refresh the panel to see its state.");

  const read = await control.run(title, async (signal, say) => {
    say(sync ? "Checking the workspace…" : "Reading the Brain projects you can use…");
    // The workspace first: a switch after this is then found before anything is written.
    const [place, guarded] = await Promise.all([brainWorkspace(env, root, signal), guardsWorkspace(root, signal)]);
    return { place, guarded, listing: sync ? undefined : await runHep(["brain", "scope", "tree", "--json", "--env", env], root, signal, 20_000), paths: await places(checkout, root) };
  });
  if (!read) return;
  const { place, guarded, listing, paths } = read;
  if (listing?.code === 5) return stop("hep is signed out, or has no Brain access.", "Sign in on the Workspace row, then try again. Nothing changed.");
  if (!place) return stop("hep could not tell which workspace Brain uses.", "Check hep's sign-in on the Workspace row, then try again. Nothing changed.");

  // hep refuses another workspace than the one it is given. An older hep takes none: then the workspace is
  // checked just before hep starts, and a switch after that is only noticed when hep has ended (see render).
  const write = async (args: string[], signal: AbortSignal, timeout: number): Promise<Written> => {
    if (guarded) {
      const done = await askHep(["brain", ...args, "--workspace", place.id, "--env", env], root, signal, timeout);
      return done.code === wrongWorkspace ? { code: "moved", said: "" } : done;
    }
    const now = await brainWorkspaceId(env, root, signal);
    return now === place.id ? askHep(["brain", ...args, "--env", env], root, signal, timeout) : { code: now ? "moved" : "unchecked", said: "" };
  };
  const why = ({ code, said }: Written, slug = project): string[] => [
    ...(code === "moved" ? [`hep uses another workspace now, not ${place.name}. Start again to see which one.`]
      : code === "unchecked" ? ["hep could not confirm the workspace, so it was not asked to write."]
      : code === 3 ? [`Brain finds no project ${slug ?? "of that name"} in ${place.name}.`]
      : code === 5 ? ["Brain refused hep's sign-in or key. Check the Workspace row. A stored key cannot write guidance."]
      : code === -2 ? ["hep did not finish."]
      : code === 2 || code === 4 ? ["Trying again helps only after you fix this:"] : []),
    ...(said ? [`hep: ${said}`] : code === 1 || code === 2 || code === 4 ? ["hep gave no reason."] : []),
  ];
  const written = [
    `- ${paths.shared.join(", ")}: only the parts Brain manages`,
    `- ${paths.personal}: guidance only for you, if Brain has any. Git ignores it.`,
    ...(paths.older.length ? [`- ${some(paths.older).join(", ")}: older Brain parts are taken out, if any`] : []),
    ...(paths.unread ? ["- the other paths that outputs names in your Brain settings"] : []),
  ];

  if (sync) {
    if (!await control.ask("Update this checkout's guidance?", [`Workspace: ${place.name}`, ...(project ? [`Project: ${project}`] : []), `Repository: ${root}`, "",
      "hep can change these files:", ...written, "", "Your own text in them stays. You commit them yourself."], "Update",
      { effect: "hep changes this checkout's guidance files. Your own text in them stays." })) return;
    return render(await look(checkout, root, paths));
  }

  const projects = listing?.code === 0 ? readProjects(listing.stdout) : undefined;
  if (!projects) return stop("Brain did not list its projects.", "Try again later. Nothing changed.");
  // The repository's own names, best first.
  const origin = (await git(root, "remote", "get-url", "origin"))?.trim().replace(/\/+$/, "").replace(/\.git$/, "").split(/[/:]/).at(-1);
  const names = [origin, root.split(/[\\/]/).at(-1)].flatMap(name => name ? [name.toLowerCase()] : []);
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
  const ignored = /(?:^|\n)\/\.brain\.local\.yaml\n\/CLAUDE\.local\.md\n$/.test(await small(`${root}/.gitignore`));
  if (!await control.ask(`Set up Brain with ${slug}?`, [
    `Workspace: ${place.name}`, `Repository: ${root}`, "", "hep writes:",
    "- .brain.yaml: a new file that names the project and your company",
    ...(ignored ? [] : ["- .gitignore: two more lines, so personal Brain files stay out of Git"]),
    ...written,
    "", "Your own text in those files stays. Everyone who can read the repository can read them. You commit them yourself.",
  ], "Set up", { effect: "hep adds .brain.yaml and guidance to this repository. Your own text stays, and you commit." })) return;
  // The question stayed open for a while: another tool may have set Brain up meanwhile.
  if (await exists()) return stop("This repository has a .brain.yaml now.", "It is left as it is.");
  const before = await look(checkout, root, paths);
  const done = await control.run(title, async (signal, say) => {
    say("Creating .brain.yaml…");
    return write(["init", "--project", slug], signal, 30_000);
  });
  if (done?.code !== 0) {
    if (await exists()) return stop(done ? "hep did not confirm the setup." : "Canceled. .brain.yaml was already written.", ...(done ? why(done, slug) : []), "Check the new files with git status before you go on.");
    return stop(!done ? "Canceled." : done.code === "moved" ? "The workspace changed." : "hep could not set Brain up.", ...(done ? why(done, slug) : []), "Nothing was set up.");
  }
  return render(before, slug);

  async function render(before: Seen, slug?: string): Promise<void> {
    for (;;) {
      const done = await control.run(title, async (signal, say) => {
        say("Writing the guidance…");
        const result = await write(["sync"], signal, 60_000);
        const now = result.code === 0 && !guarded ? await brainWorkspaceId(env, root!, signal) : undefined;
        return { ...result, switched: now !== undefined && now !== place!.id };
      });
      const files = await changes(checkout, root!, before, await look(checkout, root!, paths));
      if (done?.code === 0 && done.switched) {
        return stop("The workspace changed while hep wrote.", `The guidance may not come from ${place!.name}. Compare the files before you commit them.`, ...(files.length ? ["", ...files] : []));
      }
      if (done?.code === 0) {
        const lines = files.length ? [...files, "", ...(slug ? [`Your agent sees this from its next session. Automatic recall is a separate choice: ask for it with ${skill}.`] : [])]
          : ["Nothing changed. The guidance was already current."];
        await control.page({ title, tone: "ok", head: slug ? `Brain is set up with ${slug}.` : "This checkout is up to date.", lines });
        return;
      }
      const choice = await control.page({ title, tone: "warn", head: slug ? "Brain is set up, but its guidance is not written yet." : "The guidance was not updated.", index: 1,
        lines: [...(done ? why(done, slug) : ["Canceled."]), ...(files.length ? ["", "Changed so far:", ...files] : [])],
        options: done?.code === "moved" ? [] : [{ id: "again", label: "Try again" }, { id: "later", label: "Later" }] });
      if (choice !== "again") return;
    }
  }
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
