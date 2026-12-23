# hepos plugins

The `hepos` marketplace and its plugins, which leave a harness ready to work with
hepos. The `hep` command's terms (Environment, Login mode, Key mode, Install target) are in the
[hep-cli GLOSSARY](https://github.com/hepdevorg/hep-cli/blob/main/GLOSSARY.md).

## Language

**Harness**:
An agent the **Plugin** serves: Claude Code, omp, Pi, OpenCode, Codex, GitHub Copilot CLI, Cursor CLI, Kiro, Antigravity, Hermes Agent or OpenClaw.
_Avoid_: client, IDE, host

**Marketplace** (`hepos`):
The catalogue in this repository that a harness adds with `plugin marketplace add hepdevorg/hep-plugin`:
`.claude-plugin/marketplace.json` for Claude Code, `.omp-plugin/marketplace.json` for omp,
`.agents/plugins/marketplace.json` for Codex, `.github/plugin/marketplace.json` for Copilot CLI and
`.cursor-plugin/marketplace.json` for Cursor CLI, which cannot add this repository yet.
_Avoid_: store, registry (the Registry is the hepos skill product)

**Plugin**:
An installable unit of the marketplace: `hep` (prod) or `hep-qa` (QA), built once per harness. In Pi
it is a Pi package: the repository root for `hep`, the branch `pi-qa` for `hep-qa`. In OpenCode it is
the plugin package `opencode/hep` or `opencode/hep-qa`, installed from the repository's `main`. In Codex
it is `codex/hep` or `codex/hep-qa`, installed from the marketplace as `hep@hepos` or `hep-qa@hepos`. In
Kiro it is the power `kiro/hep` or `kiro/hep-qa`, and in Antigravity the plugin `antigravity/hep` or
`antigravity/hep-qa`, both installed from the directory's URL on `main`.
Hermes Agent and OpenClaw use native plugins with a model provider for each **Plugin environment**; OpenClaw's
are the branches `openclaw` and `openclaw-qa`.
_Avoid_: extension, add-on

**Plugin source**:
`src/`, the one place the plugins are edited; `scripts/generate` writes every plugin from it.
_Avoid_: template directory, master copy

**Plugin environment**:
The hepos environment a plugin is built for: `prod` for `hep`, `qa` for `hep-qa`.
_Avoid_: mode, flavour

**Setup**:
Connecting the requested hepos services to a **Harness**. A hepm connection alone can be a complete setup.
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
A model the workspace enabled in the Gateway, offered in the harness's model picker: an extra row in Claude Code, an entry of `providers.json` in Copilot CLI.
_Avoid_: custom model, extra model

**Model refresh**:
Rewriting the models hep configured (Claude Code's mapped and workspace models, Copilot CLI's workspace models) from the Gateway's current model list.
_Avoid_: reload, sync

**Built-in skill**:
A skill from `hepdevorg/skills` that ships inside a plugin version and teaches the agent to use hepos.
_Avoid_: bundled skill, core skill

**Registry skill**:
A skill the workspace governs in the hepos Registry, installed per user by Setup.
_Avoid_: workspace skill, marketplace skill

**Brain line**:
The text that tells an agent or subagent, in a repository whose `.brain.yaml` does not turn Brain off, that recalling from Brain
needs no request, and how to do it with and without hepm. It holds no Brain content, and of the
repository only the project's slug.
_Avoid_: Brain prompt, Brain rule

**Task recall**:
Adding Brain excerpts that match a task to the agent's context, in a repository whose owner opted in
with `hep.brainRecall`.
_Avoid_: auto-recall, memory injection

**Panel**:
What `/hep` opens in Claude Code, omp, Pi and OpenCode's terminal app: the person's hepos spending, what waits for
them, Brain and their connections. It makes no model request by itself.
_Avoid_: dashboard, doctor (the skill and the `hep doctor` command)

**Lesson** (in omp's panel):
A learning drafted from the session with one model turn, on the person's request, that they edit, share
with a chosen audience and save to Brain.
_Avoid_: auto-capture, memory, summary

**Update notice**:
A session-start message about a newer **Plugin** or `hep` release, said once per release (in omp
and Pi once a day). The person sees it in omp, Pi, Claude Code and Codex; elsewhere the agent is asked to pass it on.
_Avoid_: update alert, upgrade prompt
