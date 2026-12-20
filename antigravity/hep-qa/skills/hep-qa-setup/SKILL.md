---
name: hep-qa-setup
description: Sets Antigravity up for hepos with the hep command - installs hep when it is missing, signs in, confirms the workspace, explains the sign-in to hepm, the hepos MCP Gateway this plugin brings, and offers hepos Brain for this repository. Use when hepos is not set up, or the user asks to set up or repair hepos in Antigravity.
---

# Set up hepos in Antigravity

Setup is always done by `hep`: never edit Antigravity's `~/.gemini/config` (its `mcp_config.json`, plugins and settings) or any other Antigravity
configuration yourself, and never install `hep` with Homebrew. This plugin is built for hep's `qa`
environment: pass `--env qa` to every `hep` command in this skill.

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

Run `hep status --json --env qa`. When `gateway.session.signed_in` is not `true`, sign in with the
device grant: start `hep login --env qa` in the background (it waits for the user), read the address
and code it prints, and show both to the user exactly as printed:

> Open `<address>` in your browser, confirm the code `<code>` and choose your workspace.

Wait for the command to finish. It prints `Signed in to …` on success. On any other result, show its
output and stop.

## 3. Choose the workspace

Run `hep workspaces list --json --env qa`. Tell the user which workspace hep uses: the item of
`workspaces` with `"current": true`. When there are others, ask whether to keep it or switch, offering
them by `name` (use an `id` only to tell apart two with the same name; never ask the user to type one).
To switch, run `hep workspaces use <name-or-id> --env qa`, which applies to every terminal.

Then read the chosen workspace's `products`:

- No `hepm`: hepm's tools (Brain's included) cannot work in this workspace. Tell the user that a
  workspace owner or admin turns on hepos MCP Gateway at `https://app.accounts.qa.hep.dev/workspaces/<id>/products`
  (or that they can pick another workspace).
- No `brain`: skip step 7.

## 4. The hepos Gateway

Skip this step: hep has no Gateway install for Antigravity, so Antigravity keeps its own models.

## 5. Registry skills and agents

Skip this step: hep has no Registry install for Antigravity yet, so the workspace's Registry skills
and agents do not reach Antigravity.

## 6. hepm

This plugin ships hepm, the hepos MCP Gateway, as its own MCP server: Antigravity shows it as
`hep-qa_hepm` (https://gw.mcp.qa.hep.dev/). Do not run `hep install hepm`. Tell the user they sign in to it once:
run `/plugin` in Antigravity CLI, expand `hep-qa` under Installed and choose Sign in (`/mcp` shows hepm under Plugins, `[Authed]` once it is); in the Antigravity App, open `hep-qa` under Plugins > Installed, which says Sign in required, and sign in. Brain's tools come through hepm.

## 7. hepos Brain for this repository

If the working directory is in a git repository (`git rev-parse --show-toplevel`) whose top level has
no `.brain.yaml`, follow the `/hep-qa-brain-init` skill from its step 1. If the user declines there, that
skill records it so the session start does not offer Brain again.

## 8. Finish

Run `rm -f "${XDG_STATE_HOME:-$HOME/.local/state}/hep-plugin/antigravity-hep-qa"/status-*.json` so the next session start reads hep's status afresh instead of
the cached one from before Setup.

Tell the user hepos is set up in Antigravity: nothing needs a restart, and they sign in to hepm as
step 6 says if they have not yet.
