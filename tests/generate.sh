#!/bin/sh
# scripts/generate-hep-qa.
# shellcheck source=tests/lib disable=SC2329 # helpers run through check
. "$(dirname -- "$0")/lib"

generated_tree

# --- generate-hep-qa -------------------------------------------------------------------

qa=$tree/plugins/hep-qa
manifests_apart=$("$python" - "$tree/plugins/hep/.claude-plugin/plugin.json" "$qa/.claude-plugin/plugin.json" <<'EOF'
import json, sys
hep, qa = (json.load(open(path)) for path in sys.argv[1:])
print(qa.get("name"), "version" in qa, {k: v for k, v in hep.items() if k not in ("name", "version")} == {k: v for k, v in qa.items() if k != "name"})
EOF
)
check 'generate-hep-qa: plugin.json is named hep-qa, has no version and keeps every other field' eq "$manifests_apart" 'hep-qa False True'
copied() {
  diff -r "$tree/plugins/hep/hooks" "$qa/hooks" && diff -r "$tree/plugins/hep/scripts" "$qa/scripts" &&
    cmp "$tree/plugins/hep/skills.lock" "$qa/skills.lock"
}
check 'generate-hep-qa: the hooks, scripts and skills.lock are byte-identical' copied
check 'generate-hep-qa: the hook stays executable' [ -x "$qa/scripts/session-start" ]
check 'generate-hep-qa --check: passes on a fresh hep-qa' "$tree/scripts/generate-hep-qa" --check

stale_case() { # stale_case <name>: a fresh copy of the tree to make hep-qa stale in
  stale=$work/stale-$1
  cp -R "$tree" "$stale"
}
refuses_stale() { ! "$stale/scripts/generate-hep-qa" --check > /dev/null 2>&1; }
stale_case own-skill
printf 'Run /hep:doctor first.\n' >> "$stale/plugins/hep/skills/setup/SKILL.md"
check 'generate-hep-qa --check: fails when plugins/hep changed after generating' refuses_stale
stale_case edited
printf '\n' >> "$stale/plugins/hep-qa/skills/doctor/SKILL.md"
check 'generate-hep-qa --check: fails when hep-qa was edited by hand' refuses_stale
stale_case extra
: > "$stale/plugins/hep-qa/skills/extra.md"
check 'generate-hep-qa --check: fails on a file only hep-qa has' refuses_stale
stale_case mode
chmod -x "$stale/plugins/hep-qa/scripts/session-start"
check 'generate-hep-qa --check: fails when a script lost its executable bit' refuses_stale
stale_case missing
rm -rf "$stale/plugins/hep-qa"
check 'generate-hep-qa --check: fails when hep-qa is missing' refuses_stale

stale_case names
mkdir -p "$stale/plugins/hep/skills/fixture"
cat > "$stale/plugins/hep/skills/fixture/SKILL.md" <<'EOF'
Run /hep:setup, then /hep:fixture; the Skill tool calls it hep:reload-models. Authenticate plugin:hep:hepm.
Update with `/plugin update hep@hepos`. Its data is in ~/.claude/plugins/data/hep-hepos/.
The other plugin: hep-qa@hepos, /hep-qa:doctor, plugin:hep-qa:hepm and hep-qa-hepos.
Kept: the hep command, hep install gateway, ~/.local/bin/hep, /hep:nonesuch, hep@heposx, myhep:setup, hep.dev, hep-cli.
Tools: mcp__plugin_hep_hepm__brain_recall and mcp__plugin_hep-qa_hepm__brain_get; kept: mcp__plugin_hep_other__x.
Kept: mail hep@hepos.dev, clone github.com/hepdevorg/hep-hepos.git.
EOF
"$stale/scripts/generate-hep-qa"
# shellcheck disable=SC2016 # the expected text has Markdown backticks, not command substitution
check 'generate-hep-qa: names of the plugin become hep-qa'"'"'s and names of hep-qa become hep'"'"'s' \
  eq "$(cat "$stale/plugins/hep-qa/skills/fixture/SKILL.md")" \
  'Run /hep-qa:setup, then /hep-qa:fixture; the Skill tool calls it hep-qa:reload-models. Authenticate plugin:hep-qa:hepm.
Update with `/plugin update hep-qa@hepos`. Its data is in ~/.claude/plugins/data/hep-qa-hepos/.
The other plugin: hep@hepos, /hep:doctor, plugin:hep:hepm and hep-hepos.
Kept: the hep command, hep install gateway, ~/.local/bin/hep, /hep:nonesuch, hep@heposx, myhep:setup, hep.dev, hep-cli.
Tools: mcp__plugin_hep-qa_hepm__brain_recall and mcp__plugin_hep_hepm__brain_get; kept: mcp__plugin_hep_other__x.
Kept: mail hep@hepos.dev, clone github.com/hepdevorg/hep-hepos.git.'

exit "$failed"
