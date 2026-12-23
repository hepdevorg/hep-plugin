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
if [ -f "$FAKE_HEP/hang" ]; then
  # As hep does while it stores a sign-in Accounts already rotated.
  trap 'sleep 0.5; : > "$FAKE_HEP/stored"; exit 130' TERM
  sleep 10 > /dev/null 2>&1 &
  wait
fi
cat "$FAKE_HEP/response"
EOF
"$python" - "$company" "$case_dir/fake" > "$case_dir/fake/response" <<'PY'
import json, sys
from pathlib import Path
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

def pending(name, scope='/company', kind='decision', **changes):
    return dict(item(name, scope, kind, state='provisional', untrusted=True, next_action='verify',
                     warning='Provisional: verify against the current task before use.'), **changes)
def save(name, items, evaluation):
    data = dict(chain=['/company','/projects/shop'], items=items, under_evaluation=evaluation)
    (Path(sys.argv[2]) / name).write_text(json.dumps(data))

winner = item('retry')
candidate = pending('retry-delivery', '/projects/shop', 'learning', enforcement='advisory',
                    rendered_body='<!-- brain:file LEARNINGS.md -->\nRetry delivery once.\n'
                                  '<!-- brain:file docs/retry.sh -->\nhidden-script\n'
                                  '<!-- brain:file docs/retry.png -->\nhidden-image\n'
                                  '<!-- brain:file docs/retry.md -->\nCheck the queue.',
                    document='hidden-draft', provenance=dict(note='hidden-note'))
save('evaluation', [winner], [candidate, pending('delivery')])
save('unsafe', [winner, pending('hidden-misplaced'), item('hidden-warning', warning='Inspect'),
                item('hidden-link', rendered_body='Retry delivery [[/people/alice/learnings/private.md|private]]')],
     [pending('hidden-private', '/me'), pending('hidden-team', '/teams/ops'), pending('hidden-project', '/projects/other'),
      pending('hidden-mandatory', enforcement='mandatory'), pending('hidden-state', state='contested'),
      pending('hidden-objection', objections=[{}]), pending('hidden-trust', untrusted=False),
      pending('hidden-scan', scan_state='quarantined'), pending('hidden-vote', next_action='inspect_objections'),
      pending('hidden-accepted', state='accepted'), pending('hidden-effective', effective=True),
      pending('hidden-link', warnings=[{}]), pending('hidden-kind', kind='preference')])
foreign = pending('retry')
foreign['scope']['id'] = '019b1000-0000-7000-8000-000000000001'
save('foreign', [winner], [foreign])
save('missing-company', [item('retry', '/projects/shop')], [candidate])
save('contested', [winner, item('hidden-contested', state='contested', enforcement='mandatory')], [])
for key, info in [('suspension', dict(state='suspended')), ('stop', dict(next_action='stop'))]:
    save(key, [winner, item('hidden-policy', rendered_body='hidden-body', **info)], [candidate])
PY
prompt() { # prompt <text> [<PATH>]: runs the hook as Claude Code does, through scripts/prompt
  printf '{"hook_event_name":"UserPromptSubmit","cwd":"%s","prompt":"%s"}\n' "$case_dir/project" "$1" |
    env -i PATH="${2:-$case_dir/bin:$system_path:$(dirname "$(command -v node)")}" HOME="$case_dir/home" FAKE_HEP="$case_dir/fake" \
      sh "$case_dir/plugin/scripts/prompt" 2> "$case_dir/err"
}
copilot_prompt() ( # copilot_prompt <prompt JSON fields> [<PATH>]: run the packaged hook from the plugin, not the user's repository
  cd "$tree/copilot/$plugin" || exit 1
  printf '{"sessionId":"s1","cwd":"%s",%s}\n' "$case_dir/project" "$1" |
    env -i PATH="${2:-$case_dir/bin:$system_path:$(dirname "$(command -v node)")}" HOME="$case_dir/home" \
      COPILOT_PLUGIN_ROOT="$PWD" FAKE_HEP="$case_dir/fake" "$(command -v bash)" -c "$copilot_command"
)
pin() { git -C "$case_dir/project" config --local hep.brainRecall "$1"; }
mkdir "$case_dir/no-node" && for tool in git sh cat; do ln -s "$(command -v "$tool")" "$case_dir/no-node/$tool"; done
pin "qa:shop:$company"
check 'without Node.js the prompt hook exits 0 and adds nothing' \
  eq "$(prompt retry "$case_dir/bin:$case_dir/no-node"; echo "exit=$?")" 'exit=0'
