#!/bin/sh
# The Pi extension (pi/hep/hep.ts, pi/hep-qa/hep-qa.ts), loaded by Node into a fake Pi extension
# API whose exec runs the real command, against a fake hep.
# shellcheck source=tests/lib disable=SC2016 # $XDG_STATE_HOME is text in a description
. "$(dirname -- "$0")/lib"

new_case pi-extension pi/hep
rm "$case_dir/bin/hep"
start pi none ui
check 'Pi extension: registers hepm at the prod URL' eq "$(field 'servers')" "[{'name': 'hepm', 'url': 'https://gw.mcp.hep.dev/'}]"
check 'Pi extension: the hook'"'"'s line reaches the agent as a hidden next-turn message' \
  eq "$(field '[(m["customType"], m["display"], m["deliverAs"], m["content"][:40]) for m in sent]')" \
  "[('hep-session-start', False, 'nextTurn', 'hepos is not set up in Pi: the hep comma')]"
check 'Pi extension: and the user as a notice' eq "$(field 'len(notices)')" 1
check 'Pi extension: one handler per event, session_start only for the session note (Pi fires it again for /new, /resume and /fork)' \
  eq "$(field events)" "[['agent_end', 1], ['before_agent_start', 1], ['context', 1], ['input', 1], ['session_start', 1]]"
start pi none ui session_start reload
check 'Pi extension: /reload, which fires session_start in the same conversation, sends nothing again' \
  eq "$(field 'execs + sent + notices')" '[]'

new_case pi-extension-qa pi/hep-qa
status_json qa "$pi_install" > "$case_dir/fake/status-qa.json"
start pi none no-ui
check 'Pi extension (hep-qa): registers hepm-qa at the QA URL' eq "$(field 'servers')" "[{'name': 'hepm-qa', 'url': 'https://gw.mcp.qa.hep.dev/'}]"
check 'Pi extension (hep-qa): set up, nothing to say' eq "$(field 'sent + notices')" '[]'
check 'Pi extension (hep-qa): keeps its data in $XDG_STATE_HOME/hep-plugin/pi-hep-qa' [ -s "$case_dir/state/hep-plugin/pi-hep-qa/status-qa.json" ]

new_case pi-extension-task pi/hep-qa
check 'Pi: recalls once per user task as a hidden reference, not for extension input or across sessions' recall_tasks pi hep-qa

exit "$failed"
