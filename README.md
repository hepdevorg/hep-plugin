# hep-plugin

The `hepos` plugin marketplace for Claude Code, omp and Codex, the `hep` package for Pi, the `hep`
plugin for OpenCode, the `hep` power for Kiro and the `hep` plugin for Antigravity. Its `hep` plugin
leaves the harness ready to
work with hepos: models through the hepos Gateway, hepm's tools (Brain's included), the workspace's
Registry skills and agents, built-in skills that teach the agent hepos, and a notice when the plugin or
`hep` has a newer release (in Kiro and Antigravity, which hep sets up no Gateway or Registry for, hepm,
the built-in skills and the notices). Terms are defined in [GLOSSARY.md](GLOSSARY.md); the design is in the
[spec](https://github.com/hepdevorg/planning/blob/main/products/hep-plugin/spec.md).

## Install

You need a hepos workspace. In every harness, Setup is done by the `hep` command, which the plugin's
setup skill installs when it is missing.

### Claude Code

Pick either door; both end in the same Setup.

**Plugin first**, from inside Claude Code:

```text
/plugin marketplace add hepdevorg/hep-plugin
/plugin install hep@hepos
```

From a shell, the same is `claude plugin marketplace add hepdevorg/hep-plugin` and
`claude plugin install hep@hepos`. In the next session the plugin offers `/hep:setup`, which installs
`hep` when it is missing, signs you in, installs the Gateway and the Registry skills you pick, offers
Brain for the current repository, and asks you to restart Claude Code. After the restart, open `/mcp`
and authenticate `plugin:hep:hepm` once.

**CLI first**, before Claude Code ever starts (no claude.ai login needed):

```sh
curl -q --proto '=https' --proto-redir '=https' -fsSL \
  https://github.com/hepdevorg/hep-cli/releases/latest/download/install.sh -o install.sh
sh install.sh
hep login
hep install --harness claude-code
```

`install.sh` verifies `hep` against the release's `SHA256SUMS` and puts it in `~/.local/bin`.
`hep install --harness claude-code` sets up the Gateway and its models, the Registry skills and agents
you pick, registers the `hepos` marketplace with auto-update and installs `hep@hepos` (through
`claude plugin`), then offers Brain for the repository you run it in.

The plugin never writes Claude Code settings: `hep` does every write, when you run Setup and every 6 h
when the session-start hook refreshes the models (`hep install gateway --models-only`). Third-party
marketplaces don't update on their own; turn on auto-update for `hepos` in `/plugin`, or run
`/plugin update hep@hepos` when the plugin tells you a release is out.

### omp

omp installs the same marketplace natively, from a shell:

```sh
omp plugin marketplace add hepdevorg/hep-plugin
omp plugin install hep@hepos
```

(`/marketplace add hepdevorg/hep-plugin` and `/marketplace install hep@hepos` inside omp). omp reads
the marketplace's omp catalog, `.omp-plugin/marketplace.json`, which installs `omp/hep`: the skills
named `hep-<skill>`, hepm and a session-start extension. Plugins are per omp profile: run both commands
once in each profile (`omp --profile <name> plugin …`, or with `OMP_PROFILE` set). Restart omp; at the
next start the plugin offers `/skill:hep-setup`, which installs `hep` when it is missing, signs you in,
runs `hep install gateway --harness omp` for the profile omp runs, installs the Registry agents you
pick, offers Brain, and asks you to restart omp. After the restart, sign in to the Gateway with
`/login hep` and to hepm with `/mcp reauth hep:hepm`.

The plugin never writes omp's configuration: `hep` does. omp upgrades a marketplace plugin when the
catalog's version changes: run `omp plugin marketplace update hepos && omp plugin upgrade hep@hepos`
(`omp --profile <name> plugin …` for a named profile) when the plugin tells you a release is out, or
set `marketplace.autoUpdate: auto` in omp's settings to upgrade at start (omp refreshes catalogs older
than a day). Model refreshes are not the plugin's job in omp: hep's Gateway extension lists the
workspace's models live.

### Pi

Pi (1.5.2 or later) installs the repository itself as a Pi package; its root `package.json` loads
`pi/hep`:

```sh
pi install git:github.com/hepdevorg/hep-plugin
```

