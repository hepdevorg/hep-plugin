#!/bin/sh
# Set HERMES_PYTHON to the pinned Hermes Agent interpreter to include real
# discovery, skill loading, model picker and runtime credential resolution.
# shellcheck source=tests/lib disable=SC2329 # run_python is invoked by check
. "$(dirname -- "$0")/lib"
generated_tree
mkdir -p "$work/home" "$work/bin" "$work/profile/plugins"
cat > "$work/bin/hep" <<'SH'
#!/bin/sh
printf '%s\n' "$*" >> "$HOME/calls"
echo 'hidden-value error' >&2
case "$*" in
  'doctor --harness hermes --env qa --json'|'workspaces list --env qa --json') cat "$HOME/report" ;;
  'gateway token --harness hermes --auth login --env qa --realm qa.hep.dev')
    if [ -e "$HOME/slow" ]; then
      # As hep does while it stores a sign-in Accounts already rotated.
      trap 'sleep 0.3; : > "$HOME/stored"; exit 130' TERM
      sleep 10 > /dev/null 2>&1 &
      wait
    fi
    cat "$HOME/token"
    ;;
  *) exit 2 ;;
esac
SH
chmod +x "$work/bin/hep"
cd "$work" || exit 1

run_python() {
  env -i HOME="$work/home" HERMES_HOME="$work/profile" HERMES_DISABLE_LAZY_INSTALLS=1 \
    PATH="$work/bin:$system_path" PYTHONDONTWRITEBYTECODE=1 "$1" - "$tree/hermes"
}

check 'Hermes chat never runs hep; local checks reject ambiguous or wrong-scope evidence' run_python "$python" <<'PY'
import json, runpy, sys
from pathlib import Path

plugin = runpy.run_path(str(Path(sys.argv[1]) / 'hep-qa/__init__.py'))
home = Path.home()
for args in ('doctor', 'workspace', 'gateway models', 'hepm', 'setup', 'unknown private input'):
    answer = plugin['_slash'](args)
    assert 'private input' not in answer and 'hermes hep-qa' in answer
assert not (home / 'calls').exists()

def run(topic, data):
    (home / 'report').write_text(json.dumps(data))
    answer = plugin['_' + topic]()
    assert 'hidden-value' not in answer
    return answer

report = dict(schema_version=1, harness='hermes', environment='qa', observed_at='2026-10-01T00:00:00Z',
              checks=[dict(id='cli.session', source='credential_store', state='failed', reason='signed_out',
                           error='hidden-value', action='hidden-value')])
assert 'hep login --env qa' in run('doctor', report)
assert 'inconclusive' in run('doctor', dict(report, environment='prod'))
outside = dict(id='brain.config', source='checkout', state='unavailable', reason='no_accessible_checkout')
assert 'inside a Git checkout' in run('doctor', dict(report, checks=[outside]))
report['checks'] *= 2
assert 'signed_out' not in run('doctor', report)
row = dict(name='Acme', id='hidden-value', current=True, email='hidden-value@example.com')
assert 'Acme' in run('workspace', dict(env='qa', workspaces=[row]))
assert 'Acme' not in run('workspace', dict(env='prod', workspaces=[row]))
assert 'Acme' not in run('workspace', dict(env='qa', workspaces=[row, row]))
for name in ('hidden-value\x1b[2J', 'hidden-value@example.com', 'hidden-value\u202e'):
    assert 'withheld' in run('workspace', dict(env='qa', workspaces=[dict(row, name=name)]))

def mcp(**entry):
    return plugin['_hepm']({'mcp_servers': {'hepm-qa': entry}})
assert 'OAuth configured' in mcp(url='https://gw.mcp.qa.hep.dev/', auth='oauth')
assert 'unexpected' in mcp(url='https://gw.mcp.hep.dev/', auth='oauth')
assert 'limited' in mcp(command='hep', args='mcp serve --server hepm --env qa --auth login'.split())
assert 'disabled' in mcp(url='https://gw.mcp.qa.hep.dev/', auth='oauth', enabled=False)
PY

check 'Hermes names the hep command for recall only where hep is, without running it' run_python "$python" <<'PY'
import os, runpy, sys, types
from pathlib import Path

