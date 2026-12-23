#!/bin/sh
# The session-start hook: the Update notice and offline.
# shellcheck source=tests/lib
. "$(dirname -- "$0")/lib"

# --- Update notice ---------------------------------------------------------------------

make_remote() { # make_remote <tag...>: the plugin's repository, with these tags
  git init -q "$case_dir/source"
  git -C "$case_dir/source" commit -q --allow-empty -m release
  for tag in "$@"; do git -C "$case_dir/source" tag "$tag"; done
  git clone -q --bare "$case_dir/source" "$case_dir/remote.git"
}
upgrade_command='untrusted program --secret'

new_case update
set_up prod
set_manifest version 0.1.0
make_remote hep--v0.1.0 hep--v0.2.0 hep--v0.10.0 hep--v1.0.0-rc.1 hep-qa--v9.9.9
"$python" - "$case_dir/fake/version.json" "$upgrade_command" <<'EOF'
import json, sys
json.dump({"version": "v0.1.4", "go": "go1.27.3", "platform": "linux/amd64", "latest": "v0.2.0",
           "update_available": True, "upgrade_command": sys.argv[2]}, open(sys.argv[1], "w"), separators=(",", ":"))
EOF
run_hook
check 'Update notice: cold start does not await release discovery' eq "$shown$context" ''
check 'Update notice: detached discovery publishes a result' wait_for_update "$case_dir/data"
run_hook_with CLAUDE_CODE_SESSION_ATTENDED=0 CLAUDE_CODE_ENTRYPOINT=cli
check 'Update notice: shown in a background session, which uses it up for nobody' contains "$shown" 'Version 0.10.0'
run_hook
check 'Update notice: the newest hep--vX.Y.Z tag, compared as numbers' \
  contains "$shown" 'Version 0.10.0 of the hepos plugin is out; this session runs 0.1.0. To update, run git -C ~/.claude/plugins/marketplaces/hepos pull --ff-only && claude plugin update hep@hepos in a terminal, then /reload-plugins.'
check 'Update notice: release version with trusted instructions' \
  contains "$shown" 'hep v0.2.0 is out. How to update it: https://github.com/hepdevorg/hep-cli#install'
check 'Update notice: never give a subprocess command to the model' lacks "$shown$context" "$upgrade_command"
check 'Update notice: hep version --json --check runs without --env' eq "$(calls '^version --json --check$')" 1
run_hook
check 'Update notice: once per release' eq "$shown$context" ''
check 'update check: at most once a day' eq "$(calls '^version')" 1
for scope in "$case_dir/data"/startup-*; do :; done
printf '%s 0.11.0 v0.2.0\n' "$(date +%s)" > "$scope/updates"
run_hook
check 'Update notice: the next release is news, the one already told is not' \
  eq "$(contains "$shown" 'Version 0.11.0' && lacks "$shown" 'v0.2.0' && echo ok)" ok
set_up_in_own() { # set_up_in_own: a session with a configuration directory of its own; it learns of a release at the first start
  run_hook_with CLAUDE_CONFIG_DIR="$case_dir/own"
  wait_for_update "$case_dir/data" 2
  run_hook_with CLAUDE_CONFIG_DIR="$case_dir/own"
}
rm -f "$case_dir/data"/told-*
set_up_in_own
# shellcheck disable=SC2016 # as the person's shell gets it
check 'Update notice: with CLAUDE_CONFIG_DIR the command names it' \
  contains "$shown" 'run git -C ${CLAUDE_CONFIG_DIR:-~/.claude}/plugins/marketplaces/hepos pull --ff-only && claude plugin update hep@hepos in a terminal'

new_case current
set_up prod
set_manifest version 0.1.0
make_remote hep--v0.1.0 hep--v0.0.9
run_hook
check 'current: detached discovery' wait_for_update "$case_dir/data"
run_hook
check 'no Update notice when no release is newer' eq "$shown$context" ''

new_case qa-unversioned hep-qa
set_up qa
make_remote hep-qa--v9.9.9
run_hook
check 'hep-qa: CLI discovery only' wait_for_update "$case_dir/data"
run_hook
check 'hep-qa (no version): no plugin Update notice' lacks "$shown$context" 'release'
check 'hep-qa (no version): no plugin release found' lacks "$(cat "$case_dir/data"/startup-*/updates)" '9.9.9'