The install follows `main`: `pi update --extensions` moves it to the latest commit, which
is what you run when the plugin tells you a release is out. At the next start the plugin offers
`/skill:hep-setup`, which installs `hep` when it is missing, signs you in, runs
`hep install gateway --harness pi`, installs the Registry skills you pick, offers Brain, and asks you to
restart Pi. After the restart, sign in to the Gateway with `/login hep` and to hepm with
`/mcp login hepm`. The plugin never writes Pi's configuration: `hep` does. As in omp, hep's Gateway
extension lists the models live, so there is no Model refresh.

### OpenCode

OpenCode (2.1 or later) installs the plugin from the repository, following `main`:

```sh
opencode plugin add 'github:hepdevorg/hep-plugin#main::path:opencode/hep'
```

It installs `opencode/hep`, whose server part (`server.ts`) adds the skills `hep-setup` and so on
(mention one as `@hep-setup`), hepm and the session start. Because the target names the branch
`main`, OpenCode updates it on its own: it checks at server start and every 24 hours, installs the new
commit and reloads the plugin, keeping the previous one if the new one fails to load.
`opencode plugin update` does it now.
At the next session the plugin offers `@hep-setup`, which installs `hep` when it is missing, signs you
in, runs `hep install gateway --harness opencode`, installs the Registry skills and agents you pick,
offers Brain, and asks you to restart OpenCode. After the restart, sign in to the Gateway with
`/connect` and to hepm in `/mcps` (or `opencode mcp auth hepm`). The plugin never writes OpenCode's
configuration: `hep` does, and `opencode plugin add` adds the plugin to it. As in omp, hep's Gateway
plugin lists the models live, so there is no Model refresh.

### Codex

Codex (0.164 or later, the oldest hep sets up) installs the same marketplace natively, from a shell:

```sh
codex plugin marketplace add hepdevorg/hep-plugin
codex plugin add hep@hepos
```

