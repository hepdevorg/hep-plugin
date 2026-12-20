---
name: hep-qa-doctor
description: Checks the hepos setup of OpenCode - hep, its sign-in and the workspace's products, the Gateway install and its sign-in, the Gateway's model list, hepm, Registry skills and agents and the plugin and hep versions - and prints the exact command that fixes each failure. Use when hepos models, tools or skills do not work, or the user asks to check or diagnose hepos.
---

# hepos doctor

This plugin, `hep-qa`, is built for hep's `qa` environment. This skill only reads: run
no command that changes anything, and print the fixes for the user instead.

## Gather

Run these, independently:

- `command -v hep || ls -l ~/.local/bin/hep`. If neither finds hep, report that single failure with
  the fix "run the `@hep-qa-setup` skill" and stop.
- `hep status --json --env qa`.
- `hep version --json --check` (it has no `--env`).
- `hep workspaces list --json --env qa`. Below, "the workspace" is its item of `workspaces` with
  `"current": true`.
- `opencode mcp list`.
- Below, "the OpenCode entry" of a list is the item with `"harness": "opencode"`.

## Check

Report each check as passed or failed. For each failure, print the fix exactly as written here, with
the placeholders filled in.

| Check | Passes when | Fix |
|---|---|---|
| hep on PATH | `command -v hep` finds it | Add `~/.local/bin` to `PATH` in the shell profile |
| hep signed in (Registry, Brain and the other `hep` commands use it) | `gateway.session.signed_in` is `true` | `hep login --env qa` |
| Workspace has the products | The workspace's `products` has `gateway` and `hepm` (report whether it also has `registry` and `brain`) | A workspace owner or admin turns the missing product on at `https://app.accounts.qa.hep.dev/workspaces/<id>/products`, or `hep workspaces use <name> --env qa` for a workspace that has it, then sign in to the Gateway in OpenCode again |
| Gateway set up | `gateway.installs` has the OpenCode entry | Run the `@hep-qa-setup` skill |
| Gateway signed in | The OpenCode entry's `sign_in.signed_in` is `true` | Its `sign_in.how` (`/connect` inside OpenCode) |
| Gateway answers `/v1/models` | The OpenCode entry's `sign_in.models.ok` is `true` | Show `sign_in.models.error` (or `sign_in.error`) and `hep status --env qa` |
| hepm only once | `hepm.installs` has no OpenCode entry (hep's own stdio server, also named `hepm-qa`, which this plugin's replaces while it is installed) | `hep uninstall hepm --harness opencode --env qa` |
| hepm connected | `opencode mcp list` shows `hepm-qa` connected | Needs authentication: run `/mcps` in OpenCode, select `hepm-qa` and sign in (or `opencode mcp auth hepm-qa` in a terminal). Failed to connect: show the error |
| Registry skills and agents installed | `registry.packages` has a `"kind": "skill"` or `"agent"` entry with `"harness": "opencode"` and no `pending` | `hep install registry --harness opencode --env qa` in a terminal, to pick them |
| hep at its latest version | `update_available` is `false` | The `upgrade_command` it printed. When `hep version --check` exits 2, this hep predates the release check: upgrade it with `brew upgrade hepdevorg/hep/hep` (Homebrew) or the `@hep-qa-setup` skill's installer |

Close with how many checks passed, failed and were not run.
