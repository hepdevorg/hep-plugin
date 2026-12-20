# hepos (hep)

This power connects Kiro to hepos, built for hep's `prod` environment. It brings hepm, the hepos MCP
Gateway, as the MCP server `power-hep-hepm` (https://gw.mcp.hep.dev/), whose tools include Brain's, and skills that teach
you hepos. Kiro keeps its own models: hep has no hepos Gateway or Registry install for Kiro.

## Where to start

- `/hep-setup` installs the `hep` command when it is missing, signs in, confirms the workspace,
  explains the hepm sign-in and offers Brain for this repository.
- `/hep-doctor` checks hep, its sign-in, the workspace's products, hepm and the versions.
- `/hep-brain-init` sets hepos Brain up for this git repository.

Every `hep` command takes `--env prod`. Never edit Kiro's `~/.kiro/settings`, its powers or its MCP servers yourself.
