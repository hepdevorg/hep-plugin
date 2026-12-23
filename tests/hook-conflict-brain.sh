#!/bin/sh
# The session-start hook: the environment conflict and the Brain offer.
# shellcheck source=tests/lib disable=SC2016 # backticks are Markdown
. "$(dirname -- "$0")/lib"

# --- Environment conflict ------------------------------------------------------------

new_case conflict
set_up prod
set_up qa
run_hook
check 'environment conflict: one warning naming the other plugin' \
  contains "$context" 'Claude Code is set up for the models of both prod and QA (hep@hepos and hep-qa@hepos), but uses only one of them.'
check 'environment conflict: the warning points at /hep:doctor' contains "$context" '/hep:doctor'
check 'environment conflict: no Setup line' lacks "$context" 'not set up'
sleep 0.3
check 'environment conflict: no Model refresh (it would write the other environment'"'"'s models)' eq "$(calls 'models-only')" 0

sign_in_ended prod "$claude_code_install"
for start in first next; do
  run_hook
  check "environment conflict, $start start with an ended sign-in: names the command, and when it matters" eq "$shown" \
    'hep'"'"'s sign-in for prod has ended. If Claude Code uses the models of prod and not of qa, they do not work until you run `hep login --env prod` in a terminal.'
done
check 'environment conflict with an ended sign-in: the conflict still comes once' eq "$context" ''

new_case conflict-qa hep-qa
set_up prod
not_set_up qa
run_hook
check 'hep-qa plugin: its Setup line names QA and /hep-qa:setup' \
  contains "$context" 'hepos QA models are not set up in Claude Code. They are optional: hepm'"'"'s tools work without them. /hep-qa:setup adds them.'
check 'hep-qa plugin: prod alone is not a conflict' lacks "$context" 'both prod and QA'

# --- Brain offer ---------------------------------------------------------------------

new_case brain
set_up prod
git init -q "$case_dir/project"
mkdir -p "$case_dir/project/sub"
project=$(cd "$case_dir/project" && pwd -P)
run_hook
check 'Brain offer: made in a git repository without .brain.yaml' \
  contains "$context" 'This repository is not set up for hepos Brain'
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
check 'Brain in use: a statement that agents recall without a request' contains "$context" 'recall them first, also to answer a question; this needs no request'
check 'Brain in use: names the tool, the skill and, without a project, a command that still runs' contains "$context" \
  "They call the tool brain_recall. Without that tool they run this in a shell, with a few search words of their own, letters, digits and spaces only: \`hep brain recall --env prod '<keywords>'\`. With hep and hep-qa both loaded, only the environment this repository belongs to counts. /hep:hepos-brain has the details."
printf 'version: 1\nenabled: false\n' > "$case_dir/project/.brain.yaml"
run_hook
check 'Brain turned off: no offer and no Brain line' eq "$status:$(lacks "$context" Brain && echo ok)" 0:ok
echo 'project: shop' > "$case_dir/project/.brain.yaml"
run_hook
check 'Brain in use: the command to copy has the environment and the project' contains "$context" "\`hep brain recall --env prod --project shop '<keywords>'\`"
check 'Brain in use: no project path in context' lacks "$context" "$case_dir"
run_hook
check 'Brain in use: every new session hears it' contains "$context" 'brain_recall'
git -C "$case_dir/project" config --local hep.brainRecall prod:shop:019b1000-0000-7000-8000-000000000000
ln -s "$(command -v node)" "$case_dir/bin/node"
run_hook
check 'Brain in use: task recall skips some prompts, so it does not replace the line' contains "$context" 'brain_recall'
git -C "$case_dir/project" config --local --unset hep.brainRecall
not_set_up prod
run_hook
check 'Brain in use: needs no Gateway install, as hepm signs in separately' contains "$context" 'brain_recall'
rm "$case_dir/bin/hep"
run_hook
check 'Brain in use: needs no hep either, and then names no command' eq "$(contains "$context" 'brain_recall with project shop.' && lacks "$context" 'hep brain recall' && echo ok)" ok
mkdir -p "$case_dir/home/.local/bin"
printf '#!/bin/sh\nexit 1\n' > "$case_dir/home/.local/bin/hep"
chmod +x "$case_dir/home/.local/bin/hep"
run_hook
check 'Brain in use: finds the hep that install.sh put outside PATH' contains "$context" "\`~/.local/bin/hep brain recall --env prod --project shop"

