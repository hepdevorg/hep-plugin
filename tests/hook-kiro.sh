#!/bin/sh
# The session-start hook for Kiro (`session-start kiro`), as kiro/hep's Agent Plugins hooks.json runs it.
# shellcheck source=tests/lib disable=SC2016 # $XDG_STATE_HOME names a variable in check descriptions
. "$(dirname -- "$0")/lib"

new_case kiro-missing kiro/hep
rm "$case_dir/bin/hep"
run_plugin_hook kiro
check 'Kiro, hep missing: the hook exits 0' eq "$status" 0
check 'Kiro, hep missing: an additional_context object offering /hep-setup' \
  contains "$context" 'is not installed. It is optional: hepm'"'"'s tools work without it. /hep-setup installs it for Brain in repositories.'
check 'Kiro: the agent is asked to pass a notice on, as Kiro shows the person none' contains "$context" 'The person does not see these notices'
session=1
next_session() { # next_session: runs the hook for another new session
  session=$((session + 1))
  run_plugin_hook kiro "{\"hook_event_name\":\"SessionStart\",\"session_id\":\"s-$session\",\"cwd\":\"$case_dir/project\"}"
}
next_session
check 'Kiro, hep still missing in the next session: not said again' eq "$context" ''

new_case kiro-states kiro/hep
signed_out prod
next_session
check 'Kiro, hep signed out: said' contains "$context" 'is signed out'
next_session
check 'Kiro, hep still signed out: not said again' eq "$context" ''
: > "$case_dir/fake/hang"
next_session
check 'Kiro, a check that is still running: nothing to say' eq "$context" ''
rm "$case_dir/fake/hang"
next_session
check 'Kiro, a slow check in between is no change of state' eq "$context" ''
wait_for_status "$case_dir/state/hep-plugin/kiro-hep"
rm "$case_dir/fake/status-prod.json"
next_session
check 'Kiro, a failed check: names the command that says more, and no Setup' eq \
  "$(contains "$context" 'hep could not check the setup of hepos in Kiro.' && contains "$context" '`hep doctor --harness kiro --env prod --probe` in a terminal' && lacks "$context" 'signed out' && echo ok)" ok
next_session
check 'Kiro, the check still fails: not said again' eq "$context" ''
signed_out prod
next_session
check 'Kiro, a failed check in between is no change of the setup either' eq "$context" ''
signed_in prod
next_session
check 'Kiro, hep signed in: nothing to say' eq "$context" ''
signed_out prod
next_session
check 'Kiro, hep signed out again: news again' contains "$context" 'is signed out'

new_case kiro-slow kiro/hep
signed_out prod
: > "$case_dir/fake/slow"
next_session
check 'Kiro, hep slower than a start may wait: nothing yet' eq "$context" ''
next_session
check 'Kiro, a second start meanwhile asks hep no second time' eq "$(calls '^status')" 1
wait_for_status "$case_dir/state/hep-plugin/kiro-hep"
next_session
check 'Kiro, the next start has the answer of the slow check' contains "$context" 'is signed out'
check 'Kiro: what stays of an answer names nobody' eq "$(cat "$case_dir"/state/hep-plugin/kiro-hep/status-* 2>/dev/null | grep -c 'example.com\|Founders\|01a1\|workspace-a')" 0
wait_for_status "$case_dir/state/hep-plugin/kiro-hep"
signed_in prod
next_session
wait_for_status "$case_dir/state/hep-plugin/kiro-hep"
signed_out prod
for answer in "$case_dir"/state/hep-plugin/kiro-hep/status-*; do :; done
sed "s/^[0-9]*/$(($(date +%s) - 3601))/; s/configured yes/missing no/" "$answer" > "$case_dir/old" && cp "$case_dir/old" "$answer"
rm "$case_dir/state/hep-plugin/kiro-hep"/told-*
next_session
check 'Kiro, an answer of more than an hour ago is not used' eq "$context" ''