servers = {'hepm-qa': {}}
config = types.ModuleType('hermes_cli.config')
config.load_config_readonly = lambda: {'mcp_servers': servers}
sys.modules.update({'hermes_cli': types.ModuleType('hermes_cli'), 'hermes_cli.config': config})
guidance = runpy.run_path(str(Path(sys.argv[1]) / 'hep-qa/__init__.py'))['_brain_guidance']
calls = Path.home() / 'calls'
before = calls.read_text()
assert "Without that tool run in a terminal: `hep brain recall --env qa '<question>'`." in guidance(None)
os.environ['PATH'] = '/usr/bin:/bin'
assert 'brain_recall' in guidance(None) and 'hep brain recall' not in guidance(None)
local = Path.home() / '.local/bin/hep'
local.parent.mkdir(parents=True)
local.write_text('')
local.chmod(0o700)
assert '`~/.local/bin/hep brain recall --env qa' in guidance(None)
assert calls.read_text() == before
local.unlink()
servers.clear()
assert guidance(None) == ''
PY

if [ -n "${HERMES_PYTHON:-}" ]; then
  check 'Hermes Agent isolates environments, resolves skills, filters catalog and refreshes login' run_python "$HERMES_PYTHON" <<'PY'
import json, os, sys
from pathlib import Path
from shutil import copytree
from contextlib import contextmanager
from unittest.mock import patch
import httpx

home = Path.home()
root = Path(os.environ['HERMES_HOME'])
(root / 'config.yaml').write_text('plugins:\n  enabled: [hep, hep-qa]\n')
for plugin, name in [('hep', 'hep'), ('hep-qa', 'hep-qa-infra')]:
    src = Path(sys.argv[1]) / plugin
    copytree(src, root / 'plugins' / plugin)
    copytree(src / 'provider', root / 'plugins' / (name + '-gateway'))
from providers import get_provider_profile

# A fresh provider lookup must work before ordinary plugin discovery.
qa = get_provider_profile('hep-qa-infra')
assert qa.base_url == 'https://gw.llm.qa.hep.dev/v1'
from hermes_cli.plugins import discover_plugins, get_plugin_command_handler
from hermes_cli.models import provider_model_ids
from hermes_cli.runtime_provider import resolve_runtime_provider
from tools.skills_tool import skill_view, skills_list

discover_plugins()
from hermes_cli.plugins import render_system_prompt_sections
# Brain guidance needs this plugin's hepm, and starts no command.
def sections():
    return {s.id: s.content for s in render_system_prompt_sections({'platform': 'cli'})}
assert not sections()
(root / 'config.yaml').write_text('plugins:\n  enabled: [hep, hep-qa]\nmcp_servers:\n'
                                  '  hepm:\n    url: https://gw.mcp.hep.dev/\n    enabled: false\n'
                                  '  hepm-qa:\n    url: https://gw.mcp.qa.hep.dev/\n')
text, = sections().values()
assert 'private session with the owner, use it by default' in text and 'follow the hep-qa:hep-qa-brain skill' in text
assert json.loads(skill_view('hep-qa:hep-qa-brain'))['success']
assert 'any session others can read, use Brain only when the owner asks' in text
assert "Without that tool run in a terminal: `hep brain recall --env qa '<question>'`" in text
for plugin in ('hep', 'hep-qa'):
    assert 'private input' not in get_plugin_command_handler(plugin)('doctor private input')
    qualified = f'{plugin}:{plugin}-setup'
    bundled = json.loads(skill_view(qualified))
    assert bundled['success']
    # A Registry copy added during the session must not shadow the plugin.
    bare = plugin + '-setup'
    directory = root / 'skills' / bare
    directory.mkdir(parents=True)
    (directory / 'SKILL.md').write_text(f'---\nname: {bare}\ndescription: Registry fixture\n---\nregistry-test-content\n')
    assert bare in [row['name'] for row in json.loads(skills_list())['skills']]
    assert 'registry-test-content' in json.loads(skill_view(bare))['content']
    assert json.loads(skill_view(qualified))['content'] == bundled['content']
os.environ.update(HEPOS_GATEWAY_API_KEY='prod-key', HEPOS_QA_GATEWAY_API_KEY='qa-key')
assert get_provider_profile('hep').resolve_api_key_secret()[0] == 'prod-key'
assert qa.fetch_models(api_key='qa-key', base_url='https://gw.llm.hep.dev/v1') is None

