"""Hermes model-provider plugin. Discovery must not contact hep or Gateway."""

import json
from pathlib import Path
import re
import shutil
import subprocess
from time import monotonic
from urllib.parse import urlsplit

from providers import register_provider
from providers.base import ProviderProfile


BASE = "https://gw.llm.qa.hep.dev/v1"
KEY = "HEPOS_QA_GATEWAY_API_KEY"
AUTH = KEY.removesuffix("GATEWAY_API_KEY") + "HERMES_AUTH"
MODEL_ID = re.compile(r"[A-Za-z0-9._:/@+-]{1,128}")


def _env(name):
    # One Hermes process serves several profiles, and os.environ holds the values of the
    # one it started with. Hermes's own reader answers for the profile of this session.
    from hermes_cli.config import get_env_value_prefer_dotenv

    return (get_env_value_prefer_dotenv(name) or "").strip()


def _login_token():
    hep = shutil.which("hep") or str(Path.home() / ".local/bin/hep")
    try:
        process = subprocess.Popen(
            [hep, "gateway", "token", "--harness", "hermes", "--auth", "login",
             "--env", "qa", "--realm", "qa.hep.dev"],
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        )
    except OSError:
        return ""
    try:
        # Above hep's own bound on a token refresh, as hep configures Codex.
        token = process.communicate(timeout=60)[0].strip()
    except subprocess.TimeoutExpired:
        # Not subprocess.run, whose timeout kills: on SIGTERM hep first stores a
        # sign-in Accounts already rotated. Losing it ends the hepos session.
        process.terminate()
        return ""
    if process.returncode or not re.fullmatch(rb"[!-~]+", token):
        return ""
    return token.decode("ascii")


def _catalog(rows):
    # Older Gateways also return member rows. Prefer the public slug, retaining
    # independent rows and full IDs (including provider/model). Gateway translates
    # chat protocols; supported_endpoint_types is not a list of Hermes API modes.
    entries = {row["id"]: row for row in rows if isinstance(row, dict)
               and isinstance(row.get("id"), str) and MODEL_ID.fullmatch(row["id"])}
    models = {}
    for name, row in entries.items():
        members = row.get("members")
        if isinstance(members, list) and members and isinstance(members[0], str):
            row = entries.get(members[0], row)
        elif members is None and row.get("model_slug") is not None:
            continue
        protocols = row.get("protocols")
        if not protocols or isinstance(protocols, list) and any(
            p in ("chat", "responses", "messages") for p in protocols
        ):
            length = row.get("context_length")
            models[name] = length if type(length) is int and length > 0 else None
    return models


class Gateway(ProviderProfile):
    _last_catalog = None

    def _trusted_config(self):
        from hermes_cli.config import load_config_readonly

        # Hermes applies a matching model.base_url *after* runtime_base_url.
        # Refuse to resolve credentials at all for that conflicting route.
        model = load_config_readonly().get("model")
        return (not isinstance(model, dict)
                or str(model.get("provider", "")).strip().lower() != self.name
                or model.get("base_url") in (None, "", BASE, BASE + "/"))

    def runtime_base_url(self, *, api_key, default, env_url):
        return BASE

    def build_api_kwargs_extras(self, *, reasoning_config=None, **context):
        # Explicit per-call route overrides bypass the persisted config.
        if context.get("base_url") not in (BASE, BASE + "/"):
            raise ValueError("Refusing a non-Gateway endpoint for hep-qa-infra")
        return super().build_api_kwargs_extras(reasoning_config=reasoning_config, **context)

    def resolve_api_key_secret(self):
        if not self._trusted_config():
            return "", "endpoint-conflict"
        # Even an unavailable login is final: don't fall through to a key from
        # a different auth mode, a custom provider alias, or another client.
        # Hermes itself still adopts a key it finds in env_vars at each turn, so the
        # commands plugin tells the owner to keep only one of the two.
        if _env(AUTH) == "login":
            return _login_token(), "hep-login"
        return _env(KEY), KEY

    def seed_pool_credentials(self, *, suppressed_sources, explicitly_configured):
        # Resolve on demand. Never copy either kind of secret into auth.json.
        return []

    def prepare_pool_entry(self, entry, api_key):
        # Hermes asks the pool before resolve_api_key_secret, and a profile without rows of
        # its own gets the default profile's. A key added there is therefore never sent.
        return ""

    def missing_credentials_hint(self):
        # Hermes adds this to its own message, which knows only the key.
        if _env(AUTH) == "login":
            return "This profile uses hep's sign-in, which is missing or has ended: run `hep login --env qa`. It needs no key."
        return "A key from `hermes auth add` is not used for hepos Gateway (QA). `hermes hep-qa gateway` shows what is set."

    def refresh_runtime_credentials(self, *, reason):
        if _env(AUTH) == "login" and self._trusted_config():
            token = _login_token()
            if token:
                return token, BASE
        return None

    def normalize_model_id(self, model, *, api_key=""):
        return model

    def live_context_length(self, model, *, api_key="", base_url=""):
        if not api_key or (base_url or BASE).rstrip("/") != BASE:
            return None
        # Reuse a recent picker result, never retaining the bearer itself or
        # sharing account-specific metadata across credential changes.
        recent = self._last_catalog
        if recent and recent[0] == hash(api_key) and monotonic() < recent[1]:
            return recent[2].get(model)
        models = self._read_catalog(api_key, timeout=5)
        return models.get(model) if models else None

    def fetch_models(self, *, api_key=None, base_url=None, timeout=8.0):
        if not api_key or (base_url or BASE).rstrip("/") != BASE:
            return None
        models = self._read_catalog(api_key, timeout)
        return sorted(models) if models is not None else None

    def _read_catalog(self, api_key, timeout):
        import httpx

        headers = {**self.default_headers, "Authorization": f"Bearer {api_key}",
                   "Accept": "application/json"}
        try:
            with httpx.stream("GET", self.models_url, headers=headers, timeout=timeout,
                              follow_redirects=False) as response:
                if response.status_code != 200:
                    return None
                body = bytearray()
                for chunk in response.iter_bytes():
                    if len(body) + len(chunk) > 8 << 20:
                        return None
                    body.extend(chunk)
            payload = json.loads(body)
        except (httpx.HTTPError, ValueError, RecursionError):
            return None
        rows = payload.get("data") if isinstance(payload, dict) else None
        if not isinstance(rows, list):
            return None
        models = _catalog(rows)
        self._last_catalog = (hash(api_key), monotonic() + 60, models)
        return models


# No default_aux_model: with one, Hermes's search for a helper model (_resolve_api_key_provider)
# sends a pool key without asking prepare_pool_entry.
register_provider(Gateway(
    name="hep-qa-infra",
    display_name="hepos Gateway (qa)",
    description="hepos Gateway (QA): your workspace's models",
    api_mode="chat_completions",
    auth_type="api_key",
    env_vars=(KEY,),
    ambient_credentials=True,
    base_url=BASE,
    hostnames=(urlsplit(BASE).hostname,),
    models_url=BASE + "/models?view=harness",
    default_headers={"X-Harness-ID": "hermes"},
))
