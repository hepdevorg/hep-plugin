---
name: doctor
description: Checks the hepos setup of Claude Code - hep, the apiKeyHelper path, the sign-in, the Gateway's model list, the mapped models, hepm, Registry skills, the Plugin environment and the plugin and hep versions - and prints the exact command that fixes each failure. Use when hepos models, tools or skills do not work, or the user asks to check or diagnose hepos.
allowed-tools: Bash(hep status *) Bash(hep version *) Bash(~/.local/bin/hep status *) Bash(~/.local/bin/hep version *) Bash(claude mcp list) Bash(git ls-remote *)
---

# hepos doctor

Read `${CLAUDE_PLUGIN_ROOT}/env` (the Plugin environment, `<env>`: `prod` or `qa`) and the `name` and
`version` in `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json` (`<plugin>`, `hep` or `hep-qa`, and its
version; `hep-qa` has none). The other environment, `<other>`, is `qa` for `prod` and `prod` for `qa`;
its plugin, `<other-plugin>`, is `hep-qa` or `hep`. This skill only reads: run no command that changes
anything, and print the fixes for the user instead.

## Gather

Run these, independently:

1. `command -v hep || ls -l ~/.local/bin/hep`. If neither finds hep, report that single failure with
   the fix "run this plugin's `setup` skill" and stop.
2. `hep status --json --env <env>` and `hep status --json --env <other>`.
3. `hep version --json --check` (it has no `--env`).
4. `claude mcp list`.
5. `git ls-remote --tags https://github.com/hepdevorg/hep-plugin 'refs/tags/<plugin>--v*'` (skip for a
   plugin without a version).
6. The apiKeyHelper path: `api_key_helper` on the `"harness": "claude-code"` entry of
   `gateway.installs` in `<env>`'s status. A hep from before hepdevorg/planning#358 has no such field:
   then read the first word of `apiKeyHelper` in `~/.claude/settings.json`
   (`$CLAUDE_CONFIG_DIR/settings.json` when that is set).

## Check

Report each check as passed or failed. For each failure, print the fix exactly as written here with
`<env>` and the names filled in.

| Check | Passes when | Fix |
|---|---|---|
| hep on PATH | `command -v hep` finds it | Add `~/.local/bin` to `PATH` in the shell profile |
| apiKeyHelper path | The apiKeyHelper path is not empty and is an existing executable | `hep install gateway --harness claude-code --env <env> --yes` |
| apiKeyHelper not in a Homebrew Cellar | That path has no `/Cellar/` (a `brew upgrade` deletes it, hepdevorg/hep-cli#24) | Warning: re-run `hep install gateway --harness claude-code --env <env> --yes` after every `brew upgrade hepdevorg/hep/hep`, or install hep with this plugin's `setup` skill (which uses `~/.local/bin`) and re-run that command |
| Gateway set up | `gateway.installs` in `<env>`'s status has an entry with `"harness": "claude-code"` | Run this plugin's `setup` skill |
| Sign-in valid | `gateway.session.signed_in` is `true` and `gateway.session.error` is absent | `hep login --env <env>` |
| Gateway answers `/v1/models` | `gateway.session.models.ok` is `true` (or the Claude Code entry's `sign_in.models.ok`) | Sign-in failures: `hep login --env <env>`; otherwise show `models.error` and `hep status --env <env>` |
| Mapped models still served | Every `mapped_models` item (`alias`, `variable`, `model`) of the Claude Code entry has `served: true` | `hep install gateway --harness claude-code --env <env> --models-only`, then restart Claude Code. An item without `served` means hep could not read `/v1/models`: report it as not checked. When the entry has no `mapped_models`, this hep cannot report them yet (hepdevorg/planning#358): report the check as not run and give hep's upgrade command |
| hepm connected | `claude mcp list` shows `plugin:<plugin>:hepm` as connected | Needs authentication: run `/mcp`, select `plugin:<plugin>:hepm`, choose Authenticate. Failed to connect: show the error. Missing: enable the plugin's MCP server in `/plugin`. If `claude mcp list` is unavailable, tell the user to open `/mcp` and check `plugin:<plugin>:hepm` there |
| Registry skills installed | `registry.packages` in `<env>`'s status has a `"kind": "skill"` or `"agent"` entry with `"harness": "claude-code"` and no `pending` | `hep install registry --harness claude-code --env <env>` in a terminal, to pick them |
| Plugin environment matches | `gateway.installs` in `<other>`'s status has no `"harness": "claude-code"` entry (its `plugin.enabled`, where present, says whether `<other-plugin>@hepos` is also enabled) | Both `<plugin>@hepos` and `<other-plugin>@hepos` are set up, and the last `hep install` decides which environment Claude Code uses. Keep one: `claude plugin disable <other-plugin>@hepos` and `hep uninstall gateway --harness claude-code --env <other>`, then `hep install gateway --harness claude-code --env <env> --yes` and restart Claude Code |
| Plugin at its latest version | No `<plugin>--vX.Y.Z` tag is newer than the plugin's `version` | `/plugin update <plugin>@hepos` (or `claude plugin update <plugin>@hepos`), then restart Claude Code |
| hep at its latest version | `update_available` is `false` | The `upgrade_command` it printed. When the command exits 2 or prints no `update_available`, this hep has no release check (hepdevorg/planning#360): report the check as not run |

Close with how many checks passed, failed and were not run.
