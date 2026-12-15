#!/bin/sh
# The session-start hook: the Update notice, offline, and the Plugin environment of hep and hep-qa.
# shellcheck source=tests/lib
. "$(dirname -- "$0")/lib"

# --- Update notice ---------------------------------------------------------------------

make_remote() { # make_remote <tag...>: the plugin's repository, with these tags
  git init -q "$case_dir/source"
  git -C "$case_dir/source" commit -q --allow-empty -m release
  for tag in "$@"; do git -C "$case_dir/source" tag "$tag"; done
  git clone -q --bare "$case_dir/source" "$case_dir/remote.git"
}
upgrade_command="curl -q --proto '=https' -fsSL https://github.com/hepdevorg/hep-cli/releases/latest/download/install.sh | sh -s \"v0.2.0\""

new_case update
set_up prod
make_remote hep--v0.1.0 hep--v0.2.0 hep--v0.10.0 hep--v1.0.0-rc.1 hep-qa--v9.9.9
"$python" - "$case_dir/fake/version.json" "$upgrade_command" <<'EOF'
import json, sys
json.dump({"version": "v0.1.4", "go": "go1.27.3", "platform": "linux/amd64", "latest": "v0.2.0",
           "update_available": True, "upgrade_command": sys.argv[2]}, open(sys.argv[1], "w"), separators=(",", ":"))
EOF
run_hook
check 'Update notice: the newest hep--vX.Y.Z tag, compared as numbers' \
  contains "$context" 'A newer hep@hepos release, 0.10.0, is available; this session runs 0.1.0. Suggest that the user run /plugin update hep@hepos.'
check 'Update notice: the hep release with its upgrade command, quotes intact' \
  contains "$context" "A newer hep release, v0.2.0, is available. Suggest that the user upgrade it with: $upgrade_command"
check 'Update notice: hep version --json --check runs without --env' eq "$(calls '^version --json --check$')" 1
run_hook
check 'Update notice: at most once a day' eq "$context" ''
check 'update check: at most once a day' eq "$(calls '^version')" 1

new_case current
set_up prod
make_remote hep--v0.1.0 hep--v0.0.9
run_hook
check 'no Update notice when no release is newer' eq "$context" ''

new_case qa-unversioned hep-qa
set_up qa
make_remote hep-qa--v9.9.9
run_hook
check 'hep-qa (no version): no plugin Update notice' lacks "$context" 'release'
check 'hep-qa (no version): no plugin release check' [ ! -e "$case_dir/data/plugin-tags" ]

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
ssh_call=$(cat "$case_dir/fake/ssh" 2>/dev/null)
check 'release check over ssh: ssh never prompts (BatchMode)' contains "$ssh_call" '-o BatchMode=yes'
check 'release check over ssh: no askpass program' contains "$ssh_call" 'askpass=never'


new_case offline
set_up prod
set_manifest repository "file://$case_dir/no-such-repository.git"
rm "$case_dir/fake/version.json"
run_hook
check 'offline: the hook exits 0' eq "$status" 0
check 'offline: no Update notice and no error text' eq "$context" ''
check 'offline: the hook writes nothing to stdout but JSON' eq "$(cat "$case_dir/out")" ''

generated_tree

# --- Plugin environment --------------------------------------------------------------

for plugin_dir in "$repo_root/plugins/hep" "$tree/plugins/hep-qa"; do
  mcp_url=$("$python" -c 'import json, sys; print(json.load(open(sys.argv[1]))["mcpServers"]["hepm"]["url"])' "$plugin_dir/.mcp.json")
  case $(head -n 1 "$plugin_dir/env") in
    prod) expected_mcp=https://gw.mcp.hep.dev/ ;;
    qa) expected_mcp=https://gw.mcp.qa.hepinfra.dev/ ;;
    *) expected_mcp='a Plugin environment of prod or qa' ;;
  esac
  check "$(basename "$plugin_dir"): hepm in .mcp.json is the Plugin environment's" eq "$mcp_url" "$expected_mcp"
done
check 'hep is prod and hep-qa is qa' eq "$(cat "$repo_root/plugins/hep/env" "$tree/plugins/hep-qa/env" | tr '\n' ' ')" 'prod qa '

exit "$failed"
