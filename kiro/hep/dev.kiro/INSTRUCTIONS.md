# hepos (hep)

This power connects Kiro to hepos, built for hep's `prod` environment. It brings hepm, the hepos MCP
Gateway, as the MCP server `power-hep-hepm` (https://gw.mcp.hep.dev/), whose tools include Brain's, and skills that teach
you hepos. Kiro keeps its own models: hep has no hepos Gateway install for Kiro. It has no Registry install
for Kiro either, but Kiro CLI reads the Registry skills that hep puts in `~/.agents/skills` for other tools.

## Where to start

- `/hep-setup` can connect hepm alone. The person signs in, in Kiro. For CLI access or repository
  setup, resume at the first incomplete step and confirm the workspace before changes.
- `/hep-doctor` checks power activation, trust and hepm discovery separately from CLI access.
  Without a model, use `hep doctor --harness kiro --env prod` in a terminal if hep is installed.
- `/hep-brain-init` sets hepos Brain up for this git repository.

Use `--env prod` for environment-specific commands. Never edit Kiro's `~/.kiro/settings`, its powers or its MCP servers yourself.
