// The {{plugin}} plugin's server part in OpenCode (README "OpenCode"): adds the plugin's skills and
// hepm, and gives each session the lines of scripts/session-start, as Claude Code's SessionStart hook
// does, as system instructions of its model calls. Only the host API it calls is typed here, so the
// plugin needs no host package.
import { execFile } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

interface Skill {
  id: string;
  name: string;
  description?: string;
  path: string;
  content: string;
}

interface Session {
  parentID?: string;
  location: { directory: string };
  subpath?: string;
}

interface ModelCall {
  readonly sessionID: string;
  system: { type: "text"; text: string }[];
}

interface Context {
  skill: { transform(edit: (editor: { add(skill: Skill): void }) => void): Promise<unknown> };
  mcp: { transform(edit: (editor: { set(name: string, config: { type: "remote"; url: string }): void }) => void): Promise<unknown> };
  session: {
    get(input: { sessionID: string }): Promise<Session>;
    hook(name: "context", callback: (call: ModelCall) => Promise<void>): Promise<unknown>;
  };
}

const root = fileURLToPath(new URL(".", import.meta.url));
const script = join(root, "scripts", "session-start");
const stateHome = process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
const dataDir = join(stateHome, "hep-plugin", "{{harness}}-{{plugin}}");
const maxSessions = 1000;

// OpenCode finds no skills in a plugin: each skills/<id>/SKILL.md is added with its frontmatter's
// description and the Markdown after the frontmatter as its content, as OpenCode reads a skill file.
function skills(): Skill[] {
  return readdirSync(join(root, "skills")).map((id) => {
    const path = join(root, "skills", id, "SKILL.md");
    const [, head, content] = /^---\n([\s\S]*?\n)---\n([\s\S]*)$/.exec(readFileSync(path, "utf8")) ?? ["", "", ""];
    const description = /^description: *(.*)$/m.exec(head)?.[1];
    return { id, name: id, ...(description ? { description } : {}), path, content };
  });
}

function sessionStart(cwd: string): Promise<string> {
  const { promise, resolve } = Promise.withResolvers<string>();
  execFile("sh", [script, "{{harness}}", dataDir], { cwd, timeout: 5000 }, (error, stdout) =>
    resolve(error ? "" : stdout.trim()),
  );
  return promise;
}

export default {
  id: "hepos.plugin.{{plugin}}",
  async setup(ctx: Context) {
    const found = skills();
    await ctx.skill.transform((editor) => found.forEach((skill) => editor.add(skill)));
    // OpenCode signs in to a remote server itself (/mcps, `opencode mcp auth {{hepm}}`).
    await ctx.mcp.transform((editor) => editor.set("{{hepm}}", { type: "remote", url: "{{hepm_url}}" }));

    // A session's lines are worked out once, at its first model call, and go into every model call
    // of the session: OpenCode rebuilds the system instructions for each call. Subagent sessions get
    // none. A failure adds nothing: a rejected hook would fail the model call. The newest sessions'
    // lines are kept; an evicted session that calls again runs the script again.
    const notes = new Map<string, Promise<string>>();
    await ctx.session.hook("context", async (call) => {
      let pending = notes.get(call.sessionID);
      if (!pending) {
        pending = ctx.session.get({ sessionID: call.sessionID }).then(
          (session) => (session.parentID ? "" : sessionStart(join(session.location.directory, session.subpath ?? ""))),
          () => "",
        );
        notes.set(call.sessionID, pending);
        if (notes.size > maxSessions) notes.delete(notes.keys().next().value!);
      }
      const text = await pending;
      if (text !== "") call.system.push({ type: "text", text: `At this session's start (hep plugin): ${text}` });
    });
  },
};
