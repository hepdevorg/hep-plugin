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
check 'Brain offer: not where .brain.yaml exists' lacks "$context" 'brain-init'
check 'Brain in use: the agent is told to recall without being asked' \
  contains "$context" 'Recall its guidance without being asked, with brain_recall or /hep:hepos-brain'
check 'Brain in use: no project path in context' lacks "$context" "$case_dir"
run_hook
check 'Brain in use: every new session hears it' contains "$context" 'brain_recall'
git -C "$case_dir/project" config --local hep.brainRecall prod:shop:019b1000-0000-7000-8000-000000000000
run_hook
check 'Brain in use: without Node.js task recall cannot run, so the agent still hears it' contains "$context" 'brain_recall'
ln -s "$(command -v node)" "$case_dir/bin/node"
run_hook
check 'Brain in use: task recall, which says so with each prompt, replaces it' eq "$context" ''
git -C "$case_dir/project" config --local hep.brainRecall qa:shop:019b1000-0000-7000-8000-000000000000
run_hook
check 'Brain in use: a binding for the other environment does not replace it' contains "$context" 'brain_recall'
git -C "$case_dir/project" config --local --unset hep.brainRecall
not_set_up prod
run_hook
check 'Brain in use: needs no Gateway install, as hepm signs in separately' contains "$context" 'brain_recall'
rm "$case_dir/bin/hep"
run_hook
check 'Brain in use: needs no hep either' contains "$context" 'brain_recall'

new_case brain-codex codex/hep
status_json prod "$codex_install" > "$case_dir/fake/status-prod.json"
git init -q "$case_dir/project"
: > "$case_dir/project/.brain.yaml"
git -C "$case_dir/project" config --local hep.brainRecall prod:shop:019b1000-0000-7000-8000-000000000000
run_codex_hook
check 'Brain in use: Codex, which has no task recall, hears it even with recall on' \
  contains "$context" "brain_recall or \$hep:hepos-brain"

new_case brain-not-set-up
not_set_up prod
git init -q "$case_dir/project"
run_hook
check 'Brain offer: not before Setup' lacks "$context" 'brain'

exit "$failed"
