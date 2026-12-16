#!/bin/sh
# The omp extension (omp/hep/hep.ts), loaded by Node into a fake omp extension API whose
# exec runs the real command, against a fake hep.
# shellcheck source=tests/lib disable=SC2016 # the single-quoted shell is the skill's snippet
. "$(dirname -- "$0")/lib"

node=$(command -v node) || { echo 'tests: needs node 22.18 or later (to load the TypeScript extension)' >&2; exit 1; }
host=$work/host.mjs
cat > "$host" <<'EOF'
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const [extension, project, kind, hasUI] = process.argv.slice(2);
const { default: register } = await import(pathToFileURL(extension).href);
const handlers = [], execs = [], sent = [], notices = [];
register({
  on(event, handler) { if (event === "session_start") handlers.push(handler); },
  async exec(command, args, options) {
    execs.push([command, ...args]);
    const run = spawnSync(command, args, { cwd: options.cwd, timeout: options.timeout, encoding: "utf8" });
    return { stdout: run.stdout ?? "", stderr: run.stderr ?? "", code: run.status ?? -1, killed: Boolean(run.error) };
  },
  sendMessage(message, options) { sent.push({ ...message, ...options }); },
});
const ctx = { hasUI: hasUI === "ui", cwd: project, agent: { kind }, ui: { notify: (text, level) => notices.push({ text, level }) } };
for (const handler of handlers) await handler({ type: "session_start" }, ctx);
console.log(JSON.stringify({ handlers: handlers.length, execs, sent, notices }));
EOF

start() { # start <agent kind> <ui|no-ui>: an omp session start; sets result (the fake API's record)
  result=$(env -i PATH="$case_dir/bin:$case_path:$(dirname "$node")" HOME="$case_dir/home" FAKE_HEP="$case_dir/fake" \
    XDG_STATE_HOME="$case_dir/state" "$node" "$host" "$case_dir/plugin/hep.ts" "$case_dir/project" "$1" "$2" 2> "$case_dir/err")
}
field() { "$python" -c 'import json, sys; print(eval(sys.argv[1], {}, json.loads(sys.argv[2])))' "$1" "$result"; }

new_case extension-missing omp/hep
rm "$case_dir/bin/hep"
start main ui
missing_line='hepos is not set up in omp: the hep command is not installed. The /skill:hep-setup skill installs hep and sets up the prod environment; offer it to the user.'
check 'extension: one session_start handler' eq "$(field handlers)" 1
check 'extension: the hook'"'"'s line reaches the agent as a hidden next-turn message' \
  eq "$(field 'sent')" "[{'customType': 'hep-session-start', 'content': '$missing_line', 'display': False, 'deliverAs': 'nextTurn'}]"
check 'extension: and the user as one notice' eq "$(field 'notices')" "[{'text': 'hepos: $missing_line', 'level': 'info'}]"

start main no-ui
check 'extension without a UI: the message still reaches the agent' eq "$(field 'len(sent)')" 1
check 'extension without a UI: no notice' eq "$(field 'notices')" '[]'

start sub ui
check 'extension in a subagent: the hook does not run again' eq "$(field 'execs')" '[]'
check 'extension in a subagent: nothing is sent' eq "$(field 'sent')" '[]'

new_case extension-set-up omp/hep
status_json prod "$omp_install" > "$case_dir/fake/status-prod.json"
start main ui
check 'extension: nothing to say sends nothing' eq "$(field 'sent + notices')" '[]'
check 'extension: keeps its data in $XDG_STATE_HOME/hep-plugin/omp-hep' [ -s "$case_dir/state/hep-plugin/omp-hep/status-prod.json" ]

new_case extension-brain omp/hep
status_json prod "$omp_install" > "$case_dir/fake/status-prod.json"
git init -q "$case_dir/project"
start main no-ui
check 'extension: offers Brain in a repository without .brain.yaml' contains "$(field 'sent')" '/skill:hep-brain-init'

new_case extension-brain-declined omp/hep
status_json prod "$omp_install" > "$case_dir/fake/status-prod.json"
git init -q "$case_dir/project"
mkdir "$case_dir/project/sub"
decline=$(sed -n '/^On \*\*no\*\*/,/^```$/p' "$case_dir/plugin/skills/hep-brain-init/SKILL.md" | sed '1,/^```sh$/d;$d')
(cd "$case_dir/project/sub" && env -i PATH="$system_path" HOME="$case_dir/home" XDG_STATE_HOME="$case_dir/state" sh -c "$decline")
start main no-ui
check 'extension: no Brain offer after the hep-brain-init skill'"'"'s decline, run from a subdirectory' eq "$(field 'sent')" '[]'

exit "$failed"
