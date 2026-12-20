#!/bin/sh
# The omp extension (omp/hep/hep.ts), loaded by Node into a fake omp extension API whose
# exec runs the real command, against a fake hep.
# shellcheck source=tests/lib disable=SC2016 # the single-quoted shell is the skill's snippet
. "$(dirname -- "$0")/lib"

new_case extension-missing omp/hep
rm "$case_dir/bin/hep"
start omp main ui
missing_line='hepos is not set up in omp: the hep command is not installed. The /skill:hep-setup skill installs hep and sets up the prod environment; offer it to the user.'
check 'extension: one handler per event, session_start and session_switch for the session note' \
  eq "$(field events)" "[['agent_end', 1], ['before_agent_start', 1], ['context', 1], ['session_start', 1], ['session_switch', 1]]"
check 'extension: the hook'"'"'s line reaches the agent as a hidden next-turn message' \
  eq "$(field 'sent')" "[{'customType': 'hep-session-start', 'content': '$missing_line', 'display': False, 'deliverAs': 'nextTurn'}]"
check 'extension: and the user as one notice' eq "$(field 'notices')" "[{'text': 'hepos: $missing_line', 'level': 'info'}]"

start omp main no-ui
check 'extension without a UI: the message still reaches the agent' eq "$(field 'len(sent)')" 1
check 'extension without a UI: no notice' eq "$(field 'notices')" '[]'

start omp sub ui
check 'extension in a subagent: the hook does not run again' eq "$(field 'execs')" '[]'
check 'extension in a subagent: nothing is sent' eq "$(field 'sent')" '[]'

start omp main no-ui session_switch
check 'extension after /new or /resume (session_switch): the hook'"'"'s line reaches the agent again' \
  eq "$(field '[m["content"] for m in sent]')" "['$missing_line']"

new_case extension-qa omp/hep-qa
rm "$case_dir/bin/hep"
start omp main no-ui
check 'extension (hep-qa): offers /skill:hep-qa-setup for qa' \
  contains "$(field 'sent')" 'The /skill:hep-qa-setup skill installs hep and sets up the qa environment'
check 'extension (hep-qa): keeps its data in $XDG_STATE_HOME/hep-plugin/omp-hep-qa' [ -d "$case_dir/state/hep-plugin/omp-hep-qa" ]

new_case extension-set-up omp/hep
status_json prod "$omp_install" > "$case_dir/fake/status-prod.json"
start omp main ui
check 'extension: nothing to say sends nothing' eq "$(field 'sent + notices')" '[]'
check 'extension: keeps its data in $XDG_STATE_HOME/hep-plugin/omp-hep' [ -s "$case_dir/state/hep-plugin/omp-hep/status-prod.json" ]

new_case extension-brain omp/hep
status_json prod "$omp_install" > "$case_dir/fake/status-prod.json"
git init -q "$case_dir/project"
start omp main no-ui
check 'extension: offers Brain in a repository without .brain.yaml' contains "$(field 'sent')" '/skill:hep-brain-init'

new_case extension-brain-declined omp/hep
status_json prod "$omp_install" > "$case_dir/fake/status-prod.json"
git init -q "$case_dir/project"
mkdir "$case_dir/project/sub"
decline=$(sed -n '/^On \*\*no\*\*/,/^```$/p' "$case_dir/plugin/skills/hep-brain-init/SKILL.md" | sed '1,/^```sh$/d;$d')
(cd "$case_dir/project/sub" && env -i PATH="$system_path" HOME="$case_dir/home" XDG_STATE_HOME="$case_dir/state" sh -c "$decline")
start omp main no-ui
check 'extension: no Brain offer after the hep-brain-init skill'"'"'s decline, run from a subdirectory' eq "$(field 'sent')" '[]'

new_case extension-task omp/hep
check 'omp: recalls once per user task in ephemeral user-role context, not in subagents or across sessions' recall_tasks omp hep

exit "$failed"
