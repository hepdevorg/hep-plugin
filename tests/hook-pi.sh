#!/bin/sh
# The session-start script for Pi (`session-start pi <data directory>`), as pi/hep runs it.
# shellcheck source=tests/lib
. "$(dirname -- "$0")/lib"

pi_status() { # pi_status <env> <gateway installs>
  status_json "$1" "$2" > "$case_dir/fake/status-$1.json"
}

new_case pi-missing pi/hep
rm "$case_dir/bin/hep"
run_pi_hook
check 'Pi, hep missing: one plain line naming the panel' \
  contains "$context" 'hep is not installed. Open /hep to see'

new_case pi-other-harnesses pi/hep
pi_status prod "$claude_code_install,$omp_install"
run_pi_hook
check 'Pi: Claude Code and omp Gateway installs are not Setup for Pi' \
  contains "$context" 'hepos models are not set up. Open /hep if'

new_case pi-ended pi/hep
sign_in_revoked prod "$pi_install,$claude_code_install"
run_pi_hook
# shellcheck disable=SC2016 # the backticks are text
check 'Pi, hep sign-in ended: names it and the command that helps' \
  eq "$context" 'hep'"'"'s sign-in has ended. To sign in again, run `hep login --env prod` in a terminal.'
sign_in_ended prod "$pi_install,$claude_code_install"
run_pi_hook
check 'Pi, hep sign-in unreadable for another reason: still a failed check' \
  contains "$context" 'hep could not check your setup.'

new_case pi-set-up pi/hep
pi_status prod "$pi_install"
pi_status qa "$pi_install"
run_pi_hook
check 'Pi set up: says nothing' eq "$context" ''
sleep 0.3
check 'Pi: never a Model refresh' eq "$(calls 'models-only')" 0
check 'Pi: never reads the other environment'"'"'s status' eq "$(calls '^status --json --env qa$')" 0

new_case pi-qa pi/hep-qa
pi_status qa "$omp_install"
run_pi_hook
check 'Pi hep-qa: Setup line names the QA panel' \
  contains "$context" 'hepos models are not set up. Open /hep-qa if'

new_case pi-update pi/hep
pi_status prod "$pi_install"
git init -q "$case_dir/source"
git -C "$case_dir/source" commit -q --allow-empty -m release
git -C "$case_dir/source" tag hep--v9.0.0
set_manifest version 0.1.0
git clone -q --bare "$case_dir/source" "$case_dir/remote.git"
run_pi_hook
check 'Pi: detached release check' wait_for_update "$case_dir/data"
run_pi_hook
check 'Pi Update notice: tells how Pi updates the package' \
  contains "$context" 'Version 9.0.0 of the hepos plugin is out; this session runs 0.1.0. To update, run pi update --extensions in a terminal, then restart Pi.'

exit "$failed"