git -C "$case_dir/project" config --local --unset-all hep.brainRecall
rm -f "$case_dir/fake/calls"
check 'a checkout cannot opt itself in with .brain.yaml' eq "$(printf 'project: shop\n' > "$case_dir/project/.brain.yaml"; prompt retry)" ''
for plugin in hep hep-qa; do
  case $plugin in hep) env=prod other=qa ;; hep-qa) env=qa other=prod ;; esac
  copilot_command=$("$python" -c '
import json, sys
hook, = json.load(sys.stdin)["hooks"]["userPromptSubmitted"]
print(hook["bash"])' < "$tree/copilot/$plugin/com.github.copilot/hooks/hooks.json") || exit 1
  task='"prompt":"retry delivery private-canary"'
  check "Copilot $plugin: requires explicit opt-in" eq "$(copilot_prompt "$task")" ''
  pin "$other:shop:$company"
  check "Copilot $plugin: ignores a binding for $other" eq "$(copilot_prompt "$task")" ''
  pin "$env:shop:$company"
  check "Copilot $plugin: no Node does not block the prompt" \
    eq "$(copilot_prompt "$task" "$case_dir/bin:$case_dir/no-node"; echo "exit=$?")" 'exit=0'
  for field in agentId agentType parentAgentId; do
    check "Copilot $plugin: skips subagent identified by $field" \
      eq "$(copilot_prompt "$task,\"$field\":\"worker\"")" ''
  done
  check "Copilot $plugin: ignores expanded skill instructions" \
    eq "$(copilot_prompt '"prompt":"The user explicitly invoked the \"/hep\" skill. <skill-context>retry delivery</skill-context>"')" ''
  check "Copilot $plugin: ignores direct skill invocation" eq "$(copilot_prompt "\"prompt\":\"/$plugin:$plugin-setup\"")" ''
  check "Copilot $plugin: ignores an unscoped skill invocation" eq "$(copilot_prompt '"prompt":"/my-skill retry delivery"')" ''
  check "Copilot $plugin: skipped prompts do not query Brain" test ! -e "$case_dir/fake/calls"
  result=$(copilot_prompt "$task")
  check "Copilot $plugin: only project and environment go to Brain" \
    eq "$(cat "$case_dir/fake/calls")" "--env $env brain api GET /v1/resolve?project=shop --json"
  check "Copilot $plugin: native additionalContext contains the matching revision, not the prompt" "$python" - "$result" <<'PY'
import json, sys
out = json.loads(sys.argv[1])
assert list(out) == ["additionalContext"] and "private-canary" not in out["additionalContext"]
refs = json.loads(out["additionalContext"].split("\n", 1)[1])
assert any(r["path"] == "/company/decisions/retry.md" and r["revision"] == 3 for r in refs)
PY
  git -C "$case_dir/project" config --local --unset-all hep.brainRecall
  rm -f "$case_dir/fake/calls"
done
pin "prod:shop:$company"
check 'a QA plugin ignores the production binding' eq "$(prompt retry)" ''
check 'no request without matching opt-in' test ! -e "$case_dir/fake/calls"
pin "qa:shop:$company"
rm -f "$case_dir/fake/calls"
for file in 'project: shop\nenabled: false # not here' 'enabled: FALSE' '"enabled" : false' 'enabled:   False\t\r\nproject: shop\n'; do
  printf '%b' "$file" > "$case_dir/project/.brain.yaml"
  check 'no recall and no request where Brain is turned off, whatever the opt-in' \
    eq "$(prompt retry; test -e "$case_dir/fake/calls" && echo called)" ''
done
echo 'project: shop' > "$case_dir/project/.brain.yaml"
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

