#!/bin/sh
# The session-start hook: hep missing, Setup missing and the Model refresh.
# shellcheck source=tests/lib disable=SC2016 # backticks are Markdown
. "$(dirname -- "$0")/lib"

# --- hep missing --------------------------------------------------------------

new_case missing
rm "$case_dir/bin/hep"
run_hook
check 'hep missing: the hook exits 0' eq "$status" 0
check 'hep missing: one notice, and the word to pass it on' eq "$(lines "$context")" 2
check 'hep missing: the line offers /hep:setup' contains "$context" 'hep, the hepos command, is not installed. It is optional: hepm'"'"'s tools work without it. /hep:setup installs it for hepos models and Brain in repositories.'
run_hook
check 'hep missing: not again at the next start' eq "$context" ''
rm "$case_dir/data"/told-*
git init -q "$case_dir/project"
echo 'project: shop' > "$case_dir/project/.brain.yaml"
run_hook_with CLAUDE_CODE_SESSION_ATTENDED=0 CLAUDE_CODE_ENTRYPOINT=sdk-cli
check 'claude -p: hears the Brain line, but no notice, which could end up in its answer' eq \
  "$shown:$(contains "$context" 'brain_recall' && lacks "$context" 'not installed' && lacks "$context" 'these notices' && echo ok)" ':ok'
run_hook_with CLAUDE_CODE_ENTRYPOINT=sdk-cli
check 'claude -p of an older Claude Code: neither' lacks "$context" 'not installed'
run_hook_with CLAUDE_CODE_SESSION_ATTENDED=0 CLAUDE_CODE_ENTRYPOINT=cli
check 'a background session: its agent gets no notice to pass on' lacks "$context" 'not installed'
run_hook_with CLAUDE_CODE_SESSION_ATTENDED=1
check 'claude -p uses no notice up: the next session with a person has it' contains "$context" 'is not installed'
check 'a notice asks the agent to stay out of answers with a set format' contains "$context" 'not in an unattended run or an answer in a set format'

new_case local-bin
mkdir -p "$case_dir/home/.local/bin"
mv "$case_dir/bin/hep" "$case_dir/home/.local/bin/hep"
set_up prod
run_hook
check 'hep in ~/.local/bin but not on PATH: the hook uses it' eq "$context" ''

# --- Setup missing -------------------------------------------------------------

new_case setup-missing
not_set_up prod
run_hook
check 'Setup missing: the hook exits 0' eq "$status" 0
check 'Setup missing: the Gateway is optional, a hepm install is independent' contains "$context" 'hepos models are not set up in Claude Code. They are optional: hepm'"'"'s tools work without them. /hep:setup adds them.'
check 'Setup missing: hep status is asked for the Plugin environment' eq "$(calls '^status --json --env prod$')" 1
sleep 0.3
check 'Setup missing: no Model refresh' eq "$(calls 'models-only')" 0

new_case unknown-status
run_hook
check 'hep status failing: no Setup line from a guess' lacks "$context" '/hep:setup'
check 'hep status failing: unknown with a terminal recovery' contains "$context" 'hep could not check the setup of hepos in Claude Code.'
new_case unknown-environment
status_json qa "$claude_code_install" > "$case_dir/fake/status-prod.json"
run_hook
check 'wrong-environment status is not authoritative' contains "$context" 'hep could not check'
new_case unknown-shape
printf '{"gateway":{"env":"prod","session":{}}}\n' > "$case_dir/fake/status-prod.json"
run_hook
check 'unsupported status shape does not imply missing setup' contains "$context" 'hep could not check'

new_case session-failure
status_json prod "$claude_code_install" | sed 's/"subject":/"error":"private diagnostic","subject":/' > "$case_dir/fake/status-prod.json"
not_set_up qa
git init -q "$case_dir/project"
run_hook
check 'failed session check: no Brain offer' lacks "$context" 'brain-init'
check 'failed session check: no raw response' lacks "$context" 'private diagnostic'
check 'failed session check: no settings refresh' eq "$(calls 'models-only')" 0
check 'failed session check: status remains unknown' contains "$context" 'hep could not check'

# --- Set up: Model refresh ---------------------------------------------------------

new_case refresh
set_up prod
not_set_up qa
mv "$case_dir/bin/hep" "$case_dir/bin/hep-base"
cat > "$case_dir/bin/hep" <<'EOF'
#!/bin/sh
if [ "$1" = install ]; then
  echo "$*" >> "$FAKE_HEP/calls"
  if [ -e "$FAKE_HEP/timeout" ]; then
    echo 'Gateway timeout' >&2
  else
    echo 'Models are current.'
  fi
  exit 0