# --- Subagents -------------------------------------------------------------------------

subagent() { # subagent <JSON fields>: Claude Code's SubagentStart; sets context
  printf '{"session_id":"s-1","cwd":"%s","hook_event_name":"SubagentStart","agent_id":"a-1",%s}\n' "$case_dir/project" "$1" |
    env -i PATH="$case_dir/bin:$case_path" HOME="$case_dir/home" FAKE_HEP="$case_dir/fake" \
      CLAUDE_PLUGIN_DATA="$case_dir/data" CLAUDE_PROJECT_DIR="$case_dir/project" \
      sh "$case_dir/plugin/scripts/subagent" > "$case_dir/out" 2> "$case_dir/err"
  context=$("$python" -c '
import json, sys
text = sys.stdin.read()
if text:
    out = json.loads(text)["hookSpecificOutput"]
    assert list(out) == ["hookEventName", "additionalContext"] and out["hookEventName"] == "SubagentStart"
    print(out["additionalContext"])' < "$case_dir/out")
}
new_case brain-subagent
git init -q "$case_dir/project"
subagent '"agent_type":"Explore"'
check 'subagent: nothing without .brain.yaml, not even an offer' eq "$context" ''
printf 'version: 1\nproject: shop\ninclude:\n    - scope: /private-canary\n' > "$case_dir/project/.brain.yaml"
for kind in Explore Plan general-purpose my-plugin:reviewer; do
  subagent "\"agent_type\":\"$kind\""
  check "subagent $kind: hears that recall needs no request" contains "$context" 'this needs no request'
done
check 'subagent: hears both ways to recall' contains "$context" \
  "They call the tool brain_recall with project shop. Without that tool they run this in a shell, with a few search words of their own, letters, digits and spaces only: \`hep brain recall --env prod --project shop '<keywords>'\`."
check 'subagent: one fixed line with only the project from the repository' eq "$(lines "$context"):$(lacks "$context" private-canary && echo ok)" '1:ok'
subagent '"agent_type":"fork"'
check 'subagent: a fork has the conversation, and its Brain line, already' eq "$context" ''
slug_63=a$(printf '%062d' 0)
for row in shop:"'shop'" shop:'"shop" # ours' "$slug_63:$slug_63" :"${slug_63}0" ":\$(touch pwned)" ":\`id\`" ':shop --json' :'shop"' ':-x' ':Shop' ':é' ':' ':[shop]'; do
  printf 'version: 1\nproject: %s\n' "${row#*:}" > "$case_dir/project/.brain.yaml"
  subagent '"agent_type":"Explore"'
  expected=${row%%:*}
  check "subagent: from \"project: ${row#*:}\" takes ${expected:-nothing}" contains "$context" "\`hep brain recall --env prod${expected:+ --project $expected} '<keywords>'\`"
done
for file in 'enabled: false' '"enabled": false' "'enabled' : false # not here" 'enabled : False' 'version: 1\nproject: shop\nenabled: FALSE # not here' 'enabled:   False\t\r\nproject: shop\n'; do
  printf '%b' "$file" > "$case_dir/project/.brain.yaml"
  subagent '"agent_type":"Explore"'
  check "subagent: nothing where Brain is turned off: ${file%%\\\\*}" eq "$context:$(cat "$case_dir/err")" ':'
done
for file in 'enabled: true' 'enabled: "false"' 'include:\n  enabled: false' '# enabled: false' 'enabled: falsey' '"enabled: false' 'enabledx: false' 'enabled false'; do
  printf '%b\nproject: shop\n' "$file" > "$case_dir/project/.brain.yaml"
  subagent '"agent_type":"Explore"'
  check "subagent: Brain stays on: ${file##*\\\\n}" contains "$context" '--project shop'
done
printf 'include:\n  project: nested\n' > "$case_dir/project/.brain.yaml"
subagent '"agent_type":"Explore"'
check 'subagent: a nested project key is not the project' lacks "$context" '--project'
for shape in 'x: y\n' 'x'; do # 8 MB of rows, then in one row
  "$python" -c 'import sys; print(sys.argv[1].encode().decode("unicode_escape") * (8000000 // len(sys.argv[1])) + "\nproject: shop")' "$shape" > "$case_dir/project/.brain.yaml"
  started=$(now_ms)
  subagent '"agent_type":"Explore"'
  check 'subagent: an outsized .brain.yaml costs the project, not the line' eq "$(lacks "$context" '--project' && contains "$context" 'hep brain recall --env prod' && echo ok)" ok
  check 'subagent: … and no time' test "$(($(now_ms) - started))" -lt 1000
done
rm "$case_dir/project/.brain.yaml" && mkfifo "$case_dir/project/.brain.yaml"
subagent '"agent_type":"Explore"'
check 'subagent: never waits on a .brain.yaml that is no file' contains "$context" 'brain_recall'
rm "$case_dir/project/.brain.yaml" && echo 'enabled: false' > "$case_dir/project/shared.yaml" && ln -s shared.yaml "$case_dir/project/.brain.yaml"
subagent '"agent_type":"Explore"'
check 'subagent: follows a link to a file that turns Brain off' eq "$context" ''
rm "$case_dir/project/.brain.yaml" && echo 'project: shop' > "$case_dir/project/.brain.yaml"
mkdir -p "$case_dir/project/packages/nested"
mv "$case_dir/project" "$case_dir/repository" && ln -s "$case_dir/repository/packages/nested" "$case_dir/project"
(cd -P "$case_dir/project" && printf '{"cwd":"%s","agent_type":"Explore"}' "$PWD" | PATH='' /bin/sh "$case_dir/plugin/scripts/subagent" 2>&1) > "$case_dir/out"
check 'subagent: starts nothing but cat and, for the size of .brain.yaml, find' contains "$(cat "$case_dir/out")" 'cat'
subagent '"agent_type":"Explore","x":"\"cwd\":\"/nowhere\""'
check 'subagent: starts no hep' test ! -e "$case_dir/fake/calls"

new_case brain-partial
git init -q "$case_dir/project"
echo 'project: shop' > "$case_dir/project/.brain.yaml"
rm "$case_dir/plugin/scripts/brain-line" "$case_dir/bin/hep"
run_hook
check 'partial install: without brain-line the session start loses only that line' eq "$status:$(lacks "$context" brain_recall && contains "$context" '/hep:setup' && echo ok)" 0:ok
subagent '"agent_type":"Explore"'
check 'partial install: a subagent hears nothing and no error' eq "$context:$(cat "$case_dir/err")" ':'

new_case brain-codex codex/hep
status_json prod "$codex_install" > "$case_dir/fake/status-prod.json"
git init -q "$case_dir/project"
: > "$case_dir/project/.brain.yaml"
git -C "$case_dir/project" config --local hep.brainRecall prod:shop:019b1000-0000-7000-8000-000000000000
run_codex_hook
check 'Brain in use: Codex, which has no task recall, hears it even with recall on' \
  contains "$context" "\$hep:hepos-brain has the details"

new_case brain-not-set-up
not_set_up prod
git init -q "$case_dir/project"
run_hook
check 'Brain offer: not before Setup' lacks "$context" 'brain'

exit "$failed"
