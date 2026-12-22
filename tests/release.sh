#!/bin/sh
# scripts/release.
# shellcheck source=tests/lib disable=SC2329 # helpers run through check
. "$(dirname -- "$0")/lib"

generated_tree
skills=$work/skills
git init -q "$skills"
add_skill "$skills" alpha 'alpha one'
add_skill "$skills" hepos-brain 'brain one' # Hermes and OpenClaw name it in their system prompt text
git -C "$skills" add -A && git -C "$skills" commit -q -m one
first=$(git -C "$skills" rev-parse HEAD)
add_skill "$skills" gamma 'gamma one'
git -C "$skills" add -A && git -C "$skills" commit -q -m two
second=$(git -C "$skills" rev-parse HEAD)

# --- release -----------------------------------------------------------------------------

release=$work/release
cp -R "$tree" "$release"
printf 'repository file://%s\ncommit %s\nskill hepos-brain\n' "$skills" "$first" > "$release/src/skills.lock"
"$release/scripts/generate"
git -C "$release" init -q -b main
git -C "$release" add -A
git -C "$release" commit -q -m start
git -C "$release" config status.showUntrackedFiles no
start=$(git -C "$release" rev-parse HEAD)
start_version=$(sed -n 's/^  "version": *"\([^"]*\)".*/\1/p' "$release/src/plugin.json")

released() { "$release/scripts/release" "$@" > "$work/release.out" 2>&1; }
snapshot() { # HEAD, the branch, the branches' commits, the tags and the working tree's state
  git -C "$release" rev-parse HEAD
  git -C "$release" branch --show-current
  git -C "$release" for-each-ref refs/heads
  git -C "$release" tag
  git -C "$release" status --porcelain --untracked-files=all
  git -C "$release" diff
}
branches() { "$release/scripts/package-branches" "$@" > "$work/branches.out" 2>&1; }
root_of() { # root_of <branch> <package> [<commit>]: the branch's root is the package at the commit (HEAD)
  [ "$(git -C "$release" rev-parse "$1^{tree}")" = "$(git -C "$release" rev-parse "${3:-HEAD}:$2")" ]
}
refused() { # refused <description> <released|branches> <arguments...>
  description=$1
  shift
  before=$(snapshot)
  if "$@"; then rc=0; else rc=1; fi
  check "$*: $description" eq "$rc" 1
  check "$*: changes nothing" eq "$(snapshot)" "$before"
}

for bad in 1.2 v1.2.3 1.02.3 1.2.3-rc.1 '1.2.3 ' 1.2.3.4; do
  refused 'refuses a version that is not X.Y.Z' released "$bad"
done
refused 'refuses a version older than the current one' released 0.0.9

printf 'draft\n' > "$release/src/notes.txt"
refused 'refuses an untracked file, even with status.showUntrackedFiles=no' released 9.0.0
rm "$release/src/notes.txt"
printf '\n' >> "$release/src/skills/setup/SKILL.md"
refused 'refuses a modified tracked file' released 9.0.0
git -C "$release" checkout -q -- src

git -C "$release" checkout -q -b topic
refused 'refuses a branch other than main' released 9.0.0
git -C "$release" checkout -q main
git -C "$release" checkout -q --detach
refused 'refuses a detached HEAD' released 9.0.0
git -C "$release" checkout -q main

refused 'restores the tree when vendoring fails' released 9.0.0 0000000000000000000000000000000000000000
git -C "$release" config tag.gpgSign true
git -C "$release" config gpg.program false
refused 'drops the release commit when tagging fails' released 9.0.0
git -C "$release" config --unset tag.gpgSign
git -C "$release" config --unset gpg.program

check "release $start_version: tags the current version while it has no tag" released "$start_version"
check "release $start_version: no commit, the tag is on HEAD" \
  eq "$(git -C "$release" rev-parse HEAD "hep--v$start_version^{commit}" | tr '\n' ' ')" "$start $start "
