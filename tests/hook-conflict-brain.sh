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
  contains "$context" 'Claude Code setup for the qa environment as well as for prod: the hep-qa@hepos plugin is set up too'
check 'environment conflict: the warning points at /hep:doctor' contains "$context" '/hep:doctor'
check 'environment conflict: no Setup line' lacks "$context" 'not set up'
sleep 0.3
check 'environment conflict: no Model refresh (it would write the other environment'"'"'s models)' eq "$(calls 'models-only')" 0

new_case conflict-qa hep-qa
set_up prod
not_set_up qa
run_hook
check 'hep-qa plugin: its Setup line names qa and /hep-qa:setup' \
  contains "$context" 'not set up in Claude Code for the qa environment. The /hep-qa:setup skill'
check 'hep-qa plugin: the conflict names hep@hepos' contains "$context" 'the hep@hepos plugin is set up too'

# --- Brain offer ---------------------------------------------------------------------

new_case brain
set_up prod
git init -q "$case_dir/project"
mkdir -p "$case_dir/project/sub"
project=$(cd "$case_dir/project" && pwd -P)
run_hook
check 'Brain offer: made in a git repository without .brain.yaml' \
  contains "$context" "The git repository $project has no .brain.yaml"
check 'Brain offer: names /hep:brain-init' contains "$context" '/hep:brain-init'
run_hook
check 'Brain offer: only once per repository' eq "$context" ''

new_case brain-declined
set_up prod
git init -q "$case_dir/project"
mkdir -p "$case_dir/project/sub"
(cd "$case_dir/project/sub" && sh "$case_dir/plugin/scripts/brain-decline" "$case_dir/data") > /dev/null
run_hook
check 'Brain offer: never after brain-decline (run from a subdirectory)' eq "$context" ''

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
