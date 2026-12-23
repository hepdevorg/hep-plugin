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

function sessionStart(cwd: string, ownServer: boolean): Promise<string> {
  const { promise, resolve } = Promise.withResolvers<string>();
  execFile("sh", [script, "opencode", dataDir, ...(ownServer ? ["own-hepm"] : [])], { cwd, timeout: 3000 }, (error, stdout) =>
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

    // Context is rebuilt on each request, so what the session start said goes into every one: the
    // first can be answered with a tool call. A session that was there before the plugin gets none.
    const started = new Map<string, Promise<string>>();
    await ctx.session.hook("context", async (call) => {
      let start = started.get(call.sessionID);
      if (!start) {
        start = call.messages.some((message) => message.role === "assistant") ? Promise.resolve("")
          : inSession(call.sessionID, (cwd) => sessionStart(cwd, conflict));
        remember(started, call.sessionID, start);
      }
      const text = await start;
      if (text) call.system.push({ type: "text", text: `At this session's start (hep-qa plugin): ${text}` });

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
