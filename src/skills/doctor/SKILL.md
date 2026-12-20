---
name: doctor
{{#if claude-code}}
description: Checks the hepos setup of Claude Code - hep, the apiKeyHelper path, the sign-in, the workspace's products, the Gateway's model list, the mapped models, hepm, Registry skills, the Plugin environment and the plugin and hep versions - and prints the exact command that fixes each failure. Use when hepos models, tools or skills do not work, or the user asks to check or diagnose hepos.
allowed-tools: Bash(hep status *) Bash(hep version *) Bash(hep workspaces list *) Bash(~/.local/bin/hep status *) Bash(~/.local/bin/hep version *) Bash(~/.local/bin/hep workspaces list *) Bash(claude mcp list) Bash(git ls-remote *)
{{else}}
{{#if kiro,antigravity}}
description: Checks the hepos setup of {{harness_name}} - hep, its sign-in, the workspace's products, hepm and the plugin and hep versions - and prints the exact command that fixes each failure. Use when hepos tools or skills do not work, or the user asks to check or diagnose hepos.
{{else}}
description: Checks the hepos setup of {{harness_name}} - hep, its sign-in and the workspace's products, the Gateway install and its sign-in, the Gateway's model list, hepm, Registry {{registry_kinds}} and the plugin and hep versions - and prints the exact command that fixes each failure. Use when hepos models, tools or skills do not work, or the user asks to check or diagnose hepos.
{{/if}}
{{/if}}
---

# hepos doctor

This plugin, `{{plugin}}`, is built for hep's `{{env}}` environment. This skill only reads: run
no command that changes anything, and print the fixes for the user instead.

## Gather

Run these, independently:

- `command -v hep || ls -l ~/.local/bin/hep`. If neither finds hep, report that single failure with
  the fix "run the `{{skill:setup}}` skill" and stop.
{{#if claude-code}}
- `hep status --json --env {{env}}` and `hep status --json --env {{other_env}}`.
{{else}}
- `hep status --json --env {{env}}`.
{{/if}}
- `hep version --json --check` (it has no `--env`).
- `hep workspaces list --json --env {{env}}`. Below, "the workspace" is its item of `workspaces` with
  `"current": true`.
{{#if claude-code}}
- `claude mcp list`.
{{/if}}
{{#if opencode}}
- `opencode mcp list`.
{{/if}}
{{#if codex}}
- `codex mcp list`.
{{/if}}
{{#if antigravity}}
- `agy plugin list --json`.
{{/if}}
{{#if versioned}}
- `git ls-remote --tags https://github.com/hepdevorg/hep-plugin 'refs/tags/{{plugin}}--v*'`.
{{/if}}
{{#if claude-code}}
- The apiKeyHelper path: `api_key_helper` on the `"harness": "claude-code"` entry of
  `gateway.installs` in `{{env}}`'s status.
{{/if}}
{{#if pi}}
- Below, "the Pi entry" of a list is the item with `"harness": "pi"`.
{{/if}}
{{#if opencode}}
- Below, "the OpenCode entry" of a list is the item with `"harness": "opencode"`.
{{/if}}
{{#if codex}}
- Below, "the Codex entry" of a list is the item with `"harness": "codex"`.
{{/if}}
{{#if omp}}
- The omp profile this session runs, `<profile>` below: `OMP_PROFILE` when it is set (even empty),
  else `PI_PROFILE`, trimmed, and `default` when that is empty (omp sets them only for a named
  profile). hep records one install per profile; below, "the omp entry" of
  a list is the item with `"harness": "omp"` and that `profile`, and `omp …` in a fix is
  `omp --profile <profile> …` for a named profile.
{{/if}}

## Check

Report each check as passed or failed. For each failure, print the fix exactly as written here, with
the placeholders filled in.

{{#if claude-code}}
| Check | Passes when | Fix |
|---|---|---|
| hep on PATH | `command -v hep` finds it | Add `~/.local/bin` to `PATH` in the shell profile |
| apiKeyHelper path | The apiKeyHelper path is not empty and is an existing executable | `hep install gateway --harness claude-code --env {{env}} --yes` |
| apiKeyHelper not in a Homebrew Cellar | That path has no `/Cellar/` (a `brew upgrade` deletes it, hepdevorg/hep-cli#24) | Warning: re-run `hep install gateway --harness claude-code --env {{env}} --yes` after every `brew upgrade hepdevorg/hep/hep`, or install hep with the `{{skill:setup}}` skill (which uses `~/.local/bin`) and re-run that command |
| Gateway set up | `gateway.installs` in `{{env}}`'s status has an entry with `"harness": "claude-code"` | Run the `{{skill:setup}}` skill |
| Sign-in valid | `gateway.session.signed_in` is `true` and `gateway.session.error` is absent | `hep login --env {{env}}` |
| Workspace has the products | The workspace's `products` has `gateway` and `hepm` (report whether it also has `registry` and `brain`) | A workspace owner or admin turns the missing product on at `{{accounts_console}}/workspaces/<id>/products`, or `hep workspaces use <name> --env {{env}}` for a workspace that has it. No current workspace: `hep workspaces use <name> --env {{env}}` |
| Gateway answers `/v1/models` | `gateway.session.models.ok` is `true` (or the Claude Code entry's `sign_in.models.ok`) | Sign-in failures: `hep login --env {{env}}`; otherwise show `models.error` and `hep status --env {{env}}` |
| Mapped models still served | Every `mapped_models` item (`alias`, `variable`, `model`) of the Claude Code entry has `served: true` | `hep install gateway --harness claude-code --env {{env}} --models-only`, then restart Claude Code. An item without `served` means hep could not read `/v1/models`: report it as not checked. No `mapped_models` means the workspace has no Claude model, so Claude Code's Opus, Sonnet and Haiku rows fail: a workspace owner or admin enables one in the Gateway console, then run the `--models-only` command |
| hepm connected | `claude mcp list` shows `{{hepm}}` as connected | Needs authentication: run `/mcp`, select `{{hepm}}`, choose Authenticate. Failed to connect: show the error. Missing: enable the plugin's MCP server in `/plugin`. If `claude mcp list` is unavailable, tell the user to open `/mcp` and check `{{hepm}}` there |
| Registry skills installed | `registry.packages` in `{{env}}`'s status has a `"kind": "skill"` or `"agent"` entry with `"harness": "claude-code"` and no `pending` | `hep install registry --harness claude-code --env {{env}}` in a terminal, to pick them |
| Plugin environment matches | `gateway.installs` in `{{other_env}}`'s status has no `"harness": "claude-code"` entry (its `plugin.enabled`, where present, says whether `{{other_plugin}}@hepos` is also enabled) | Both `{{plugin}}@hepos` and `{{other_plugin}}@hepos` are set up, and the last `hep install` decides which environment Claude Code uses. Keep one: `claude plugin disable {{other_plugin}}@hepos` and `hep uninstall gateway --harness claude-code --env {{other_env}}`, then `hep install gateway --harness claude-code --env {{env}} --yes` and restart Claude Code |
{{#if versioned}}
| Plugin at its latest version | No `{{plugin}}--vX.Y.Z` tag is newer than {{version}} | {{plugin_update}} |
{{/if}}
| hep at its latest version | `update_available` is `false` | The `upgrade_command` it printed. When `hep version --check` exits 2, this hep predates the release check: upgrade it with `brew upgrade hepdevorg/hep/hep` (Homebrew) or the `{{skill:setup}}` skill's installer |
{{else}}
{{#if kiro,antigravity}}
hep has no Gateway or Registry install for {{harness_name}}, so there are no Gateway or Registry checks.

| Check | Passes when | Fix |
|---|---|---|
| hep on PATH | `command -v hep` finds it | Add `~/.local/bin` to `PATH` in the shell profile |
| hep signed in (Brain and the other `hep` commands use it) | `gateway.session.signed_in` is `true` | `hep login --env {{env}}` |
| Workspace has the products | The workspace's `products` has `hepm` (report whether it also has `brain`) | A workspace owner or admin turns the missing product on at `{{accounts_console}}/workspaces/<id>/products`, or `hep workspaces use <name> --env {{env}}` for a workspace that has it. No current workspace: `hep workspaces use <name> --env {{env}}` |
{{#if antigravity}}
| Plugin enabled | `agy plugin list --json` has an item named `{{plugin}}` with `"enabled": true` and `hepm` among its `mcpServers` | Disabled: `agy plugin enable {{plugin}}`. Missing: {{install_command}} |
{{/if}}
| hepm connected | The user sees `{{hepm}}` connected (ask them; this skill cannot check it) | {{hepm_sign_in}}. Missing: install the plugin again: {{install_command}} |
{{#if versioned}}
| Plugin at its latest version | No `{{plugin}}--vX.Y.Z` tag is newer than {{version}} | {{plugin_update}} |
{{/if}}
| hep at its latest version | `update_available` is `false` | The `upgrade_command` it printed. When `hep version --check` exits 2, this hep predates the release check: upgrade it with `brew upgrade hepdevorg/hep/hep` (Homebrew) or the `{{skill:setup}}` skill's installer |
{{else}}
| Check | Passes when | Fix |
|---|---|---|
| hep on PATH | `command -v hep` finds it | Add `~/.local/bin` to `PATH` in the shell profile |
| hep signed in (Registry, Brain and the other `hep` commands use it) | `gateway.session.signed_in` is `true` | `hep login --env {{env}}` |
| Workspace has the products | The workspace's `products` has `gateway` and `hepm` (report whether it also has `registry` and `brain`) | A workspace owner or admin turns the missing product on at `{{accounts_console}}/workspaces/<id>/products`, or `hep workspaces use <name> --env {{env}}` for a workspace that has it, then sign in to the Gateway in {{harness_name}} again |
| Gateway set up | `gateway.installs` has {{entry}} | Run the `{{skill:setup}}` skill |
{{#if codex}}
| Gateway signed in | {{Entry}}'s `sign_in.signed_in` is `true`. When its `sign_in.by` is `codex` (Codex 0.166 and later), Codex keeps the sign-in itself and hep cannot see it: report the check as not run, and tell the user that Codex opens the browser sign-in when it starts with the Gateway provider (`codex --profile {{provider}}`, unless hepos is the default) | `hep login --env {{env}}` |
| Gateway answers `/v1/models` | {{Entry}}'s `sign_in.models.ok` is `true`. When its `sign_in.by` is `codex`, hep does not check it: ask the user whether `/model` in Codex lists the workspace's models | Show `sign_in.models.error` (or `sign_in.error`) and `hep status --env {{env}}` |
{{else}}
| Gateway signed in | {{Entry}}'s `sign_in.signed_in` is `true` | Its `sign_in.how` ({{gateway_login}} inside {{harness_name}}) |
| Gateway answers `/v1/models` | {{Entry}}'s `sign_in.models.ok` is `true` | Show `sign_in.models.error` (or `sign_in.error`) and `hep status --env {{env}}` |
{{/if}}
{{#if omp}}
| hepm only once | `hepm.installs` has no omp entry (hep's own stdio hepm server would show next to this plugin's `{{hepm}}`, with the same tools) | `hep uninstall hepm --harness omp --omp-profile <profile> --env {{env}}`, then restart omp |
{{/if}}
{{#if pi}}
| hepm only once | `hepm.installs` has no Pi entry (hep's own stdio server, also named `{{hepm}}`, would take this plugin's place and sign in with hep's credential) | `hep uninstall hepm --harness pi --env {{env}}`, then restart Pi |
{{/if}}
{{#if opencode}}
| hepm only once | `hepm.installs` has no OpenCode entry (hep's own stdio server, also named `{{hepm}}`, which this plugin's replaces while it is installed) | `hep uninstall hepm --harness opencode --env {{env}}` |
| hepm connected | `opencode mcp list` shows `{{hepm}}` connected | Needs authentication: {{hepm_sign_in}}. Failed to connect: show the error |
{{else}}
{{#if codex}}
| hepm only once | `hepm.installs` has no Codex entry (hep's own stdio server in `config.toml`, also named `{{hepm}}`, would take this plugin's place and sign in with hep's credential) | `hep uninstall hepm --harness codex --env {{env}}`, then restart Codex |
| hepm connected | `codex mcp list` shows `{{hepm}}` with the URL {{hepm_url}}, `enabled` and the auth `OAuth` | `Not logged in`: {{hepm_sign_in}}. A command instead of the URL: hep's stdio server (see "hepm only once"). Missing: `codex plugin add {{plugin}}@hepos`, then restart Codex. `Unknown`: Codex could not reach hepm; show `codex mcp list` |
{{else}}
| hepm connected | The user sees `{{hepm}}` connected in `/mcp` (ask them; this skill cannot open it) | {{hepm_sign_in}} |
{{/if}}
{{/if}}
| Registry {{registry_kinds}} installed | `registry.packages` has {{registry_entry}} with `"harness": "{{harness}}"` and no `pending` | `hep install registry --harness {{harness}} --env {{env}}` in a terminal, to pick them |
{{#if versioned}}
| Plugin at its latest version | No `{{plugin}}--vX.Y.Z` tag is newer than {{version}} | {{plugin_update}} |
{{/if}}
| hep at its latest version | `update_available` is `false` | The `upgrade_command` it printed. When `hep version --check` exits 2, this hep predates the release check: upgrade it with `brew upgrade hepdevorg/hep/hep` (Homebrew) or the `{{skill:setup}}` skill's installer |
{{/if}}
{{/if}}

Close with how many checks passed, failed and were not run.
