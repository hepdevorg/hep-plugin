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
import contextlib, io, json, runpy, sys, types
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
render = dict(id='brain.render', source='checkout', state='skipped', reason='configuration_unconfirmed')
config = dict(id='brain.config', source='checkout', state='skipped', reason='not_configured')
report['checks'] = [config, render]
assert 'brain.render: configuration_unconfirmed' in run('doctor', report), 'what hep says of a repository without Brain'
assert 'brain.config: not set up, or turned off, in this repository' in run('doctor', report)
def brain():
    # What `hermes hep-qa brain` prints.
    output = io.StringIO()
    with contextlib.redirect_stdout(output):
        plugin['_cli'](types.SimpleNamespace(topic='brain', action=None))
    return output.getvalue()
sys.modules['hermes_cli'] = types.ModuleType('hermes_cli')
sys.modules['hermes_cli.config'] = types.SimpleNamespace(load_config_readonly=dict)
Path('.git').mkdir()
assert 'brain-init' in brain()
Path('.brain.yaml').touch()
assert 'brain-init' not in brain(), 'a repository that turned Brain off is not asked to set it up'
Path('.brain.yaml').unlink()
Path('.git').rmdir()
config['reason'] = 'turned_off'
assert 'brain.config: turned off in this repository' in run('doctor', report), 'as a later hep says it'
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

class Context:
    skills = {}
    def register_command(self, *args, **options): pass
    register_cli_command = register_system_prompt_section = register_command
    def register_skill(self, name, path, description=''): self.skills[name] = description
plugin['register'](Context())
assert len(Context.skills) > 10 and all(Context.skills.values()), 'the agent sees only the description given here'
assert Context.skills['hep-qa-setup'].startswith('Set up or resume hepos in Hermes Agent')
PY

check 'Hermes: a session of one profile never sends the key of the profile that started Hermes' run_python "$python" <<'PY'
import os, runpy, sys, types
from pathlib import Path

# One Hermes process, started by the default profile, serves a session of `work`.
profile = {}
def stub(name, **members):
    sys.modules[name] = types.ModuleType(name)
    vars(sys.modules[name]).update(members)
class ProviderProfile:
    def __init__(self, **fields): vars(self).update(fields)
registered = {}
stub('providers', register_provider=lambda p: registered.update({p.name: p}), get_provider_profile=registered.get)
stub('providers.base', ProviderProfile=ProviderProfile)
stub('hermes_cli')
stub('hermes_cli.config', load_config_readonly=dict, get_env_value_prefer_dotenv=profile.get)
pool = []
stub('hermes_cli.auth', read_credential_pool=lambda provider: pool if provider == 'hep-qa-infra' else [])

root = Path(sys.argv[1]) / 'hep-qa'
runpy.run_path(str(root / 'provider/__init__.py'))
gateway = registered['hep-qa-infra']
status = runpy.run_path(str(root / '__init__.py'))['_gateway']
(Path.home() / 'token').write_text('work-sign-in')
KEY, AUTH = 'HEPOS_QA_GATEWAY_API_KEY', 'HEPOS_QA_HERMES_AUTH'

os.environ[KEY] = 'default-key'
profile[AUTH] = 'login'
assert gateway.resolve_api_key_secret() == ('work-sign-in', 'hep-login')
assert gateway.refresh_runtime_credentials(reason='unauthorized')[0] == 'work-sign-in'
assert 'login requested' in status({}, False)
del profile[AUTH]
assert gateway.resolve_api_key_secret()[0] == '', 'no credential of its own: nothing to send'

del os.environ[KEY]
os.environ[AUTH] = 'login'
profile[KEY] = 'work-key'
assert gateway.resolve_api_key_secret() == ('work-key', KEY)
assert gateway.refresh_runtime_credentials(reason='unauthorized') is None
assert 'key present' in status({}, False)

profile[AUTH] = 'login'
assert 'Hermes sends the key first' in status({}, False), 'both are set: say which one Hermes uses'

