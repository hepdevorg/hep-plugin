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
check 'Pi, hep missing: one plain line offering /skill:hep-setup' \
  eq "$context" 'hepos is not set up in Pi: the hep command is not installed. The /skill:hep-setup skill installs hep and sets up the prod environment; offer it to the user.'

new_case pi-other-harnesses pi/hep
pi_status prod "$claude_code_install,$omp_install"
run_pi_hook
check 'Pi: Claude Code and omp Gateway installs are not Setup for Pi' \
  contains "$context" 'hepos is not set up in Pi for the prod environment. The /skill:hep-setup skill'

new_case pi-set-up pi/hep
pi_status prod "$pi_install"
pi_status qa "$pi_install"
run_pi_hook
check 'Pi set up: says nothing' eq "$context" ''
sleep 0.3
check 'Pi: never a Model refresh (Claude Code only)' eq "$(calls 'models-only')" 0
check 'Pi: never reads the other environment'"'"'s status' eq "$(calls '^status --json --env qa$')" 0

new_case pi-qa pi/hep-qa
pi_status qa "$omp_install"
run_pi_hook
check 'Pi hep-qa: Setup line names qa and /skill:hep-qa-setup' \
  contains "$context" 'not set up in Pi for the qa environment. The /skill:hep-qa-setup skill'

new_case pi-update pi/hep
pi_status prod "$pi_install"
git init -q "$case_dir/source"
git -C "$case_dir/source" commit -q --allow-empty -m release
git -C "$case_dir/source" tag hep--v9.0.0
set_manifest version 0.1.0
git clone -q --bare "$case_dir/source" "$case_dir/remote.git"
run_pi_hook
check 'Pi Update notice: tells how Pi updates the package' \
  contains "$context" 'A newer hep@hepos release, 9.0.0, is available; this session runs 0.1.0. Suggest that the user run pi update --extensions, then restart Pi.'

exit "$failed"
