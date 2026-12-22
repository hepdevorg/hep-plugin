#!/bin/sh
# No hook command may block its harness: exit 2 blocks a prompt or a tool call, and dash exits 2
# for a script it cannot open. Runs every command of each hooks.json as the harness does.
# shellcheck source=tests/lib
. "$(dirname -- "$0")/lib"

generated_tree
for harness in plugins codex copilot cursor; do
  for plugin in hep hep-qa; do
    check "$harness/$plugin: no hook command fails or speaks without its script" \
      env -i PATH="$system_path" HOME="$work" "$python" - "$tree/$harness/$plugin" "$work/broken" <<'EOF'
import json, os, shutil, subprocess, sys
source, copy = sys.argv[1:]
paths = ("hooks/hooks.json", "com.github.copilot/hooks/hooks.json")
events = json.load(open(next(p for p in (f"{source}/{q}" for q in paths) if os.path.exists(p))))["hooks"]
commands = [h for groups in events.values() for g in groups for h in g.get("hooks", [g])]
assert len(commands) >= len(events) >= 1
env = {name: copy for name in ("PLUGIN_ROOT", "CLAUDE_PLUGIN_ROOT", "COPILOT_PLUGIN_ROOT", "CURSOR_PLUGIN_ROOT")}

def empty(path): os.remove(path)
def directory(path): os.remove(path); os.mkdir(path)
def unreadable(path): os.chmod(path, 0)
def failing(path): open(path, "w").write("exit 2\n")
def truncated(path): open(path, "w").write("case x in\n")
for damage in (empty, directory, unreadable, failing, truncated, None):
    shutil.rmtree(copy, ignore_errors=True)
    if damage:
        shutil.copytree(source, copy)
        for name in os.listdir(f"{copy}/scripts"):
            damage(f"{copy}/scripts/{name}")
    for hook in commands:
        argv = [hook["command"], *(a.replace("${CLAUDE_PLUGIN_ROOT}", copy) for a in hook["args"])] if "args" in hook \
            else ["sh", "-c", hook.get("bash") or hook["command"]]
        run = subprocess.run(argv, input='{"cwd":"/"}', capture_output=True, text=True, env={**os.environ, **env})
        assert (run.returncode, run.stdout) == (0, ""), (damage and damage.__name__, argv, run)
EOF
  done
done

exit "$failed"
