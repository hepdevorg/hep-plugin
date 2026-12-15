#!/bin/sh
# scripts/vendor-skills.
# shellcheck source=tests/lib
. "$(dirname -- "$0")/lib"

# --- vendor-skills -------------------------------------------------------------------

vendor=$work/vendor
mkdir -p "$vendor/tree/scripts"
cp -R "$repo_root/plugins" "$vendor/tree/plugins"
cp "$repo_root/scripts/vendor-skills" "$vendor/tree/scripts/"
git init -q "$vendor/skills"
add_skill "$vendor/skills" alpha 'alpha one'
add_skill "$vendor/skills" beta 'beta one'
git -C "$vendor/skills" add -A && git -C "$vendor/skills" commit -q -m one
first=$(git -C "$vendor/skills" rev-parse HEAD)
git -C "$vendor/skills" rm -q -r skills/beta
add_skill "$vendor/skills" gamma 'gamma one'
git -C "$vendor/skills" add -A && git -C "$vendor/skills" commit -q -m two
second=$(git -C "$vendor/skills" rev-parse HEAD)
add_skill "$vendor/skills" setup 'not the plugin'"'"'s setup'
git -C "$vendor/skills" add -A && git -C "$vendor/skills" commit -q -m clash
clash=$(git -C "$vendor/skills" rev-parse HEAD)
lock=$vendor/tree/plugins/hep/skills.lock
sed -n 's/^skill //p' "$lock" | while read -r name; do rm -rf "$vendor/tree/plugins/hep/skills/$name"; done
printf 'repository file://%s\ncommit %s\n' "$vendor/skills" "$first" > "$lock"
own_setup=$(cat "$vendor/tree/plugins/hep/skills/setup/SKILL.md")

"$vendor/tree/scripts/vendor-skills" > /dev/null
check 'vendor-skills: copies the pinned commit'"'"'s skills' eq "$(cat "$vendor/tree/plugins/hep/skills/beta/SKILL.md")" "$(printf -- '---\nname: beta\n---\nbeta one')"
check 'vendor-skills: the lock lists the Built-in skills' eq "$(sed -n 's/^skill //p' "$lock" | tr '\n' ' ')" 'alpha beta '

"$vendor/tree/scripts/vendor-skills" "$(printf '%s' "$second" | cut -c 1-12)" > /dev/null
check 'vendor-skills <commit>: pins the full commit' eq "$(sed -n 's/^commit //p' "$lock")" "$second"
check 'vendor-skills <commit>: removes a skill the new commit dropped' [ ! -e "$vendor/tree/plugins/hep/skills/beta" ]
check 'vendor-skills <commit>: adds the new commit'"'"'s skills' [ -f "$vendor/tree/plugins/hep/skills/gamma/SKILL.md" ]
check 'vendor-skills: leaves the plugin'"'"'s own skills alone' eq "$(cat "$vendor/tree/plugins/hep/skills/setup/SKILL.md")" "$own_setup"

lock_before=$(cat "$lock")
if "$vendor/tree/scripts/vendor-skills" "$clash" > /dev/null 2>&1; then clash_status=0; else clash_status=1; fi
check 'vendor-skills: refuses a Built-in skill named like an own skill' eq "$clash_status" 1
check 'vendor-skills: a refusal keeps the own skill' eq "$(cat "$vendor/tree/plugins/hep/skills/setup/SKILL.md")" "$own_setup"
check 'vendor-skills: a refusal keeps the lock' eq "$(cat "$lock")" "$lock_before"

exit "$failed"