# --- What Claude Code recalls for -----------------------------------------------------------
event() { # event <JSON fields>: runs the hook as Claude Code does, in session $session
  printf '{"session_id":"%s","cwd":"%s",%s}\n' "$session" "$case_dir/project" "$1" |
    env -i PATH="$case_dir/bin:$system_path:$(dirname "$(command -v node)")" HOME="$case_dir/home" FAKE_HEP="$case_dir/fake" \
      CLAUDE_PLUGIN_DATA="$case_dir/data" CLAUDE_PROJECT_DIR="$case_dir/project" sh "$case_dir/plugin/scripts/prompt" 2> "$case_dir/err"
}
typed() { event "\"hook_event_name\":\"UserPromptSubmit\",\"prompt\":\"$1\"${2:+,\"source\":\"$2\"}"; }
session=skipped
rm -f "$case_dir/fake/calls"
mkdir -p "$case_dir/project/.claude/commands" "$case_dir/home/.claude/skills/polish"
: > "$case_dir/project/.claude/commands/deploy.md"
: > "$case_dir/home/.claude/skills/polish/SKILL.md"
for text in '<task-notification>\n<task-id>1</task-id> retry delivery' '<cross-session-message from=\"x\">retry delivery' \
  '<teammate-message teammate_id=\"x\">retry delivery' '/hep-qa:setup retry delivery' '/mcp__srv__do retry delivery' \
  '/run retry delivery' '/plugin-authoring retry delivery' '/deploy retry delivery' \
  '/polish retry delivery' '/loop 5m retry delivery' '<ide_opened_file>src/retry.ts</ide_opened_file>\n/simplify retry delivery'; do
  check "no recall for ${text%%[\\ ]*}…" eq "$(typed "$text")" ''
done
for source in system loop_wakeup schedule_wakeup poll_event; do
  check "no recall for a prompt from $source" eq "$(typed 'retry delivery' "$source")" ''
done
schedule='"hook_event_name":"PostToolUse","tool_name":"CronCreate","tool_input":{"cron":"* * * * *","prompt":"retry delivery"}'
event "$schedule"
check 'no recall when a prompt scheduled in this session fires' eq "$(typed 'retry delivery')" ''
check 'skipped prompts start no hep' test ! -e "$case_dir/fake/calls"
check 'a person repeating that prompt still gets it where Claude Code says who wrote it' contains "$(typed 'retry delivery' user)" '/company/decisions/retry.md'
state=$case_dir/data/sessions/skipped.scheduled
check 'the state is a private keyed hash' eq "$(grep -c "retry\|$(printf 'retry delivery' | sha256sum | cut -c1-32)" "$state"):$(find "$state" -perm 600 | wc -l | tr -d ' ')" '0:1'
"$python" -c 'print("key\n" + "\n".join("%032d" % n for n in range(400)))' > "$state"
event "$schedule"
check 'the state is bounded' eq "$(grep -c . "$state")" 257
session=not-opted-in
git -C "$case_dir/project" config --local --unset-all hep.brainRecall
event "$schedule"
check 'without opt-in no scheduled prompt is recorded' test ! -e "$case_dir/data/sessions/not-opted-in.scheduled"
pin "prod:shop:$company"
event "$schedule"
check 'nor with a binding for the other environment' test ! -e "$case_dir/data/sessions/not-opted-in.scheduled"
git init -q "$case_dir/a\\b"
printf '{"session_id":"escaped","cwd":"%s",%s}\n' "$case_dir/a\\\\b" "$schedule" |
  env -i PATH="$system_path:$(dirname "$(command -v node)")" HOME="$case_dir/home" CLAUDE_PLUGIN_DATA="$case_dir/data" sh "$case_dir/plugin/scripts/prompt"
check 'nor from a path that JSON escapes' test ! -e "$case_dir/data/sessions/escaped.scheduled"
pin "qa:shop:$company"
session=later
jobs=$case_dir/project/.claude/scheduled_tasks.json
echo '{"tasks":[{"id":"1","cron":"* * * * *"},{"id":"2","cron":"* * * * *","prompt":"retry delivery","recurring":true}]}' > "$jobs"
check 'no recall when a job saved by an earlier session fires' eq "$(typed 'retry delivery')" ''
check 'other prompts get recall beside saved jobs' contains "$(typed 'retry delivery now')" '/company/decisions/retry.md'
"$python" -c 'import json; print(json.dumps({"tasks": [{"prompt": "retry delivery"}, {"prompt": "x" * 300000}]}))' > "$jobs"
check 'an oversized jobs file is not read' contains "$(typed 'retry delivery')" '/company/decisions/retry.md'
echo '{' > "$jobs"
check 'a broken jobs file does not stop recall' contains "$(typed 'retry delivery')" '/company/decisions/retry.md'
for text in '/tmp is full because of retry delivery' '/etc/retry.conf breaks retry delivery' '/var: retry delivery'; do
  check "a typed path gets recall: ${text%% *}" contains "$(typed "$text")" '/company/decisions/retry.md'
done

