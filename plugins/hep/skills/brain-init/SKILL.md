---
name: brain-init
description: Set up hepos Brain for this Git repository, choose shared and personal scopes, enable or disable automatic task recall, or respond to the session-start Brain offer.
---

# Initialize hepos Brain in this repository

This plugin is built for hep's `prod` environment: pass `--env prod` to every `hep` command.

## 1. Check the repository

Run `git rev-parse --show-toplevel`. Outside a git repository, tell the user Brain needs one and stop.
For a request to disable task recall, run `git config --local --unset-all hep.brainRecall` and stop.
If the top level already has `.brain.yaml`: for a task recall request go to step 5; for anything else
offer `hep brain sync --env prod` to refresh its instructions and stop.

## 2. Ask

Ask the user: "Initialize hep brain here?" (yes or no).

On **no**, stop. Only if the person asks to remember that choice for this repository, run:

```sh
"${CLAUDE_PLUGIN_ROOT}/scripts/brain-decline" "${CLAUDE_PLUGIN_DATA}"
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

Check the current workspace with `hep workspaces list --json --env prod`. Pause on a mismatch
or unknown destination. Show the workspace, repository, project and planned changes to `.brain.yaml`,
`.gitignore` and any personal `.brain.local.yaml`. Preserve existing entries. Ask before writing.

```sh
hep brain init --project <slug> --env prod
```

`init` writes `.brain.yaml` with the project and `/company`, and ignores the personal files in Git.
On exit 5 ask the person to run `hep login --env prod` in their own terminal. Keep codes,
tokens and redirects out of chat. Stop on failure or cancellation; before resuming, recheck the
workspace and existing files. Never replay an uncertain write.

If the user picked division, team or person scopes, write them to `.brain.local.yaml` at the
repository's top level (it stays out of Git; shared instructions never come from these scopes):

```yaml
include:
  - scope: /teams/<slug>
  - scope: /me
```

Preview with `hep brain sync --dry-run --env prod`. Review the affected paths and ask before
rendering the instructions:

```sh
hep brain sync --env prod
```

Review the managed diff with the user. Treat entries under evaluation as claims to verify, not rules;
stop affected work on a suspension. Use the built-in Brain skill to check or challenge a claim.
Remind the user to commit `.brain.yaml`, the `.gitignore` change and shared outputs (`AGENTS.md`,
`LEARNINGS.md`, `.claude/rules/brain/`, `docs/`), never `.brain.local.yaml` or `CLAUDE.local.md`.

## 5. Optional task recall

Offer this once after successful setup. Explain that the plugin requests project guidance for
each task you type and each subagent's task, matches it locally and shares up to five company or
project excerpts with the model that does the task.
Provisional entries are hypotheses to verify. The hook sends no prompt text
to Brain. The setting covers all linked worktrees. Only enable it with the user's explicit consent.

Before asking, say how subagents are covered, and that they can be left out while prompts keep their excerpts:

- Subagents get excerpts only in a permission mode other than auto, which is Claude Code's default in
  interactive sessions. In auto mode they still get the fixed line that this repository uses Brain.
- The excerpts are added by rewriting the Agent call. If another plugin's or the user's own hook rewrites the
  same call, for example to set its model or restrict its prompt, Claude Code keeps only one of the two
  changes. Ask whether they have such a hook; if so, leave subagents out.

`git config --local hep.brainRecallSubagents false` leaves subagents out;
`git config --local --unset-all hep.brainRecallSubagents` includes them again.

Confirm the workspace and `project` slug in `.brain.yaml`. Run
`hep brain scope show /company --env prod --json`. Use the returned `id` and confirmed
slug in `git config --local hep.brainRecall 'prod:<slug>:<company-id>'`. Stop if either
is missing. Check the value with `git config --local --get hep.brainRecall`.
