#!/bin/sh
# The session-start hook for Codex (`session-start codex`), as codex/hep's hooks.json runs it.
# shellcheck source=tests/lib disable=SC2016 # $hep:setup is how Codex mentions a skill; single-quoted sh -c scripts
. "$(dirname -- "$0")/lib"

codex_status() { # codex_status <env> <gateway installs>
  status_json "$1" "$2" > "$case_dir/fake/status-$1.json"
}

new_case codex-missing codex/hep
rm "$case_dir/bin/hep"
run_codex_hook
check 'Codex, hep missing: the hook exits 0' eq "$status" 0
check 'Codex, hep missing: a SessionStart JSON object offering $hep:setup' \
  contains "$context" 'is not installed. It is optional: hepm'"'"'s tools work without it. $hep:setup installs it for hepos models and Brain in repositories.'

for source in resume compact fork clear; do
  printf '{"source":"%s","session_id":"sample-session"}\n' "$source" |
    env -i PATH="$case_dir/bin:$case_path" HOME="$case_dir/home" \
      PLUGIN_DATA="$case_dir/data" sh "$case_dir/plugin/scripts/session-start" codex > "$case_dir/out"
  check "Codex: no repeated CLI offer on $source" eq "$?:$(cat "$case_dir/out")" '0:'
done

git init -q "$case_dir/project"
: > "$case_dir/project/.brain.yaml"
for source in clear compact resume; do
  printf '{"source":"%s","session_id":"brain-session"}\n' "$source" |
    (cd "$case_dir/project" && env -i PATH="$case_dir/bin:$case_path" HOME="$case_dir/home" \
      PLUGIN_DATA="$case_dir/data" sh "$case_dir/plugin/scripts/session-start" codex) > "$case_dir/out"
  read_context
  if [ "$source" = resume ]; then
    check 'Codex: a resumed session still has the Brain instruction' eq "$context" ''
  else
    check "Codex: $source brings back the Brain instruction" contains "$context" '$hep:hepos-brain has the details'
    check "Codex: $source brings back nothing else" eq "$(lines "$context")" 1
  fi
done

for kind in SubagentStart:explorer SessionStart:; do
  case $kind in SubagentStart:*) script=subagent ;; *) script=session-start ;; esac
  printf '{"cwd":"%s","hook_event_name":"%s","agent_type":"%s","source":"%s","session_id":"kinds"}\n' "$case_dir/project" "${kind%%:*}" "${kind#*:}" clear |
    (cd "$case_dir/project" && env -i PATH="$case_dir/bin:$case_path" HOME="$case_dir/home" \
      PLUGIN_DATA="$case_dir/data" sh "$case_dir/plugin/scripts/$script" codex) > "$case_dir/out"
  check "Codex: ${kind%%:*} answers with its own event name" \
    contains "$(cat "$case_dir/out")" "\"hookEventName\":\"${kind%%:*}\",\"additionalContext\":\"This repository keeps its decisions and verified fixes in hepos Brain (prod)."
done

new_case codex-repeated codex/hep
rm "$case_dir/bin/hep"
for attempt in first repeated; do
  printf '{"source":"startup","session_id":"sample-session"}\n' |
    env -i PATH="$case_dir/bin:$case_path" HOME="$case_dir/home" \
      PLUGIN_DATA="$case_dir/data" sh "$case_dir/plugin/scripts/session-start" codex > "$case_dir/out"
  read_context
  if [ "$attempt" = first ]; then
    check 'Codex: the actual startup still gets CLI recovery' contains "$context" '$hep:setup'
  else
    check 'Codex: no CLI reminder when startup itself repeats' eq "$context" ''
  fi
done

new_case codex-other-harnesses codex/hep
codex_status prod "$claude_code_install,$pi_install"
run_codex_hook
check 'Codex: Claude Code and Pi Gateway installs are not Setup for Codex' \
  contains "$context" 'hepos models are not set up in Codex. They are optional: hepm'"'"'s tools work without them. $hep:setup adds them.'
run_codex_hook
check 'Codex, for hepm alone: the missing Gateway is said once, not at every session' eq "$context" ''

new_case codex-set-up codex/hep
codex_status prod "$codex_install"
codex_status qa "$codex_install"
run_codex_hook
check 'Codex set up: says nothing' eq "$context" ''
check 'Codex: no private status retained in PLUGIN_DATA' [ ! -e "$case_dir/data/status-prod.json" ]
sleep 0.3
check 'Codex: never a Model refresh' eq "$(calls 'models-only')" 0
check 'Codex: never reads the other environment'"'"'s status' eq "$(calls '^status --json --env qa$')" 0

