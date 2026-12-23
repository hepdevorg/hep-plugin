#!/bin/sh
# The Pi extension (pi/hep/hep.ts, pi/hep-qa/hep-qa.ts), loaded by Node into a fake Pi extension
# API whose exec runs the real command, against a fake hep.
# shellcheck source=tests/lib disable=SC2016 # $XDG_STATE_HOME is text in a description
. "$(dirname -- "$0")/lib"

new_case pi-extension pi/hep
rm "$case_dir/bin/hep"
start pi none ui
check 'Pi extension: registers hepm at the prod URL' eq "$(field '[(s["name"], s["url"]) for s in servers]')" "[('hepm', 'https://gw.mcp.hep.dev/')]"
check 'Pi extension: offers setup once to the user, not to the model' \
  eq "$(field '(len(notices), "Open /hep " in notices[0]["text"], sent)')" '(1, True, [])'
check 'Pi extension: the notice names hepos once' eq "$(field 'notices[0]["text"].count("hepos")')" 1
for reason in reload resume fork; do
  start pi none ui session_start "$reason"
  check "Pi extension: no replay on $reason" eq "$(field 'execs + sent + notices')" '[]'
done
for mode in no-ui rpc continue; do
  start pi none "$mode"
  check "Pi extension: no setup notice on $mode" eq "$(field 'execs + sent + notices')" '[]'
done

new_case pi-extension-qa pi/hep-qa
status_json qa "$pi_install" > "$case_dir/fake/status-qa.json"
start pi none ui session_start new
check 'Pi extension (hep-qa): registers hepm-qa at the QA URL' eq "$(field '[(s["name"], s["url"]) for s in servers]')" "[('hepm-qa', 'https://gw.mcp.qa.hep.dev/')]"
check 'Pi extension (hep-qa): set up, nothing to say' eq "$(field 'sent + notices')" '[]'
check 'Pi extension (hep-qa): no persisted status document' [ ! -e "$case_dir/state/hep-plugin/pi-hep-qa/status-qa.json" ]

start pi none ui session_start startup --no-mcp
check 'Pi extension: no server registration when MCP is disabled' eq "$(field 'servers')" '[]'
start pi collision ui
check 'Pi extension: preserve a conflicting namespace and offer inspection' \
  eq "$(field '(servers, "/mcp" in str(notices))')" '([], True)'

new_case pi-extension-task pi/hep-qa
check 'Pi: one recall lasts a whole task as a hidden reference, not for extension input, beside a fixed Brain line' recall_tasks pi hep-qa

exit "$failed"