@contextmanager
def catalog(method, url, *, headers, timeout, follow_redirects):
    assert method == 'GET' and url == 'https://gw.llm.qa.hep.dev/v1/models?view=harness'
    assert not follow_redirects and headers['Authorization'] == 'Bearer qa-key'
    assert headers['X-Harness-ID'] == 'hermes'
    yield httpx.Response(200, json={'data': [
        {'id': 'hep/virtual/implementation', 'supported_endpoint_types': ['openai'], 'context_length': 8192},
        {'id': 'openai/gpt-6.1-sol'}, {'id': 'unsafe\nrow'}, {'id': 'embed', 'protocols': ['embeddings']},
        {'id': 'member', 'model_slug': 'hep/virtual/implementation'},
    ]})

with patch.object(httpx, 'stream', catalog):
    assert provider_model_ids(qa.name, force_refresh=True) == ['hep/virtual/implementation', 'openai/gpt-6.1-sol']
    assert qa.live_context_length('hep/virtual/implementation', api_key='qa-key') == 8192
assert 'gateway token' not in (home / 'calls').read_text()
os.environ['HEPOS_QA_HERMES_AUTH'] = 'login'
(home / 'token').write_text('login-token\n')
route = resolve_runtime_provider(requested=qa.name, target_model='hep/virtual/implementation')
assert route['api_mode'] == 'chat_completions' and route['api_key'] == 'login-token'
(home / 'token').write_text('rotated')
assert qa.refresh_runtime_credentials(reason='unauthorized') == ('rotated', 'https://gw.llm.qa.hep.dev/v1')
# Hermes gives up on a slow refresh without losing the sign-in hep is storing.
import subprocess, time
communicate = subprocess.Popen.communicate
(home / 'slow').touch()
with patch.object(subprocess.Popen, 'communicate', lambda self, timeout: communicate(self, timeout=timeout / 120)):
    assert qa.resolve_api_key_secret()[0] == ''
for _ in range(60):
    if (home / 'stored').exists():
        break
    time.sleep(0.05)
assert (home / 'stored').exists()
(home / 'slow').unlink()
(home / 'token').write_text('private\nunexpected')
assert qa.resolve_api_key_secret()[0] == ''
assert get_provider_profile('hep').resolve_api_key_secret()[0] == 'prod-key'
if (root / 'auth.json').exists():
    assert 'login-token' not in (root / 'auth.json').read_text()
PY

  check 'Hermes refuses foreign inference routes before resolving login or sending messages' run_python "$HERMES_PYTHON" <<'PY'
import os
from pathlib import Path
root = Path(os.environ['HERMES_HOME'])
foreign = 'https://gw.llm.qa.hep.dev.example.org/v1'
(root / 'config.yaml').write_text(f'model:\n  provider: hep-qa-infra\n  base_url: {foreign}\n')
calls = Path.home() / 'calls'
before = calls.read_text()
from agent.transports.chat_completions import ChatCompletionsTransport
from hermes_cli.auth import AuthError
from hermes_cli.runtime_provider import resolve_runtime_provider
from providers import get_provider_profile

os.environ['HEPOS_QA_GATEWAY_API_KEY'] = 'qa-key'
qa = get_provider_profile('hep-qa-infra')
for mode in ('key', 'login'):
    os.environ['HEPOS_QA_HERMES_AUTH'] = mode
    try:
        resolve_runtime_provider(requested=qa.name)
    except AuthError as error:
        assert error.code == 'missing_api_key'
    else:
        raise AssertionError('foreign model.base_url accepted')
    assert qa.refresh_runtime_credentials(reason='unauthorized') is None
assert calls.read_text() == before

transport = ChatCompletionsTransport()
def request(url):
    return transport.build_kwargs(model='hep/virtual/test', messages=[{'role':'user','content':'hi'}],
                                  provider_profile=qa, base_url=url)
assert request(qa.base_url)['model'] == 'hep/virtual/test'
try:
    request(foreign)
except ValueError as error:
    assert 'non-Gateway endpoint' in str(error)
else:
    raise AssertionError('foreign explicit route accepted')
PY
fi
exit "$failed"
