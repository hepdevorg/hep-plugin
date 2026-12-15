# hep-plugin

The `hepos` plugin marketplace for Claude Code. Its `hep` plugin leaves Claude Code ready to work with
hepos: models through the hepos Gateway, hepm's tools (Brain's included), the workspace's Registry
skills, built-in skills that teach the agent hepos, and a notice when the plugin or `hep` has a newer
release. Terms are defined in [GLOSSARY.md](GLOSSARY.md); the design is in the
[spec](https://github.com/hepdevorg/planning/blob/main/products/hep-plugin/spec.md).

## Install

You need a hepos workspace. Pick either door; both end in the same Setup, done by the `hep` command.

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
hep install gateway --harness claude-code --yes
claude plugin marketplace add hepdevorg/hep-plugin
claude plugin install hep@hepos
```

`install.sh` verifies `hep` against the release's `SHA256SUMS` and puts it in `~/.local/bin`. A
coming `hep install --harness claude-code`
([planning#358](https://github.com/hepdevorg/planning/issues/358)) also registers the marketplace and
enables the plugin, so the last two lines become unnecessary.

The plugin never writes Claude Code settings: `hep` does every write, when you run Setup and every 6 h
when the session-start hook refreshes the models (`hep install gateway --models-only`). Third-party
marketplaces don't update on their own; turn on auto-update for `hepos` in `/plugin`, or run
`/plugin update hep@hepos` when the plugin tells you a release is out.

### The hepos team: `hep-qa`

`hep` is for customers and talks to prod. The hepos team dogfoods QA with `hep-qa`, the same plugin
built for the QA environment and following `main`:

```text
/plugin marketplace add hepdevorg/hep-plugin
/plugin install hep-qa@hepos
```

Its skills are `/hep-qa:setup`, `/hep-qa:doctor` and so on, it sets up hep's `qa` environment, and its
MCP server is `plugin:hep-qa:hepm` (`https://gw.mcp.qa.hepinfra.dev/`). With auto-update on, every
commit to `main` reaches it within Claude Code's update window; `/plugin update hep-qa@hepos` fetches
it now. On the CLI-first path, use `hep install gateway --harness claude-code --env qa --yes` and
`claude plugin install hep-qa@hepos`.

**Enable one of the two, not both.** Claude Code has one Gateway setup, and the last `hep install`
decides whether it points at prod or QA, while both plugins would keep refreshing models and offering
skills for their own environment. When `hep status` shows Claude Code set up for both, the session-start
hook says so, and `/hep:doctor` (or `/hep-qa:doctor`) explains how to keep one: `claude plugin disable`
the other plugin, `hep uninstall gateway --harness claude-code --env <other>` for its environment, then
`hep install gateway --harness claude-code --env <env> --yes` for the one you keep, and restart Claude
Code.

## What the plugin does

### Skills

The plugin's own skills:

| Skill | What it does |
|---|---|
| `/hep:setup` | Installs `hep` with `install.sh` when it is missing, signs in (`hep login`, a device code you confirm in the browser), runs `hep install gateway` and `hep install registry` for Claude Code, offers Brain for this repository, then asks for a restart |
| `/hep:doctor` | Reads `hep status --json` and `hep version --json --check` and checks hep, the apiKeyHelper path, the sign-in, the Gateway's model list, the Mapped models, hepm, Registry skills, the Plugin environment and the versions; prints the command that fixes each failure |
| `/hep:reload-models` | Runs a Model refresh now (`hep install gateway --models-only`) |
| `/hep:brain-init` | Asks whether to use Brain in this git repository and which scopes, then runs `hep brain init` and `hep brain sync`, or remembers that you declined |

Built-in skills come from [hepdevorg/skills](https://github.com/hepdevorg/skills) at the commit pinned in
[`plugins/hep/skills.lock`](plugins/hep/skills.lock), which lists them. Today that is `/hep:hepos-brain`.

### hepm

The plugin ships hepm, the hepos MCP Gateway, as its MCP server `plugin:hep:hepm`
(`https://gw.mcp.hep.dev/`). Brain's tools come through it. Authenticate it once in `/mcp`.

### Session start

At each session start a hook spends at most about 2 s (it never blocks the session and always exits
successfully) and tells the agent:

| When | What |
|---|---|
| Setup is missing, or `hep` is not installed | to offer `/hep:setup` |
| `hep status` shows Claude Code set up for both prod and QA (`hep@hepos` and `hep-qa@hepos`) | that the last `hep install` wins, and that `/hep:doctor` explains how to disable one |
| A Model refresh is due (every 6 h) | nothing: it runs `hep install gateway --models-only` in the background |
| This git repository has no `.brain.yaml` and was never offered Brain | to offer `/hep:brain-init`, once |
| A newer `hep@hepos` release or `hep` release exists (checked once a day) | to suggest `/plugin update hep@hepos` or hep's upgrade command |

It keeps its state (stamps, cached status, the repositories offered Brain or declined) in the plugin's
data directory, `~/.claude/plugins/data/hep-hepos/`.

## Repository layout

```text
.claude-plugin/marketplace.json   the hepos marketplace
plugins/hep/                      the hep plugin
  .claude-plugin/plugin.json        name and version
  env                               the Plugin environment: prod
  .mcp.json                         hepm for that environment
  hooks/hooks.json                  the session-start hook
  scripts/                          session-start, brain-decline
  skills/                           own skills and Built-in skills
  skills.lock                       the pinned hepdevorg/skills commit and its skills
plugins/hep-qa/                   the hep-qa plugin, generated from plugins/hep; never edit it
scripts/generate-hep-qa           generates plugins/hep-qa
scripts/release                   releases hep
scripts/validate                  claude plugin validate --strict, allowing hep-qa no version
scripts/vendor-skills             vendors the Built-in skills
docs/hep-contract.md              every hep command and field the plugin uses
tests/run                         runs the tests, tests/*.sh, eight files at a time
tests/lib                         their assertions and fixtures
```

### Two plugins

`plugins/hep-qa` is generated: edit `plugins/hep` and run `scripts/generate-hep-qa`, then commit both.
The generator copies `plugins/hep` and changes three files: `plugin.json` gets the name `hep-qa` and
no `version` (so Claude Code follows `main` by commit SHA), `env` becomes `qa`, and the `hepm` URL in
`.mcp.json` becomes `https://gw.mcp.qa.hepinfra.dev/`. The hook and skills read the environment and
the plugin name from those files, so every other file stays the same, except text naming the plugin
the way Claude Code does: `/hep:<skill>` and `hep:<skill>` (for any of the plugin's skills, commands,
agents and MCP servers), `plugin:hep:<server>`, the MCP tool prefix `mcp__plugin_hep_<server>__`,
`hep@hepos` and the data directory `hep-hepos` become `hep-qa`'s, and the same names of `hep-qa`, which
in `hep` mean the other plugin, become `hep`'s. So text in `plugins/hep` must name plugins relative to
itself: `hep@hepos` means "this plugin" and `hep-qa@hepos` "the other one". A sentence naming both
outright ("`hep@hepos` is prod") would come out reversed in `hep-qa`.

`make check` (and CI) fails when `plugins/hep-qa` is not what the generator makes from `plugins/hep`.

## Releasing hep

`hep` users get a release when `version` in `plugins/hep/.claude-plugin/plugin.json` changes on
`main`; with auto-update on, Claude Code installs it at the next start. The tag `hep--vX.Y.Z` is
what the session-start hook and `/hep:doctor` read to tell users a release is out. From a clean
checkout of an up-to-date `main`:

```sh
scripts/release 0.2.0                # or: scripts/release 0.2.0 <hepdevorg/skills commit>
git push --atomic origin main hep--v0.2.0
```

`scripts/release <X.Y.Z> [<skills commit>]` refuses a dirty tree, a branch other than `main`, a
version that is not `X.Y.Z` or is older than the current one, and an existing tag. It sets the
version, re-vendors the Built-in skills at `<skills commit>` when given (`scripts/vendor-skills`),
regenerates `hep-qa`, commits `Release hep X.Y.Z`, and tags that commit `hep--vX.Y.Z`. It pushes
nothing: it prints the push command. A refused or failed release leaves the tree and the tags as they
were. The first release keeps the version already in `plugin.json` and only tags it.

## Development

```sh
make check   # hep-qa is current, scripts/validate, tests/run, and shellcheck when installed
```

`tests/run` runs the hook against fake `hep` executables and local git repositories, with no network,
and tests the generator, `scripts/validate` (against a fake `claude`) and the release flow. It needs
`python3`, `perl` and `git`. `tests/run tests/<file>.sh` runs one file.

To change the Built-in skills, run `scripts/vendor-skills <commit>` with a `hepdevorg/skills` commit:
it replaces the skills the previous pin vendored, refuses a skill named like one of the plugin's own,
and rewrites `skills.lock`. `scripts/vendor-skills` alone re-vendors the pinned commit.

MIT licensed.
