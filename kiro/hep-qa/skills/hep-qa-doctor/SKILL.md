---
name: hep-qa-doctor
description: Checks the hepos setup of Kiro - hep, its sign-in, the workspace's products, hepm and the plugin and hep versions - and prints the exact command that fixes each failure. Use when hepos tools or skills do not work, or the user asks to check or diagnose hepos.
---

# hepos doctor

This plugin, `hep-qa`, is built for hep's `qa` environment. This skill only reads: run
no command that changes anything, and print the fixes for the user instead.

## Gather

Run these, independently:

- `command -v hep || ls -l ~/.local/bin/hep`. If neither finds hep, report that single failure with
  the fix "run the `/hep-qa-setup` skill" and stop.
- `hep status --json --env qa`.
- `hep version --json --check` (it has no `--env`).
- `hep workspaces list --json --env qa`. Below, "the workspace" is its item of `workspaces` with
  `"current": true`.

## Check

Report each check as passed or failed. For each failure, print the fix exactly as written here, with
the placeholders filled in.

hep has no Gateway or Registry install for Kiro, so there are no Gateway or Registry checks.

| Check | Passes when | Fix |
|---|---|---|
| hep on PATH | `command -v hep` finds it | Add `~/.local/bin` to `PATH` in the shell profile |
| hep signed in (Brain and the other `hep` commands use it) | `gateway.session.signed_in` is `true` | `hep login --env qa` |
| Workspace has the products | The workspace's `products` has `hepm` (report whether it also has `brain`) | A workspace owner or admin turns the missing product on at `https://app.accounts.qa.hep.dev/workspaces/<id>/products`, or `hep workspaces use <name> --env qa` for a workspace that has it. No current workspace: `hep workspaces use <name> --env qa` |
| hepm connected | The user sees `power-hep-qa-hepm` connected (ask them; this skill cannot check it) | Kiro opens the browser sign-in itself when the power first connects `power-hep-qa-hepm`; `/mcp` in Kiro CLI (the MCP Servers view of the Kiro panel in Kiro IDE) shows whether it is connected. Missing: install the plugin again: Import power from a repository URL with `https://github.com/hepdevorg/hep-plugin/tree/main/kiro/hep-qa` |
| hep at its latest version | `update_available` is `false` | The `upgrade_command` it printed. When `hep version --check` exits 2, this hep predates the release check: upgrade it with `brew upgrade hepdevorg/hep/hep` (Homebrew) or the `/hep-qa-setup` skill's installer |

Close with how many checks passed, failed and were not run.
