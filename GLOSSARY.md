# hepos for Claude Code

The `hepos` marketplace and its plugins, which leave Claude Code ready to work with hepos. The
`hep` command's terms (Environment, Login mode, Key mode, Install target) are in the
[hep-cli GLOSSARY](https://github.com/hepdevorg/hep-cli/blob/main/GLOSSARY.md).

## Language

**Marketplace** (`hepos`):
The catalogue in this repository that Claude Code adds with `/plugin marketplace add hepdevorg/hep-plugin`.
_Avoid_: store, registry (the Registry is the hepos skill product)

**Plugin**:
An installable unit of the marketplace: `hep` (prod) or `hep-qa` (QA).
_Avoid_: extension, add-on

**Plugin environment**:
The hepos environment a plugin is built for: `prod` for `hep`, `qa` for `hep-qa`.
_Avoid_: mode, flavour

**Setup**:
Configuring Claude Code for hepos (gateway, hepm, Registry skills, plugin registration, Brain prompt), always done by `hep install`.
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
A line the session-start check gives the agent when a newer plugin release or `hep` release exists.
_Avoid_: update alert, upgrade prompt
