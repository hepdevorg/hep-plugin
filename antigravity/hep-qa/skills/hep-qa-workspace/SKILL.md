---
name: hep-qa-workspace
description: hepos sign-in, workspaces and product access through the hep command. Use when a hep command needs a sign-in, the person wants another workspace, a hepos product is denied or not enabled, a script or CI needs a scoped workspace key, or a hep exit code needs explaining.
---

# hepos sign-in, workspaces and access

Production is hep's default. When the person works in QA (the `hep-qa` plugin is installed, or they
say so), pass `--env qa` to every `hep` command, and keep one environment for the whole task.

## Sign in

1. Run `hep status --json`. `gateway.session.signed_in` and `gateway.session.workspace_name` say
   whether hep is signed in and to which workspace.
2. When it is not signed in, start `hep login` in the background (it waits for the person), and show
   the address and code it prints exactly as printed: "Open `<address>`, confirm the code `<code>` and
   choose your workspace." Wait for `Signed in to …`.

One sign-in serves every product and every terminal of the OS account, for up to 30 days, or 7 days
idle. Use `hep login --replace` only to change accounts, or when a product asks for a fresh sign-in.

## Choose the workspace

1. Run `hep workspaces list --json`: `workspaces[]` has `name`, `role`, `products` and `current`.
2. Show the workspaces by name and let the person choose by name. Use the `id` only to tell apart two
   workspaces with the same name; the person never types an ID.
3. Tell them the switch applies to every terminal in this environment, then run
   `hep workspaces use <name-or-id>`.

The switch does not move harnesses that sign in to the Gateway themselves (omp, Pi, OpenCode, Codex
0.166 and later): sign in there again, choosing the new workspace (`/login <provider>` in omp and Pi,
`/connect` in OpenCode; the provider is `hep`, in QA `hep-qa-infra`). hepm's sign-in is bound to one
workspace too: sign in to hepm again in the harness (the hepos-mcp skill says how), choosing the new
workspace. Commands still running on the old workspace stop rather than retry in the new one; run them
again.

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
| 1 | Unexpected or transient failure | Show the message; retry once if it says transient |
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
