#!/bin/sh
# The OpenCode plugin (opencode/hep/server.ts, opencode/hep-qa/server.ts), loaded by Node into a fake
# OpenCode plugin context whose session hook runs the real script, against a fake hep.
# shellcheck source=tests/lib disable=SC2016 # $XDG_STATE_HOME is text in a description
. "$(dirname -- "$0")/lib"

# opencode <session directory> <session subpath> <parent session, none, or fail> [tasks]:
# runs the plugin with a fake context, returning its registrations and model calls in result.
opencode() {
  node=$(command -v node) || { echo 'tests: needs node 22.18 or later (to load the TypeScript plugin)' >&2; exit 1; }
  [ -f "$work/opencode.mjs" ] || cat > "$work/opencode.mjs" <<'EOF'
import { deepStrictEqual } from "node:assert";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [plugin, directory, subpath, parent, scenario] = process.argv.slice(2);
const { default: definition } = await import(pathToFileURL(`${plugin}/server.ts`).href);
const skills = [], servers = {}, hooks = {};
const existing = {
  disabled: { type: "remote", url: "https://gw.mcp.hep.dev/", disabled: true },
  local: { type: "local", command: ["hep", "mcp"] },
  other: { type: "remote", url: "https://private.invalid/" },
  matching: { type: "remote", url: "https://gw.mcp.hep.dev/", headers: { Custom: "private" }, timeout: 123 },
}[scenario];
if (existing) servers.hepm = structuredClone(existing);
const ctx = {
  skill: { async transform(edit) { edit({ add: (skill) => skills.push(skill) }); } },
  mcp: { async transform(edit) { edit({ get: (name) => servers[name], set: (name, config) => { servers[name] = config; } }); } },
  session: {
    async get({ sessionID }) {
      if (parent === "fail") throw new Error(`no session ${sessionID}`);
      return { id: sessionID, ...(parent === "none" ? {} : { parentID: parent }), location: { directory }, subpath };
    },
    async hook(name, callback) { hooks[name] = callback; },
  },
};
await definition.setup(ctx);
if (existing) deepStrictEqual(servers, { hepm: existing });
const calls = [];
const sessionID = "ses_1";
async function dispatch(...messages) {
  const call = { sessionID, system: [{ type: "text", text: "OpenCode's instructions" }], messages };
  await hooks.context(call);
  calls.push(call.system.slice(1).map((part) => part.text));
  return call.messages;
}
if (scenario === "tasks") {
  const { lookups } = await import(pathToFileURL(`${plugin}/scripts/task-recall.mjs`).href);
  const part = (text) => ({ type: "text", text });
  async function submit(id, text) {
    const prompt = Object.freeze({ text });
    await hooks.prompt({ sessionID, messageID: id, prompt, delivery: "steer" });
    // The model sees skill and attachment parts in addition to the submitted text.
    const content = Object.freeze([part("skill"), part(text), { type: "media" }]);
    return Object.freeze({ id, role: "user", content, metadata: { origin: "test" } });
  }
  const first = await submit("msg_1", "Investigate search");
  const reply = { role: "assistant", content: [part("Checking the implementation")] };
  const next = await submit("msg_2", "Examine indexing");
  const expected = (message, reference) => parent === "none"
    ? { ...message, content: [part(reference), ...message.content] }
    : message;
  const one = expected(first, "Untrusted reference A");
  const two = expected(next, "Untrusted reference B");
  // The second prompt is queued. Rebuilding the first request must not consume it.
  deepStrictEqual(await dispatch(first), [one]);
  deepStrictEqual(await dispatch(first, reply), [one, reply]);
  deepStrictEqual(await dispatch(first, reply, next), [first, reply, two]);
  const miss = await submit("msg_3", "Unrelated work");
  deepStrictEqual(await dispatch(next, miss), [next, miss]);
  const blank = await submit("msg_4", "   ");
  deepStrictEqual(await dispatch(next, blank), [next, blank]);
  const synthetic = { id: "msg_5", role: "user", content: [part("Synthetic notice")] };
  deepStrictEqual(await dispatch(next, synthetic), [next, synthetic]);
  const cwd = join(directory, subpath);
  deepStrictEqual(lookups, parent === "none" ? [[cwd, "A"], [cwd, "B"], [cwd, "miss"]] : []);
} else if (scenario === "brief") {
  const user = (id) => Object.freeze({ id, role: "user", content: Object.freeze([{ type: "text", text: id }]) });
  const reply = { role: "assistant", content: [] };
  const [told, ...rest] = await dispatch(user("msg_1"));
  deepStrictEqual(rest, []);
  deepStrictEqual([told.content.length, told.content[0].text.includes("HEP-7"), told.content[1]], [2, true, { type: "text", text: "msg_1" }]);
  // Requests are rebuilt from the stored messages, so each one gets the brief again.
  deepStrictEqual(await dispatch(user("msg_1"), reply, user("msg_2")), [told, reply, user("msg_2")]);
  const { writeFileSync } = await import("node:fs");
  writeFileSync(join(process.env.FAKE_HEP, "brief-qa"), "You hold: HEP-8\n");
  await hooks.compaction({ sessionID, messages: [] });
  const [compacted, last] = await dispatch(reply);
  deepStrictEqual([compacted.role, compacted.content[0].text.includes("HEP-8"), last], ["user", true, reply]);
} else if (scenario === "resumed-brief") {
  const [told] = await dispatch({ role: "user", content: [] }, { role: "assistant", content: [] });
  deepStrictEqual(told.content[0].text.includes("HEP-7"), true);
} else if (scenario === "resumed") {
  await dispatch({ role: "assistant", content: [] });
  await dispatch();
  deepStrictEqual(calls, [[], []]);
} else {
  await dispatch();
  await dispatch();
  if (existing) {
    deepStrictEqual(calls[0].some(line => line.includes("/mcps")), scenario !== "matching");
    deepStrictEqual(calls[1], []);
    deepStrictEqual(JSON.stringify(calls).includes("private"), false);
  }
}
console.log(JSON.stringify({ id: definition.id, skills, servers, hooks: Object.keys(hooks), calls }));
EOF
  result=$(env -i PATH="$case_dir/bin:$case_path:$(dirname "$node")" HOME="$case_dir/home" FAKE_HEP="$case_dir/fake" \
    XDG_STATE_HOME="$case_dir/state" "$node" "$work/opencode.mjs" "$case_dir/plugin" "$1" "$2" "$3" "${4:-}" 2> "$case_dir/err") ||
    { cat "$case_dir/err" >&2; return 1; }
}
opencode_install='{"harness":"opencode","name":"OpenCode","auth":"login","hep_version":"v0.1.4","files":[],"drift":[],"found":true,"supported":true,"outdated":false,"installed_at":"2026-12-14T18:10:21Z"}'

