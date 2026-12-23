---
name: hep-qa-workspace
description: hepos sign-in, workspaces and product access through the hep command. Use when a hep command needs a sign-in, the person wants another workspace, a hepos product is denied or not enabled, a script or CI needs a scoped workspace key, or a hep exit code needs explaining.
---

In Hermes Agent (qa), use `hep-qa:hep-qa-setup` for connections and `hep-qa:hep-qa-doctor` for checks. Use `hep-qa-infra` from the plugin, `hepm-qa` via native OAuth, and Registry search through hepm. `hep install registry` can install skills here; do not run `hep install gateway` or `hep install hepm` for this harness. Never expose local state or perform owner actions from shared chat.

# hepos sign-in, workspaces and access

Use the invoking plugin's environment (`--env prod` for `hep`, `--env qa` for `hep-qa`) throughout.
Installation alone does not select an environment. If the request conflicts with the invoking
plugin, resolve that before signing in or making changes.

## Sign in

1. Run `hep status --json`. `gateway.session.signed_in` and `gateway.session.workspace_name` say
   whether hep is signed in and to which workspace.
2. When signed out, ask the person to run `hep login --env <env>` in their own terminal and
   approve the request in their browser. Keep codes and redirect URLs out of chat and tool output.
   On cancellation stop. After they finish, check the current workspace again.

One sign-in serves every product and every terminal of the OS account, for up to 30 days, or 7 days
idle. Use `hep login --replace` only to change accounts, or when a product asks for a fresh sign-in.

## Choose the workspace

1. Run `hep workspaces list --json`: `workspaces[]` has `name`, `role`, `products` and `current`.
2. Show the current workspace first. Keep it unless the person wants to switch. Offer alternatives
   by name, disambiguating duplicate names with their IDs.
3. Confirm the destination and that the switch affects every terminal in this environment.
   Run `hep workspaces use <id>` for the selected entry and verify the new `current` ID.

The switch does not move harnesses that sign in to the Gateway themselves (omp, Pi, OpenCode, Codex
0.166 and later). In omp, Pi and OpenCode sign in there again, choosing the new workspace
(`/login <provider>` in omp and Pi, `/connect` in OpenCode; the provider is `hep`, in QA `hep-qa-infra`).
Codex has no way to change it: no command ends its Gateway sign-in, `codex logout` included. Say so instead
of offering a step. hepm's sign-in is bound to one workspace too; the hepos MCP skill says how to sign in again. Before combining a CLI action with a harness result, compare the actual grant IDs
in the same environment (see the hepos MCP skill and the plugin's Doctor). A remembered browser
choice, matching names or a cached model list prove nothing. If they disagree, pause the write
and offer to reconnect just the affected service. If unknown, verify the destination separately.
After a switch or reconnect start a fresh check. Never replay an uncertain write.

## A product is denied

A denial never signs hep out. Check the current workspace's `products` in `hep workspaces list --json`:

| Product | ID in `products` |
|---|---|
| Gateway (models) | `gateway` |
| MCP Gateway (hepm) | `hepm` |
| Registry | `registry` |
| Brain | `brain` |
| Approvals | `approvals` |
| Publish | `publish` |
| Todo, Flows, Chat | `todo`, `flows`, `chat` |

When the product is missing, a workspace owner or admin turns it on in the workspace's Products page
of hepos Accounts, `https://app.accounts.hep.dev/workspaces/<id>/products` (QA:
`app.accounts.qa.hep.dev`); Brain needs the Gateway on too. A product shown there as not available is
for hepos to make available first. When the product is on, the person's role is too low for the
action: they ask an owner or admin. Retry afterwards; no new sign-in is needed. If another workspace
has the product, offer to switch.

## Keys for scripts and CI

A run with no person (CI, a headless server) uses a scoped workspace key, `hep_…`, made in hepos
Accounts → Workspace → API keys with only the grants that product needs. Keep the key out of
arguments, chat and files in the repository:

- Todo, Approvals, Publish, Brain: `hep key store <product> --key-stdin < key-file`, or the
  `HEP_<PRODUCT>_API_KEY` environment variable (for example `HEP_PUBLISH_API_KEY`, a CI secret).
- Gateway, hepm: `hep install <product> --auth key --harness <id> --yes --key-stdin < key-file`.
- Registry names what it installs, since hep never installs the whole catalogue:
  `hep install registry --auth key --harness <id> --skill <name> --agent <name> --yes --key-stdin < key-file`.

The environment variable wins over a stored key, which wins over the sign-in, and a refused key never
falls back to the sign-in. `hep-v1-` keys are retired: hep refuses them. `hep key remove <product>`
deletes only the local copy; revoke the key itself in Accounts.

## Exit codes

| Code | Meaning | Next step |
|---|---|---|
| 0 | Done, including nothing to change | |
| 1 | Unexpected or transient failure | Explain the failure; retry only a transient read |
| 2 | Invalid flags or input; nothing changed | Fix the command (`hep <command> --help`) |
| 3 | Not found | Check the name, the workspace and `--env` |
| 4 | Conflict: the change would overwrite an edit or a newer revision | Show it; ask before `--force` or re-reading |
| 5 | Missing, expired or refused credentials | `hep login`, or the access check above |
| 6 | A precondition hep cannot fix | Show the message; the person resolves it |
| 7 | Waiting for a person's decision | Wait; no command can decide |
| 8 | Rejected: changes requested, superseded or withdrawn | Address the feedback and submit again |
| 9 | A stale capture | Capture again |
| 130 | Cancelled | |

With `--json`, errors arrive on stderr as `{"error":{"code":"<name>","message":"…"}}`.
