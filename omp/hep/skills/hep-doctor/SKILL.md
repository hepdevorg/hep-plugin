---
name: hep-doctor
description: Checks the hepos setup of omp - hep, its sign-in and the workspace's products, the Gateway install and its sign-in, the Gateway's model list, hepm, Registry agents and the plugin and hep versions - and prints the exact command that fixes each failure. Use when hepos models, tools or skills do not work, or the user asks to check or diagnose hepos.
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
- `hep workspaces list --json --env prod`. Below, "the workspace" is its item of `workspaces` with
  `"current": true`.
- `git ls-remote --tags https://github.com/hepdevorg/hep-plugin 'refs/tags/hep--v*'`.
- The omp profile this session runs, `<profile>` below: `OMP_PROFILE` when it is set (even empty),
  else `PI_PROFILE`, trimmed, and `default` when that is empty (omp sets them only for a named
  profile). hep records one install per profile; below, "the omp entry" of
  a list is the item with `"harness": "omp"` and that `profile`, and `omp …` in a fix is
  `omp --profile <profile> …` for a named profile.

## Check

Report each check as passed or failed. For each failure, print the fix exactly as written here, with
the placeholders filled in.

| Check | Passes when | Fix |
|---|---|---|
| hep on PATH | `command -v hep` finds it | Add `~/.local/bin` to `PATH` in the shell profile |
| hep signed in (Registry, Brain and the other `hep` commands use it) | `gateway.session.signed_in` is `true` | `hep login --env prod` |
| Workspace has the products | The workspace's `products` has `gateway` and `hepm` (report whether it also has `registry` and `brain`) | A workspace owner or admin turns the missing product on at `https://app.accounts.hep.dev/workspaces/<id>/products`, or `hep workspaces use <name> --env prod` for a workspace that has it, then sign in to the Gateway in omp again |
| Gateway set up | `gateway.installs` has the omp entry | Run the `/skill:hep-setup` skill |
| Gateway signed in | The omp entry's `sign_in.signed_in` is `true` | Its `sign_in.how` (`/login <provider>` inside omp) |
| Gateway answers `/v1/models` | The omp entry's `sign_in.models.ok` is `true` | Show `sign_in.models.error` (or `sign_in.error`) and `hep status --env prod` |
| hepm only once | `hepm.installs` has no omp entry (hep's own stdio hepm server would show next to this plugin's `hep:hepm`, with the same tools) | `hep uninstall hepm --harness omp --omp-profile <profile> --env prod`, then restart omp |
| hepm connected | The user sees `hep:hepm` connected in `/mcp` (ask them; this skill cannot open it) | run `/mcp reauth hep:hepm` in omp |
| Registry agents installed | `registry.packages` has a `"kind": "agent"` entry with `"harness": "omp"` and no `pending` | `hep install registry --harness omp --env prod` in a terminal, to pick them |
| Plugin at its latest version | No `hep--vX.Y.Z` tag is newer than 0.1.0 | `omp plugin marketplace update hepos && omp plugin upgrade hep@hepos`, then restart omp |
| hep at its latest version | `update_available` is `false` | The `upgrade_command` it printed. When `hep version --check` exits 2, this hep predates the release check: upgrade it with `brew upgrade hepdevorg/hep/hep` (Homebrew) or the `/skill:hep-setup` skill's installer |

Close with how many checks passed, failed and were not run.
