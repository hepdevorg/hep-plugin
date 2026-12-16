---
name: hep-doctor
description: Checks the hepos setup of Pi - hep, the Gateway install and its sign-in, the Gateway's model list, hepm, Registry skills and the plugin and hep versions - and prints the exact command that fixes each failure. Use when hepos models, tools or skills do not work, or the user asks to check or diagnose hepos.
---

# hepos doctor

This plugin, `hep`, is built for hep's `prod` environment. This skill only reads: run
no command that changes anything, and print the fixes for the user instead.

## Gather

Run these, independently:

- `command -v hep || ls -l ~/.local/bin/hep`. If neither finds hep, report that single failure with
  the fix "run the `/skill:hep-setup` skill" and stop.
- `hep status --json --env prod`.
- `hep version --json --check` (it has no `--env`).
- `git ls-remote --tags https://github.com/hepdevorg/hep-plugin 'refs/tags/hep--v*'`.
- Below, "the Pi entry" of a list is the item with `"harness": "pi"`.

## Check

Report each check as passed or failed. For each failure, print the fix exactly as written here, with
the placeholders filled in.

| Check | Passes when | Fix |
|---|---|---|
| hep on PATH | `command -v hep` finds it | Add `~/.local/bin` to `PATH` in the shell profile |
| Gateway set up | `gateway.installs` has the Pi entry | Run the `/skill:hep-setup` skill |
| Gateway signed in | The Pi entry's `sign_in.signed_in` is `true` | Its `sign_in.how` (`/login <provider>` inside Pi) |
| Gateway answers `/v1/models` | The Pi entry's `sign_in.models.ok` is `true` | Show `sign_in.models.error` (or `sign_in.error`) and `hep status --env prod` |
| hepm only once | `hepm.installs` has no Pi entry (hep's own stdio server, also named `hepm`, would take this plugin's place and sign in with hep's credential) | `hep uninstall hepm --harness pi --env prod`, then restart Pi |
| hepm connected | The user sees `hepm` connected in `/mcp` (ask them; this skill cannot open it) | run `/mcp login hepm` in Pi |
| Registry skills installed | `registry.packages` has a `"kind": "skill"` entry with `"harness": "pi"` and no `pending` | `hep install registry --harness pi --env prod` in a terminal, to pick them |
| Plugin at its latest version | No `hep--vX.Y.Z` tag is newer than 0.1.0 | `pi update --extensions`, then restart Pi |
| hep at its latest version | `update_available` is `false` | The `upgrade_command` it printed. When the command exits 2 or prints no `update_available`, this hep has no release check (hepdevorg/planning#360): report the check as not run |

Close with how many checks passed, failed and were not run.
