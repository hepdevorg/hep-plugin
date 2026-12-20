#!/bin/sh
# The session-start script for omp (`session-start omp <data directory>`), as omp/hep runs it.
# shellcheck source=tests/lib
. "$(dirname -- "$0")/lib"

omp_status() { # omp_status <env> <gateway installs>
  status_json "$1" "$2" > "$case_dir/fake/status-$1.json"
}

new_case omp-missing omp/hep
rm "$case_dir/bin/hep"
run_omp_hook
check 'omp, hep missing: exits 0' eq "$status" 0
check 'omp, hep missing: one plain line offering /skill:hep-setup' \
  eq "$context" 'hepos is not set up in omp: the hep command is not installed. The /skill:hep-setup skill installs hep and sets up the prod environment; offer it to the user.'

new_case omp-signed-out omp/hep
status_json prod "$omp_install" | sed 's/"signed_in":true},"env"/"signed_in":false},"env"/' > "$case_dir/fake/status-prod.json"
run_omp_hook
check 'hep signed out in omp, whose Gateway extension signs in itself: nothing about it' lacks "$context" 'no longer signed in'

new_case omp-claude-only omp/hep
omp_status prod "$claude_code_install"
run_omp_hook
check 'omp: a Claude Code Gateway install alone is not Setup for omp' \
  contains "$context" 'hepos is not set up in omp for the prod environment. The /skill:hep-setup skill'

new_case omp-other-profile omp/hep
omp_status prod "$omp_work_install"
run_omp_hook
check 'omp default profile: an install in the work profile is not Setup for it' contains "$context" 'not set up in omp'
run_omp_hook OMP_PROFILE=work PI_PROFILE=work
check 'omp work profile (OMP_PROFILE=work): its own install is Setup' eq "$context" ''
run_omp_hook PI_PROFILE=work
check 'omp: PI_PROFILE names the profile when OMP_PROFILE is unset, as hep reads it' eq "$context" ''
run_omp_hook OMP_PROFILE= PI_PROFILE=work
check 'omp: an empty OMP_PROFILE means the default profile, as hep reads it' contains "$context" 'not set up in omp'

new_case omp-set-up omp/hep
omp_status prod "$omp_install"
omp_status qa "$omp_install"
run_omp_hook
check 'omp set up: says nothing, even with qa set up too (omp keeps both Gateways apart)' eq "$context" ''
sleep 0.3
check 'omp: never a Model refresh (Claude Code only)' eq "$(calls 'models-only')" 0
check 'omp: never reads the other environment'"'"'s status' eq "$(calls '^status --json --env qa$')" 0

new_case omp-qa omp/hep-qa
omp_status qa "$claude_code_install"
run_omp_hook
check 'omp hep-qa: Setup line names qa and /skill:hep-qa-setup' \
  contains "$context" 'not set up in omp for the qa environment. The /skill:hep-qa-setup skill'

new_case omp-brain omp/hep
omp_status prod "$omp_install"
git init -q "$case_dir/project"
project=$(cd "$case_dir/project" && pwd -P)
run_omp_hook
check 'omp Brain offer: names the repository and /skill:hep-brain-init' \
  contains "$context" "The git repository $project has no .brain.yaml, so hepos Brain does not manage its shared instructions. The /skill:hep-brain-init skill"

new_case omp-update omp/hep
omp_status prod "$omp_install"
git init -q "$case_dir/source"
git -C "$case_dir/source" commit -q --allow-empty -m release
git -C "$case_dir/source" tag hep--v9.0.0
set_manifest version 0.1.0
git clone -q --bare "$case_dir/source" "$case_dir/remote.git"
run_omp_hook
check 'omp Update notice: reads package.json and tells how omp upgrades the plugin' \
  contains "$context" 'A newer hep@hepos release, 9.0.0, is available; this session runs 0.1.0. Suggest that the user run omp plugin marketplace update hepos && omp plugin upgrade hep@hepos, then restart omp.'
omp_status prod "$omp_work_install"
run_omp_hook OMP_PROFILE=work PI_PROFILE=work
check 'omp Update notice in a named profile: its own notice the same day, upgrading that profile'"'"'s plugin' \
  contains "$context" 'Suggest that the user run omp --profile work plugin marketplace update hepos && omp --profile work plugin upgrade hep@hepos, then restart omp.'

new_case omp-control omp/hep
omp_status prod "$omp_install"
escape=$(printf '\033')
project="$case_dir/work${escape}]0;title"
mkdir -p "$project"
git init -q "$project"
rm -rf "$case_dir/project"
ln -s "$project" "$case_dir/project"
run_omp_hook
check 'omp: control characters (a repository path with an escape) never reach the output' lacks "$context" "$escape"
check 'omp: the rest of that line does' contains "$context" ']0;title has no .brain.yaml'

exit "$failed"
