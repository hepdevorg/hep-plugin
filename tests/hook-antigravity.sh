#!/bin/sh
# The session-start hook for Antigravity (`session-start antigravity`), as antigravity/hep's native hooks.json runs it.
# shellcheck source=tests/lib disable=SC2016 # $XDG_STATE_HOME names a variable in check descriptions
. "$(dirname -- "$0")/lib"

# antigravity_input <cwd>: Antigravity's SessionStart input as its docs show it, camelCase and indented.
antigravity_input() {
  printf '{\n  "hookEventName": "SessionStart",\n  "cwd": "%s",\n  "conversationId": "ec33ebf9",\n  "workspacePaths": ["%s"],\n  "modelName": "gemini-3.6-flash-medium"\n}\n' "$1" "$1"
}

connected() { mkdir -p "$case_dir/home/.gemini/antigravity-cli/mcp/${1:-hep}_hepm"; } # connected [<plugin>]: where the CLI keeps the tools of a server that connected

new_case antigravity-hepm antigravity/hep
signed_in prod
run_plugin_hook antigravity
check 'Antigravity, hepm never connected: tells the agent the sign-in steps, which the CLI itself shows only in /plugin' \
  contains "$context" 'The person signs in to it once: in Antigravity CLI /plugin, expand hep under Installed, Sign in;'
run_plugin_hook antigravity "$(antigravity_input /)"
check 'Antigravity, hepm still not connected: not again in the next conversation' eq "$context" ''
mkdir -p "$case_dir/home/.gemini/antigravity/mcp/hep_hepm"
run_plugin_hook antigravity
check 'Antigravity, hepm connected in the App: nothing about it' eq "$(cat "$case_dir/out")" '{}'
git init -q "$case_dir/project"
echo 'project: shop' > "$case_dir/project/.brain.yaml"
run_plugin_hook antigravity
check 'Antigravity, Brain line: a missing tool can mean a sign-in that has ended, which nothing on the screen says' \
  contains "$context" 'When it is missing, hepm may need the person'"'"'s sign-in, and they say so once: /plugin in Antigravity CLI, expand hep under Installed, Sign in.'

new_case antigravity-missing antigravity/hep
connected
rm "$case_dir/bin/hep"
run_plugin_hook antigravity
check 'Antigravity, hep missing: the hook exits 0' eq "$status" 0
check 'Antigravity, hep missing: a systemMessage step offering /hep:hep-setup, the name that also works with agy -p' \
  contains "$context" 'is not installed. It is optional: hepm'"'"'s tools work without it. /hep:hep-setup installs it for Brain in repositories.'

new_case antigravity-signed-out antigravity/hep
connected
signed_out prod
run_plugin_hook antigravity
check 'Antigravity, hep signed out: offers /hep:hep-setup' \
  contains "$context" 'is signed out. It is optional: hepm'"'"'s tools have their own sign-in. /hep:hep-setup signs hep in for Brain in repositories.'

new_case antigravity-no-git antigravity/hep
connected
printf '#!/bin/sh\nexit 127\n' > "$case_dir/bin/git"
chmod +x "$case_dir/bin/git"
signed_in prod
run_plugin_hook antigravity "$(antigravity_input /)"
check 'Antigravity without Git: still answers the object its hooks must' eq "$status:$(cat "$case_dir/out")" '0:{}'
signed_out prod
run_plugin_hook antigravity
check 'Antigravity without Git: still says what there is to know' contains "$context" 'is signed out'
run_plugin_hook antigravity "$(antigravity_input /tmp)"
check 'Antigravity without Git: and says it once' eq "$context" ''

new_case antigravity-signed-in antigravity/hep
connected
signed_in prod
run_plugin_hook antigravity
check 'Antigravity, hep signed in: answers the empty object, as its hooks must' eq "$status:$(cat "$case_dir/out")" '0:{}'
check 'Antigravity: no private status retained under $XDG_STATE_HOME' \
  [ ! -e "$case_dir/state/hep-plugin/antigravity-hep/status-prod.json" ]
sleep 0.3
check 'Antigravity: never a Model refresh' eq "$(calls 'models-only')" 0

new_case antigravity-qa antigravity/hep-qa
connected hep
signed_out qa
run_plugin_hook antigravity
check 'Antigravity hep-qa: names its own skill' contains "$context" '/hep-qa:hep-qa-setup signs hep in'
check 'Antigravity hep-qa: the other plugin'"'"'s hepm is not its own' contains "$context" 'expand hep-qa under Installed'

new_case antigravity-brain antigravity/hep
connected
signed_in prod
git init -q "$case_dir/project"
project=$(cd "$case_dir/project" && pwd -P)
run_plugin_hook antigravity "$(antigravity_input '')"
check 'Antigravity Brain offer: none for a conversation without a workspace (empty cwd)' eq "$context" ''
run_plugin_hook antigravity "$(antigravity_input "$case_dir/project")"
check 'Antigravity Brain offer: uses the workspace cwd and /hep:hep-brain-init' contains "$context" '/hep:hep-brain-init sets it up.'
check 'Antigravity Brain offer: omits the private repository path' lacks "$context" "$project"
run_plugin_hook antigravity "$(antigravity_input "$case_dir/project")"
check 'Antigravity Brain offer: once' eq "$context" ''

new_case antigravity-update antigravity/hep
connected
signed_in prod
git init -q "$case_dir/source"
git -C "$case_dir/source" commit -q --allow-empty -m release
git -C "$case_dir/source" tag hep--v9.0.0
set_manifest version 0.1.0
git clone -q --bare "$case_dir/source" "$case_dir/remote.git"
run_plugin_hook antigravity
check 'Antigravity: detached release check' wait_for_update "$case_dir/state/hep-plugin/antigravity-hep"
run_plugin_hook antigravity
check 'Antigravity Update notice: reads plugin.json and tells how agy reinstalls the plugin from main' \
  contains "$context" 'Version 9.0.0 of the hepos plugin is out; this session runs 0.1.0. To update, run agy plugin install https://github.com/hepdevorg/hep-plugin/tree/main/antigravity/hep in a terminal, then start a new conversation.'

exit "$failed"
