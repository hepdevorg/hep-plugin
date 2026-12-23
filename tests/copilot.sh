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
  # Copilot CLI reads one JSON object per line: progress lines for the person, then the hook's answer.
  read_output='
import json, sys
kind, shown, context = sys.argv[1], [], ""
for line in sys.stdin:
    output = json.loads(line)
    if output.get("type") == "progress":
        assert set(output) == {"type", "message"} and not context
        shown.append(output["message"])
    elif output != {}:
        assert list(output) == ["additionalContext"] and isinstance(output["additionalContext"], str)
        context = output["additionalContext"]
print("\n".join(shown) if kind == "shown" else context)
'
  context=$("$python" -c "$read_output" context < "$case_dir/out") || exit 1
  shown=$("$python" -c "$read_output" shown < "$case_dir/out") || exit 1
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
check 'Copilot: the person sees that the sign-in has ended, as the agent needs it to answer' \
  contains "$shown" 'use hep'"'"'s sign-in, which has ended. To sign in again, run `hep login --env prod` in a terminal.'
check 'Copilot: and the agent is not asked to pass it on' eq "$context" ''
check 'Copilot: no Model refresh while signed out' eq "$(calls 'models-only')" 0
ended=$shown
run_copilot_hook resume s2
check 'Copilot: a resumed session has the same ended sign-in' eq "$shown:$context" "$ended:"
mkdir "$case_dir/home/.copilot"
printf '{\n  "footer": {"model": "hep/x"},\n  "model": "claude-sonnet-4.6"\n}\n' > "$case_dir/home/.copilot/settings.json"
run_copilot_hook new s3
check 'Copilot: a default model of GitHub answers, so nothing goes into the output of copilot -p' eq "$shown:$context" ':'
printf '{\n  "model": "hep-messages/claude-opus-5.5"\n}\n' > "$case_dir/home/.copilot/settings.json"
run_copilot_hook new s4
check 'Copilot: with a hepos default model it does' eq "$shown" "$ended"
: > "$case_dir/fake/slow"
run_copilot_hook new s5
check 'Copilot: after an old check a hepos default model still gets the line, as hep may always be slow' \
  contains "$shown" 'had ended when last checked, 1 min ago. If you have not signed in since, run `hep login --env prod`'
wait_for_status "$case_dir/data"
echo '{}' > "$case_dir/home/.copilot/settings.json"
run_copilot_hook new s6
check 'Copilot: without a known model an old check says nothing' eq "$shown:$context" ':'
wait_for_status "$case_dir/data"
rm "$case_dir/fake/slow"
printf '{"model":"claude-sonnet-4.6"}' > "$case_dir/home/.copilot/settings.json"
run_copilot_hook resume s7
check 'Copilot: a resumed session keeps a model the hook does not learn, so the default does not count' eq "$shown" "$ended"
git init -q "$case_dir/project"
mkdir -p "$case_dir/project/.github/copilot"
printf '{"model":"hep/x"}' > "$case_dir/project/.github/copilot/settings.json"
run_copilot_hook new s8
check "Copilot: the repository's model wins over the person's" eq "$shown" "$ended"
printf '{"model":"claude-sonnet-4.6"}' > "$case_dir/project/.github/copilot/settings.local.json"
printf '{"model":"hep/x"}' > "$case_dir/home/.copilot/settings.json"
run_copilot_hook new s9
check "Copilot: and the repository's local settings over both" eq "$shown" ''
printf '{\n  // Don'\''t use {"model": "claude-opus" here\n  // "model": "claude-sonnet-4.6",\n  "model": "hep/x"\n}\n' > "$case_dir/project/.github/copilot/settings.local.json"
run_copilot_hook new s10
check 'Copilot: a comment in the settings is not the model' eq "$shown" "$ended"
printf '{"model":"claude-sonnet-4.6","x":"%070000d"}' 0 > "$case_dir/project/.github/copilot/settings.local.json"
run_copilot_hook new s11
check "Copilot: a huge settings file of a repository is not read" eq "$shown" "$ended"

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
run_copilot_hook resume s5
check 'Copilot: a resumed session, which keeps no hook text, gets the Brain line again and nothing else' \
  eq "$(contains "$context" 'this needs no request' && lines "$context")" 1
run_copilot_hook new s4 subagentStart ',"agentName":"explore"'
check 'Copilot: a subagent hears that recall needs no request' contains "$context" 'this needs no request'

exit "$failed"
