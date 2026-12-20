# hepos (hep-qa)

This power connects Kiro to hepos, built for hep's `qa` environment. It brings hepm, the hepos MCP
Gateway, as the MCP server `power-hep-qa-hepm` (https://gw.mcp.qa.hep.dev/), whose tools include Brain's, and skills that teach
you hepos. Kiro keeps its own models: hep has no hepos Gateway or Registry install for Kiro.

## Where to start

- `/hep-qa-setup` installs the `hep` command when it is missing, signs in, confirms the workspace,
  explains the hepm sign-in and offers Brain for this repository.
- `/hep-qa-doctor` checks hep, its sign-in, the workspace's products, hepm and the versions.
- `/hep-qa-brain-init` sets hepos Brain up for this git repository.

Every `hep` command takes `--env qa`. Never edit Kiro's `~/.kiro/settings`, its powers or its MCP servers yourself.
