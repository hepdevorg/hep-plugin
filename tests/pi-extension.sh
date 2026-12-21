#!/bin/sh
# The Pi extension (pi/hep/hep.ts, pi/hep-qa/hep-qa.ts), loaded by Node into a fake Pi extension
# API whose exec runs the real command, against a fake hep.
# shellcheck source=tests/lib disable=SC2016 # $XDG_STATE_HOME is text in a description
. "$(dirname -- "$0")/lib"

new_case pi-extension pi/hep
rm "$case_dir/bin/hep"
start pi none ui
check 'Pi extension: registers hepm at the prod URL' eq "$(field 'servers')" "[{'name': 'hepm', 'url': 'https://gw.mcp.hep.dev/'}]"
check 'Pi extension: offers setup once to the user, not to the model' \
  eq "$(field '(len(notices), "/skill:hep-setup" in notices[0]["text"], sent)')" '(1, True, [])'
for reason in reload resume fork; do
  start pi none ui session_start "$reason"
  check "Pi extension: no replay on $reason" eq "$(field 'sent + notices')" '[]'
done
for mode in no-ui rpc continue; do
  start pi none "$mode"
  check "Pi extension: no setup notice on $mode" eq "$(field 'sent + notices')" '[]'
done

new_case pi-extension-qa pi/hep-qa
status_json qa "$pi_install" > "$case_dir/fake/status-qa.json"
start pi none ui session_start new
check 'Pi extension (hep-qa): registers hepm-qa at the QA URL' eq "$(field 'servers')" "[{'name': 'hepm-qa', 'url': 'https://gw.mcp.qa.hep.dev/'}]"
check 'Pi extension (hep-qa): set up, nothing to say' eq "$(field 'sent + notices')" '[]'
check 'Pi extension (hep-qa): no persisted status document' [ ! -e "$case_dir/state/hep-plugin/pi-hep-qa/status-qa.json" ]

start pi none ui session_start startup --no-mcp
check 'Pi extension: no server registration when MCP is disabled' eq "$(field 'servers')" '[]'
start pi collision ui
check 'Pi extension: preserve a conflicting namespace and offer inspection' \
  eq "$(field '(servers, "/mcp" in str(notices))')" '([], True)'

new_case pi-extension-todo pi/hep-qa
status_json qa "$pi_install" > "$case_dir/fake/status-qa.json"
brief qa
start pi none ui
check 'Pi extension: the hepos Todo brief goes to the model on every request, not to the person or the transcript' \
  eq "$(field '(sent + notices, [[(m.get("customType"), "HEP-7" in str(m.get("content"))) for m in r] for r in model])')" \
  "([], [[('hep-qa-todo-brief', True), (None, False)], [('hep-qa-todo-brief', True), (None, False), (None, False), (None, False)], [('hep-qa-todo-brief', True), (None, False)]])"
status_json qa "$claude_code_install" > "$case_dir/fake/status-qa.json"
for start in 'no-ui' 'rpc' 'continue' 'ui session_start reload' 'ui session_start resume' 'ui session_start fork' 'ui session_compact'; do
  # shellcheck disable=SC2086 # the mode, event and reason are separate arguments
  start pi none $start
  check "Pi extension: the brief, without notices, on $start" \
    eq "$(field '("HEP-7" in str(model), notices, [e[4:] for e in execs])')" "(True, [], [['brief']])"
done
start pi collision ui
check 'Pi extension: a conflicting namespace keeps the brief' \
  eq "$(field '("HEP-7" in str(model), len(notices), [e[4:] for e in execs])')" "(True, 1, [['brief']])"

new_case pi-extension-task pi/hep-qa
check 'Pi: recalls once per user task as a hidden reference, not for extension input or across sessions' recall_tasks pi hep-qa

exit "$failed"
