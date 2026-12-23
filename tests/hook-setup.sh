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

# --- Set up: hep's sign-in ended ----------------------------------------------------

new_case signed-out
status_json prod "$claude_code_install" | sed 's/"signed_in":true},"env"/"signed_in":false},"env"/' > "$case_dir/fake/status-prod.json"
not_set_up qa
run_hook
check 'hep signed out: keep sign-in in a terminal' contains "$context" '`hep login --env prod` in the person'"'"'s own terminal signs in again.'
check 'hep signed out: never request codes in chat' lacks "$context" 'code'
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

new_case refresh-other-unknown
set_up prod
run_hook
sleep 0.3
check 'Model refresh: not while the other environment'"'"'s status is unknown' eq "$(calls 'models-only')" 0

exit "$failed"
