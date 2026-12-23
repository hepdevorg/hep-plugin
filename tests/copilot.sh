#!/bin/sh
# Copilot CLI runs plugin hooks in the plugin directory, not the user's project.
# shellcheck source=tests/lib disable=SC2016 # backticks are Markdown
. "$(dirname -- "$0")/lib"

run_copilot_hook() { # run_copilot_hook [<source> [<session> [<hook> [<more JSON fields>]]]]
  command_line=$("$python" -c '
import json, sys
with open(sys.argv[1]) as file:
    hook, = json.load(file)["hooks"][sys.argv[2]]
print(hook["bash"])
' "$case_dir/plugin/com.github.copilot/hooks/hooks.json" "${3:-sessionStart}") || exit 1
  printf '{"sessionId":"%s","timestamp":1797886019973,"cwd":"%s","source":"%s"%s}\n' \
    "${2:-s1}" "$case_dir/project" "${1:-new}" "${4:-}" > "$case_dir/in"
  (
    cd "$case_dir/plugin" || exit 1
    env -i PATH="$case_dir/bin:$case_path" HOME="$case_dir/home" FAKE_HEP="$case_dir/fake" \
      COPILOT_PLUGIN_ROOT="$case_dir/plugin" COPILOT_PLUGIN_DATA="$case_dir/data" COPILOT_PROJECT_DIR="$case_dir/project" \
      bash -c "$command_line" < "$case_dir/in" > "$case_dir/out"
  ) || exit 1
  context=$("$python" -c '
import json, sys
text = sys.stdin.read().strip()
if text:
    output = json.loads(text)
    if output != {}:
        assert list(output) == ["additionalContext"] and isinstance(output["additionalContext"], str)
        print(output["additionalContext"])
' < "$case_dir/out") || exit 1
}

new_case 'copilot missing' copilot/hep
rm "$case_dir/bin/hep"
run_copilot_hook resume
check 'Copilot: resuming does not inject setup instructions' eq "$context" ''
run_copilot_hook new
check 'Copilot: missing CLI offers the installed plugin skill' contains "$context" '/hep:hep-setup'
run_copilot_hook new
check 'Copilot: a repeated sessionId does not replay setup' eq "$context" ''

new_case copilot-qa copilot/hep-qa
signed_out qa
run_copilot_hook startup
check 'Copilot QA: setup names the QA skill' contains "$context" '/hep-qa:hep-qa-setup'
check 'Copilot QA: no production status lookup' eq "$(calls '^status --json --env prod$')" 0

copilot_install='{"harness":"copilot","name":"GitHub Copilot CLI","auth":"login","drift":[],"found":true,"supported":true}'

new_case copilot-signed-out copilot/hep
signed_out prod "$copilot_install"
run_copilot_hook
check 'Copilot: a login Gateway without a sign-in asks for hep login' \
  contains "$context" 'use hep'"'"'s sign-in, which has ended. To sign in again, run `hep login --env prod` in a terminal.'
check 'Copilot: no Model refresh while signed out' eq "$(calls 'models-only')" 0

new_case copilot-refresh copilot/hep-qa
status_json qa "$copilot_install" > "$case_dir/fake/status-qa.json"
run_copilot_hook
check 'Copilot: refreshes its own models in the plugin environment' \
  wait_for_calls 1 '^install gateway --harness copilot --env qa --models-only$'
check 'Copilot: a healthy install says nothing' eq "$context" ''

new_case copilot-edited copilot/hep
status_json prod "$(printf '%s' "$copilot_install" | sed 's/"drift":\[\]/"drift":["providers.json models"]/')" > "$case_dir/fake/status-prod.json"
run_copilot_hook
wait_for_update "$case_dir/data"
check 'Copilot: never refreshes models a person edited' eq "$(calls 'models-only')" 0

new_case copilot-not-installed copilot/hep
status_json prod '' > "$case_dir/fake/status-prod.json"
run_copilot_hook
check 'Copilot: a missing Gateway is an offer, not a failure' \
  contains "$context" 'hepos models are not set up in GitHub Copilot CLI. They are optional: hepm'"'"'s tools work without them. /hep:hep-setup adds them.'

new_case copilot-unknown copilot/hep
run_copilot_hook
check 'Copilot: failed status directs the user to terminal diagnostics' \
  contains "$context" 'hep doctor --harness copilot --env prod'

new_case copilot-brain copilot/hep
status_json prod '{"harness":"copilot","name":"GitHub Copilot CLI","auth":"login","found":true}' > "$case_dir/fake/status-prod.json"
git init -q "$case_dir/plugin"
run_copilot_hook
check 'Copilot: a plugin inside a checkout does not trigger a Brain offer' eq "$context" ''
git init -q "$case_dir/project"
run_copilot_hook new s2
check 'Copilot: Brain offer uses the project and the namespaced skill' contains "$context" '/hep:hep-brain-init'
check 'Copilot: the project path stays private' lacks "$context" "$case_dir/project"
run_copilot_hook new s3
check 'Copilot: no repeated Brain offer on a fresh session' eq "$context" ''
: > "$case_dir/project/.brain.yaml"
run_copilot_hook new s4 subagentStart ',"agentName":"explore"'
check 'Copilot: a subagent hears that recall needs no request' contains "$context" 'this needs no request'

exit "$failed"
