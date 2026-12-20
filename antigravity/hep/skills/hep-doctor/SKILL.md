---
name: hep-doctor
description: Checks the hepos setup of Antigravity - hep, its sign-in, the workspace's products, hepm and the plugin and hep versions - and prints the exact command that fixes each failure. Use when hepos tools or skills do not work, or the user asks to check or diagnose hepos.
---

# hepos doctor

This plugin, `hep`, is built for hep's `prod` environment. This skill only reads: run
no command that changes anything, and print the fixes for the user instead.

## Gather

Run these, independently:

- `command -v hep || ls -l ~/.local/bin/hep`. If neither finds hep, report that single failure with
  the fix "run the `/hep-setup` skill" and stop.
- `hep status --json --env prod`.
- `hep version --json --check` (it has no `--env`).
- `hep workspaces list --json --env prod`. Below, "the workspace" is its item of `workspaces` with
  `"current": true`.
- `agy plugin list --json`.
- `git ls-remote --tags https://github.com/hepdevorg/hep-plugin 'refs/tags/hep--v*'`.

## Check

Report each check as passed or failed. For each failure, print the fix exactly as written here, with
the placeholders filled in.

hep has no Gateway or Registry install for Antigravity, so there are no Gateway or Registry checks.

| Check | Passes when | Fix |
|---|---|---|
| hep on PATH | `command -v hep` finds it | Add `~/.local/bin` to `PATH` in the shell profile |
| hep signed in (Brain and the other `hep` commands use it) | `gateway.session.signed_in` is `true` | `hep login --env prod` |
| Workspace has the products | The workspace's `products` has `hepm` (report whether it also has `brain`) | A workspace owner or admin turns the missing product on at `https://app.accounts.hep.dev/workspaces/<id>/products`, or `hep workspaces use <name> --env prod` for a workspace that has it. No current workspace: `hep workspaces use <name> --env prod` |
| Plugin enabled | `agy plugin list --json` has an item named `hep` with `"enabled": true` and `hepm` among its `mcpServers` | Disabled: `agy plugin enable hep`. Missing: `agy plugin install https://github.com/hepdevorg/hep-plugin/tree/main/antigravity/hep` |
| hepm connected | The user sees `hep_hepm` connected (ask them; this skill cannot check it) | run `/plugin` in Antigravity CLI, expand `hep` under Installed and choose Sign in (`/mcp` shows hepm under Plugins, `[Authed]` once it is); in the Antigravity App, open `hep` under Plugins > Installed, which says Sign in required, and sign in. Missing: install the plugin again: `agy plugin install https://github.com/hepdevorg/hep-plugin/tree/main/antigravity/hep` |
| Plugin at its latest version | No `hep--vX.Y.Z` tag is newer than 0.1.0 | `agy plugin install https://github.com/hepdevorg/hep-plugin/tree/main/antigravity/hep`, which replaces the installed copy, then start a new conversation |
| hep at its latest version | `update_available` is `false` | The `upgrade_command` it printed. When `hep version --check` exits 2, this hep predates the release check: upgrade it with `brew upgrade hepdevorg/hep/hep` (Homebrew) or the `/hep-setup` skill's installer |

Close with how many checks passed, failed and were not run.