new_case kiro-old-lock kiro/hep
signed_in prod
next_session
for answer in "$case_dir"/state/hep-plugin/kiro-hep/status-*; do :; done
mkdir "$answer.lock"
touch -t 202001010000 "$answer.lock"
: > "$case_dir/fake/slow"
: > "$case_dir/fake/calls"
next_session
next_session
check 'Kiro, a lock left by a check that was killed: one start takes over, the next one waits for it' eq "$(calls '^status')" 1
wait_for_status "$case_dir/state/hep-plugin/kiro-hep"
check 'Kiro: and nothing of the old lock stays' eq "$(find "$case_dir/state/hep-plugin/kiro-hep" -name '*.renew' -o -name '*.lock')" ''

new_case kiro-signed-out kiro/hep
signed_out prod "$claude_code_install"
run_plugin_hook kiro
check 'Kiro, hep signed out (an install'"'"'s own sign-in does not count): offers /hep-setup' \
  contains "$context" 'is signed out. It is optional: hepm'"'"'s tools have their own sign-in. /hep-setup signs hep in for Brain in repositories.'

new_case kiro-signed-in kiro/hep
signed_in prod
signed_in qa
run_plugin_hook kiro
check 'Kiro, hep signed in without any Gateway install: Setup is done, says nothing' eq "$status:$(cat "$case_dir/out")" '0:'
check 'Kiro: no private status retained under $XDG_STATE_HOME' [ ! -e "$case_dir/state/hep-plugin/kiro-hep/status-prod.json" ]
check 'Kiro: leaves PLUGIN_DATA alone, which the skills cannot find' [ ! -e "$case_dir/data/status-prod.json" ]
sleep 0.3
check 'Kiro: never a Model refresh' eq "$(calls 'models-only')" 0
check 'Kiro: never reads the other environment'"'"'s status' eq "$(calls '^status --json --env qa$')" 0

new_case kiro-no-state kiro/hep
signed_in prod
env -i PATH="$case_dir/bin:$case_path" FAKE_HEP="$case_dir/fake" \
  sh "$case_dir/plugin/scripts/session-start" kiro < /dev/null > "$case_dir/out" 2> "$case_dir/err"
check 'Kiro without HOME or XDG_STATE_HOME: exits 0 and says nothing' eq "$?:$(cat "$case_dir/out")" '0:'

new_case kiro-qa kiro/hep-qa
signed_out qa
run_plugin_hook kiro
check 'Kiro hep-qa: the Setup line names /hep-qa-setup' \
  contains "$context" '/hep-qa-setup signs hep in'

new_case kiro-brain kiro/hep
signed_in prod
git init -q "$case_dir/project"
git init -q "$case_dir/plugin"
project=$(cd "$case_dir/project" && pwd -P)
run_plugin_hook kiro '{"hook_event_name":"SessionStart","session_id":"s-1"}'
check 'Kiro Brain offer: none without the session'"'"'s cwd, not even for the plugin root'"'"'s repository' eq "$context" ''
run_plugin_hook kiro
check 'Kiro Brain offer: uses the cwd on stdin and /hep-brain-init' contains "$context" '/hep-brain-init sets it up.'
check 'Kiro Brain offer: omits the private repository path' lacks "$context" "$project"
next_session
check 'Kiro Brain offer: once' eq "$context" ''
for told in "$case_dir/state/hep-plugin/kiro-hep"/told-brain-*; do :; done
rm "$told"
mkdir "$(dirname "$told")/brain-sent-${told##*/told-brain-}"
next_session
check 'Kiro Brain offer: one that hep 0.6.0 made counts too' eq "$context" ''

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
  contains "$context" 'Version 9.0.0 of the hepos plugin is out; this session runs 0.1.0. To update, run git pull in the hep-plugin clone it was installed from, then kiro-cli powers install <clone>/kiro/hep, and start a new session.'
check 'Kiro Update notice: hep'"'"'s own upgrade' contains "$context" 'hep v0.2.0 is out. How to update it: https://github.com/hepdevorg/hep-cli#install'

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