fi
exec hep-base "$@"
EOF
chmod +x "$case_dir/bin/hep"
: > "$case_dir/fake/timeout"
run_hook
check 'set up: the hook says nothing' eq "$context" ''
check 'Model refresh: runs the --models-only install for the Plugin environment' \
  wait_for_calls 1 '^install gateway --harness claude-code --env prod --models-only$'
check 'Model refresh: updates can finish while the hook runs independently' wait_for_update "$case_dir/data"
for scope in "$case_dir/data"/startup-*; do :; done
check 'Model refresh: a zero-exit timeout did not record success' [ ! -e "$scope/models-refreshed" ]
rm "$case_dir/fake/timeout" "$scope/refresh-attempt"
run_hook
check 'Model refresh: a failed attempt does not block a later refresh' wait_for_calls 2 'models-only'
n=0
while [ ! -s "$scope/models-refreshed" ] && [ "$n" -lt 30 ]; do
  sleep 0.1
  n=$((n + 1))
done
check 'Model refresh: completed refresh recorded' [ -s "$scope/models-refreshed" ]
rm "$scope/refresh-attempt"
run_hook
check 'Model refresh: not again within 6 h' eq "$(calls 'models-only')" 2
echo $(($(date +%s) - 21601)) > "$scope/models-refreshed"
run_hook
check 'Model refresh: again once 6 h passed' wait_for_calls 3 'models-only'

# --- The panel's Model refresh -----------------------------------------------------

models_now() { # models_now: as Claude Code's panel runs it; sets status
  env -i PATH="$case_dir/bin:$case_path" HOME="$case_dir/home" FAKE_HEP="$case_dir/fake" CLAUDE_PLUGIN_DATA="$case_dir/data" \
    sh "$case_dir/plugin/scripts/session-start" claude-code models < /dev/null > "$case_dir/out" 2>&1
  status=$?
}
panel_case() { # panel_case <name>: set up in prod only, with a hep that takes 0.5 s for the models
  new_case "$1"
  set_up prod
  not_set_up qa
  mv "$case_dir/bin/hep" "$case_dir/bin/hep-base"
  cat > "$case_dir/bin/hep" <<'EOF'
#!/bin/sh
[ "$1" = install ] || exec hep-base "$@"
echo "$*" >> "$FAKE_HEP/calls"
mkdir "$FAKE_HEP/running" || echo both >> "$FAKE_HEP/overlap"
sleep 0.5
rmdir "$FAKE_HEP/running"
[ -e "$FAKE_HEP/refused" ] && exit 4
[ -e "$FAKE_HEP/timeout" ] && { echo 'Gateway timeout' >&2; exit 0; }
echo 'Models are current.'
EOF
  chmod +x "$case_dir/bin/hep"
}

panel_case panel-refresh
models_now
check 'panel: hep refreshes the models, never with --force' eq "$status:$(grep install "$case_dir/fake/calls")" '0:install gateway --harness claude-code --env prod --models-only'
check 'panel: says nothing, and ends when hep has' eq "$(cat "$case_dir/out"):$(ls -d "$case_dir/fake/running" 2>/dev/null)" ':'
models_now
check 'panel: again at once, whatever the last 6 h had' eq "$(calls 'models-only')" 2
run_hook
sleep 0.3
check 'panel: the next session start needs no refresh of its own' eq "$(calls 'models-only')" 2
models_now &
first=$!
wait_for_calls 3 'models-only'
models_now
check 'panel: two at once are one refresh, and both end after it' eq "$status:$(calls 'models-only'):$(ls -d "$case_dir/fake/running" 2>/dev/null)" '0:3:'
wait "$first"
: > "$case_dir/fake/timeout"
models_now
check 'panel: without an answer of the Gateway it has failed, whatever exit code hep has' eq "$status:$(calls 'models-only')" 4:4
rm "$case_dir/fake/timeout"
: > "$case_dir/fake/refused"
(models_now; exit "$status") &
first=$!
wait_for_calls 5 'models-only'
models_now
check 'panel: one that waited for a refusal has failed too' eq "$status:$(calls 'models-only')" 4:5
wait "$first"
check 'panel: a refusal of hep has failed' eq "$?" 4
rm "$case_dir/fake/refused"
models_now
check 'panel: a refusal of hep does not keep the next one from running' eq "$status:$(calls 'models-only')" 0:6
check 'panel: never two at a time' [ ! -e "$case_dir/fake/overlap" ]

