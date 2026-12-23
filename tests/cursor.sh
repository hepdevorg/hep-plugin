#!/bin/sh
# Run the packaged Cursor hook from the plugin directory. Cursor sends the
# primary workspace first, not in cwd, and accepts additional_context on stdout.
# shellcheck source=tests/lib
. "$(dirname -- "$0")/lib"

session=0
run_cursor() { # run_cursor [workspace root ...]
  session=$((session + 1))
  "$python" - "session-$session" "$@" > "$case_dir/in" <<'EOF'
import json, os, sys
print(json.dumps({"hook_event_name": "sessionStart", "conversation_id": sys.argv[1],
                  "session_id": sys.argv[1], "workspace_roots": sys.argv[2:], "is_background_agent": "BACKGROUND" in os.environ}))
EOF
  hook=$("$python" -c 'import json, sys; item, = json.load(sys.stdin)["hooks"]["sessionStart"]; print(item["command"])' \
    < "$case_dir/plugin/hooks/hooks.json") || exit 1
  (
    cd "$case_dir/plugin" || exit 1
    env -i PATH="$case_dir/bin:$case_path" HOME="$case_dir/home" FAKE_HEP="$case_dir/fake" \
      XDG_STATE_HOME="$case_dir/state" CURSOR_PLUGIN_ROOT="$case_dir/plugin" CLAUDE_PLUGIN_ROOT="$case_dir/plugin" \
      sh -c "$hook" < "$case_dir/in" > "$case_dir/out" 2> "$case_dir/err"
  )
  status=$?
  context=$("$python" - "$case_dir/out" <<'EOF'
import json, sys
with open(sys.argv[1]) as stream:
    reply = json.load(stream)
if reply != {}:
    assert list(reply) == ["additional_context"] and isinstance(reply["additional_context"], str)
    print(reply["additional_context"])
EOF
  ) || context=INVALID
}

new_case 'cursor missing' cursor/hep
rm "$case_dir/bin/hep"
BACKGROUND=1
export BACKGROUND
run_cursor "$case_dir/project"
unset BACKGROUND
check 'Cursor, a background agent: hears no notice and uses none up' eq "$status:$context" '0:'
run_cursor "$case_dir/project"
check 'Cursor CLI: missing hep does not block startup' eq "$status" 0
check 'Cursor CLI: offers the plugin skill even from a path with spaces' \
  contains "$context" 'is not installed. It is optional: hepm'"'"'s tools work without it. /hep-setup installs it for Brain in repositories.'

new_case cursor-qa cursor/hep-qa
signed_out qa
signed_in prod
run_cursor "$case_dir/project"
check 'Cursor CLI: a prod session cannot hide a signed-out QA session' \
  contains "$context" 'is signed out. It is optional: hepm'"'"'s tools have their own sign-in. /hep-qa-setup signs hep in'
check 'Cursor CLI: QA does not inspect prod credentials' eq "$(calls '^status --json --env prod$')" 0

new_case cursor-roots cursor/hep
signed_in prod
git init -q "$case_dir/plugin"
git init -q "$case_dir/another repo"
run_cursor
check 'Cursor CLI: no workspace means no Brain offer for the plugin checkout' eq "$status:$context" '0:'
run_cursor "$case_dir/project" "$case_dir/another repo"
check 'Cursor CLI: no Gateway install required and no offer for a secondary repository' eq "$status:$context" '0:'
run_cursor "$case_dir/another repo" "$case_dir/project"
check 'Cursor CLI: offers Brain for the first workspace' contains "$context" 'It is optional. /hep-brain-init sets it up.'
check 'Cursor CLI: keeps repository paths private' lacks "$context" "$case_dir"
run_cursor "$case_dir/another repo"
check 'Cursor CLI: offers Brain once per repository' eq "$context" ''
check 'Cursor CLI: never tries to refresh Gateway models' eq "$(calls 'models-only')" 0

new_case cursor-update cursor/hep
signed_in prod
git init -q "$case_dir/source"
git -C "$case_dir/source" commit -q --allow-empty -m release
git -C "$case_dir/source" tag hep--v9.0.0
set_manifest version 0.1.0
git clone -q --bare "$case_dir/source" "$case_dir/remote.git"
run_cursor "$case_dir/project"
check 'Cursor CLI: detached release check uses host-local state' wait_for_update "$case_dir/state/hep-plugin/cursor-hep"
run_cursor "$case_dir/project"
check 'Cursor CLI: update notice compares the installed Cursor manifest with the latest release' \
  contains "$context" 'Version 9.0.0 of the hepos plugin is out; this session runs 0.1.0.'

exit "$failed"
