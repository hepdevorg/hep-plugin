# hepos ({{plugin}})

This power connects Kiro to hepos, built for hep's `{{env}}` environment. It brings hepm, the hepos MCP
Gateway, as the MCP server `{{hepm}}` ({{hepm_url}}), whose tools include Brain's, and skills that teach
you hepos. Kiro keeps its own models: hep has no hepos Gateway or Registry install for Kiro.

## Where to start

- `{{skill:setup}}` installs the `hep` command when it is missing, signs in, confirms the workspace,
  explains the hepm sign-in and offers Brain for this repository.
- `{{skill:doctor}}` checks hep, its sign-in, the workspace's products, hepm and the versions.
- `{{skill:brain-init}}` sets hepos Brain up for this git repository.

Every `hep` command takes `--env {{env}}`. Never edit {{harness_config}} yourself.
