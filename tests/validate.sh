#!/bin/sh
# scripts/validate, against a fake `claude plugin validate --json` that prints
# reports shaped like Claude Code 2.1.309's. `make validate` runs the real one.
# shellcheck source=tests/lib disable=SC2329 # helpers run through check
. "$(dirname -- "$0")/lib"

generated_tree
mkdir "$work/bin"
cat > "$work/bin/claude" <<'EOF'
#!/bin/sh
[ "$1 $2 $4" = 'plugin validate --json' ] || exit 2
manifest=$3/.claude-plugin/marketplace.json
[ -f "$manifest" ] || manifest=$3/.claude-plugin/plugin.json
[ -s "$FAKE_CLAUDE_REPORT" ] || exit 1
sed "s#@MANIFEST@#$manifest#g" "$FAKE_CLAUDE_REPORT"
EOF
chmod +x "$work/bin/claude"

version_warning() { # version_warning <path>
  printf '{"path":"%s","message":"No version specified. Consider adding a version following semver (e.g., \\"1.0.0\\")","code":null}' "$1"
}
unknown_field='{"path":"colour","message":"Unknown field '"'"'colour'"'"'. Claude Code ignores it at load time.","code":null}'
report() { # report <manifest warnings> [<manifest errors>] [<contents>]: a report with a plugin directory finding
  printf '{"success":true,"strict":false,"target":"@MANIFEST@","manifest":{"file":"@MANIFEST@","type":"plugin","errors":[%s],"warnings":[%s],"notes":[],"gatingHooks":[]},"contents":[%s],"advice":[],"directory":{"profile":null,"findings":[{"code":"ICON_MISSING","title":"No icon","severity":"warning","blocking":false,"hold":false,"file":".claude-plugin/plugin.json","field":"icon","message":"No icon found in the plugin.","fix":"Add an icon."}],"undecided":[],"incomplete":false,"failure":null,"notes":[]}}\n' \
    "${2:-}" "$1" "${3:-}" > "$work/report.json"
}
validates() { # validates <target>: scripts/validate accepts the report about <target>
  FAKE_CLAUDE_REPORT=$work/report.json PATH="$work/bin:$PATH" "$tree/scripts/validate" "$1" > /dev/null 2>&1
}
refuses() { ! validates "$1"; }

report ''
check 'validate: a plugin without warnings passes, plugin directory findings aside' validates "$tree/plugins/hep"
report "$(version_warning version)"
check 'validate: hep-qa without a version passes' validates "$tree/plugins/hep-qa"
check 'validate: hep without a version fails' refuses "$tree/plugins/hep"
report "$(version_warning 'plugins[1] plugin.json → version')"
check 'validate: the marketplace passes when its unversioned plugin is hep-qa' validates "$tree"
report "$(version_warning 'plugins[0] plugin.json → version')"
check 'validate: the marketplace fails when its unversioned plugin is hep' refuses "$tree"
report "$(version_warning version),$unknown_field"
check 'validate: hep-qa with another warning fails' refuses "$tree/plugins/hep-qa"
report "$(version_warning version)" '{"path":"name","message":"Required","code":null}'
check 'validate: an error fails' refuses "$tree/plugins/hep-qa"
report '' '' "{\"file\":\"skills/setup/SKILL.md\",\"errors\":[],\"warnings\":[$unknown_field]}"
check 'validate: a warning about a skill fails' refuses "$tree/plugins/hep"
: > "$work/report.json"
check 'validate: claude failing without a report fails' refuses "$tree/plugins/hep"

exit "$failed"
