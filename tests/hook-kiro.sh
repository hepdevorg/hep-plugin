#!/bin/sh
# The session-start hook for Kiro (`session-start kiro`), as kiro/hep's Agent Plugins hooks.json runs it.
# shellcheck source=tests/lib disable=SC2016 # $XDG_STATE_HOME names a variable in check descriptions
. "$(dirname -- "$0")/lib"

new_case kiro-missing kiro/hep
rm "$case_dir/bin/hep"
run_plugin_hook kiro
check 'Kiro, hep missing: the hook exits 0' eq "$status" 0
check 'Kiro, hep missing: an additional_context object offering /hep-setup' \
  contains "$context" 'hep is unavailable in Kiro (prod). Use /hep-setup'

new_case kiro-signed-out kiro/hep
signed_out prod "$claude_code_install"
run_plugin_hook kiro
check 'Kiro, hep signed out (an install'"'"'s own sign-in does not count): offers /hep-setup' \
  contains "$context" 'hep is signed out in Kiro (prod). Use /hep-setup for optional CLI access; hepm signs in separately.'

new_case kiro-signed-in kiro/hep
signed_in prod
signed_in qa
run_plugin_hook kiro
check 'Kiro, hep signed in without any Gateway install: Setup is done, says nothing' eq "$status:$(cat "$case_dir/out")" '0:'
check 'Kiro: no private status retained under $XDG_STATE_HOME' [ ! -e "$case_dir/state/hep-plugin/kiro-hep/status-prod.json" ]
check 'Kiro: leaves PLUGIN_DATA alone, which the skills cannot find' [ ! -e "$case_dir/data/status-prod.json" ]
sleep 0.3
check 'Kiro: never a Model refresh (Claude Code only)' eq "$(calls 'models-only')" 0
check 'Kiro: never reads the other environment'"'"'s status' eq "$(calls '^status --json --env qa$')" 0

new_case kiro-no-state kiro/hep
signed_in prod
env -i PATH="$case_dir/bin:$case_path" FAKE_HEP="$case_dir/fake" \
  sh "$case_dir/plugin/scripts/session-start" kiro < /dev/null > "$case_dir/out" 2> "$case_dir/err"
check 'Kiro without HOME or XDG_STATE_HOME: exits 0 and says nothing' eq "$?:$(cat "$case_dir/out")" '0:'

new_case kiro-qa kiro/hep-qa
signed_out qa
run_plugin_hook kiro
check 'Kiro hep-qa: the Setup line names qa and /hep-qa-setup' \
  contains "$context" 'hep is signed out in Kiro (qa). Use /hep-qa-setup'

new_case kiro-brain kiro/hep
signed_in prod
git init -q "$case_dir/project"
git init -q "$case_dir/plugin"
project=$(cd "$case_dir/project" && pwd -P)
run_plugin_hook kiro '{"hook_event_name":"SessionStart","session_id":"s-1"}'
check 'Kiro Brain offer: none without the session'"'"'s cwd, not even for the plugin root'"'"'s repository' eq "$context" ''
run_plugin_hook kiro
check 'Kiro Brain offer: uses the cwd on stdin and /hep-brain-init' contains "$context" 'Offer /hep-brain-init'
check 'Kiro Brain offer: omits the private repository path' lacks "$context" "$project"
run_plugin_hook kiro
check 'Kiro Brain offer: once' eq "$context" ''

new_case kiro-declined kiro/hep
signed_in prod
git init -q "$case_dir/project"
project=$(cd "$case_dir/project" && pwd -P)
mkdir -p "$case_dir/state/hep-plugin/kiro-hep"
printf '%s\n' "$project" > "$case_dir/state/hep-plugin/kiro-hep/brain-declined"
run_plugin_hook kiro
check 'Kiro Brain offer: none where brain-init recorded a decline (its {{data}})' eq "$context" ''

new_case kiro-update kiro/hep
signed_in prod
git init -q "$case_dir/source"
git -C "$case_dir/source" commit -q --allow-empty -m release
git -C "$case_dir/source" tag hep--v9.0.0
set_manifest version 0.1.0
git clone -q --bare "$case_dir/source" "$case_dir/remote.git"
printf '{"version":"v0.1.4","latest":"v0.2.0","update_available":true,"upgrade_command":"brew upgrade hepdevorg/hep/hep"}\n' > "$case_dir/fake/version.json"
run_plugin_hook kiro
check 'Kiro: detached release check' wait_for_update "$case_dir/state/hep-plugin/kiro-hep"
run_plugin_hook kiro
check 'Kiro Update notice: reads plugin.json and tells how Kiro updates the power' \
  contains "$context" "A newer hep@hepos release, 9.0.0, is available; this session runs 0.1.0. Suggest that the user run Check for updates on the hep power in Kiro IDE's Powers panel"
check 'Kiro Update notice: hep'"'"'s own upgrade' contains "$context" 'A newer hep release, v0.2.0, is available.'

new_case kiro-qa-unreleased kiro/hep-qa
signed_in qa
git init -q "$case_dir/source"
git -C "$case_dir/source" commit -q --allow-empty -m release
git -C "$case_dir/source" tag hep-qa--v9.0.0
git clone -q --bare "$case_dir/source" "$case_dir/remote.git"
run_plugin_hook kiro
check 'Kiro hep-qa: detached CLI check' wait_for_update "$case_dir/state/hep-plugin/kiro-hep-qa"
run_plugin_hook kiro
check 'Kiro hep-qa: never looks for plugin releases, though its manifest has a version' eq "$context" ''

exit "$failed"