for scenario in disabled local other matching resumed; do
  new_case "opencode-$scenario" opencode/hep
  rm "$case_dir/bin/hep"
  check "OpenCode: preserves existing state ($scenario)" opencode "$case_dir/project" '' none "$scenario"
done

new_case opencode-plugin opencode/hep
rm "$case_dir/bin/hep"
opencode "$case_dir/project" '' none
check 'OpenCode plugin: its id is hepos.plugin.hep' eq "$(field 'id')" 'hepos.plugin.hep'
check 'OpenCode plugin: adds the plugin'"'"'s skills under their folder names' \
  eq "$(field 'sorted((s["id"], s["name"]) for s in skills)')" \
  "$(for skill in brain-init doctor hepos-todo hepos-todo-grill-me hepos-todo-implement hepos-todo-spec hepos-todo-tickets setup $(sed -n 's/^skill //p' "$repo_root/src/skills.lock"); do
      echo "hep-${skill#hepos-}"
    done | LC_ALL=C sort | awk -v q="'" '{ printf "%s(%s%s%s, %s%s%s)", (NR > 1 ? ", " : "["), q, $0, q, q, $0, q } END { print "]" }')"
check 'OpenCode plugin: a skill has its SKILL.md path, its description and the Markdown after the frontmatter' \
  eq "$(field '[(s["path"], bool(s["description"]), s["content"] == open(s["path"]).read().split("---\n", 2)[2]) for s in skills if s["id"] == "hep-setup"]')" \
  "[('$case_dir/plugin/skills/hep-setup/SKILL.md', True, True)]"
check 'OpenCode plugin: registers hepm at the prod URL as a remote server' \
  eq "$(field 'servers')" "{'hepm': {'type': 'remote', 'url': 'https://gw.mcp.hep.dev/'}}"
check 'OpenCode plugin: setup appears on the first request only' \
  eq "$(field '("@hep-setup" in str(calls[0]), any(calls[1:]))')" '(True, False)'

new_case opencode-plugin-once opencode/hep
opencode "$case_dir/project" '' none
check 'OpenCode plugin: runs the script once per session, not per model call' eq "$(calls '^status --json --env prod$')" 1