(or `/plugins` inside Codex once the marketplace is added). Codex reads the marketplace's Codex catalog,
`.agents/plugins/marketplace.json`, which installs `codex/hep`: the skills `hep:setup` and so on (Codex
prefixes a plugin's skills with its name; mention one as `$hep:setup`), hepm and a SessionStart hook.
Codex runs a plugin's hooks only once you trust them: at the next start it says hooks need review; open
`/hooks` and trust `hep`'s SessionStart hook (Codex asks again after a plugin update changes it). The
plugin then offers `$hep:setup`, which installs `hep` when it is missing, signs you in, asks whether
hepos should be Codex's default model provider, runs `hep install gateway --harness codex` (with
`--make-default` if so), installs the Registry skills and agents you pick, offers Brain, and asks you to
restart Codex, as `codex --profile hep` unless hepos is the default. After the restart, Codex 0.166 and
later sign in to the Gateway themselves in the browser (0.164 and 0.165 use hep's sign-in), and you sign
in to hepm with `codex mcp login hepm` in a terminal.

The plugin never writes Codex's configuration: `hep` does, and `codex plugin add` enables the plugin in
it. Codex refreshes Git marketplaces in the background at start and reinstalls their installed plugins
when the marketplace moved, so a release reaches you at a later start; `codex plugin marketplace upgrade
hepos` fetches it now, then restart Codex. Codex reads the workspace's models live from the Gateway
(`<gateway>/v1/codex/models`), so there is no Model refresh.

### Kiro

Kiro installs `kiro/hep` as a power, an [Agent Plugins](https://agent-plugins.org/) 1.1 package
(`plugin.json`, `mcp.json`, `hooks.json`, `skills/` and Kiro's `dev.kiro/INSTRUCTIONS.md`). In Kiro IDE,
open the Powers panel, choose **Add Custom Power**, then **Import power from a repository URL** (called
**Import power from GitHub** before Kiro IDE 1.4.236), and enter:

```text
https://github.com/hepdevorg/hep-plugin/tree/main/kiro/hep
```

Kiro CLI installs a power only by catalog name or from a local directory, so there clone the repository
and run `kiro-cli powers install <clone>/kiro/hep` (or `/powers install <clone>/kiro/hep` in a chat).
The power brings the skills `/hep-setup` and so on, hepm as `power-hep-hepm` and a SessionStart hook,
and Kiro activates it when you mention hepos, hep or hepm. Kiro runs a power's hooks only in Kiro CLI
3.9.0 or later (V3 sessions), and not in a workspace an ACP client opens as untrusted. Where they run,
the session start offers `/hep-setup`; elsewhere, Kiro IDE included, you start `/hep-setup` yourself. It installs `hep`
when it is missing, signs you in, confirms the workspace, tells you how to sign in to hepm (Kiro opens
the browser sign-in when the power first connects it) and offers Brain.

Kiro does **not** get hepos models or Registry installs: hep has no Gateway or Registry install for
Kiro, so Kiro keeps its own models, and the workspace's Registry skills and agents do not reach it.
Powers installed from a repository follow `main`: **Check for updates** on the power in the Powers
panel, then **Install updates**. For a power installed from a clone, `git pull` in the clone, then
`kiro-cli powers uninstall hep && kiro-cli powers install <clone>/kiro/hep`.

### Antigravity

Antigravity (CLI 1.0.7 or later, which installs from a GitHub subfolder) installs `antigravity/hep`,
a native Antigravity plugin, from a shell:

```sh
agy plugin install https://github.com/hepdevorg/hep-plugin/tree/main/antigravity/hep
```

It lands in `~/.gemini/config/plugins/hep`, where the Antigravity App, CLI and IDE all read it: the
skills `/hep-setup` and so on, hepm (`mcp_config.json`, shown as `hep_hepm`) and a SessionStart hook
(`hooks.json`), which runs in the App, the CLI and the IDE. At the next conversation the plugin offers
`/hep-setup`, which installs `hep` when it is missing, signs you in, confirms the workspace, tells you
how to sign in to hepm (`/plugin` in the CLI, expand `hep` under Installed and choose **Sign in**; in
the App, the plugin's page under **Plugins > Installed**) and offers Brain.

Antigravity does **not** get hepos models or Registry installs either: hep has no Gateway or Registry
install for Antigravity, so it keeps its own models. The plugin follows `main`: run the same
`agy plugin install` again to replace the installed copy with the latest commit, then start a new
conversation. `antigravity/hep` is a plugin of its own directory, so `agy plugin validate --strict
antigravity/hep` passes without the warnings Antigravity gives repositories that mix several tools'
files in one plugin.

### The hepos team: `hep-qa`

`hep` is for customers and talks to prod. The hepos team dogfoods QA with `hep-qa`, the same plugin
built for the QA environment and following `main`. In Claude Code:

```text
/plugin marketplace add hepdevorg/hep-plugin
/plugin install hep-qa@hepos
```

Its skills are `/hep-qa:setup`, `/hep-qa:doctor` and so on, it sets up hep's `qa` environment, and its
MCP server is `plugin:hep-qa:hepm` (`https://gw.mcp.qa.hep.dev/`). With auto-update on, every
commit to `main` reaches it within Claude Code's update window; `/plugin update hep-qa@hepos` fetches
it now. On the CLI-first path, `hep install --harness claude-code --env qa` installs `hep-qa@hepos`.

In omp, `omp plugin install hep-qa@hepos` installs `omp/hep-qa`: its skills are `/skill:hep-qa-setup` and
so on, and its MCP server is `hep-qa:hepm`. It has no version, so it follows `main` by re-install:
`omp plugin marketplace update hepos && omp plugin upgrade hep-qa@hepos` fetches the latest commit.

In Pi, install the branch `pi-qa`, whose root is `pi/hep-qa` (skills `/skill:hep-qa-setup` and so on, MCP
server `hepm-qa`):

```sh
pi install git:github.com/hepdevorg/hep-plugin@pi-qa
```

Pi pins a ref, but `pi update --extensions` still moves a branch ref to its latest commit. `pi-qa` moves
when hep is released (`scripts/release` runs `scripts/pi-qa`), or when someone runs `scripts/pi-qa` on an
up-to-date `main` and pushes `pi-qa`. `scripts/pi-qa` runs on `main` only, builds on the newer of `pi-qa`
and `origin/pi-qa`, records the `main` commit in a `Source:` trailer, and refuses a `main` that lacks the
previous `Source`, so `pi-qa` never goes back to older content. Pi knows a git package by its URL without the ref, so `hep` and
`hep-qa` cannot be installed side by side in Pi: installing one replaces the other.

In OpenCode, install `opencode/hep-qa` (skills `@hep-qa-setup` and so on, MCP server `hepm-qa`), which
follows `main` like `hep`:

```sh
opencode plugin add 'github:hepdevorg/hep-plugin#main::path:opencode/hep-qa'
```

In Codex, `codex plugin add hep-qa@hepos` installs `codex/hep-qa`: its skills are `$hep-qa:setup` and so
on, its MCP server is `hepm-qa` and its Gateway provider `hep-qa-infra` (`codex --profile
hep-qa-infra`). It has no version and follows `main`: Codex reinstalls it whenever the marketplace moves.

In Kiro, import `https://github.com/hepdevorg/hep-plugin/tree/main/kiro/hep-qa` (skills `/hep-qa-setup`
and so on, MCP server `power-hep-qa-hepm`); in Antigravity, `agy plugin install
https://github.com/hepdevorg/hep-plugin/tree/main/antigravity/hep-qa` (skills `/hep-qa-setup` and so
on, MCP server `hep-qa_hepm`). Kiro requires a version and Antigravity warns without one, so there
`hep-qa` carries hep's release version, but it is never released and follows `main` like `hep`; both
can be installed next to `hep`.

**In Claude Code, enable one of the two, not both.** Claude Code has one Gateway setup, and the last `hep install`
decides whether it points at prod or QA, while both plugins would keep refreshing models and offering
skills for their own environment. When `hep status` shows Claude Code set up for both, the session-start
hook says so, and `/hep:doctor` (or `/hep-qa:doctor`) explains how to keep one: `claude plugin disable`
the other plugin, `hep uninstall gateway --harness claude-code --env <other>` for its environment, then
`hep install gateway --harness claude-code --env <env> --yes` for the one you keep, and restart Claude
Code. omp, OpenCode and Codex keep the prod and QA Gateways apart (`hep` and `hep-qa-infra` are separate
providers), so there `hep` and `hep-qa` can be installed side by side; in Codex only one of the two can
be the default provider (`--make-default`).

## What the plugin does

### Skills

The plugin's own skills, as Claude Code, omp or Pi, OpenCode, Codex, and Kiro or Antigravity name them
(`hep-qa` names them `/hep-qa:setup`, `/skill:hep-qa-setup`, `@hep-qa-setup`, `$hep-qa:setup` and
`/hep-qa-setup`):

| Claude Code | omp, Pi | OpenCode | Codex | Kiro, Antigravity | What it does |
|---|---|---|---|---|---|
| `/hep:setup` | `/skill:hep-setup` | `@hep-setup` | `$hep:setup` | `/hep-setup` | Installs `hep` with `install.sh` when it is missing, signs in (`hep login`, a device code you confirm in the browser), confirms the workspace and that it has the Gateway (`hep workspaces list`, `hep workspaces use`), runs `hep install gateway` and `hep install registry` for the harness, offers Brain for this repository, then asks for a restart. In Kiro and Antigravity it checks the workspace has hepm instead, skips the Gateway and the Registry (hep has no install for them) and explains the hepm sign-in; nothing needs a restart |
| `/hep:doctor` | `/skill:hep-doctor` | `@hep-doctor` | `$hep:doctor` | `/hep-doctor` | Reads `hep status --json`, `hep workspaces list --json` and `hep version --json --check` and checks hep and its sign-in, the workspace's products, the Gateway install and its sign-in, the Gateway's model list, hepm, the Registry installs and the versions (in Claude Code also the apiKeyHelper path, the Mapped models and the Plugin environment; in omp, Pi, OpenCode and Codex that hep did not also add its own stdio hepm; in Kiro and Antigravity no Gateway or Registry rows, and in Antigravity that `agy plugin list --json` has the plugin enabled); prints the command that fixes each failure |
| `/hep:reload-models` | | | | | Runs a Model refresh now (`hep install gateway --models-only`) |
| `/hep:brain-init` | `/skill:hep-brain-init` | `@hep-brain-init` | `$hep:brain-init` | `/hep-brain-init` | Asks whether to use Brain in this git repository and which scopes, then runs `hep brain init` and `hep brain sync`, or remembers that you declined |

Built-in skills come from [hepdevorg/skills](https://github.com/hepdevorg/skills) at the commit pinned in
[`src/skills.lock`](src/skills.lock), which lists them: `hepos-brain`, `hepos-workspace` (sign-in,
workspaces, product access, keys), `hepos-gateway` (models, direct sessions, BYOK), `hepos-mcp` (hepm's
tools), `hepos-registry`, `hepos-approvals` and `hepos-publish`. Claude Code shows them as
`/hep:hepos-<name>` and Codex as `$hep:hepos-<name>`; elsewhere a Built-in `hepos-<name>` becomes
`hep-<name>` (`/skill:hep-gateway` in omp and Pi, `@hep-gateway` in OpenCode, `/hep-gateway` in Kiro and
Antigravity). Kiro and Antigravity start a plugin's skills by their bare names, so they get the
`hep-` prefix too, which keeps `/hep-setup` apart from other plugins' `/setup`.

Use the Brain skill to search current guidance and history, compare a draft, capture a reusable
fix or a person's shareable decision, and report what worked. Shared captures start provisional:
check them against the current task before relying on them. Mandatory changes still need human
review in the console. Private memory stays personal. Ask for activity to inspect challenges
and correct an entry; the plugin does not poll for changes or vote from a session hook.
Use the matching environment throughout (`--env qa` for `hep-qa`, `--env prod` for `hep`).

### hepm

The plugin ships hepm, the hepos MCP Gateway, as its HTTP MCP server `hepm` (`https://gw.mcp.hep.dev/`;
`hep-qa`'s is `https://gw.mcp.qa.hep.dev/`), which the harness signs in to itself with OAuth: in
Claude Code it is `plugin:hep:hepm`, authenticated once in `/mcp`; in omp it is `hep:hepm`, signed in
with `/mcp reauth hep:hepm`; Pi reads no plugin `.mcp.json`, so the Pi extension registers it
(`pi.registerMcpServer`) as `hepm` (`hepm-qa` for `hep-qa`), signed in with `/mcp login hepm`; the
OpenCode plugin adds it (`ctx.mcp.transform`) as the remote server `hepm` (`hepm-qa`), signed in in
`/mcps` or with `opencode mcp auth hepm`; Codex, which does not prefix a plugin's MCP servers, shows the
plugin's `.mcp.json` server as `hepm` (`hepm-qa`), signed in with `codex mcp login hepm` in a terminal
(`codex mcp list` shows whether it is); Kiro names a power's server `power-<power>-<server>`, so the
power's `mcp.json` server `hepm` is `power-hep-hepm` (`power-hep-qa-hepm`), and Kiro opens the browser
sign-in itself when the power first connects it (`/mcp` in Kiro CLI shows it); Antigravity names a
plugin's server `<plugin>_<server>`, so its `mcp_config.json` server `hepm` is `hep_hepm`
(`hep-qa_hepm`), signed in with `/plugin` in the CLI (expand the plugin under Installed, **Sign in**) or
on the plugin's page in the App. Antigravity's OAuth client is a client ID metadata document
(`https://antigravity.google/oauth/client-metadata.json`, redirect
`https://antigravity.google/oauth-callback`): the CLI prints the sign-in address and asks for the
authorization code the callback page shows.
Brain's tools come through it. The plugin never runs
`hep install hepm`, whose stdio server would show next to it in omp, in Pi and Codex, where it has the
same name, take its place, and in OpenCode, where it has the same name too, be replaced by it while the
plugin is installed; the doctor skill flags one in all four (hep never adds it to Claude Code). In OpenCode the
plugin's `hepm` replaces any same-name entry of OpenCode's configuration whole, so that entry's
`disabled`, `timeout`, `headers` and `oauth` are dropped.

### Automatic task recall

Opt in once per trusted Git repository. Check the workspace in `hep` first. In this example
the plugin is `hep-qa` and the project slug from `.brain.yaml` is `brain`. Use `prod` for `hep`.
The setting applies to all linked worktrees, not other clones.

```sh
env=qa
project=brain
company=$(hep --env "$env" brain scope show /company --json | jq -er .id) &&
  git config --local hep.brainRecall "$env:$project:$company"
```

The plugin asks Brain for guidance by project only. It matches the prompt locally, not
through an embedding provider. Up to five short excerpts from clean company and project
decisions and learnings go to your agent's model as reference data. Provisional matches
are nonbinding hypotheses: verify them independently or abstain. They never replace
accepted guidance. A suspension stops affected work: ask a maintainer rather than
substituting another rule.

Your harness may retain excerpts in session history. The hook never sends prompt text or
keywords to Brain, stores a copy of the response on disk, or records a vote. It needs Git,
`hep` (on `PATH` or in `~/.local/bin`) and, in Claude Code, Node.js on `PATH`; without Node the
Claude Code hook does nothing. `jq` is only used in the setup example.

Task recall runs in Claude Code, omp, Pi and OpenCode; Codex, Kiro and Antigravity recall
guidance only when the agent asks Brain. Claude Code uses `UserPromptSubmit`. In omp and Pi, references live in model context
for the current task. In OpenCode, the prompt hook starts the lookup and the context
hook adds the result only to the corresponding user message. Subagents identified by
the host are skipped. A separately launched Pi process may look like a top-level
session. Pi builds without native MCP registration can still use `hep` for search.

Automatic matches are partial. For missing evidence or competing rules, deliberately use
`brain_search` with a specific, non-sensitive query and check the source revision.
An environment mismatch, missing company identity in the result, changed workspace,
denial, timeout or response over 2 MiB skips recall. The agent can still use the normal
Brain tools. To disable in this repository:

```sh
git config --local --unset-all hep.brainRecall
```

### Session start

At each session start `scripts/session-start` spends at most about 2 s (it never blocks the session and
always exits successfully) and tells the agent:

| When | What |
|---|---|
| Setup is missing for this harness (in omp: for the profile omp runs; in Kiro and Antigravity, which hep installs nothing into: `hep status` reports hep signed out), or `hep` is not installed | to offer the setup skill |
| Claude Code only: `hep status` shows Claude Code set up for both prod and QA (`hep@hepos` and `hep-qa@hepos`) | that the last `hep install` wins, and that `/hep:doctor` explains how to disable one |
| Claude Code in login mode only: `hep status` reports hep signed out, which fails every Gateway request (`apiKeyHelper` is `hep gateway token`) | to offer `hep login` |
| Claude Code only: a Model refresh is due (every 6 h) | nothing: it runs `hep install gateway --models-only` in the background |
| This git repository has no `.brain.yaml` and was never offered Brain | to offer the brain-init skill, once |
| A newer `hep@hepos` release or `hep` release exists (checked once a day) | to suggest the harness's plugin update command or hep's upgrade command |

In Claude Code it runs as a SessionStart hook and keeps its state (stamps, cached status, the
repositories offered Brain or declined) in the plugin's data directory,
`~/.claude/plugins/data/hep-hepos/`. omp ignores Claude Code hooks, so the omp plugin declares an
extension (`omp/hep/hep.ts`, in `package.json` under `omp.extensions`) that runs the same script on
omp's `session_start` (not in subagents), with a 5 s bound, and hands its lines to the agent as a hidden
message and to you as a notice; it runs again on `session_switch` (`/new`, `/resume`), as Claude Code's
hook does after `/clear`. Its state is in `$XDG_STATE_HOME/hep-plugin/omp-hep/` (`~/.local/state/…` when
`XDG_STATE_HOME` is unset), shared by all omp profiles except the Update notice, which each profile gets.
The Pi extension (`pi/hep/hep.ts`, in `package.json` under `pi.extensions`) does the same on Pi's
`session_start`, which Pi fires again for `/new`, `/resume` and `/fork` (not for `/reload`), with its state in
`$XDG_STATE_HOME/hep-plugin/pi-hep/`. The OpenCode plugin (`opencode/hep/server.ts`) runs it at a
session's first model call (not in subagent sessions), with a 5 s bound, and adds its lines to the
system instructions of every model call of that session (its `context` hook), prefixed "At this
session's start (hep plugin): ", with its state in `$XDG_STATE_HOME/hep-plugin/opencode-hep/`;
OpenCode's plugin server has no notice for the user. A plugin reload (after `opencode plugin update`,
say) forgets the sessions, so each live session runs the script again at its next model call. In Codex
it runs as the plugin's SessionStart hook (`codex/hep/hooks/hooks.json`, `session-start codex`, with a
5 s bound) once you trusted it in `/hooks`, at every session start (startup, resume, `/clear`,
compaction and fork; not in subagents), and hands the agent the same JSON object as in Claude Code. Its
state is in the data directory Codex gives plugin hooks (`PLUGIN_DATA`),
`$CODEX_HOME/plugins/data/hep-hepos/` (`~/.codex/…` when `CODEX_HOME` is unset).

In Kiro it runs as the power's Agent Plugins SessionStart hook (`kiro/hep/hooks.json`, `sh
session-start kiro`), in Kiro CLI 3.9.0 and later, once per new session before the first model request
(not in subagents), and answers `{"additional_context": "…"}`, or nothing when it has nothing to say.
In Antigravity it runs as the plugin's native SessionStart hook (`antigravity/hep/hooks.json`,
`sh ./scripts/session-start antigravity`, with a 5 s bound) in the App, the CLI and the IDE, and answers
`{"injectSteps": [{"systemMessage": {"systemMessage": "…"}}]}`, or `{}`. Both run it in the plugin's
directory and pass the session's directory as `cwd` in the JSON object on stdin, which is where it
looks for the git repository to offer Brain for. Both give hooks a `PLUGIN_DATA` directory, but neither
says where it is and the agent's shell does not see it, so the state is in
`$XDG_STATE_HOME/hep-plugin/kiro-hep/` and `…/antigravity-hep/` (`~/.local/state/…` when `XDG_STATE_HOME`
is unset), where `/hep-brain-init` records a decline.

## Repository layout

```text
.claude-plugin/marketplace.json   the hepos marketplace, as Claude Code reads it
.omp-plugin/marketplace.json      the same marketplace for omp (generated)
.agents/plugins/marketplace.json  the same marketplace for Codex (generated)
package.json                      the prod Pi package, loading pi/hep (generated)
src/                              the Plugin source; edit only here
  plugin.json                       hep's Claude Code manifest: name and version
  omp-marketplace.json              the omp catalog, without sources and versions
  hooks/hooks.json                  Claude Code's session-start hook
  scripts/                          session-start, brain-decline (Claude Code only)
  extension.ts                      the omp and Pi session-start extension (a template)
  opencode.ts                       the OpenCode plugin's server part (a template)
  kiro-instructions.md              the Kiro power's dev.kiro/INSTRUCTIONS.md (a template)
  skills/                           own skills (templates) and Built-in skills
  skills.lock                       the pinned hepdevorg/skills commit and its skills
plugins/hep/, plugins/hep-qa/     the Claude Code plugins (generated)
omp/hep/, omp/hep-qa/             the omp plugins (generated)
pi/hep/, pi/hep-qa/               the Pi packages (generated); pi/hep-qa is the root of branch pi-qa
opencode/hep/, opencode/hep-qa/   the OpenCode plugins (generated)
codex/hep/, codex/hep-qa/         the Codex plugins (generated)
kiro/hep/, kiro/hep-qa/           the Kiro powers (generated)
antigravity/hep/, antigravity/hep-qa/  the Antigravity plugins (generated)
scripts/generate                  generates every plugin from src/
scripts/pi-qa                     moves branch pi-qa to HEAD's pi/hep-qa
scripts/release                   releases hep
scripts/validate                  claude plugin validate --strict, allowing hep-qa no version
scripts/vendor-skills             vendors the Built-in skills into src/
docs/hep-contract.md              every hep command and field the plugin uses
tests/run                         runs the tests, tests/*.sh, eight files at a time
tests/lib                         their assertions and fixtures
```

### One source

Every plugin directory is generated: edit `src/`, run `scripts/generate`, and commit both. For each
harness and Plugin environment it writes the plugin (`plugins/<plugin>` for Claude Code, `omp/<plugin>`
for omp, `pi/<plugin>` for Pi, `opencode/<plugin>` for OpenCode, `codex/<plugin>` for Codex,
`kiro/<plugin>` for Kiro, `antigravity/<plugin>` for Antigravity) with its
`env`, `scripts/session-start` and the skills, and except in Pi, OpenCode, Kiro and Antigravity its
`.mcp.json` (hepm at the environment's URL, in Codex named `hepm` or `hepm-qa`); for
Claude Code also `.claude-plugin/plugin.json` (`hep-qa`'s named `hep-qa` and without a `version`, so
Claude Code follows `main` by commit SHA), `hooks/hooks.json` and `brain-decline`; for omp and Pi
`package.json` and the extension `<plugin>.ts`; for OpenCode `package.json` and `server.ts` from
`src/opencode.ts`; for Codex `.codex-plugin/plugin.json` (from `src/plugin.json`, `hep-qa`'s without a
`version`) and `hooks/hooks.json`, the SessionStart hook; for Kiro the Agent Plugins 1.1 `plugin.json`
(with the release version in both plugins), `mcp.json`, `hooks.json` and `dev.kiro/INSTRUCTIONS.md`
from `src/kiro-instructions.md`; for Antigravity the native `plugin.json` (with the release version in
both plugins), `mcp_config.json` and `hooks.json`.
It also writes `.omp-plugin/marketplace.json`, `.agents/plugins/marketplace.json` (the Codex catalog,
listing the plugins of the omp one) and the root `package.json`, the prod Pi package.

Own skills are templates. `{{name}}` is replaced by a value of the plugin being written: `plugin`,
`other_plugin`, `env`, `other_env`, `harness` (hep's harness ID), `harness_name`, `version` (hep only),
`hepm` (the server as the harness names it), `hepm_url`, `hepm_sign_in`, `accounts_console` (hepos
Accounts' console origin), `provider` (the Gateway's
model provider, `hep` or `hep-qa-infra`), `data` (the session start's
data directory), `harness_config` and `plugin_update`, except in Kiro and Antigravity `registry_kinds`,
outside Claude Code, Kiro and Antigravity `registry_entry`, `entry` and `Entry`, in omp, Pi and OpenCode
`gateway_target`, `gateway_module`, `gateway_login` and `registry_flag` (omp and Pi), and in Kiro and
Antigravity `install_command` (how the user installs the plugin from `main`). `{{skill:<name>}}` becomes
how the user starts that skill in the harness (`/hep:setup`, `/skill:hep-setup`, `@hep-setup`,
`$hep:setup`, `/hep-setup`), and fails when the harness does not get it. A line `{{#if <a>,<b>}}` keeps the lines up to `{{else}}` or `{{/if}}` when the plugin's harness,
environment or `versioned` is one of the names; blocks nest, and each has at most one `{{else}}`. A skill whose frontmatter has
`harnesses: <harness>…` is written only for those (`reload-models` is Claude Code only). Built-in skills
are copied as they are. In Claude Code and Codex, which prefix a plugin's skills with its name
themselves, skills keep their names (`/hep:setup`, `$hep:setup`); elsewhere they are
`<plugin>-<name>`, and a Built-in `hepos-<name>` becomes `<plugin>-<name>`; the folder name always
equals the frontmatter `name`.

`make check` (and CI) fails when a generated file is not what `scripts/generate` makes from `src/`.

## Releasing hep

`hep` users get a release when `version` in `src/plugin.json` changes on `main` (it reaches
`plugins/hep`, `omp/hep/package.json`, the omp catalog, the Pi packages, `opencode/hep/package.json`,
`codex/hep/.codex-plugin/plugin.json` and the `plugin.json` of `kiro/hep`, `kiro/hep-qa`,
`antigravity/hep` and `antigravity/hep-qa`); with auto-update on, Claude
Code installs it at the next start, omp upgrades it with `omp plugin upgrade hep@hepos` (or at start,
with `marketplace.autoUpdate: auto`), Pi, which follows `main`, with `pi update --extensions`,
OpenCode, which follows `main` too and updates itself at server start and every 24 hours (or now with
`opencode plugin update`), Codex, which follows `main` as well, at
a start after it refreshed the marketplace in the background, or with `codex plugin marketplace upgrade
hepos`, Kiro, which follows `main`, with **Check for updates** in the Powers panel, and Antigravity,
which follows `main` too, when the user runs `agy plugin install` with the plugin's URL again. The
tag `hep--vX.Y.Z` is
what the session-start hook and `/hep:doctor` read to tell users a release is out. From a clean
checkout of an up-to-date `main`:

```sh
scripts/release 0.2.0                # or: scripts/release 0.2.0 <hepdevorg/skills commit>
git push --atomic origin main hep--v0.2.0 pi-qa
```

`scripts/release <X.Y.Z> [<skills commit>]` refuses a dirty tree, a branch other than `main`, a
version that is not `X.Y.Z` or is older than the current one, and an existing tag. It sets the
version, re-vendors the Built-in skills at `<skills commit>` when given (`scripts/vendor-skills`),
regenerates every plugin, commits `Release hep X.Y.Z`, moves the branch `pi-qa` to that commit's
`pi/hep-qa` (`scripts/pi-qa`, on top of the previous `pi-qa`, so it needs no force push), and tags the
commit `hep--vX.Y.Z`. It pushes nothing: it prints the push command. A refused or failed release leaves
the tree, `pi-qa` and the tags as they were. The first release keeps the version already in `plugin.json` and only tags it.

## Development

```sh
make check   # the plugins are current, scripts/validate, tests/run, perl -c and shellcheck when installed
```

`tests/run` runs the hook against fake `hep` executables and local git repositories, with no network,
loads the omp and Pi extensions and the OpenCode plugin into fake omp, Pi and OpenCode APIs, and tests the generator, `scripts/validate`
(against a fake `claude`) and the release flow. It needs `python3`, `perl`, `git` and Node.js 22.18 or
later. `tests/run tests/<file>.sh` runs one file. With the Antigravity CLI installed,
`agy plugin validate --strict antigravity/hep` checks an Antigravity plugin against its own loader.

To change the Built-in skills, run `scripts/vendor-skills <commit>` with a `hepdevorg/skills` commit:
it replaces the skills the previous pin vendored, refuses a skill named like one of the plugin's own,
and rewrites `src/skills.lock`. `scripts/vendor-skills` alone re-vendors the pinned commit; then run
`scripts/generate`.

MIT licensed.