# Hermes asks its credential pool first, and gives a profile without one the default profile's.
assert 'credential pool' not in status({}, False)
pool.append({'access_token': 'default-pool-key'})
assert gateway.prepare_pool_entry(pool[0], 'default-pool-key') == '', 'a pool key is never sent'
assert not getattr(gateway, 'default_aux_model', ''), 'with one, Hermes sends pool keys to helpers without prepare_pool_entry'
told = status({}, False)
assert 'It is not used' in told and 'hermes auth remove hep-qa-infra' in told and 'default-pool-key' not in told
assert 'hep login --env qa' in gateway.missing_credentials_hint()
del profile[AUTH]
assert 'hep login' not in gateway.missing_credentials_hint()
(Path.home() / 'calls').write_text('')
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
assert 'hep brain' not in text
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
# Hermes serves another profile's session in this process: its own secrets count, not this environment.
from agent import secret_scope
secret_scope.set_multiplex_active(True)
scope = secret_scope.set_secret_scope({'HEPOS_QA_GATEWAY_API_KEY': 'work-key'})
assert qa.resolve_api_key_secret()[0] == 'work-key'
assert get_provider_profile('hep').resolve_api_key_secret()[0] == ''
secret_scope.reset_secret_scope(scope)
secret_scope.set_multiplex_active(False)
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

  check 'Hermes: a key in the credential pool of one profile reaches no session, helpers included' run_python "$HERMES_PYTHON" <<'PY'
import json, os
from pathlib import Path
from agent import secret_scope
from agent.auxiliary_client import _get_cached_client, shutdown_cached_clients
from hermes_cli.auth import AuthError, read_credential_pool
from hermes_cli.runtime_provider import resolve_runtime_provider
from hermes_constants import reset_hermes_home_override, set_hermes_home_override

root = Path(os.environ['HERMES_HOME'])
work = root / 'profiles/work'
work.mkdir(parents=True)
config = 'plugins:\n  enabled: [hep, hep-qa]\n'
for home in (root, work):
    (home / 'config.yaml').write_text(config)
(work / 'plugins').symlink_to(root / 'plugins')
(Path.home() / 'token').write_text('sign-in')
qa_login = {'HEPOS_QA_HERMES_AUTH': 'login'}
providers = {'hep': 'HEPOS_GATEWAY_API_KEY', 'hep-qa-infra': 'HEPOS_QA_GATEWAY_API_KEY'}

def pool(home, key):
    row = dict(id='a1', label='api-key-1', auth_type='api_key', priority=0, source='manual', access_token=key)
    (home / 'auth.json').write_text(json.dumps({'version': 1, 'providers': {}, 'credential_pool': {p: [row] for p in providers}}))

def sent(home, secrets, provider):
    # The keys of the main model and of a helper, in one process that serves every profile.
    home_token, scope = set_hermes_home_override(str(home)), secret_scope.set_secret_scope(secrets)
    try:
        assert read_credential_pool(provider) or home == root, 'Hermes offers the pool key'
        try:
            main = resolve_runtime_provider(requested=provider, target_model='hep/virtual/test')['api_key']
        except AuthError:
            main = None
        helper, _ = _get_cached_client(provider, 'hep/virtual/test')
        return main, helper and helper.api_key
    finally:
        shutdown_cached_clients()
        secret_scope.reset_secret_scope(scope)
        reset_hermes_home_override(home_token)

secret_scope.set_multiplex_active(True)
for owner, other in ((root, work), (work, root)):
    for home in (root, work):
        (home / 'auth.json').unlink(missing_ok=True)
    pool(owner, 'pool-key-000001')
    for home in (owner, other):
        for provider, name in providers.items():
            assert sent(home, {name: 'own-key-0000001'}, provider) == ('own-key-0000001',) * 2, (home, provider)
            assert sent(home, {}, provider) == (None, None), (home, provider)
    assert sent(other, qa_login, 'hep-qa-infra') == ('sign-in', 'sign-in')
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