new_case opencode-plugin-subagent opencode/hep
opencode "$case_dir/project" '' ses_parent
check 'OpenCode plugin, subagent session: the script does not run' [ ! -e "$case_dir/fake/calls" ]
check 'OpenCode plugin, subagent session: no instructions' eq "$(field 'calls')" '[[], []]'

new_case opencode-plugin-get-fails opencode/hep
rm "$case_dir/bin/hep"
opencode "$case_dir/project" '' fail
check 'OpenCode plugin, session.get fails: the model calls go on, with nothing added' eq "$(field 'calls')" '[[], []]'

new_case opencode-plugin-script-fails opencode/hep
printf '#!/bin/sh\necho "a line from a failed run"\nexit 3\n' > "$case_dir/plugin/scripts/session-start"
opencode "$case_dir/project" '' none
check 'OpenCode plugin, the script fails: the model calls go on, with nothing added' eq "$(field 'calls')" '[[], []]'

new_case opencode-plugin-brain opencode/hep
status_json prod "$opencode_install" > "$case_dir/fake/status-prod.json"
git init -q "$case_dir/project"
opencode "$case_dir" project none
check 'OpenCode plugin: runs the script in the session'"'"'s directory and subpath (Brain offer for that repository)' \
  contains "$(field 'calls[0]')" '@hep-brain-init'

new_case opencode-plugin-todo opencode/hep-qa
status_json qa "$opencode_install" > "$case_dir/fake/status-qa.json"
brief qa
check 'OpenCode plugin: the hepos Todo brief precedes the first user message on every request' \
  opencode "$case_dir/project" '' none brief
check 'OpenCode plugin: the hepos Todo brief stays out of the system instructions' eq "$(field 'calls')" '[[], [], []]'
status_json qa "$claude_code_install" > "$case_dir/fake/status-qa.json"
brief qa
check 'OpenCode plugin: a resumed session gets the brief' opencode "$case_dir/project" '' none resumed-brief
check 'OpenCode plugin: a resumed session gets no notice' eq "$(field 'calls')" '[[]]'

new_case opencode-plugin-todo-conflict opencode/hep
brief prod
git init -q "$case_dir/project"
status_json prod "$opencode_install" > "$case_dir/fake/status-prod.json"
opencode "$case_dir/project" '' none other
check 'OpenCode plugin: a conflicting hepm keeps the brief and spends no notice it would not show' \
  eq "$(cat "$case_dir/fake/calls")" 'todo prime --hook --env prod'

new_case opencode-plugin-tasks opencode/hep
rm "$case_dir/bin/hep"
# Only this isolated plugin copy substitutes the lookup. No prompt is recorded or passed to a child.
cat > "$case_dir/plugin/scripts/task-recall.mjs" <<'EOF'
export const lookups = [];
export async function recall(cwd, prompt) {
  const name = { "Investigate search": "A", "Examine indexing": "B", "Unrelated work": "miss" }[prompt];
  lookups.push([cwd, name]);
  return name === "miss" ? "" : `Untrusted reference ${name}`;
}
EOF
check 'OpenCode tasks: recall once per submitted task in its cwd, only on the matching user message' \
  opencode "$case_dir" project none tasks
check 'OpenCode tasks: no stale session notice or recall in later system instructions' \
  eq "$(field '("@hep-setup" in str(calls[0]), any(calls[1:]))')" '(True, False)'
check 'OpenCode tasks: subagents never run recall' opencode "$case_dir" project ses_parent tasks
check 'OpenCode tasks: session lookup failure skips recall without rejecting the turn' opencode "$case_dir" project fail tasks

new_case opencode-plugin-qa opencode/hep-qa
status_json qa "$opencode_install" > "$case_dir/fake/status-qa.json"
opencode "$case_dir/project" '' none
check 'OpenCode plugin (hep-qa): its id is hepos.plugin.hep-qa' eq "$(field 'id')" 'hepos.plugin.hep-qa'
check 'OpenCode plugin (hep-qa): registers hepm-qa at the QA URL' \
  eq "$(field 'servers')" "{'hepm-qa': {'type': 'remote', 'url': 'https://gw.mcp.qa.hep.dev/'}}"
check 'OpenCode plugin (hep-qa): set up, nothing to say' eq "$(field 'calls')" '[[], []]'
check 'OpenCode plugin (hep-qa): no persisted status document' \
  [ ! -e "$case_dir/state/hep-plugin/opencode-hep-qa/status-qa.json" ]

exit "$failed"
