---
name: setup
description: Sets Claude Code up for hepos with the hep command - installs hep when it is missing, signs in, installs the hepos Gateway and the workspace's Registry skills, offers hepos Brain for this repository, then asks for a restart. Use when hepos is not set up, or the user asks to set up or repair hepos in Claude Code.
allowed-tools: Bash(hep status *) Bash(hep login *) Bash(hep install *) Bash(hep brain *) Bash(~/.local/bin/hep *)
---

# Set up hepos in Claude Code

Setup is always done by `hep`: never edit `~/.claude/settings.json`, `~/.claude.json` or any other
Claude Code configuration yourself, and never install `hep` with Homebrew.

## 0. The Plugin environment

Read `${CLAUDE_PLUGIN_ROOT}/env`. Its one line, `prod` or `qa`, is the Plugin environment, written
`<env>` below. Pass `--env <env>` to every `hep` command in this skill.

## 1. Install hep when it is missing

Run `command -v hep || ls -l ~/.local/bin/hep`. If neither finds `hep`, install the latest release with
hep-cli's own installer, which verifies the binary against `SHA256SUMS` and puts it in `~/.local/bin`:

```sh
(dir=$(mktemp -d) && trap 'rm -rf "$dir"' EXIT &&
  curl -q --proto '=https' --proto-redir '=https' -fsSL \
    https://github.com/hepdevorg/hep-cli/releases/latest/download/install.sh -o "$dir/install.sh" &&
  sh "$dir/install.sh")
```

If `~/.local/bin` is not on `PATH`, call hep as `~/.local/bin/hep` for the rest of this skill and tell
the user to add `~/.local/bin` to `PATH` in their shell profile. Then run `hep version`.

## 2. Sign in

Run `hep status --json --env <env>`. When `gateway.session.signed_in` is not `true`, sign in with the
device grant: start `hep login --env <env>` in the background (it waits for the user), read the address
and code it prints, and show both to the user exactly as printed:

> Open `<address>` in your browser, confirm the code `<code>` and choose your workspace.

Wait for the command to finish. It prints `Signed in to …` on success. On any other result, show its
output and stop.

## 3. Install the hepos Gateway

```sh
hep install gateway --harness claude-code --env <env> --yes
```

This writes the Gateway settings (`apiKeyHelper`, `ANTHROPIC_BASE_URL`, the models). Show the user what
it reports. Exit 4 (`conflict`) means a value hep manages was changed by hand: show the message and ask
the user before re-running with `--force`. For any other non-zero exit, show the message and stop.

## 4. Install Registry skills

The Registry installs only the skills and agents the user picks, and its picker needs a terminal.
Ask the user which of the workspace's approved skills and agents they want, by name (they can see the
catalogue by running `hep install registry --harness claude-code --env <env>` in their own terminal,
which also installs the ones they pick there). For the names they give you, run:

```sh
hep install registry --harness claude-code --env <env> --skill <name>,… --agent <name>,… --yes
```

Leave out `--skill` or `--agent` when they named none of that kind. If they want none, skip this step.

## 5. hepm

This plugin ships hepm, the hepos MCP Gateway, as its own MCP server: it shows in `/mcp` as
`plugin:<plugin>:hepm`, where `<plugin>` is the `name` in `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`.
Do not run `hep install hepm`. Tell the user that after the restart they authenticate it once: run
`/mcp`, select `plugin:<plugin>:hepm` and choose Authenticate. Brain's tools come through hepm.

## 6. hepos Brain for this repository

If the working directory is in a git repository (`git rev-parse --show-toplevel`) whose top level has
no `.brain.yaml`, follow `${CLAUDE_PLUGIN_ROOT}/skills/brain-init/SKILL.md` from its step 1. If the user
declines there, that skill records it so the session-start hook does not offer Brain again.

## 7. Finish

Run `rm -f "${CLAUDE_PLUGIN_DATA}"/status-*.json` so the next session start reads hep's status afresh
instead of the cached one from before Setup.

Tell the user to restart Claude Code: the Gateway settings take effect from the next session. After the
restart, they authenticate hepm in `/mcp` (step 5).