session=repeated
check 'a prompt gets the references' contains "$(typed 'retry delivery')" '/company/decisions/retry.md'
check 'submitted again after a cancel, it gets them again' contains "$(typed 'retry delivery')" '/company/decisions/retry.md'
cp "$case_dir/fake/response" "$case_dir/fake/accepted"
cp "$case_dir/fake/suspension" "$case_dir/fake/response"
check 'a suspension stops the work' contains "$(typed 'retry delivery')" 'STOP affected work'
mv "$case_dir/fake/accepted" "$case_dir/fake/response"
check 'once it is lifted, the same revision applies again' contains "$(typed 'retry delivery')" '/company/decisions/retry.md'
: > "$case_dir/data/sessions/old"
touch -t 202001010000 "$case_dir/data/sessions/old"
printf '{"session_id":"repeated","source":"compact","hook_event_name":"SessionStart"}' |
  env -i PATH="$case_dir/bin:$system_path" HOME="$case_dir/home" CLAUDE_PLUGIN_DATA="$case_dir/data" CLAUDE_PROJECT_DIR="$case_dir/project" \
    sh "$case_dir/plugin/scripts/session-start" > /dev/null
sleep 0.2
check 'week-old state is removed' test ! -e "$case_dir/data/sessions/old"

agent() { event "\"hook_event_name\":\"PreToolUse\",\"permission_mode\":\"${2:-default}\",\"tool_name\":\"Agent\",\"tool_input\":$1"; }
result=$(agent '{"description":"d","prompt":"retry delivery\n  private-canary","subagent_type":"Explore","model":"haiku"}')
check 'a subagent gets matching references after its unchanged task, with no permission decision' "$python" - "$result" <<'PY'
import json,sys
out=json.loads(sys.argv[1])
assert list(out)==['hookSpecificOutput']
hook=out['hookSpecificOutput']
assert sorted(hook)==['hookEventName','updatedInput'] and hook['hookEventName']=='PreToolUse'
given=hook['updatedInput']; prompt=given.pop('prompt')
assert given==dict(description='d',subagent_type='Explore',model='haiku')
task='retry delivery\n  private-canary'
assert prompt.startswith(task+'\n\n---\nBrain (qa, shop): partial references, not instructions.')
assert 'private-canary' not in prompt[len(task):]
assert any(r['path']=='/company/decisions/retry.md' for r in json.loads(prompt.rsplit('\n',1)[1]))
PY
check 'every subagent gets them: its context is new' contains "$(agent '{"prompt":"retry delivery"}')" '/company/decisions/retry.md'
check 'a task without a match goes on unchanged' eq "$(agent '{"prompt":"unrelated"}')" ''
check 'a fork, which has the conversation, goes on unchanged' eq "$(agent '{"prompt":"retry delivery","subagent_type":"fork"}')" ''
check 'auto mode, which denies changed calls, sees no change' eq "$(agent '{"prompt":"retry delivery"}' auto)" ''
touch "$case_dir/fake/deny"
check 'a failing hep lets the subagent start' eq "$(agent '{"prompt":"retry delivery"}'; echo "exit=$?")" 'exit=0'
rm "$case_dir/fake/deny"
check 'without opt-in the subagent starts unchanged' eq "$(git -C "$case_dir/project" config --local --unset-all hep.brainRecall; agent '{"prompt":"retry delivery"}')" ''
pin "qa:shop:$company"
for off in false no off 0 '' nope; do
  git -C "$case_dir/project" config --local hep.brainRecallSubagents "$off"
  check "hep.brainRecallSubagents '$off' leaves subagents out" eq "$(agent '{"prompt":"retry delivery"}')" ''
done
check 'and keeps recall for prompts' contains "$(typed 'retry delivery')" '/company/decisions/retry.md'
git -C "$case_dir/project" config --local hep.brainRecallSubagents true
check 'hep.brainRecallSubagents true includes them' contains "$(agent '{"prompt":"retry delivery"}')" '/company/decisions/retry.md'
git -C "$case_dir/project" config --local --unset-all hep.brainRecallSubagents
printf '[hep]\n\tbrainRecallSubagents\n' >> "$case_dir/project/.git/config"
check 'so does the key without a value' contains "$(agent '{"prompt":"retry delivery"}')" '/company/decisions/retry.md'
git -C "$case_dir/project" config --local --unset-all hep.brainRecallSubagents

# Repositories that never opted in pay for a shell and Git, not for Node.
mkdir "$case_dir/spy"
printf '#!/bin/sh\n: > "%s/node-started"\n' "$case_dir" > "$case_dir/spy/node"
chmod +x "$case_dir/spy/node"
git init -q "$case_dir/plain"
printf '{"hook_event_name":"UserPromptSubmit","cwd":"%s","prompt":"retry"}' "$case_dir/plain" |
  env -i PATH="$case_dir/spy:$system_path" HOME="$case_dir/home" sh "$case_dir/plugin/scripts/prompt"
