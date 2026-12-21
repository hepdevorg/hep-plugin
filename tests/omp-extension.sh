#!/bin/sh
# The omp extension (omp/hep/hep.ts), loaded by Node into a fake omp extension API whose
# exec runs the real command, against a fake hep.
# shellcheck source=tests/lib disable=SC2016 # the single-quoted shell is the skill's snippet
. "$(dirname -- "$0")/lib"

new_case extension-missing omp/hep
rm "$case_dir/bin/hep"
start omp main ui
check 'extension: offers setup once to the user, not to the model' \
  eq "$(field '(len(notices), "/skill:hep-setup" in notices[0]["text"], sent)')" '(1, True, [])'
for mode in no-ui rpc continue; do
  start omp main "$mode"
  check "extension: no setup notice on $mode" eq "$(field 'sent + notices')" '[]'
done

start omp sub ui
check 'extension in a subagent: the hook does not run again' eq "$(field 'execs')" '[]'
check 'extension in a subagent: nothing is sent' eq "$(field 'sent')" '[]'

for reason in resume fork; do
  start omp main ui session_switch "$reason"
  check "extension: no replay on $reason" eq "$(field 'sent + notices')" '[]'
done

new_case extension-qa omp/hep-qa
rm "$case_dir/bin/hep"
start omp main ui session_switch new
check 'extension (hep-qa): new session offers the QA skill' contains "$(field 'notices')" '/skill:hep-qa-setup'

new_case extension-set-up omp/hep
status_json prod "$omp_install" > "$case_dir/fake/status-prod.json"
start omp main ui
check 'extension: nothing to say sends nothing' eq "$(field 'sent + notices')" '[]'
check 'extension: no persisted status document' [ ! -e "$case_dir/state/hep-plugin/omp-hep/status-prod.json" ]

new_case extension-brain omp/hep
status_json prod "$omp_install" > "$case_dir/fake/status-prod.json"
git init -q "$case_dir/project"
start omp main ui
check 'extension: offers Brain in a repository without .brain.yaml' contains "$(field 'notices')" '/skill:hep-brain-init'

new_case extension-brain-declined omp/hep
status_json prod "$omp_install" > "$case_dir/fake/status-prod.json"
git init -q "$case_dir/project"
mkdir "$case_dir/project/sub"
decline=$(sed -n '/^On \*\*no\*\*/,/^```$/p' "$case_dir/plugin/skills/hep-brain-init/SKILL.md" | sed '1,/^```sh$/d;$d')
(cd "$case_dir/project/sub" && env -i PATH="$system_path" HOME="$case_dir/home" XDG_STATE_HOME="$case_dir/state" sh -c "$decline")
start omp main ui
check 'extension: no Brain offer after a decline from a subdirectory' eq "$(field 'sent + notices')" '[]'

new_case extension-todo omp/hep-qa
status_json qa "$omp_install" > "$case_dir/fake/status-qa.json"
brief qa
start omp main ui
check 'extension: the hepos Todo brief goes to the model on every request, not to the person or the transcript' \
  eq "$(field '(sent + notices, [[(m.get("attribution"), "HEP-7" in str(m.get("content"))) for m in r] for r in model])')" \
  "([], [[('agent', True), (None, False)], [('agent', True), (None, False), (None, False), (None, False)], [('agent', True), (None, False)]])"
status_json qa "$claude_code_install" > "$case_dir/fake/status-qa.json"
for start in 'no-ui' 'rpc' 'continue' 'ui session_switch resume' 'ui session_switch fork' 'ui session_compact' 'ui session_clear'; do
  # shellcheck disable=SC2086 # the mode, event and reason are separate arguments
  start omp main $start
  check "extension: the brief, without notices, on $start" \
    eq "$(field '("HEP-7" in str(model), notices, [e[4:] for e in execs])')" "(True, [], [['brief']])"
done
start omp sub ui session_start,session_compact
check 'extension in a subagent: no brief' eq "$(field '("HEP-7" in str(model), execs)')" '(False, [])'

new_case extension-task omp/hep
check 'omp: recalls once per user task in ephemeral user-role context, not in subagents or across sessions' recall_tasks omp hep

exit "$failed"
