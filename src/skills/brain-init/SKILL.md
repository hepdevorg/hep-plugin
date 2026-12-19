---
name: brain-init
description: Offers hepos Brain for the current git repository - asks whether to initialize it and which Brain scopes to use, then runs hep brain init and hep brain sync, or remembers that the user declined. Use when the session-start note offers Brain for this repository or the user asks to set up hep brain here.
{{#if claude-code}}
allowed-tools: Bash(hep brain *) Bash(~/.local/bin/hep brain *) Bash("${CLAUDE_PLUGIN_ROOT}/scripts/brain-decline" *)
{{/if}}
---

# Initialize hepos Brain in this repository

This plugin is built for hep's `{{env}}` environment: pass `--env {{env}}` to every `hep` command.

## 1. Check the repository

Run `git rev-parse --show-toplevel`. Outside a git repository, tell the user Brain needs one and stop.
If the top level already has `.brain.yaml`, Brain is set up: offer `hep brain sync --env {{env}}` to
refresh its instructions and stop.

## 2. Ask

Ask the user: "Initialize hep brain here?" (yes or no).

On **no**, record it so this plugin never offers Brain for this repository again, and stop:

```sh
{{#if claude-code}}
"${CLAUDE_PLUGIN_ROOT}/scripts/brain-decline" "{{data}}"
{{else}}
repo=$(git rev-parse --show-toplevel) && data="{{data}}" && mkdir -p "$data" &&
  { grep -Fqx -- "$repo" "$data/brain-declined" 2>/dev/null || printf '%s\n' "$repo" >> "$data/brain-declined"; }
{{/if}}
```

## 3. Choose the scopes

On **yes**, ask which Brain scopes the repository reads, as a multi-select:

| Scope | Brain path | Where it goes |
|---|---|---|
| company | `/company` | `.brain.yaml` (always: `hep brain init` requires it) |
| project | `/projects/<slug>` | `.brain.yaml` (always: the checkout's one project) |
| division | `/divisions/<slug>` | `.brain.local.yaml`, personal |
| team | `/teams/<slug>` | `.brain.local.yaml`, personal |
| person | `/me` | `.brain.local.yaml`, personal |

For the project, propose the repository's directory name as the slug (1-63 lowercase letters, digits or
hyphens, starting with a letter or digit) and let the user change it. Ask for the slug of each division
or team they pick.

## 4. Initialize and sync

```sh
hep brain init --project <slug> --env {{env}}
```

`init` writes `.brain.yaml` with the project and `/company`, and ignores the personal files in Git.
Exit 5 means hep is not signed in: run `hep login --env {{env}}` (show the user the address and code it
prints) and retry. On any other failure, show the message and stop.

If the user picked division, team or person scopes, write them to `.brain.local.yaml` at the
repository's top level (it stays out of Git; shared instructions never come from these scopes):

```yaml
include:
  - scope: /teams/<slug>
  - scope: /me
```

Then render the instructions:

```sh
hep brain sync --env {{env}}
```

Review the managed diff with the user. Treat entries under evaluation as claims to verify, not rules;
stop affected work on a suspension. Use the built-in Brain skill to check or challenge a claim.
Remind the user to commit `.brain.yaml`, the `.gitignore` change and shared outputs (`AGENTS.md`,
`LEARNINGS.md`, `.claude/rules/brain/`, `docs/`), never `.brain.local.yaml` or `CLAUDE.local.md`.