not_refreshed() { # not_refreshed <description>: hep may not write the models now
  models_now
  check "panel: no refresh $1" eq "$status:$(calls 'models-only')" 3:0
}
panel_case panel-refused
set_up qa
not_refreshed 'while the other environment is set up too'
not_set_up qa
status_json prod "$(printf '%s' "$claude_code_install" | sed 's/"drift":\[\]/"drift":["settings.json"]/')" > "$case_dir/fake/status-prod.json"
not_refreshed 'over settings changed by hand'
status_json prod "$(printf '%s' "$claude_code_install" | sed 's/"auth":"login"/"auth":"key"/')" > "$case_dir/fake/status-prod.json"
not_refreshed 'in key mode'
sign_in_ended prod "$claude_code_install"
not_refreshed 'after the sign-in ended'
not_set_up prod
not_refreshed 'without an install'
set_up prod
rm "$case_dir/fake/status-qa.json"
not_refreshed 'while the other environment is unknown'
rm "$case_dir/bin/hep"
not_refreshed 'without hep'

# --- Set up: hep's sign-in ended ----------------------------------------------------

new_case signed-out
status_json prod "$claude_code_install" | sed 's/"signed_in":true},"env"/"signed_in":false},"env"/' > "$case_dir/fake/status-prod.json"
not_set_up qa
run_hook
ended='hepos models in Claude Code do not work: they use hep'"'"'s sign-in, which has ended. To sign in again, run `hep login --env prod` in a terminal.'
check 'hep signed out: Claude Code shows the person the one command that helps' eq "$shown" "$ended"
check 'hep signed out: not left to an agent whose model needs that sign-in' eq "$context" ''
run_hook
check 'hep signed out: again at every start until it is fixed' eq "$shown" "$ended"
sign_in_ended prod "$claude_code_install"
run_hook
check 'an ended sign-in, which hep reports with an error, is no failed check' eq "$shown:$context" "$ended:"
run_hook_with CLAUDE_CODE_SESSION_ATTENDED=0 CLAUDE_CODE_ENTRYPOINT=sdk-cli
check 'claude -p: no notice' eq "$shown:$context" ':'
run_hook_with CLAUDE_CODE_SESSION_ATTENDED=0 CLAUDE_CODE_ENTRYPOINT=cli
check 'a background session, which a person can be in: Claude Code still shows it' eq "$shown" "$ended"
: > "$case_dir/fake/slow"
run_hook
wait_for_status "$case_dir/data"
run_hook
check 'an ended sign-in from an earlier answer: says how old that is and allows for a sign-in since' eq "$shown" \
  'hep'"'"'s sign-in, which hepos models in Claude Code use, had ended when last checked, 1 min ago. If you have not signed in since, run `hep login --env prod` in a terminal.'
wait_for_status "$case_dir/data"
for answer in "$case_dir/data"/status-prod-*; do :; done
sed "s/^[0-9]*/$(($(date +%s) + 7200))/" "$answer" > "$case_dir/later" && cp "$case_dir/later" "$answer"
run_hook
check 'an answer from the future, after the clock was set back, is none' eq "$shown" ''
wait_for_status "$case_dir/data"
rm "$case_dir/fake/slow"
check 'hep signed out: no automatic refresh' eq "$(calls 'models-only')" 0

new_case signed-out-key-mode
key_install=$(printf '%s' "$claude_code_install" | sed 's/"auth":"login"/"auth":"key"/')
status_json prod "$key_install" | sed 's/"signed_in":true},"env"/"signed_in":false},"env"/' > "$case_dir/fake/status-prod.json"
not_set_up qa
run_hook
check 'hep signed out, Claude Code in key mode: no sign-in warning, its key needs none' \
  lacks "$context" 'hep login'
status_json prod "$key_install" > "$case_dir/fake/status-prod.json"
run_hook
check 'Model refresh: no automatic write in key mode even when hep is signed in' eq "$(calls 'models-only')" 0

new_case refresh-other-old
signed_out prod "$claude_code_install"
not_set_up qa
run_hook
set_up prod
set_up qa
: > "$case_dir/fake/slow-qa"
run_hook
sleep 0.3
check 'Model refresh: not on an old answer that the other environment is not set up' eq "$(calls 'models-only')" 0
wait_for_status "$case_dir/data"

new_case refresh-other-unknown
set_up prod
run_hook
sleep 0.3
check 'Model refresh: not while the other environment'"'"'s status is unknown' eq "$(calls 'models-only')" 0

exit "$failed"
