---
name: doctor
description: Checks the hepos setup of Claude Code - hep, the apiKeyHelper path, the sign-in, the workspace's products, the Gateway's model list, the mapped models, hepm, Registry skills, the Plugin environment and the plugin and hep versions - and prints the exact command that fixes each failure. Use when hepos models, tools or skills do not work, or the user asks to check or diagnose hepos.
allowed-tools: Bash(hep status *) Bash(hep version *) Bash(hep workspaces list *) Bash(~/.local/bin/hep status *) Bash(~/.local/bin/hep version *) Bash(~/.local/bin/hep workspaces list *) Bash(claude mcp list) Bash(git ls-remote *)
---

# hepos doctor

This plugin, `hep-qa`, is built for hep's `qa` environment. This skill only reads: run
no command that changes anything, and print the fixes for the user instead.

## Gather

Run these, independently:

- `command -v hep || ls -l ~/.local/bin/hep`. If neither finds hep, report that single failure with
  the fix "run the `/hep-qa:setup` skill" and stop.
- `hep status --json --env qa` and `hep status --json --env prod`.
- `hep version --json --check` (it has no `--env`).
- `hep workspaces list --json --env qa`. Below, "the workspace" is its item of `workspaces` with
  `"current": true`.
- `claude mcp list`.
- The apiKeyHelper path: `api_key_helper` on the `"harness": "claude-code"` entry of
  `gateway.installs` in `qa`'s status.

## Check

Report each check as passed or failed. For each failure, print the fix exactly as written here, with
the placeholders filled in.

| Check | Passes when | Fix |
|---|---|---|
| hep on PATH | `command -v hep` finds it | Add `~/.local/bin` to `PATH` in the shell profile |
| apiKeyHelper path | The apiKeyHelper path is not empty and is an existing executable | `hep install gateway --harness claude-code --env qa --yes` |
| apiKeyHelper not in a Homebrew Cellar | That path has no `/Cellar/` (a `brew upgrade` deletes it, hepdevorg/hep-cli#24) | Warning: re-run `hep install gateway --harness claude-code --env qa --yes` after every `brew upgrade hepdevorg/hep/hep`, or install hep with the `/hep-qa:setup` skill (which uses `~/.local/bin`) and re-run that command |
| Gateway set up | `gateway.installs` in `qa`'s status has an entry with `"harness": "claude-code"` | Run the `/hep-qa:setup` skill |
| Sign-in valid | `gateway.session.signed_in` is `true` and `gateway.session.error` is absent | `hep login --env qa` |
| Workspace has the products | The workspace's `products` has `gateway` and `hepm` (report whether it also has `registry` and `brain`) | A workspace owner or admin turns the missing product on at `https://app.accounts.qa.hep.dev/workspaces/<id>/products`, or `hep workspaces use <name> --env qa` for a workspace that has it. No current workspace: `hep workspaces use <name> --env qa` |
| Gateway answers `/v1/models` | `gateway.session.models.ok` is `true` (or the Claude Code entry's `sign_in.models.ok`) | Sign-in failures: `hep login --env qa`; otherwise show `models.error` and `hep status --env qa` |
| Mapped models still served | Every `mapped_models` item (`alias`, `variable`, `model`) of the Claude Code entry has `served: true` | `hep install gateway --harness claude-code --env qa --models-only`, then restart Claude Code. An item without `served` means hep could not read `/v1/models`: report it as not checked. No `mapped_models` means the workspace has no Claude model, so Claude Code's Opus, Sonnet and Haiku rows fail: a workspace owner or admin enables one in the Gateway console, then run the `--models-only` command |
| hepm connected | `claude mcp list` shows `plugin:hep-qa:hepm` as connected | Needs authentication: run `/mcp`, select `plugin:hep-qa:hepm`, choose Authenticate. Failed to connect: show the error. Missing: enable the plugin's MCP server in `/plugin`. If `claude mcp list` is unavailable, tell the user to open `/mcp` and check `plugin:hep-qa:hepm` there |
| Registry skills installed | `registry.packages` in `qa`'s status has a `"kind": "skill"` or `"agent"` entry with `"harness": "claude-code"` and no `pending` | `hep install registry --harness claude-code --env qa` in a terminal, to pick them |
| Plugin environment matches | `gateway.installs` in `prod`'s status has no `"harness": "claude-code"` entry (its `plugin.enabled`, where present, says whether `hep@hepos` is also enabled) | Both `hep-qa@hepos` and `hep@hepos` are set up, and the last `hep install` decides which environment Claude Code uses. Keep one: `claude plugin disable hep@hepos` and `hep uninstall gateway --harness claude-code --env prod`, then `hep install gateway --harness claude-code --env qa --yes` and restart Claude Code |
| hep at its latest version | `update_available` is `false` | The `upgrade_command` it printed. When `hep version --check` exits 2, this hep predates the release check: upgrade it with `brew upgrade hepdevorg/hep/hep` (Homebrew) or the `/hep-qa:setup` skill's installer |

Close with how many checks passed, failed and were not run.
