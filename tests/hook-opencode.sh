#!/bin/sh
# The session-start script for OpenCode (`session-start opencode <data directory>`), as opencode/hep runs it.
# shellcheck source=tests/lib
. "$(dirname -- "$0")/lib"

opencode_install='{"harness":"opencode","name":"OpenCode","auth":"login","hep_version":"v0.1.4","files":[],"drift":[],"found":true,"supported":true,"outdated":false,"installed_at":"2026-12-14T18:10:21Z"}'
opencode_status() { # opencode_status <env> <gateway installs>
  status_json "$1" "$2" > "$case_dir/fake/status-$1.json"
}

new_case opencode-missing opencode/hep
rm "$case_dir/bin/hep"
run_harness_hook opencode
check 'OpenCode, hep missing: one plain line offering @hep-setup' \
  eq "$context" 'hepos is not set up in OpenCode: the hep command is not installed. The @hep-setup skill installs hep and sets up the prod environment; offer it to the user.'

new_case opencode-other-harnesses opencode/hep
opencode_status prod "$claude_code_install,$pi_install"
run_harness_hook opencode
check 'OpenCode: Claude Code and Pi Gateway installs are not Setup for OpenCode' \
  contains "$context" 'hepos is not set up in OpenCode for the prod environment. The @hep-setup skill'

new_case opencode-set-up opencode/hep
opencode_status prod "$opencode_install"
opencode_status qa "$opencode_install"
run_harness_hook opencode
check 'OpenCode set up: says nothing' eq "$context" ''
sleep 0.3
check 'OpenCode: never a Model refresh (Claude Code only)' eq "$(calls 'models-only')" 0
check 'OpenCode: never reads the other environment'"'"'s status' eq "$(calls '^status --json --env qa$')" 0

new_case opencode-qa opencode/hep-qa
opencode_status qa "$pi_install"
run_harness_hook opencode
check 'OpenCode hep-qa: Setup line names qa and @hep-qa-setup' \
  contains "$context" 'not set up in OpenCode for the qa environment. The @hep-qa-setup skill'

new_case opencode-update opencode/hep
opencode_status prod "$opencode_install"
git init -q "$case_dir/source"
git -C "$case_dir/source" commit -q --allow-empty -m release
git -C "$case_dir/source" tag hep--v9.0.0
set_manifest version 0.1.0
git clone -q --bare "$case_dir/source" "$case_dir/remote.git"
run_harness_hook opencode
check 'OpenCode Update notice: tells how OpenCode updates the plugin' \
  contains "$context" 'A newer hep@hepos release, 9.0.0, is available; this session runs 0.1.0. Suggest that the user run opencode plugin update.'

exit "$failed"
