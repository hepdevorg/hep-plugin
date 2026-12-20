---
name: hep-qa-registry
description: Installing and publishing agent skills and agents through the hepos Registry with the hep command. Use when the person wants a skill or agent the workspace approved, a Registry install is pending, refused or should be removed, a project should pin a skill or agent for everyone, or a workspace owner publishes a new skill version.
---

# hepos Registry

The Registry serves only the skills and agents the workspace approved, each pinned to its approved
commit. Production is hep's default; in QA (the `hep-qa` plugin, or the person says so) pass `--env qa`
to every `hep` command.

## Install for the person

```sh
hep install registry --harness <id>,… --skill <name>,… --agent <name>,… --yes
```

| Kind | Harnesses |
|---|---|
| Skill | `claude-code`, `codex`, `opencode`, `pi` |
| Agent | `claude-code`, `codex`, `opencode`, `omp` |

hep never installs the whole catalogue: name each pick. When the person does not know the names, they
run `hep install registry --harness <id>` in their own terminal, which shows the catalogue as a picker
and installs what they tick. A name several sources share takes its repository, `owner/repo:name`.
Skills need Node.js 22.20 or later with npm. Restart the harness to load what was installed.

`hep status --json` lists the installs in `registry.packages[]` (`kind`, `name`, `harness`, `pending`).
A `pending` entry is an install that stopped: run the same install again to finish it.

hep installs only where it can prove it owns the files. When it refuses a name that is already there
from another source, show the paths it names and ask the person before anything is moved or deleted.

## Pin for a project (Claude Code)

To give everyone who clones a repository the same skill or agent, install it into the project from its
root and commit the result:

```sh
hep skills add <owner/repo> --skill <name> --agent claude-code -y        # .agents/skills/<name>, linked into .claude/skills, skills-lock.json
hep subagent add <owner/repo> --agent <name> --harness claude-code --yes # .claude/agents/<name>.md, agnthub-lock.json
```

These only add one artifact at a time and never overwrite an existing one.

## Remove

`hep uninstall registry [--harness <id>]` removes what hep installed and restores agnthub's
configuration. Exit 6 lists what it could not remove; it keeps those receipts, so report the paths
instead of deleting files by hand.

## Publish a version (workspace owners and admins)

Publishing records one immutable version from the complete file tree, under the person's own sign-in
(keys cannot publish). Build the snapshot from a directory, then publish it:

```sh
dir=path/to/skill-repo repository=team-skills version=v1.0.0
(cd "$dir" && git ls-files -z) |
  while IFS= read -r -d '' path; do
    jq -n --arg path "$path" --arg content "$(base64 < "$dir/$path" | tr -d '\n')" \
      --argjson executable "$([ -x "$dir/$path" ] && echo true || echo false)" \
      '{path: $path, content: $content} + (if $executable then {executable: true} else {} end)'
  done |
  jq -s --arg repository "$repository" --arg version "$version" \
    '{repository: $repository, version: $version, files: .}' > snapshot.json
hep registry publish --file snapshot.json --json
```

- `repository`: 1-63 lowercase letters, digits or hyphens. `version`: a tag such as `v1.0.0` (not
  `main` or `HEAD`). At most 250 files and 1 MiB of JSON; no symlinks or submodules.
- A published version is recorded, not approved: it installs once the workspace's review approves it
  in the Registry console.
- Exit 4: that version exists, and versions never change; pick the next one. Exit 2: an invalid
  snapshot. Exit 5: not signed in, or not an owner or admin.
- hep never retries a publish. After a failure without a clear answer, check the Registry for the
  version before publishing again.