new_case ssh-remote
set_up prod
cat > "$case_dir/bin/ssh" <<'EOF'
#!/bin/sh
printf 'args=%s askpass=%s\n' "$*" "${SSH_ASKPASS_REQUIRE:-}" >> "$FAKE_HEP/ssh"
exit 255
EOF
chmod +x "$case_dir/bin/ssh"
set_manifest repository 'ssh://git@example.invalid/hepdevorg/hep-plugin.git'
run_hook
check 'SSH: the plugin check finished without asking for credentials' wait_for_update "$case_dir/data"
ssh_call=$(cat "$case_dir/fake/ssh" 2>/dev/null)
check 'release check over ssh: ssh never prompts (BatchMode)' contains "$ssh_call" '-o BatchMode=yes'
check 'release check over ssh: no askpass program' contains "$ssh_call" 'askpass=never'


new_case offline
set_up prod
set_manifest repository "file://$case_dir/no-such-repository.git"
rm "$case_dir/fake/version.json"
run_hook
check 'offline: the hook exits 0' eq "$status" 0
check 'offline: no Update notice and no error text' eq "$shown$context" ''
check 'offline: the hook writes nothing to stdout but JSON' eq "$(cat "$case_dir/out")" ''

new_case stale
set_up prod
make_remote hep--v9.9.9
run_hook
check 'stale: initial discovery' wait_for_update "$case_dir/data"
for scope in "$case_dir/data"/startup-*; do :; done
printf '1 9.9.9 v9.9.9\n' > "$scope/updates"
echo 1 > "$scope/update-attempt"
rm -r "$case_dir/remote.git"
printf '{"version":"v0.1.4","latest":null,"update_available":false}\n' > "$case_dir/fake/version.json"
run_hook
check 'expired release evidence cannot produce a notice' eq "$shown$context" ''
check 'offline discovery still starts' wait_for_calls 2 '^version'
run_hook
check 'offline recheck must not extend old release evidence' eq "$shown$context" ''

new_case switched
set_up prod
make_remote hep--v9.9.9
run_hook
check 'switch: initial discovery' wait_for_update "$case_dir/data"
status_json prod "$claude_code_install" | sed 's/workspace-a/workspace-b/' > "$case_dir/fake/status-prod.json"
run_hook
check 'no pending notice from the previous workspace' eq "$shown$context" ''
check 'independent discovery in the new workspace' wait_for_update "$case_dir/data" 2
rm "$case_dir/fake/status-prod.json"
run_hook
check 'no pending notice when current status is unavailable' lacks "$shown$context" 'release'

new_case replaced
set_up prod
git init -q "$case_dir/project"
printf '{"version":"v0.1.4","latest":"v0.2.0","update_available":true}\n' > "$case_dir/fake/version.json"
run_hook
check 'CLI replacement: initial Brain offer' contains "$context" '/hep:brain-init'
check 'CLI replacement: initial update discovery' wait_for_update "$case_dir/data"
cp "$case_dir/bin/hep" "$case_dir/bin/replacement"
mv "$case_dir/bin/replacement" "$case_dir/bin/hep"
printf '{"version":"v0.2.0","latest":"v0.2.0","update_available":false}\n' > "$case_dir/fake/version.json"
run_hook
check 'CLI replacement: no outdated release or duplicate Brain offer' eq "$context" ''

new_case slow-update
set_up prod
mv "$case_dir/bin/hep" "$case_dir/bin/hep-base"
cat > "$case_dir/bin/hep" <<'EOF'
#!/bin/sh
if [ "$1" = version ]; then
  echo 'version started' >> "$FAKE_HEP/calls"
  sleep 2
fi
exec hep-base "$@"
EOF
chmod +x "$case_dir/bin/hep"
run_hook
check "independent of the two-second version check (took ${elapsed_ms} ms)" [ "$elapsed_ms" -lt 1500 ]
check 'slow release check was actually launched' wait_for_calls 1 '^version started$'
check 'no error text from a slow version check' eq "$context" ''
check 'the detached check can finish after the hook exits' wait_for_update "$case_dir/data"

exit "$failed"
