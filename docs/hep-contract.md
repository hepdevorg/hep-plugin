# What the plugin needs from hep

The plugin never writes a harness's configuration: `hep` does every write and the plugin only runs
it ([hep-cli ADR 0006](https://github.com/hepdevorg/hep-cli/blob/main/docs/adr/0006-hep-cli-owns-harness-configuration.md)).
This page lists every `hep` command, flag, exit code and JSON field the plugin uses. Each row's status
is **exists**: on hep-cli `main` (checked at `7d33182`; the omp and Pi rows at `ad0b13d`, the OpenCode
rows at `51d31df`; the Codex, `hep workspaces`, `--check`, `--models-only` and Claude Code entry rows
at `6581aed`).

`<env>` is the Plugin environment (`prod` for `hep`, `qa` for `hep-qa`; the plugin's `env` file, and
written into its skills), and `<other>` the other one. `<harness>` is the plugin's harness ID,
`claude-code`, `omp`, `pi`, `opencode` or `codex`; Kiro and Antigravity have none in hep, so their
plugins run no `hep install` and no command takes `--harness` for them. `<provider>` is the Gateway's model provider, `hep`
for prod and `hep-qa-infra` for QA. Every `hep` call passes `--env <env>` except `hep version`, which has no
environment. The session-start hook treats any failure, timeout or unknown flag as "nothing to report"
and stays silent; the skills explain the failure to the user.

## Finding hep

| What | Used by | Status |
|---|---|---|
| `hep` on `PATH`, else `~/.local/bin/hep`, where `install.sh` puts it | hook, skills | exists |
| `https://github.com/hepdevorg/hep-cli/releases/latest/download/install.sh`, downloaded with `curl -q --proto '=https' --proto-redir '=https' -fsSL` and run with `sh` (hep-cli `docs/install.md`) | `setup` | exists |

## Commands

| Command | Used by | Status |
|---|---|---|
| `hep status --json --env <env>` | hook (Setup, Brain offer, Model refresh), `doctor` | exists. Kiro and Antigravity read only `gateway.session.signed_in` from it |
| `hep --env <env> brain api GET /v1/resolve?project=<slug> --json` | Task recall checks `chain` and company `scope.id` in `items`. A suspension or `next_action: stop` suppresses all excerpts. Clean company/project decisions and learnings come from accepted `items` or optional `under_evaluation` (`provisional`, `untrusted: true`, `next_action: verify`, nonmandatory). No task text or keywords in the request. | exists; without `under_evaluation` only accepted excerpts are available |
| `hep --env <env> brain scope show /company --json` | The user pins the workspace's company scope `id` when enabling task recall. | exists |
| `hep status --json --env <other>` | Claude Code only: hook (environment conflict), `doctor` | exists |
| `hep version --json --check` | hook (Update notice), `doctor` | exists |
| `hep login --env <env>` | `setup`, `brain-init` (every harness, Kiro and Antigravity included) | exists. Device grant: prints the address and code on stderr, waits, then prints `Signed in to …` |
| `hep workspaces list --json --env <env>` | `setup`, `doctor` | exists. `workspaces[]`: `id`, `name`, `role`, `personal`, `products` (hep's product IDs: `gateway`, `hepm`, `registry`, `brain`, `approvals`, `publish`, `todo`, `flows`, `chat`), `current` (the workspace hep's sign-in uses) |
| `hep workspaces use <name-or-id> --env <env>` | `setup` | exists. Selects the workspace for every terminal of the environment |
| `hep install gateway --harness <harness> --env <env> --yes` | `setup`; printed by `doctor` (Claude Code) | exists. For omp, with `--yes` and no `--omp-profile`, hep installs into the profile omp runs: `OMP_PROFILE` when set (even empty), else `PI_PROFILE`, trimmed, else the default profile. For Pi, into `$PI_CODING_AGENT_DIR` or `~/.pi/agent`. For OpenCode (2.1.0 or later, login mode), hep's Gateway plugin into `${OPENCODE_CONFIG_DIR:-${XDG_CONFIG_HOME:-~/.config}/opencode}/plugins/hepos-gateway-<provider>/`, signed in with `/connect`. For Codex (0.164 or later), the provider `[model_providers.<provider>]` in `$CODEX_HOME/config.toml` with `model_catalog_url` `<gateway>/v1/codex/models`, selected in `$CODEX_HOME/<provider>.config.toml`, which `codex --profile <provider>` runs; Codex 0.166 and later sign in themselves (`gateway_oauth`, in the browser), 0.164 and 0.165 through `hep gateway token` on hep's sign-in |
| `hep install gateway --harness codex --env <env> --make-default --yes` | `setup` (Codex), when the user makes hepos Codex's default provider | exists. Writes the selection (`model_provider`) into `config.toml` itself instead of the profile |
| `hep install gateway --harness claude-code --env <env> --models-only` | hook (every 6 h), `reload-models`; printed by `doctor` | exists |
| `hep install registry --harness claude-code --env <env> --skill <name>,… --agent <name>,… --yes` | `setup` | exists |
| `hep install registry --harness omp --env <env> --agent <name>,… --yes` | `setup` (omp) | exists. Skills do not go into omp (hep's skills tool has no omp), only agents |
| `hep install registry --harness pi --env <env> --skill <name>,… --yes` | `setup` (Pi) | exists. Agents do not go into Pi (agnthub has no Pi), only skills |
| `hep install registry --harness opencode --env <env> --skill <name>,… --agent <name>,… --yes` | `setup` (OpenCode) | exists |
| `hep install registry --harness codex --env <env> --skill <name>,… --agent <name>,… --yes` | `setup` (Codex) | exists. Skills with the skills CLI, agents with agnthub |
| `hep install registry --harness <harness> --env <env>` (terminal picker) | printed by `setup` and `doctor` | exists |
| `hep uninstall gateway --harness claude-code --env <other>` | printed by `doctor` | exists |
| `hep uninstall hepm --harness omp --omp-profile <profile> --env <env>` | printed by `doctor` (omp), to remove the stdio hepm an earlier `hep install hepm` added next to the plugin's | exists |
| `hep uninstall hepm --harness pi --env <env>` | printed by `doctor` (Pi), to remove the stdio `hepm` (`hepm-qa`) an earlier `hep install hepm` added, which takes the plugin's place (same name) | exists |
| `hep uninstall hepm --harness opencode --env <env>` | printed by `doctor` (OpenCode), to remove the stdio `hepm` (`hepm-qa`) an earlier `hep install hepm` added, which the plugin's replaces while it is installed (same name) | exists |
| `hep uninstall hepm --harness codex --env <env>` | printed by `doctor` (Codex), to remove the stdio `[mcp_servers.hepm]` (`hepm-qa`) an earlier `hep install hepm` added to `$CODEX_HOME/config.toml`, which takes the plugin's place (same name) | exists |
| `hep brain init --project <slug> --env <env>` | `brain-init` | exists |
| `hep brain sync --env <env>` | `brain-init` | exists |
| `hep brain sync --check --env <env>` | `hepos-brain` | exit 4 means regenerate in the same environment and review the diff |
| `hep brain context`, `recall`, `search`, `related` | `hepos-brain` | use `--env <env>` throughout; history and related claims are not instructions |
| `hep brain compare --stdin --json`, `capture --stdin --json` | `hepos-brain` | same environment and draft; retain comparison proof, operation ID and unchanged classifications on reconsideration |
| `hep brain scope show /projects/<slug> --json` | `hepos-brain` | obtain the authorized project UUID in the same environment before reporting a use |
| `hep brain dream-history --scope <scope> --json` | `hepos-brain` | inspect suggestions separately from applied actions; pass `--before <uuid>` to continue |
| `hep brain attest`, `challenge`, `findings`, `resolve-objection` | `hepos-brain` | `--env <env> --stdin --json`; evidence references only, machine findings are not votes |
| `hep brain activity --since <time> --json`, `revert-preview` | `hepos-brain` | on demand in the selected environment; preview is not approval |

The plugin never runs `hep install hepm`: it ships hepm itself as the HTTP MCP server `hepm` in each
plugin's `.mcp.json` (`https://gw.mcp.hep.dev/` for prod, `https://gw.mcp.qa.hep.dev/` for QA),
which the harness signs in to with OAuth (`/mcp` in Claude Code, `/mcp reauth <plugin>:hepm` in omp). Pi
reads no plugin `.mcp.json`: the Pi extension registers `hepm` (`hepm-qa` for QA, the names
`hep install hepm` gives its stdio server) at the same URLs, signed in with `/mcp login`. Neither does
OpenCode: its plugin adds the remote server `hepm` (`hepm-qa`) at the same URLs, signed in in `/mcps` or
with `opencode mcp auth`, and replaces a same-name server from OpenCode's configuration. Codex reads the
plugin's `.mcp.json` without prefixing its servers, so there it is named `hepm` (`hepm-qa`), signed in
with `codex mcp login`; a same-name server in Codex's `config.toml` takes its place. Kiro reads the
power's Agent Plugins `mcp.json` (`hepm`, `streamable-http`) as `power-<plugin>-hepm`, and Antigravity
the plugin's `mcp_config.json` (`hepm`) as `<plugin>_hepm`; both sign in with OAuth themselves.

Kiro and Antigravity use only `hep status`, `hep version`, `hep login`, `hep workspaces` and
`hep brain`: hep has no harness ID for them, so `setup` skips the Gateway and the Registry, `doctor`
has no rows for either, and the session start counts Setup as `gateway.session.signed_in`.

## Exit codes

From hep-cli `docs/commands.md`, "Exit codes" (exists):

| Code | The plugin reads it as |
|---|---|
| 0 | done |
| 2 | usage, including a hep older than a flag the plugin passes (`--check`, `--models-only`) |
| 3 | `--models-only`: no Claude Code Gateway install for the environment |
| 4 | conflict: a value hep manages was changed by hand (`setup` and `reload-models` ask before `--force`); `brain init` when `.brain.yaml` exists |
| 5 | not signed in or refused: run `hep login --env <env>` |

`hep install gateway --harness claude-code --env <env> --models-only` prints one line on stdout
and exits 0 whether or not the models changed. When the Gateway does not answer within 3 s it changes
nothing, prints one line on stderr and still exits 0.

## `hep status --json --env <env>`

One compact JSON object keyed by product (`gateway`, `hepm`, `registry`). The keys come in no
fixed order, so the hook reads the `gateway` member by matching braces, not by position.

| Field | Used by | Meaning to the plugin | Status |
|---|---|---|---|
| `gateway.installs[].harness` | hook, `doctor` | an entry with the plugin's harness means Setup is done for that environment. In `<other>`'s status, `"claude-code"` means an environment conflict (Claude Code only) | exists |
| `gateway.installs[].profile` | hook, `doctor` (omp) | the omp profile of an omp entry (`default` for the default profile); Setup in omp needs the entry of the profile omp runs (`OMP_PROFILE`, which omp sets for a named profile only, else `default`). The hook relies on Go printing an entry's `harness`, `name` and `profile` in that order | exists |
| omp, Pi and OpenCode entry: `sign_in.signed_in`, `sign_in.how`, `sign_in.models.ok`, `sign_in.models.error`, `sign_in.error` | `doctor` (omp, Pi, OpenCode) | the Gateway extension's own sign-in (as it last reported it), what to run to sign in (`/login <provider> inside omp …`), and its `/v1/models` check | exists |
| Codex entry: `sign_in.by`, `sign_in.how`, `sign_in.signed_in`, `sign_in.models.ok`, `sign_in.models.error`, `sign_in.error` | `setup`, `doctor` (Codex) | `by` is `codex` for Codex 0.166 and later, which keep their own sign-in: then `how` is "Codex signs in itself in the browser when it starts" and hep reports neither `signed_in: true` nor a model check. `by` is `hep` for Codex 0.164 and 0.165: hep's sign-in and its `/v1/models` check, with `how` `hep login --env <env>` when signed out | exists |
| `hepm.installs[]`: `harness`, `profile` | `doctor` (omp, Pi, OpenCode, Codex) | an omp entry for the running profile, or a Pi, OpenCode or Codex entry, is a stdio hepm hep added | exists |
| `gateway.session.signed_in`, `gateway.session.error` | hook (Claude Code in login mode: sign-in ended; Kiro and Antigravity: Setup), `setup`, `doctor` | hep's sign-in, which Claude Code's `apiKeyHelper` (`hep gateway token`) and every `hep` command use; present without any Gateway install | exists |
| `gateway.session.models.ok`, `.error` | `doctor` | the Gateway answers `/v1/models` | exists |
| `gateway.installs[].sign_in.models.ok` | `doctor` | the same, for the Claude Code entry | exists |
| `registry.packages[]`: `kind`, `name`, `harness`, `pending` | `doctor` | Registry skills and agents installed for Claude Code | exists |
| Claude Code entry: `scope` (`user` or `project`) | `doctor` | where the settings were written | exists |
| Claude Code entry: `api_key_helper` | `doctor` | absolute path of the executable in `apiKeyHelper`, as Claude Code's settings have it now; `""` when missing. The doctor checks it exists and has no `/Cellar/` | exists |
| Claude Code entry: `mapped_models[]`: `alias` (`opus`, `sonnet`, `haiku`, `default`), `variable` (`ANTHROPIC_DEFAULT_OPUS_MODEL` …, `ANTHROPIC_DEFAULT_MODEL`), `model`, `served` | `doctor` | each Mapped model and whether the Gateway still serves it; `served` is absent when `/v1/models` could not be read | exists |
| Claude Code entry: `plugin`: `id` (`hep@hepos` or `hep-qa@hepos`), `marketplace`, `registered`, `enabled` | `doctor` | whether Setup registered the `hepos` marketplace and enabled this environment's plugin; absent for `--scope project` installs | exists |

The hook matches only the harness's entry inside the `gateway` member: a hepm or Registry entry for
the harness does not count as Setup.

## `hep version --json --check`

It adds to the `hep version --json` object (`version`, `commit`, `go`, `platform`):

| Field | Used by | Meaning |
|---|---|---|
| `latest` | hook, `doctor` | the newest release tag, or `null` when unknown |
| `update_available` | hook, `doctor` | `true` when `latest` is newer than this hep |
| `upgrade_command` | hook, `doctor` | `brew upgrade hepdevorg/hep/hep` for a Homebrew install, else the `install.sh` one-liner |

hep caches the check for a day, bounds it at 3 s and answers `latest: null, update_available: false`
with exit 0 when offline. The hook also runs it at most once a day.

## Gaps

- **Registry skills in omp, agents in Pi**: hep installs Registry skills with the skills CLI, which has
  no omp, and agents with agnthub, which has no Pi, so `setup` offers only agents in omp and only
  skills in Pi.
- **hepm's stdio server in OpenCode 2**: `hep install hepm --harness opencode` writes
  `opencode.json` `mcp.<name>` with `"enabled": true`, OpenCode 1's shape. OpenCode 2.1.3 still
  decodes it into `mcp.servers.<name>`, so the doctor's "hepm only once" check holds, but hep-cli
  should write `mcp.servers.<name>` with `disabled` for OpenCode 2.
- **Codex's own Gateway sign-in**: Codex 0.166 and later keep their Gateway sign-in themselves, and
  `hep status` cannot see it or check `/v1/models` with it, so the doctor reports both checks as not
  run and asks the user.
- **Kiro and Antigravity**: hep-cli's harness IDs are `claude-code`, `omp`, `pi`, `opencode` and
  `codex`, so `hep install gateway`, `hep install registry`, `hep install hepm` and `hep status` know
  nothing of Kiro or Antigravity. Their plugins bring hepm, the built-in skills and the session start,
  but no hepos models and no Registry skills or agents. Antigravity's CLI can add models through
  `customModelsConfig` only in Gemini API key mode, as `gemini-api://<base_url>/models/<model>`
  (the Gemini API's protocol), and Kiro documents no custom model endpoint, so a Gateway install for
  either would need the Gateway to speak the Gemini API and hep-cli to write Antigravity's settings.
- **Registry picks**: `hep install registry` lists the catalogue only in a terminal picker. `setup`
  offers the picks from hepm's `registry_skill_search` and `registry_agent_search` when the session
  already has hepm; on a first setup, before hepm is signed in, it asks the user for names or sends them
  to the picker in their own terminal (hepdevorg/planning#420).
- **Brain scopes**: Brain scopes are `/company`, `/divisions/<slug>`, `/teams/<slug>`,
  `/projects/<slug>`, `/people/<slug>` and `/me`; there is no repository scope since a checkout binds
  to one project (hep-cli #118). `hep brain init` writes the project and `/company` to `.brain.yaml`;
  `brain-init` writes division, team and person scopes to the personal `.brain.local.yaml`.
