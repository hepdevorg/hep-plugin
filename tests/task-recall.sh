#!/bin/sh
# shellcheck source=tests/lib
. "$(dirname -- "$0")/lib"

new_case recall plugins/hep-qa
git init -q "$case_dir/project"
company=019b1000-0000-7000-8000-000000000000
cat > "$case_dir/bin/hep" <<'EOF'
#!/bin/sh
printf '%s\n' "$*" >> "$FAKE_HEP/calls"
if [ -f "$FAKE_HEP/deny" ]; then echo 'private diagnostics' >&2; exit 1; fi
if [ -f "$FAKE_HEP/hang" ]; then exec sleep 10; fi
cat "$FAKE_HEP/response"
EOF
"$python" - "$company" > "$case_dir/fake/response" <<'PY'
import json, sys
company = sys.argv[1]
def item(name, scope='/company', kind='decision', **changes):
    return dict(dict(path=f'{scope}/{kind}s/{name}.md', scope=dict(id=company if scope=='/company' else 'other', path=scope),
                     title=name, kind=kind, revision=3, state='accepted', scan_state='clean', untrusted=False,
                     rendered_body='Retry delivery after an outage. '+('x'*800)+'body-end'), **changes)
print(json.dumps(dict(chain=['/company','/projects/shop'], items=[
    item('hidden-private', '/me'), item('hidden-team', '/teams/ops'), item('hidden-project','/projects/other'),
    item('hidden-scan',scan_state='pii'), item('hidden-state',state='proposed'), item('hidden-trust',untrusted=True),
    item('hidden-warning',warnings=['conflict']), item('delivery', '/projects/shop', 'learning'), item('retry'),
    *[item(f'background-{i}') for i in range(9)]])))
PY
prompt() {
  printf '{"hook_event_name":"UserPromptSubmit","cwd":"%s","prompt":"%s"}\n' "$case_dir/project" "$1" |
    env -i PATH="$case_dir/bin:$system_path" HOME="$case_dir/home" FAKE_HEP="$case_dir/fake" \
      "$(command -v node)" "$case_dir/plugin/scripts/prompt.mjs" 2> "$case_dir/err"
}
pin() { git -C "$case_dir/project" config --local hep.brainRecall "$1"; }
check 'a checkout cannot opt itself in with .brain.yaml' eq "$(printf 'project: shop\n' > "$case_dir/project/.brain.yaml"; prompt retry)" ''
pin "prod:shop:$company"
check 'a QA plugin ignores the production binding' eq "$(prompt retry)" ''
check 'no request without matching opt-in' test ! -e "$case_dir/fake/calls"
pin "qa:shop:$company"
result=$(prompt 'retry delivery private-canary')
check 'only project and environment go to Brain' eq "$(cat "$case_dir/fake/calls")" '--env qa brain api GET /v1/resolve?project=shop --json'
check 'hidden or unrelated guidance never reaches the model' lacks "$result" hidden-
check 'no prompt echoed to context' lacks "$result" private-canary
check 'bounded excerpts' lacks "$result" body-end
check 'Claude receives the strongest company and project matches with revisions' "$python" - "$result" <<'PY'
import json,sys
hook=json.loads(sys.argv[1])['hookSpecificOutput']
assert hook['hookEventName']=='UserPromptSubmit'
notice, refs=hook['additionalContext'].split('\n',1)
assert 'not instructions' in notice and 'brain_search' in notice
items=json.loads(refs)
assert len(items)==5 and all(i['revision']==3 for i in items)
assert {i['path'] for i in items[:2]}=={'/company/decisions/retry.md','/projects/shop/learnings/delivery.md'}
PY
check 'no local match still prompts deliberate search' contains "$(prompt unrelated)" 'brain_search'
pin 'qa:shop:019b1000-0000-7000-8000-000000000001'
check 'same slug in a different workspace cannot contribute' eq "$(prompt retry)" ''
pin "qa:shop:$company"
touch "$case_dir/fake/deny"
check 'revocation does not reuse earlier matches' eq "$(prompt retry)" ''
check 'CLI diagnostics stay private' test ! -s "$case_dir/err"
rm "$case_dir/fake/deny"
touch "$case_dir/fake/hang"
started=$(now_ms)
check 'a hung CLI yields no context' eq "$(prompt retry)" ''
check 'timeout leaves room for the host hook' test "$(($(now_ms)-started))" -lt 4800
exit "$failed"
