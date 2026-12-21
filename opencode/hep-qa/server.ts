// OpenCode server plugin: skills, hepm, session notices and task-local Brain references.
// Only the host API it calls is typed here, so the plugin needs no host package.
import { execFile } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { recall } from "./scripts/task-recall.mjs";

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

interface Prompt {
  readonly sessionID: string;
  readonly messageID: string;
  prompt: { text: string };
}

interface ModelCall {
  readonly sessionID: string;
  system: { type: "text"; text: string }[];
  messages: { readonly id?: string; readonly role: string; readonly content: readonly { type: string; text?: string }[] }[];
}

interface McpEditor {
  get(name: string): { type: string; url?: string; disabled?: boolean } | undefined;
  set(name: string, config: { type: "remote"; url: string }): void;
}

interface Context {
  skill: { transform(edit: (editor: { add(skill: Skill): void }) => void): Promise<unknown> };
  mcp: { transform(edit: (editor: McpEditor) => void): Promise<unknown> };
  session: {
    get(input: { sessionID: string }): Promise<Session>;
    hook(name: "prompt", callback: (event: Prompt) => void): Promise<unknown>;
    hook(name: "context", callback: (call: ModelCall) => Promise<void>): Promise<unknown>;
    hook(name: "compaction", callback: (event: { readonly sessionID: string }) => void): Promise<unknown>;
  };
}

const root = fileURLToPath(new URL(".", import.meta.url));
const script = join(root, "scripts", "session-start");
const stateHome = process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
const dataDir = join(stateHome, "hep-plugin", "opencode-hep-qa");

function remember<T>(cache: Map<string, T>, id: string, value: T) {
  cache.set(id, value);
  if (cache.size > 1000) cache.delete(cache.keys().next().value!);
}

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

// The script's notices and, after a record separator, the hepos Todo brief.
function sessionStart(cwd: string, ...only: "brief"[]): Promise<string> {
  const { promise, resolve } = Promise.withResolvers<string>();
  execFile("sh", [script, "opencode", dataDir, ...only], { cwd, timeout: 5000 }, (error, stdout) =>
    resolve(error ? "" : stdout.trim()),
  );
  return promise;
}

export default {
  id: "hepos.plugin.hep-qa",
  async setup(ctx: Context) {
    const found = skills();
    await ctx.skill.transform((editor) => found.forEach((skill) => editor.add(skill)));
    // Keep local overrides (including disabled servers, headers and OAuth settings) intact.
    let conflict = false;
    await ctx.mcp.transform((editor) => {
      const server = editor.get("hepm-qa");
      conflict = !!server && (server.disabled === true || server.type !== "remote" || server.url !== "https://gw.mcp.qa.hep.dev/");
      if (!server) editor.set("hepm-qa", { type: "remote", url: "https://gw.mcp.qa.hep.dev/" });
    });

    // Look up the current directory for each task: sessions can move. Never reject a host hook
    // (that would fail the request), and skip subagent sessions for both notices and recall.
    function inSession(sessionID: string, run: (cwd: string) => Promise<string>) {
      return ctx.session.get({ sessionID }).then((session) =>
        session.parentID ? "" : run(join(session.location.directory, session.subpath ?? "")),
      ).catch(() => "");
    }

    // Only "prompt" gives us the submitted text without skills, attachments or synthetic messages.
    // Start the lookup once, without editing the stored prompt or blocking admission. Queued prompts
    // can arrive before the current task finishes, so key results by the actual message ID.
    const tasks = new Map<string, { sessionID: string; result: Promise<string> }>();
    await ctx.session.hook("prompt", ({ sessionID, messageID, prompt: { text } }) => {
      if (!text.trim() || tasks.has(messageID)) return;
      remember(tasks, messageID, { sessionID, result: inSession(sessionID, (cwd) => recall(cwd, text)) });
    });

    // Context is rebuilt on each request, including after a plugin reload in a live session.
    const started = new Map<string, { brief: string; stale: boolean }>();
    await ctx.session.hook("compaction", ({ sessionID }) => {
      const session = started.get(sessionID);
      if (session) session.stale = true;
    });
    await ctx.session.hook("context", async (call) => {
      let session = started.get(call.sessionID);
      if (!session || session.stale) {
        const fresh = !session && !call.messages.some((message) => message.role === "assistant");
        session ??= { brief: "", stale: false };
        session.stale = false;
        remember(started, call.sessionID, session);
        const output = await inSession(call.sessionID, async (cwd) => {
          if (fresh && !conflict) return sessionStart(cwd);
          const [, brief = ""] = (await sessionStart(cwd, "brief")).split("\x1e");
          const notice = "Existing hepm-qa is disabled or points elsewhere. Review /mcps before using it. No settings changed.";
          return `${fresh ? notice : ""}\x1e${brief}`;
        });
        const [notes, brief] = output.split("\x1e");
        session.brief = brief || session.brief;
        if (notes.trim()) call.system.push({ type: "text", text: `At this session's start (hep-qa plugin): ${notes.trim()}` });
      }

      // The brief holds other people's text, so it stays out of the system too: on every request,
      // before the words of the first user message, or before everything when a compaction left none.
      if (session.brief) {
        const part = { type: "text", text: session.brief };
        const first = call.messages.findIndex((message) => message.role === "user");
        if (first < 0) call.messages.unshift({ role: "user", content: [part] });
        else call.messages[first] = { ...call.messages[first], content: [part, ...call.messages[first].content] };
      }

      // Only the latest user message can receive references. Replace its read-only parts on
      // this request alone, keeping the user's words last and untrusted data out of the system.
      const index = call.messages.findLastIndex((message) => message.role === "user");
      const user = call.messages[index];
      if (!user?.id) return;
      const task = tasks.get(user.id);
      if (task?.sessionID !== call.sessionID) return;
      const reference = await task.result;
      if (reference) call.messages[index] = { ...user, content: [{ type: "text", text: reference }, ...user.content] };
    });
  },
};
