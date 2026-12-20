---
name: doctor
description: Checks the hepos setup of Codex - hep, its sign-in and the workspace's products, the Gateway install and its sign-in, the Gateway's model list, hepm, Registry skills and agents and the plugin and hep versions - and prints the exact command that fixes each failure. Use when hepos models, tools or skills do not work, or the user asks to check or diagnose hepos.
---

# hepos doctor

This plugin, `hep-qa`, is built for hep's `qa` environment. This skill only reads: run
no command that changes anything, and print the fixes for the user instead.

## Gather

Run these, independently:

- `command -v hep || ls -l ~/.local/bin/hep`. If neither finds hep, report that single failure with
  the fix "run the `$hep-qa:setup` skill" and stop.
- `hep status --json --env qa`.
- `hep version --json --check` (it has no `--env`).
- `hep workspaces list --json --env qa`. Below, "the workspace" is its item of `workspaces` with
  `"current": true`.
- `codex mcp list`.
- Below, "the Codex entry" of a list is the item with `"harness": "codex"`.

## Check

Report each check as passed or failed. For each failure, print the fix exactly as written here, with
the placeholders filled in.

| Check | Passes when | Fix |
|---|---|---|
| hep on PATH | `command -v hep` finds it | Add `~/.local/bin` to `PATH` in the shell profile |
| hep signed in (Registry, Brain and the other `hep` commands use it) | `gateway.session.signed_in` is `true` | `hep login --env qa` |
| Workspace has the products | The workspace's `products` has `gateway` and `hepm` (report whether it also has `registry` and `brain`) | A workspace owner or admin turns the missing product on at `https://app.accounts.qa.hep.dev/workspaces/<id>/products`, or `hep workspaces use <name> --env qa` for a workspace that has it, then sign in to the Gateway in Codex again |
| Gateway set up | `gateway.installs` has the Codex entry | Run the `$hep-qa:setup` skill |
| Gateway signed in | The Codex entry's `sign_in.signed_in` is `true`. When its `sign_in.by` is `codex` (Codex 0.166 and later), Codex keeps the sign-in itself and hep cannot see it: report the check as not run, and tell the user that Codex opens the browser sign-in when it starts with the Gateway provider (`codex --profile hep-qa-infra`, unless hepos is the default) | `hep login --env qa` |
| Gateway answers `/v1/models` | The Codex entry's `sign_in.models.ok` is `true`. When its `sign_in.by` is `codex`, hep does not check it: ask the user whether `/model` in Codex lists the workspace's models | Show `sign_in.models.error` (or `sign_in.error`) and `hep status --env qa` |
| hepm only once | `hepm.installs` has no Codex entry (hep's own stdio server in `config.toml`, also named `hepm-qa`, would take this plugin's place and sign in with hep's credential) | `hep uninstall hepm --harness codex --env qa`, then restart Codex |
| hepm connected | `codex mcp list` shows `hepm-qa` with the URL https://gw.mcp.qa.hep.dev/, `enabled` and the auth `OAuth` | `Not logged in`: run `codex mcp login hepm-qa` in a terminal (`/mcp` in Codex shows whether it is signed in). A command instead of the URL: hep's stdio server (see "hepm only once"). Missing: `codex plugin add hep-qa@hepos`, then restart Codex. `Unknown`: Codex could not reach hepm; show `codex mcp list` |
| Registry skills and agents installed | `registry.packages` has a `"kind": "skill"` or `"agent"` entry with `"harness": "codex"` and no `pending` | `hep install registry --harness codex --env qa` in a terminal, to pick them |
| hep at its latest version | `update_available` is `false` | The `upgrade_command` it printed. When `hep version --check` exits 2, this hep predates the release check: upgrade it with `brew upgrade hepdevorg/hep/hep` (Homebrew) or the `$hep-qa:setup` skill's installer |

Close with how many checks passed, failed and were not run.
