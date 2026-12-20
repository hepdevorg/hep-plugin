#!/bin/sh
# The session-start hook for Antigravity (`session-start antigravity`), as antigravity/hep's native hooks.json runs it.
# shellcheck source=tests/lib disable=SC2016 # $XDG_STATE_HOME names a variable in check descriptions
. "$(dirname -- "$0")/lib"

# antigravity_input <cwd>: Antigravity's SessionStart input as its docs show it, camelCase and indented.
antigravity_input() {
  printf '{\n  "hookEventName": "SessionStart",\n  "cwd": "%s",\n  "conversationId": "ec33ebf9",\n  "workspacePaths": ["%s"],\n  "modelName": "gemini-3.6-flash-medium"\n}\n' "$1" "$1"
}

new_case antigravity-missing antigravity/hep
rm "$case_dir/bin/hep"
run_plugin_hook antigravity
check 'Antigravity, hep missing: the hook exits 0' eq "$status" 0
check 'Antigravity, hep missing: a systemMessage step offering /hep-setup' \
  eq "$context" 'hepos is not set up in Antigravity: the hep command is not installed. The /hep-setup skill installs hep and sets up the prod environment; offer it to the user.'

new_case antigravity-signed-out antigravity/hep
signed_out prod
run_plugin_hook antigravity
check 'Antigravity, hep signed out: offers /hep-setup' \
  eq "$context" 'hepos is not set up in Antigravity for the prod environment: hep is not signed in. The /hep-setup skill signs in and sets it up; offer it to the user.'

new_case antigravity-signed-in antigravity/hep
signed_in prod
run_plugin_hook antigravity
check 'Antigravity, hep signed in: answers the empty object, as its hooks must' eq "$status:$(cat "$case_dir/out")" '0:{}'
check 'Antigravity: keeps hep'"'"'s status in $XDG_STATE_HOME/hep-plugin/antigravity-hep' \
  [ -s "$case_dir/state/hep-plugin/antigravity-hep/status-prod.json" ]
sleep 0.3
check 'Antigravity: never a Model refresh (Claude Code only)' eq "$(calls 'models-only')" 0

new_case antigravity-qa antigravity/hep-qa
signed_out qa
run_plugin_hook antigravity
check 'Antigravity hep-qa: the Setup line names qa and /hep-qa-setup' \
  contains "$context" 'not set up in Antigravity for the qa environment: hep is not signed in. The /hep-qa-setup skill'

new_case antigravity-brain antigravity/hep
signed_in prod
git init -q "$case_dir/project"
project=$(cd "$case_dir/project" && pwd -P)
run_plugin_hook antigravity "$(antigravity_input '')"
check 'Antigravity Brain offer: none for a conversation without a workspace (empty cwd)' eq "$context" ''
run_plugin_hook antigravity "$(antigravity_input "$case_dir/project")"
check 'Antigravity Brain offer: names the repository of the cwd Antigravity sends and /hep-brain-init' \
  contains "$context" "The git repository $project has no .brain.yaml, so hepos Brain does not manage its shared instructions. The /hep-brain-init skill"
run_plugin_hook antigravity "$(antigravity_input "$case_dir/project")"
check 'Antigravity Brain offer: once' eq "$context" ''

new_case antigravity-update antigravity/hep
signed_in prod
git init -q "$case_dir/source"
git -C "$case_dir/source" commit -q --allow-empty -m release
git -C "$case_dir/source" tag hep--v9.0.0
set_manifest version 0.1.0
git clone -q --bare "$case_dir/source" "$case_dir/remote.git"
run_plugin_hook antigravity
check 'Antigravity Update notice: reads plugin.json and tells how agy reinstalls the plugin from main' \
  contains "$context" 'A newer hep@hepos release, 9.0.0, is available; this session runs 0.1.0. Suggest that the user run agy plugin install https://github.com/hepdevorg/hep-plugin/tree/main/antigravity/hep, then start a new conversation.'

exit "$failed"
