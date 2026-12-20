# hepos plugins

The `hepos` marketplace and its plugins, which leave a harness (Claude Code, omp, Pi, OpenCode, Codex, Kiro, Antigravity) ready to work with
hepos. The `hep` command's terms (Environment, Login mode, Key mode, Install target) are in the
[hep-cli GLOSSARY](https://github.com/hepdevorg/hep-cli/blob/main/GLOSSARY.md).

## Language

**Harness**:
A coding agent the plugin serves, named by its hep harness ID: `claude-code`, `omp`, `pi`, `opencode` or `codex`, or by
the plugin's own ID for the harnesses hep does not know: `kiro` (Kiro) and `antigravity` (Antigravity).
_Avoid_: client, IDE, host

**Marketplace** (`hepos`):
The catalogue in this repository that a harness adds with `plugin marketplace add hepdevorg/hep-plugin`:
`.claude-plugin/marketplace.json` for Claude Code, `.omp-plugin/marketplace.json` for omp,
`.agents/plugins/marketplace.json` for Codex.
_Avoid_: store, registry (the Registry is the hepos skill product)

**Plugin**:
An installable unit of the marketplace: `hep` (prod) or `hep-qa` (QA), built once per harness. In Pi
it is a Pi package: the repository root for `hep`, the branch `pi-qa` for `hep-qa`. In OpenCode it is
the plugin package `opencode/hep` or `opencode/hep-qa`, installed from the repository's `main`. In Codex
it is `codex/hep` or `codex/hep-qa`, installed from the marketplace as `hep@hepos` or `hep-qa@hepos`. In
Kiro it is the power `kiro/hep` or `kiro/hep-qa`, and in Antigravity the plugin `antigravity/hep` or
`antigravity/hep-qa`, both installed from the directory's URL on `main`.
_Avoid_: extension, add-on

**Plugin source**:
`src/`, the one place the plugins are edited; `scripts/generate` writes every plugin from it.
_Avoid_: template directory, master copy

**Plugin environment**:
The hepos environment a plugin is built for: `prod` for `hep`, `qa` for `hep-qa`.
_Avoid_: mode, flavour

**Setup**:
Configuring a harness for hepos (gateway, Registry skills or agents, Brain prompt; in Claude Code also plugin registration), always done by `hep install`. In Kiro and Antigravity, which hep installs nothing into, Setup is `hep` installed and signed in.
_Avoid_: onboarding, bootstrap, configure

**Gateway session**:
A Claude Code session whose models all reach hepos through the Gateway.
_Avoid_: hep mode, proxied session

**Direct session**:
A Claude Code session on the user's own Anthropic login, started with `hep claude --direct`.
_Avoid_: native session, Anthropic mode

**Mapped model**:
One of Claude Code's built-in Opus, Sonnet or Haiku rows, pointed at a Gateway model ID.
_Avoid_: alias, default model

**Workspace model**:
A model the workspace enabled in the Gateway that is offered as an extra row in Claude Code's model picker.
_Avoid_: custom model, extra model

**Model refresh**:
Rewriting the mapped models and workspace models from the Gateway's current model list.
_Avoid_: reload, sync

**Built-in skill**:
A skill from `hepdevorg/skills` that ships inside a plugin version and teaches the agent to use hepos.
_Avoid_: bundled skill, core skill

**Registry skill**:
A skill the workspace governs in the hepos Registry, installed per user by Setup.
_Avoid_: workspace skill, marketplace skill

**Update notice**:
A line the session start gives the agent when a newer plugin release or `hep` release exists.
_Avoid_: update alert, upgrade prompt
