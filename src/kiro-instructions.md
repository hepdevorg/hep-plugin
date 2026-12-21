# hepos ({{plugin}})

This power connects Kiro to hepos, built for hep's `{{env}}` environment. It brings hepm, the hepos MCP
Gateway, as the MCP server `{{hepm}}` ({{hepm_url}}), whose tools include Brain's, and skills that teach
you hepos. Kiro keeps its own models: hep has no hepos Gateway or Registry install for Kiro.

## Where to start

- `{{skill:setup}}` can connect hepm alone. Keep sign-in in Kiro. For CLI access or repository
  setup, resume at the first incomplete step and confirm the workspace before changes.
- `{{skill:doctor}}` checks power activation, trust and hepm discovery separately from CLI access.
  Without a model, use `hep doctor --harness kiro --env {{env}}` in a terminal if hep is installed.
- `{{skill:brain-init}}` sets hepos Brain up for this git repository.

Use `--env {{env}}` for environment-specific commands. Never edit {{harness_config}} yourself.
