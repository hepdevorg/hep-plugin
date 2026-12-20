#!/bin/sh
# The session-start hook: hep missing, Setup missing and the Model refresh.
# shellcheck source=tests/lib
. "$(dirname -- "$0")/lib"

# --- hep missing --------------------------------------------------------------

new_case missing
rm "$case_dir/bin/hep"
run_hook
check 'hep missing: the hook exits 0' eq "$status" 0
check 'hep missing: one context line and nothing more' eq "$(lines "$context")" 1
check 'hep missing: the line offers /hep:setup' contains "$context" 'the hep command is not installed. The /hep:setup skill'

new_case local-bin
mkdir -p "$case_dir/home/.local/bin"
mv "$case_dir/bin/hep" "$case_dir/home/.local/bin/hep"
set_up prod
run_hook
check 'hep in ~/.local/bin but not on PATH: the hook uses it' eq "$context" ''

# --- Setup missing -------------------------------------------------------------

new_case setup-missing
not_set_up prod
run_hook
check 'Setup missing: the hook exits 0' eq "$status" 0
check 'Setup missing: a hepm install alone does not count as Setup' contains "$context" 'hepos is not set up in Claude Code for the prod environment. The /hep:setup skill'
check 'Setup missing: hep status is asked for the Plugin environment' eq "$(calls '^status --json --env prod$')" 1
sleep 0.3
check 'Setup missing: no Model refresh' eq "$(calls 'models-only')" 0

new_case unknown-status
run_hook
check 'hep status failing: no Setup line from a guess' eq "$context" ''

# --- Set up: Model refresh ---------------------------------------------------------

new_case refresh
set_up prod
not_set_up qa
run_hook
check 'set up: the hook says nothing' eq "$context" ''
check 'Model refresh: runs the --models-only install for the Plugin environment' \
  wait_for_calls 1 '^install gateway --harness claude-code --env prod --models-only$'
run_hook
sleep 0.3
check 'Model refresh: not again within 6 h' eq "$(calls 'models-only')" 1
echo $(($(date +%s) - 21601)) > "$case_dir/data/models-refreshed"
run_hook
check 'Model refresh: again once 6 h passed' wait_for_calls 2 'models-only'

# --- Set up: hep's sign-in ended ----------------------------------------------------

new_case signed-out
status_json prod "$claude_code_install" | sed 's/"signed_in":true},"env"/"signed_in":false},"env"/' > "$case_dir/fake/status-prod.json"
not_set_up qa
run_hook
check 'hep signed out: the hook says Gateway requests fail and offers hep login' \
  contains "$context" 'hep is no longer signed in to hepos (prod), so every Claude Code request through the hepos Gateway fails. Offer to sign in again: run hep login --env prod'

new_case signed-out-key-mode
key_install=$(printf '%s' "$claude_code_install" | sed 's/"auth":"login"/"auth":"key"/')
status_json prod "$key_install" | sed 's/"signed_in":true},"env"/"signed_in":false},"env"/' > "$case_dir/fake/status-prod.json"
not_set_up qa
run_hook
check 'hep signed out, Claude Code in key mode: no sign-in warning, its key needs none' \
  lacks "$context" 'hep is no longer signed in'

new_case refresh-other-unknown
set_up prod
run_hook
sleep 0.3
check 'Model refresh: not while the other environment'"'"'s status is unknown' eq "$(calls 'models-only')" 0

exit "$failed"
