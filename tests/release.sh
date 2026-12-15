#!/bin/sh
# scripts/release.
# shellcheck source=tests/lib disable=SC2329 # helpers run through check
. "$(dirname -- "$0")/lib"

generated_tree
skills=$work/skills
git init -q "$skills"
add_skill "$skills" alpha 'alpha one'
git -C "$skills" add -A && git -C "$skills" commit -q -m one
first=$(git -C "$skills" rev-parse HEAD)
add_skill "$skills" gamma 'gamma one'
git -C "$skills" add -A && git -C "$skills" commit -q -m two
second=$(git -C "$skills" rev-parse HEAD)

# --- release -----------------------------------------------------------------------------

release=$work/release
cp -R "$tree" "$release"
printf 'repository file://%s\ncommit %s\nskill hepos-brain\n' "$skills" "$first" > "$release/plugins/hep/skills.lock"
"$release/scripts/generate-hep-qa"
git -C "$release" init -q -b main
git -C "$release" add -A
git -C "$release" commit -q -m start
git -C "$release" config status.showUntrackedFiles no
start=$(git -C "$release" rev-parse HEAD)
start_version=$(sed -n 's/^  "version": *"\([^"]*\)".*/\1/p' "$release/plugins/hep/.claude-plugin/plugin.json")

released() { "$release/scripts/release" "$@" > "$work/release.out" 2>&1; }
snapshot() { # HEAD, the branch, the tags and the working tree's state
  git -C "$release" rev-parse HEAD
  git -C "$release" branch --show-current
  git -C "$release" tag
  git -C "$release" status --porcelain --untracked-files=all
  git -C "$release" diff
}
refused() { # refused <description> <release arguments...>
  description=$1
  shift
  before=$(snapshot)
  if released "$@"; then rc=0; else rc=1; fi
  check "release $*: $description" eq "$rc" 1
  check "release $*: changes nothing" eq "$(snapshot)" "$before"
}

for bad in 1.2 v1.2.3 1.02.3 1.2.3-rc.1 '1.2.3 ' 1.2.3.4; do
  refused 'refuses a version that is not X.Y.Z' "$bad"
done
refused 'refuses a version older than the current one' 0.0.9

printf 'draft\n' > "$release/plugins/hep/notes.txt"
refused 'refuses an untracked file, even with status.showUntrackedFiles=no' 9.0.0
rm "$release/plugins/hep/notes.txt"
printf '\n' >> "$release/plugins/hep/skills/setup/SKILL.md"
refused 'refuses a modified tracked file' 9.0.0
git -C "$release" checkout -q -- plugins

git -C "$release" checkout -q -b topic
refused 'refuses a branch other than main' 9.0.0
git -C "$release" checkout -q main
git -C "$release" checkout -q --detach
refused 'refuses a detached HEAD' 9.0.0
git -C "$release" checkout -q main

refused 'restores the tree when vendoring fails' 9.0.0 0000000000000000000000000000000000000000
git -C "$release" config tag.gpgSign true
git -C "$release" config gpg.program false
refused 'drops the release commit when tagging fails' 9.0.0
git -C "$release" config --unset tag.gpgSign
git -C "$release" config --unset gpg.program

check "release $start_version: tags the current version while it has no tag" released "$start_version"
check "release $start_version: no commit, the tag is on HEAD" \
  eq "$(git -C "$release" rev-parse HEAD "hep--v$start_version^{commit}" | tr '\n' ' ')" "$start $start "
refused 'refuses a version whose tag exists' "$start_version"

check 'release 9.1.0 <skills commit>: succeeds' released 9.1.0 "$second"
head=$(git -C "$release" rev-parse HEAD)
check 'release 9.1.0: one commit on main' eq "$(git -C "$release" rev-list --count "$start..main")" 1
check 'release 9.1.0: tags the release commit' eq "$(git -C "$release" rev-parse 'hep--v9.1.0^{commit}')" "$head"
check 'release 9.1.0: leaves the tree clean' eq "$(git -C "$release" status --porcelain)" ''
check 'release 9.1.0: sets the version of hep' \
  eq "$(sed -n 's/^  "version": *"\([^"]*\)".*/\1/p' "$release/plugins/hep/.claude-plugin/plugin.json")" 9.1.0
check 'release 9.1.0: pins the skills commit' eq "$(sed -n 's/^commit //p' "$release/plugins/hep/skills.lock")" "$second"
check 'release 9.1.0: hep-qa matches the released hep' "$release/scripts/generate-hep-qa" --check
check 'release 9.1.0: hep-qa has the newly vendored skills' [ -f "$release/plugins/hep-qa/skills/gamma/SKILL.md" ]
check 'release 9.1.0: hep-qa still has no version' lacks "$(cat "$release/plugins/hep-qa/.claude-plugin/plugin.json")" '"version"'
check 'release 9.1.0: prints the push command' contains "$(cat "$work/release.out")" 'git push --atomic origin main hep--v9.1.0'

git clone -q --bare "$release" "$work/released.git"
new_case released
set_up prod
set_manifest repository "file://$work/released.git"
run_hook
check 'released tag: the hook of an earlier hep sees the release' \
  contains "$context" "A newer hep@hepos release, 9.1.0, is available; this session runs $start_version."

exit "$failed"