new_case codex-no-data codex/hep
codex_status prod "$claude_code_install"
env -i PATH="$case_dir/bin:$case_path" HOME="$case_dir/home" FAKE_HEP="$case_dir/fake" \
  sh -c 'cd "$1" && exec sh "$2/scripts/session-start" codex' sh "$case_dir/project" "$case_dir/plugin" \
  < /dev/null > "$case_dir/out" 2> "$case_dir/err"
check 'Codex without PLUGIN_DATA: exits 0 and says nothing' eq "$?:$(cat "$case_dir/out")" '0:'

new_case codex-qa codex/hep-qa
codex_status qa "$pi_install"
run_codex_hook
check 'Codex hep-qa: Setup line names QA and $hep-qa:setup' \
  contains "$context" 'hepos QA models are not set up in Codex. They are optional: hepm'"'"'s tools work without them. $hep-qa:setup adds them.'

new_case codex-brain codex/hep
codex_status prod "$codex_install"
git init -q "$case_dir/project"
project=$(cd "$case_dir/project" && pwd -P)
run_codex_hook
check 'Codex Brain offer: uses $hep:brain-init' contains "$context" '$hep:brain-init sets it up.'
check 'Codex Brain offer: omits the private repository path' lacks "$context" "$project"
run_codex_hook
check 'Codex Brain offer: once' eq "$context" ''

new_case codex-update codex/hep
codex_status prod "$codex_install"
git init -q "$case_dir/source"
git -C "$case_dir/source" commit -q --allow-empty -m release
git -C "$case_dir/source" tag hep--v9.0.0
set_manifest version 0.1.0
git clone -q --bare "$case_dir/source" "$case_dir/remote.git"
run_codex_hook
check 'Codex: detached release check' wait_for_update "$case_dir/data"
run_codex_hook
check 'Codex Update notice: Codex shows it to the person, with how Codex upgrades the plugin' \
  eq "$shown" 'Version 9.0.0 of the hepos plugin is out; this session runs 0.1.0. To update, run codex plugin marketplace upgrade hepos in a terminal, then restart Codex.'
check 'Codex Update notice: not also for the agent to pass on' eq "$context" ''
for scope in "$case_dir/data"/startup-*; do :; done
printf '%s 9.0.0 v0.2.0\n' "$(date +%s)" > "$scope/updates"
echo 'project: shop' > "$case_dir/project/.brain.yaml"
git init -q "$case_dir/project"
run_codex_hook
check 'Codex Update notice: once per release, beside what the agent hears' \
  eq "$shown:$(contains "$context" 'brain_recall with project shop' && lacks "$context" 'does not see these notices' && echo ok)" \
  'hep v0.2.0 is out. How to update it: https://github.com/hepdevorg/hep-cli#install:ok'
check 'Codex Brain line: hepm can miss the first step of a session, so look again before the shell' \
  contains "$context" 'when the tool is missing they go on and look for it again at the next step. If it stays missing they ask for network access and run this in a shell'

new_case codex-exec codex/hep
rm "$case_dir/bin/hep"
printf '{"timestamp":"2026-12-23T14:30:59Z","type":"session_meta","payload":{"originator":"codex_exec","source":"exec"}}\n' > "$case_dir/exec.jsonl"
printf '{"timestamp":"2026-12-23T14:30:59Z","type":"session_meta","payload":{"originator":"codex-tui","source":"cli"}}\n' > "$case_dir/tui.jsonl"
run_codex_hook "{\"session_id\":\"a\",\"transcript_path\":\"$case_dir/exec.jsonl\",\"source\":\"startup\"}"
check 'codex exec: hears no notice, which could end up in its answer' eq "$status:$context" '0:'
run_codex_hook "{\"session_id\":\"b\",\"transcript_path\":\"$case_dir/tui.jsonl\",\"source\":\"startup\"}"
check 'codex exec uses no notice up: the next session with a person has it' contains "$context" 'is not installed'

new_case codex-ended codex/hep
sign_in_ended prod "$codex_install"
run_codex_hook
check 'Codex with a sign-in of its own: hep'"'"'s ended one is not its problem' eq "$shown:$context" ':'
sign_in_ended prod "$(printf '%s' "$codex_install" | sed 's/"by":"codex"/"by":"hep"/')"
run_codex_hook
check 'Codex before 0.166, on hep'"'"'s sign-in: the person sees that it has ended' contains "$shown" 'run `hep login --env prod` in a terminal.'

exit "$failed"
