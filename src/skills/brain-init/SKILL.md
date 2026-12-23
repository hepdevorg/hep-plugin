---
name: brain-init
{{#if plugin_provider}}
description: Set up hepos Brain for a trusted local Git repository and choose shared and personal scopes, or turn Brain off here.
{{else}}
{{#if claude-code,omp,pi,opencode,copilot}}
description: Set up hepos Brain for this Git repository, choose shared and personal scopes, enable or disable automatic task recall, turn Brain off here, or respond to the session-start Brain offer.
{{else}}
description: Set up hepos Brain for this Git repository, choose shared and personal scopes, turn Brain off here, or respond to the session-start Brain offer.
{{/if}}
{{/if}}
---

# Initialize hepos Brain in this repository

This plugin is built for hep's `{{env}}` environment: pass `--env {{env}}` to every `hep` command.

## 1. Check the repository

{{#if plugin_provider}}
Proceed only with the owner in a trusted local session, never from a channel or unattended task.
Confirm the selected CLI workspace and the exact checkout before reading or changing files.
{{/if}}
Run `git rev-parse --show-toplevel`. Outside a git repository, tell the user Brain needs one and stop.
{{#if claude-code,omp,pi,opencode,copilot}}
For a request to disable task recall, run `git config --local --unset-all hep.brainRecall` and stop.
If the top level has a `.brain.yaml` with `enabled: false`, Brain is turned off in this repository for
everyone: say so and stop. Only the person turns it on, by editing or deleting that file.
For a request to turn Brain off, go to "Turn Brain off" at the end.
If it has another `.brain.yaml`: for a task recall request go to step 5; for anything else
offer `hep brain sync --env {{env}}` to refresh its instructions and stop.
{{else}}
If the top level has a `.brain.yaml` with `enabled: false`, Brain is turned off in this repository for
everyone: say so and stop. Only the person turns it on, by editing or deleting that file.
For a request to turn Brain off, go to "Turn Brain off" at the end.
If it has another `.brain.yaml`, offer `hep brain sync --env {{env}}` to refresh its
instructions and stop. Automatic task recall runs only in Claude Code, omp, Pi, OpenCode and GitHub
Copilot CLI; here recall yourself before relevant work, with the hepos Brain skill.
{{/if}}

## 2. Ask

Ask the user: "Initialize hep brain here?" (yes or no).

{{#if plugin_provider}}
On **no**, offer to turn Brain off for everyone, below, then stop. There is no automatic startup prompt in {{harness_name}}.

{{else}}
On **no**, offer to turn Brain off for everyone, below, then stop. Only if the person asks to remember that choice for this repository, run:

```sh
{{#if claude-code}}
"${CLAUDE_PLUGIN_ROOT}/scripts/brain-decline" "{{data}}"
{{else}}
repo=$(git rev-parse --show-toplevel) && data="{{data}}" && mkdir -p "$data" &&
  { grep -Fqx -- "$repo" "$data/brain-declined" 2>/dev/null || printf '%s\n' "$repo" >> "$data/brain-declined"; }
{{/if}}
```

{{/if}}
## 3. Choose the scopes

On **yes**, ask which Brain scopes the repository reads, as a multi-select:

| Scope | Brain path | Where it goes |
|---|---|---|
| company | `/company` | `.brain.yaml` (always: `hep brain init` requires it) |
| project | `/projects/<slug>` | `.brain.yaml` (always: the checkout's one project) |
| division | `/divisions/<slug>` | `.brain.local.yaml`, personal |
| team | `/teams/<slug>` | `.brain.local.yaml`, personal |
| person | `/me` | `.brain.local.yaml`, personal |

The project is one that Brain already has. Never guess it: list the ones this person can use with
`hep brain scope tree --json --env {{env}}`, where each `scopes[].path` under `/projects/` ends in a slug.
Show them all and let the person choose. Put one first, and say why, only when its slug is the
repository's directory name or its name at `origin`. If none fits, a new project has to be made in the
Brain console before step 4; offer the directory name for it as a new name, not as an existing project. On
exit 5 hep is signed out or has no Brain access: go to the sign-in in step 4. Take the slugs of divisions
and teams from the same list.

The person can also do steps 3 and 4 in one go: with hep 0.1.19 or later, `hep brain init --env {{env}}` in
their own terminal lists the projects, asks for the scopes, writes the files and syncs. Never run it without
`--project` yourself: without a terminal it asks nothing and writes the project that is named like the
directory, right or wrong. Afterwards check that `.brain.yaml` exists, because skipping also
ends without an error.

## 4. Initialize and sync

Check the current workspace with `hep workspaces list --json --env {{env}}`. Pause on a mismatch
or unknown destination. Show the workspace, repository, project and planned changes to `.brain.yaml`,
`.gitignore` and any personal `.brain.local.yaml`. Preserve existing entries. Ask before writing.

```sh
hep brain init --project <slug> --env {{env}}
```

`init` writes `.brain.yaml` with the project and `/company`, and ignores the personal files in Git.
On exit 5 ask the person to run `hep login --env {{env}}` in their own terminal. Keep codes,
tokens and redirects out of chat. Stop on failure or cancellation; before resuming, recheck the
workspace and existing files. Never replay an uncertain write.

If the user picked division, team or person scopes, write them to `.brain.local.yaml` at the
repository's top level (it stays out of Git; shared instructions never come from these scopes):

```yaml
include:
  - scope: /teams/<slug>
  - scope: /me
```

Preview with `hep brain sync --dry-run --env {{env}}`. Review the affected paths and ask before
rendering the instructions:

```sh
hep brain sync --env {{env}}
```

Review the managed diff with the user. Treat entries under evaluation as claims to verify, not rules;
stop affected work on a suspension. Use the built-in Brain skill to check or challenge a claim.
Remind the user to commit `.brain.yaml`, the `.gitignore` change and shared outputs (`AGENTS.md`,
`LEARNINGS.md`, `.claude/rules/brain/`, `docs/`), never `.brain.local.yaml` or `CLAUDE.local.md`.

{{#if claude-code,omp,pi,opencode,copilot}}
## 5. Optional task recall

Offer this once after successful setup. Explain that the plugin requests project guidance for
{{#if claude-code,omp}}
each task you type and each subagent's task, matches it locally and shares up to five company or
project excerpts with the model that does the task.
{{else}}
each task you type, matches it locally and shares up to five company or project excerpts with
the agent's model.
{{/if}}
Provisional entries are hypotheses to verify. The hook sends no prompt text
to Brain. The setting covers all linked worktrees. Only enable it with the user's explicit consent.
{{#if claude-code,omp}}

Before asking, say how subagents are covered, and that they can be left out while prompts keep their excerpts:
{{#if claude-code}}

- Subagents get excerpts only in a permission mode other than auto, which is Claude Code's default in
  interactive sessions. In auto mode they still get the fixed line that this repository uses Brain.
- The excerpts are added by rewriting the Agent call. If another plugin's or the user's own hook rewrites the
  same call, for example to set its model or restrict its prompt, Claude Code keeps only one of the two
  changes. Ask whether they have such a hook; if so, leave subagents out.
{{/if}}

`git config --local hep.brainRecallSubagents false` leaves subagents out;
`git config --local --unset-all hep.brainRecallSubagents` includes them again.
{{/if}}

Confirm the workspace and `project` slug in `.brain.yaml`. Run
`hep brain scope show /company --env {{env}} --json`. Use the returned `id` and confirmed
slug in `git config --local hep.brainRecall '{{env}}:<slug>:<company-id>'`. Stop if either
is missing. Check the value with `git config --local --get hep.brainRecall`.
{{/if}}

## Turn Brain off

`enabled: false` as a line of its own in `.brain.yaml` keeps hep and this plugin from using Brain in the
repository, for everyone. It is the advised choice in a public repository. Ask before writing.

- Without the file, write it at the repository's top level with the lines `version: 1` and `enabled: false`.
- With one, add the line `enabled: false` and leave the rest. The files hep rendered stay, and stop syncing.
  If CI runs `hep brain sync --check`, say that this job has to go first: it fails from then on.

Remind the person to commit the file.
