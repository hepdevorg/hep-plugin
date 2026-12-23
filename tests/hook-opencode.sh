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
  contains "$context" 'is not installed. It is optional: hepm'"'"'s tools work without it. @hep-setup installs it for hepos models and Brain in repositories.'

new_case opencode-other-harnesses opencode/hep
opencode_status prod "$claude_code_install,$pi_install"
run_harness_hook opencode
check 'OpenCode: Claude Code and Pi Gateway installs are not Setup for OpenCode' \
  contains "$context" 'hepos models are not set up in OpenCode. They are optional: hepm'"'"'s tools work without them. @hep-setup adds them.'

new_case opencode-set-up opencode/hep
opencode_status prod "$opencode_install"
opencode_status qa "$opencode_install"
run_harness_hook opencode
check 'OpenCode set up: says nothing' eq "$context" ''
sleep 0.3
check 'OpenCode: never a Model refresh' eq "$(calls 'models-only')" 0
check 'OpenCode: never reads the other environment'"'"'s status' eq "$(calls '^status --json --env qa$')" 0

new_case opencode-qa opencode/hep-qa
opencode_status qa "$pi_install"
run_harness_hook opencode
check 'OpenCode hep-qa: Setup line names QA and @hep-qa-setup' \
  contains "$context" 'hepos QA models are not set up in OpenCode. They are optional: hepm'"'"'s tools work without them. @hep-qa-setup adds them.'

new_case opencode-update opencode/hep
opencode_status prod "$opencode_install"
git init -q "$case_dir/source"
git -C "$case_dir/source" commit -q --allow-empty -m release
git -C "$case_dir/source" tag hep--v9.0.0
set_manifest version 0.1.0
git clone -q --bare "$case_dir/source" "$case_dir/remote.git"
run_harness_hook opencode
check 'OpenCode: detached release check' wait_for_update "$case_dir/data"
run_harness_hook opencode
check 'OpenCode Update notice: tells how OpenCode updates the plugin' \
  contains "$context" 'Version 9.0.0 of the hepos plugin is out; this session runs 0.1.0. To update, run opencode plugin update in a terminal; OpenCode also does it by itself within a day.'

for plugin in hep hep-qa; do
  new_case "opencode-line-$plugin" "opencode/$plugin"
  rm "$case_dir/bin/hep"
  git init -q "$case_dir/project"
  echo 'project: shop' > "$case_dir/project/.brain.yaml"
  run_harness_hook opencode
  check "OpenCode Brain line ($plugin): says how to reach the tool, which OpenCode does not list" contains "$context" \
    "Inside the tool \`execute\` they find brain_recall of the server hepm${plugin#hep} with \`search\` and call it there, with project shop."
done

exit "$failed"