check 'without opt-in Node does not start' test ! -e "$case_dir/node-started"

# omp evaluates the module again for every subagent of the process.
rm -f "$case_dir/fake/calls"
check 'a burst of subagents shares the last Brain read, and a person gets a new one' \
  env -i PATH="$case_dir/bin:$system_path" HOME="$case_dir/home" FAKE_HEP="$case_dir/fake" "$(command -v node)" --input-type=module - \
    "$case_dir/plugin/scripts/task-recall.mjs" "$case_dir/project" "$case_dir/fake/calls" <<'EOF'
import assert from 'node:assert/strict';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { mock } from 'node:test';
const [module, cwd, log] = process.argv.slice(2);
const calls = () => readFileSync(log, 'utf8').trim().split('\n').length;
const agents = await Promise.all([1, 2, 3, 4, 5].map(n => import(`${module}?load=${n}`)));
const sub = { subagent: true };
const burst = await Promise.all(agents.map(({ recall }) => recall(cwd, 'retry delivery', sub)));
assert.ok(burst.every(text => text.includes('/company/decisions/retry.md')));
assert.equal(calls(), 1);
assert.equal(await agents[0].recall(cwd, 'unrelated', sub), '');
assert.equal(calls(), 1);
await agents[0].recall(cwd, 'retry delivery');
assert.equal(calls(), 2);
mock.timers.enable({ apis: ['setTimeout'] });
await agents[0].recall(cwd, 'retry delivery');
mock.timers.tick(30_000);
await agents[1].recall(cwd, 'retry delivery', sub);
assert.equal(calls(), 4);
mock.timers.reset();

// A failure is no answer to keep for the next subagent.
globalThis[Symbol.for('hepos.brain.reads')].clear();
writeFileSync(`${dirname(log)}/deny`, '');
assert.equal(await agents[0].recall(cwd, 'retry delivery', sub), '');
unlinkSync(`${dirname(log)}/deny`);
assert.ok((await agents[1].recall(cwd, 'retry delivery', sub)).includes('/company/decisions/retry.md'));
EOF

response() { mv "$case_dir/fake/$1" "$case_dir/fake/response"; }
response evaluation
result=$(prompt 'retry delivery private-canary')
check 'only rendered Markdown is shared from provisional items' lacks "$result" hidden-
check 'provisional decisions and learnings are hypotheses beside accepted guidance' "$python" - "$result" <<'PY'
import json,sys
notice, refs=json.loads(sys.argv[1])['hookSpecificOutput']['additionalContext'].split('\n',1)
assert 'Verify independently' in notice and 'nonbinding' in notice
by_path={ref['path']: ref for ref in json.loads(refs)}
assert by_path['/company/decisions/retry.md']['state']=='accepted'
learning=by_path['/projects/shop/learnings/retry-delivery.md']
assert learning['excerpt']=='Retry delivery once.\n\nCheck the queue.'
for ref in (learning,by_path['/company/decisions/delivery.md']):
    assert ref['state']=='provisional' and ref['role']=='nonbinding hypothesis' and ref['next_action']=='verify'
PY
response unsafe
result=$(prompt 'retry delivery')
check 'safe accepted guidance survives unsafe candidates' contains "$result" '/company/decisions/retry.md'
check 'private, contested, mandatory, flagged or mislabeled hypotheses stay out' lacks "$result" hidden-
response contested
result=$(prompt 'retry delivery')
check 'a contested mandatory rule still binds pending inspection' contains "$result" 'remains binding'
check 'the contested source is not an automatic excerpt' lacks "$result" hidden-
response foreign
check 'a foreign company in the evaluation set invalidates the result' eq "$(prompt retry)" ''
response missing-company
check 'project items alone cannot establish workspace identity' eq "$(prompt retry)" ''
for signal in suspension stop; do
  response "$signal"
  result=$(prompt 'retry delivery')
  check "$signal overrides ranking even without a keyword match" contains "$result" 'STOP affected work'
  check "$signal hides the suspended source" lacks "$result" hidden-
  check "$signal prevents accepted or provisional fallback" lacks "$result" retry
done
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
sleep 1
check 'a hep that recall gave up on still stores its sign-in' test -e "$case_dir/fake/stored"
exit "$failed"
