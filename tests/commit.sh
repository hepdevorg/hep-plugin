#!/bin/sh
# The suggestion after a `git commit`: scripts/commit as each harness's hook runs it.
# shellcheck source=tests/lib disable=SC2016 # $hep:hepos-brain is how Codex mentions a skill
. "$(dirname -- "$0")/lib"

committed() { # committed <harness argument, or ''> <JSON fields>: runs the hook; prints its text
  printf '{"cwd":"%s","tool_name":"Bash",%s}\n' "$case_dir/project" "$2" |
    env -i PATH="$case_dir/bin:$case_path" HOME="$case_dir/home" FAKE_HEP="$case_dir/fake" \
      CLAUDE_PLUGIN_DATA="$case_dir/data" PLUGIN_DATA="$case_dir/data" COPILOT_PLUGIN_DATA="$case_dir/data" \
      sh "$case_dir/plugin/scripts/commit" ${1:+"$1"} > "$case_dir/out"
  "$python" -c '
import json, sys
text = sys.stdin.read()
if text:
    out = json.loads(text)
    if sys.argv[1] != "copilot":
        out = out["hookSpecificOutput"]
        assert out.pop("hookEventName") == "PostToolUse"
    assert list(out) == ["additionalContext"]
    print(out["additionalContext"])' "$1" < "$case_dir/out"
}
commit() { git -C "$case_dir/project" commit -q --allow-empty -m "$1"; }
command='"tool_input":{"command":"git commit -m one"}'

new_case commit
git init -q "$case_dir/project"
commit one
check 'commit: nothing in a repository without .brain.yaml' eq "$(committed '' "\"session_id\":\"s1\",$command,\"duration_ms\":20")" ''
echo 'enabled: false' > "$case_dir/project/.brain.yaml"
check 'commit: nothing where Brain is turned off' eq "$(committed '' "\"session_id\":\"s1\",$command,\"duration_ms\":60000")" ''
: > "$case_dir/project/.brain.yaml"
check 'commit: nothing to a subagent, which cannot ask' \
  eq "$(committed '' "\"session_id\":\"s1\",\"agent_id\":\"a1\",$command,\"duration_ms\":20")" ''
check 'commit: nothing for another command' \
  eq "$(committed '' '"session_id":"s1","tool_input":{"command":"git status"},"duration_ms":20')" ''
GIT_COMMITTER_DATE="@$(($(date +%s) - 60)) +0000" commit older
check 'commit: nothing when the command made no commit' eq "$(committed '' "\"session_id\":\"s1\",$command,\"duration_ms\":20")" ''
text=$(committed '' "\"session_id\":\"s1\",$command,\"duration_ms\":60000")
check 'commit: a commit made while the command ran suggests the offer' contains "$text" 'offer the user to capture it with /hep:hepos-brain'
check 'commit: says nothing is captured without consent' contains "$text" 'Nothing is captured unless the user agrees'
commit two
check 'commit: once per session' eq "$(committed '' "\"session_id\":\"s1\",$command,\"duration_ms\":20")" ''
check 'commit: again in another session' contains "$(committed '' "\"session_id\":\"s2\",$command,\"duration_ms\":20")" 'hepos Brain'
check 'commit: a session name cannot leave the state directory' \
  eq "$(committed '' "\"session_id\":\"../s3\",$command,\"duration_ms\":20")" ''
check 'commit: never runs hep' test ! -e "$case_dir/fake/calls"
check 'commit: runs only for git commit in Claude Code' eq "$("$python" -c '
import json, sys
print([h["if"] for g in json.load(open(sys.argv[1]))["hooks"]["PostToolUse"] if g["matcher"] == "Bash" for h in g["hooks"]])
' "$case_dir/plugin/hooks/hooks.json")" "['Bash(git commit *)', 'Bash(git -C * commit *)', 'Bash(git -c * commit *)']"

# dash's ${input#*…} is quadratic: 200 KB of output would take longer than the hook may.
"$python" -c 'print("git commit " + "x" * 200000, end="")' > "$work/long"
long() { # long <harness argument, or ''> <JSON fields>: sets text to the note, or to SLOW after a second
  started=$(now_ms)
  text=$(committed "$1" "$2")
  [ "$(($(now_ms) - started))" -lt 1000 ] || text="SLOW: $(($(now_ms) - started)) ms"
}
new_case commit-long
git init -q "$case_dir/project"
: > "$case_dir/project/.brain.yaml"
commit one
long '' "\"session_id\":\"s1\",$command,\"tool_response\":{\"stdout\":\"$(cat "$work/long")\"},\"duration_ms\":20"
check 'commit: 200 KB of output does not delay the note' contains "$text" 'capture it with /hep:hepos-brain'

for harness in codex copilot; do
  case $harness in
    codex) session='"session_id":"s1"' skill='$hep:hepos-brain' ;;
    copilot) session='"sessionId":"s1"' skill='/hep:hep-brain' ;;
  esac
  new_case "commit-$harness" "$harness/hep"
  git init -q "$case_dir/project"
  : > "$case_dir/project/.brain.yaml"
  commit one
  check "commit ($harness): nothing when the output names no new commit, as after a failure" \
    eq "$(committed "$harness" "$session,$command,\"tool_response\":\"nothing to commit\"")" ''
  check "commit ($harness): nothing after a quiet commit, which a quiet failure looks like" \
    eq "$(committed "$harness" "$session,\"tool_input\":{\"command\":\"git commit -qm one\"},\"tool_response\":\"\"")" ''
  sha=$(git -C "$case_dir/project" rev-parse --short HEAD)
  text=$(committed "$harness" "$session,$command,\"tool_response\":\"[main (root-commit) $sha] one\\\\n\"")
  check "commit ($harness): suggests its own skill" contains "$text" "capture it with $skill"
  long "$harness" "$(echo "$session" | sed 's/s1/s2/'),$command,\"tool_response\":\"[main $sha] one\\\\n$(cat "$work/long")\""
  check "commit ($harness): 200 KB of output does not delay the note" contains "$text" "capture it with $skill"
  long "$harness" "$(echo "$session" | sed 's/s1/s2/'),$command,\"tool_response\":\"$(cat "$work/long")\""
  check "commit ($harness): nor a later command" eq "$text" ''
done

exit "$failed"
