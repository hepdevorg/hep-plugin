---
name: reload-models
harnesses: claude-code
description: Runs a Model refresh - rewrites Claude Code's mapped models and workspace models from the hepos Gateway's current model list through hep. Use when the user asks to reload, refresh or update the hepos models, or a model the workspace enabled is missing from the model picker.
---

# Reload the hepos models

Check the active workspace, environment and Claude Code setup first. Pause on conflict. Explain
which model settings will be rewritten and ask before applying:

```sh
hep install gateway --harness claude-code --env {{env}} --models-only
```

hep rewrites only the model settings (the mapped Opus, Sonnet and Haiku rows, the workspace models in
the model picker and the default model); it leaves the rest of the Gateway setup alone. Explain the
result by its exit code:

| Exit | Meaning | Tell the user |
|---|---|---|
| 0 | Models rewritten, or nothing changed (one line on stdout) | Show that line. Changed models apply from the next session: restart Claude Code |
| 0, with a line on stderr | The Gateway did not answer within 3 s; nothing changed | Show the line; try again later, and run the `{{skill:doctor}}` skill if it persists |
| 2 | This hep predates `--models-only` | Upgrade hep (`hep version --json --check` prints the command), then run this again |
| 3 | The Gateway is not set up for Claude Code in this environment | Offer the `{{skill:setup}}` skill |
| 4 | A model setting hep wrote was changed by hand; nothing changed | Show the message and ask the user before running the command again with `--force`, which overwrites their change |
| 5 | Not signed in, or the sign-in was refused | Ask the user to sign in in their own terminal with `hep login --env {{env}}`. Keep codes out of chat. Recheck the workspace and settings before resuming |
| other | Failure | Show hep's message |

The session-start hook runs the same command at most every 6 hours, so a manual reload is only needed
for a change the user wants right away.