check "release $start_version: pi-qa's root is the QA Pi package of HEAD" root_of pi-qa pi/hep-qa
check "release $start_version: openclaw-qa's root is the QA OpenClaw package of HEAD" root_of openclaw-qa openclaw/hep-qa
check "release $start_version: openclaw's root is the prod OpenClaw package of HEAD" root_of openclaw openclaw/hep
first_pi_qa=$(git -C "$release" rev-parse pi-qa)
first_openclaw=$(git -C "$release" rev-parse openclaw)
refused 'refuses a version whose tag exists' released "$start_version"
git -C "$release" config tag.gpgSign true
git -C "$release" config gpg.program false
refused 'puts the package branches back when tagging fails after moving them' released 9.0.0 "$second"
git -C "$release" config --unset tag.gpgSign
git -C "$release" config --unset gpg.program

check 'release 9.1.0 <skills commit>: succeeds' released 9.1.0 "$second"
head=$(git -C "$release" rev-parse HEAD)
check 'release 9.1.0: one commit on main' eq "$(git -C "$release" rev-list --count "$start..main")" 1
check 'release 9.1.0: tags the release commit' eq "$(git -C "$release" rev-parse 'hep--v9.1.0^{commit}')" "$head"
check 'release 9.1.0: leaves the tree clean' eq "$(git -C "$release" status --porcelain)" ''
check 'release 9.1.0: sets the version of hep' \
  eq "$(sed -n 's/^  "version": *"\([^"]*\)".*/\1/p' "$release/src/plugin.json")" 9.1.0
check 'release 9.1.0: pins the skills commit' eq "$(sed -n 's/^commit //p' "$release/src/skills.lock")" "$second"
check 'release 9.1.0: every plugin matches the released src' "$release/scripts/generate" --check
check 'release 9.1.0: hep-qa has the newly vendored skills' [ -f "$release/plugins/hep-qa/skills/gamma/SKILL.md" ]
check 'release 9.1.0: hep-qa still has no version' lacks "$(cat "$release/plugins/hep-qa/.claude-plugin/plugin.json")" '"version"'
check 'release 9.1.0: omp gets the release in package.json and the catalog' \
  eq "$(sed -n 's/^  "version": *"\([^"]*\)".*/\1/p' "$release/omp/hep/package.json") $(grep -c '"version": "9.1.0"' "$release/.omp-plugin/marketplace.json")" '9.1.0 1'
check 'release 9.1.0: omp gets the newly vendored skills, prefixed' [ -f "$release/omp/hep/skills/hep-gamma/SKILL.md" ]
check 'release 9.1.0: Codex gets the release in its manifest, hep-qa still none' \
  eq "$(sed -n 's/^  "version": *"\([^"]*\)".*/\1/p' "$release/codex/hep/.codex-plugin/plugin.json") $(grep -c '"version"' "$release/codex/hep-qa/.codex-plugin/plugin.json")" '9.1.0 0'
check 'release 9.1.0: Copilot CLI and Cursor CLI get the release in both manifests' \
  eq "$(sed -n 's/^  "version": *"\([^"]*\)".*/\1/p' "$release/copilot/hep/plugin.json" "$release/copilot/hep-qa/plugin.json" "$release/cursor/hep/.cursor-plugin/plugin.json" "$release/cursor/hep-qa/.cursor-plugin/plugin.json" | tr '\n' ' ')" '9.1.0 9.1.0 9.1.0 9.1.0 '
check 'release 9.1.0: Kiro and Antigravity get the release in both manifests, which need a version' \
  eq "$(sed -n 's/^  "version": *"\([^"]*\)".*/\1/p' "$release/kiro/hep/plugin.json" "$release/kiro/hep-qa/plugin.json" "$release/antigravity/hep/plugin.json" "$release/antigravity/hep-qa/plugin.json" | tr '\n' ' ')" '9.1.0 9.1.0 9.1.0 9.1.0 '
for plugin in hep hep-qa; do
  check "release 9.1.0: Hermes $plugin and its provider stay at the same release" \
    eq "$(grep -h '^version:' "$release/hermes/$plugin/plugin.yaml" "$release/hermes/$plugin/provider/plugin.yaml" | tr -d '\"' | tr '\n' ' ')" 'version: 9.1.0 version: 9.1.0 '
  check "release 9.1.0: OpenClaw $plugin package and plugin versions match" \
    "$python" -c 'import json, sys; assert all(json.load(open(path))["version"] == "9.1.0" for path in sys.argv[1:])' \
      "$release/openclaw/$plugin/package.json" "$release/openclaw/$plugin/openclaw.plugin.json"
done
check 'release 9.1.0: pi-qa'"'"'s root is the released QA Pi package' root_of pi-qa pi/hep-qa hep--v9.1.0
check 'release 9.1.0: openclaw'"'"'s root is the released OpenClaw package' root_of openclaw openclaw/hep hep--v9.1.0
check 'release 9.1.0: openclaw-qa'"'"'s root is the released QA OpenClaw package' root_of openclaw-qa openclaw/hep-qa hep--v9.1.0
check 'release 9.1.0: openclaw builds on the previous openclaw, so it is pushed without force' \
  eq "$(git -C "$release" rev-parse 'openclaw^')" "$first_openclaw"
check 'release 9.1.0: pi-qa builds on the previous pi-qa, so it is pushed without force' \
  eq "$(git -C "$release" rev-parse 'pi-qa^')" "$first_pi_qa"
check 'release 9.1.0: pi-qa'"'"'s package.json loads hep-qa' contains "$(git -C "$release" show pi-qa:package.json)" '"extensions": ["./hep-qa.ts"]'
check 'release 9.1.0: prints the push command, package branches included' \
  contains "$(cat "$work/release.out")" 'git push --atomic origin main hep--v9.1.0 pi-qa openclaw-qa openclaw'

git clone -q --bare "$release" "$work/released.git"
new_case released
set_up prod
set_manifest repository "file://$work/released.git"
run_hook
check 'released tag: discovery completes after cold start' wait_for_update "$case_dir/data"
run_hook
check 'released tag: the hook of an earlier hep sees the release' \
  contains "$context" "A newer hep@hepos release, 9.1.0, is available; this session runs $start_version."

# --- package branches ----------------------------------------------------------------------

check 'pi-qa: records the main commit it comes from' \
  eq "$(git -C "$release" log -1 --format='%(trailers:key=Source,valueonly)' pi-qa)" "$head"
git -C "$release" clone -q --bare "$release" "$work/origin.git"
git -C "$release" remote add origin "$work/origin.git"
git -C "$release" fetch -q origin
git -C "$release" branch -q -D pi-qa
check 'release 9.2.0 without a local pi-qa: succeeds' released 9.2.0
check 'release 9.2.0: the QA Pi package is unchanged, so pi-qa is origin/pi-qa' \
  eq "$(git -C "$release" rev-parse pi-qa)" "$(git -C "$release" rev-parse origin/pi-qa)"
check 'release 9.2.0: the printed push command publishes the release' \
  git -C "$release" push -q --atomic origin main hep--v9.2.0 pi-qa openclaw-qa openclaw

git -C "$release" checkout -q -B topic
refused 'refuses a branch other than main' branches
git -C "$release" checkout -q main
refused 'refuses an unknown argument' branches openclaw
printf 'A QA change.\n' >> "$release/src/skills/setup/SKILL.md"
"$release/scripts/generate"
git -C "$release" add -A
git -C "$release" commit -q -m 'QA change'
changed=$(git -C "$release" rev-parse HEAD)
published=$(git -C "$release" rev-parse origin/pi-qa)
released_openclaw=$(git -C "$release" rev-parse openclaw)
git -C "$release" update-ref refs/heads/pi-qa "$first_pi_qa"
check 'package-branches, the local pi-qa behind origin/pi-qa: succeeds' branches
check 'pi-qa: builds on origin/pi-qa, not the older local branch' eq "$(git -C "$release" rev-parse 'pi-qa^')" "$published"
check 'pi-qa: its root is the changed QA Pi package' root_of pi-qa pi/hep-qa
check 'openclaw-qa: its root is the changed QA OpenClaw package' root_of openclaw-qa openclaw/hep-qa
check 'openclaw: an unreleased change does not move it' eq "$(git -C "$release" rev-parse openclaw)" "$released_openclaw"
git -C "$release" reset -q --hard HEAD^
refused 'refuses a main without the commit pi-qa comes from' branches
git -C "$release" update-ref refs/heads/pi-qa refs/remotes/origin/pi-qa
refused 'moves no branch when a later one is refused' branches
git -C "$release" reset -q --hard "$changed"

exit "$failed"
