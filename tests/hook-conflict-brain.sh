#!/bin/sh
# The session-start hook: the environment conflict and the Brain offer.
# shellcheck source=tests/lib
. "$(dirname -- "$0")/lib"

# --- Environment conflict ------------------------------------------------------------

new_case conflict
set_up prod
set_up qa
run_hook
check 'environment conflict: one warning naming the other plugin' \
  contains "$context" 'Claude Code has Gateway installs for both prod and qa (hep-qa@hepos)'
check 'environment conflict: the warning points at /hep:doctor' contains "$context" '/hep:doctor'
check 'environment conflict: no Setup line' lacks "$context" 'not set up'
sleep 0.3
check 'environment conflict: no Model refresh (it would write the other environment'"'"'s models)' eq "$(calls 'models-only')" 0

new_case conflict-qa hep-qa
set_up prod
not_set_up qa
run_hook
check 'hep-qa plugin: its Setup line names qa and /hep-qa:setup' \
  contains "$context" 'No hep Gateway install is recorded for Claude Code (qa). Use /hep-qa:setup'
check 'hep-qa plugin: prod alone is not a conflict' lacks "$context" 'installs for both'

# --- Brain offer ---------------------------------------------------------------------

new_case brain
set_up prod
git init -q "$case_dir/project"
mkdir -p "$case_dir/project/sub"
project=$(cd "$case_dir/project" && pwd -P)
run_hook
check 'Brain offer: made in a git repository without .brain.yaml' \
  contains "$context" 'This repository has no .brain.yaml'
check 'Brain offer: no project path in context' lacks "$context" "$project"
check 'Brain offer: names /hep:brain-init' contains "$context" '/hep:brain-init'
run_hook
check 'Brain offer: only once per repository' eq "$context" ''
status_json prod "$claude_code_install" | sed 's/workspace-a/workspace-b/' > "$case_dir/fake/status-prod.json"
run_hook
check 'Brain offer: equal workspace names do not share delivery state' contains "$context" '/hep:brain-init'
check 'Brain offer: delivery is not a decline' [ ! -e "$case_dir/data/brain-declined" ]
status_json prod "$claude_code_install" | sed 's/01a1/02a2/' > "$case_dir/fake/status-prod.json"
run_hook
check 'Brain offer: another subject has its own delivery state' contains "$context" '/hep:brain-init'
mv "$case_dir/project" "$case_dir/original"
git init -q "$case_dir/another"
ln -s "$case_dir/another" "$case_dir/project"
run_hook
check 'Brain offer: a second project gets its own delivery' contains "$context" '/hep:brain-init'

new_case brain-no-scope
git init -q "$case_dir/project"
status_json prod "$claude_code_install" | sed 's/"workspace":"workspace-a",//' > "$case_dir/fake/status-prod.json"
run_hook
check 'Brain offer: absent scope does not borrow a workspace by name' eq "$context" ''

new_case brain-declined
set_up prod
git init -q "$case_dir/project"
mkdir -p "$case_dir/project/sub"
(cd "$case_dir/project/sub" && sh "$case_dir/plugin/scripts/brain-decline" "$case_dir/data") > /dev/null
run_hook
check 'Brain offer: never after brain-decline (run from a subdirectory)' eq "$context" ''
status_json prod "$claude_code_install" | sed 's/workspace-a/workspace-b/' > "$case_dir/fake/status-prod.json"
run_hook
check 'Brain offer: a repository decline survives workspace switches' eq "$context" ''

new_case brain-configured
set_up prod
git init -q "$case_dir/project"
: > "$case_dir/project/.brain.yaml"
run_hook
check 'Brain offer: not where .brain.yaml exists' eq "$context" ''

new_case brain-not-set-up
not_set_up prod
git init -q "$case_dir/project"
run_hook
check 'Brain offer: not before Setup' lacks "$context" 'brain'

exit "$failed"
