---
name: hep-qa-publish
description: Sharing Markdown, HTML or a folder of files as a web document with hepos Publish through the hep command. Use when the person wants a report, page or site shared by link, an already published document updated, restored, unpublished or found, or who can open it changed.
---

In Hermes Agent (qa), use `hep-qa:hep-qa-setup` for connections and `hep-qa:hep-qa-doctor` for checks. Use `hep-qa-infra` from the plugin, `hepm-qa` via native OAuth, and Registry search through hepm. `hep install registry` can install skills here; do not run `hep install gateway` or `hep install hepm` for this harness. Never expose local state or perform owner actions from shared chat.

# hepos Publish

A Document is published at an address under a slug, with a revision per push. Production is hep's
default; in QA (the `hep-qa` plugin, or the person says so) pass `--env qa` to every `hep` command.

## Access comes from the person

Every new Document needs an Access, and there is no default. Before its first push, ask the person
which one, and for `restricted` whose emails:

| Access | Who can open it |
|---|---|
| `public` | Anyone with the address |
| `workspace` | Every member of the workspace |
| `restricted` | The Viewers named with `--viewer` (each a workspace member), the Creator, and the workspace's owners and admins |

Before a `public` push, check the content for secrets, credentials and internal data, and confirm.

## Publish

With hepm connected, use its tools: `publish_document` (`slug`, `title`, `files`; `access` and, for
`restricted`, `viewers` only when creating; `expected_revision` when updating), `publish_list_documents`,
`publish_search`, `publish_get_document`, `publish_list_revisions`, `publish_read_source` (a revision's
files in the shape `publish_document` takes, to edit and republish), `publish_restore`,
`publish_unpublish`, `publish_get_document_access` and `publish_set_document_access`. Their refusals
use the codes below. A bundle too large for MCP (`source_too_large`) goes through the CLI.

Without hepm, use `hep publish`. Content is one `.md` or `.html` file, or a folder with `index.html` or
`index.md`.

```sh
hep publish ls --state all --json           # is the slug taken? (current revision, Access, address)
hep publish push <slug> <path> --access workspace --title "<title>" --tag <tag>          # new
hep publish push <slug> <path> --access restricted --viewer ann@example.com              # new, restricted
hep publish push <slug> <path> --expected-revision <n>                                   # update
```

An update takes no `--access`, and keeps the current title, description and tags unless given. Pass
`--expected-revision` with the revision you last saw: exit 4 then names the newer revision instead of
replacing someone else's work. Give the person the address from the output, or run
`hep publish open <slug>`.

## Change who can open it

```sh
hep publish access <slug>                                        # current Access, Viewers, Creator
hep publish access <slug> --access restricted --viewer ann@example.com --viewer bo@example.com
```

A change replaces the Access and every Viewer, so list everyone who should keep access. Only the
Creator, a workspace owner or admin can change it.

## History and recovery

| Need | Command |
|---|---|
| Every revision | `hep publish history <slug>` |
| One file of a revision | `hep publish get <slug>@<n>/<path>` |
| A revision as a zip | `hep publish fetch <slug> --revision <n>` |
| Republish an earlier revision | `hep publish restore <slug> --revision <n>` |
| Take it offline (its address answers 404) | `hep publish unpublish <slug>` |
| Find documents | `hep publish search "<words>" [--tag <tag>]` |

## Exit codes

- 2: invalid input. `access_required` means a new Document without `--access`;
  `access_on_existing_document` means use `hep publish access`; `viewer_not_member` lists emails that
  are not workspace members.
- 4: a newer revision exists, or another workspace owns the slug (`slug_taken`): pick another slug.
- 5: not signed in, or not allowed to change Access (`access_change_forbidden`).
- 6: Publish is off in the workspace, still being set up, or the Document was taken down.
