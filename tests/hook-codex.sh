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
  eq "$context" 'hepos is not set up in Codex: the hep command is not installed. The $hep:setup skill installs hep and sets up the prod environment; offer it to the user.'

new_case codex-other-harnesses codex/hep
codex_status prod "$claude_code_install,$pi_install"
run_codex_hook
check 'Codex: Claude Code and Pi Gateway installs are not Setup for Codex' \
  contains "$context" 'hepos is not set up in Codex for the prod environment. The $hep:setup skill'

new_case codex-set-up codex/hep
codex_status prod "$codex_install"
codex_status qa "$codex_install"
run_codex_hook
check 'Codex set up: says nothing' eq "$context" ''
check 'Codex: keeps hep'"'"'s status in PLUGIN_DATA' [ -s "$case_dir/data/status-prod.json" ]
sleep 0.3
check 'Codex: never a Model refresh (Claude Code only)' eq "$(calls 'models-only')" 0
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
check 'Codex hep-qa: Setup line names qa and $hep-qa:setup' \
  contains "$context" 'not set up in Codex for the qa environment. The $hep-qa:setup skill'

new_case codex-brain codex/hep
codex_status prod "$codex_install"
git init -q "$case_dir/project"
project=$(cd "$case_dir/project" && pwd -P)
run_codex_hook
check 'Codex Brain offer: names the session'"'"'s repository and $hep:brain-init' \
  contains "$context" "The git repository $project has no .brain.yaml, so hepos Brain does not manage its shared instructions. The \$hep:brain-init skill"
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
check 'Codex Update notice: reads .codex-plugin/plugin.json and tells how Codex upgrades the plugin' \
  contains "$context" 'A newer hep@hepos release, 9.0.0, is available; this session runs 0.1.0. Suggest that the user run codex plugin marketplace upgrade hepos, then restart Codex.'

exit "$failed"
