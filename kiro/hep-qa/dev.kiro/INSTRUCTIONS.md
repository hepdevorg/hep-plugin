# hepos (hep-qa)

This power connects Kiro to hepos, built for hep's `qa` environment. It brings hepm, the hepos MCP
Gateway, as the MCP server `power-hep-qa-hepm` (https://gw.mcp.qa.hep.dev/), whose tools include Brain's, and skills that teach
you hepos. Kiro keeps its own models: hep has no hepos Gateway install for Kiro. It has no Registry install
for Kiro either, but Kiro CLI reads the Registry skills that hep puts in `~/.agents/skills` for other tools.

## Where to start

- `/hep-qa-setup` can connect hepm alone. The person signs in, in Kiro. For CLI access or repository
  setup, resume at the first incomplete step and confirm the workspace before changes.
- `/hep-qa-doctor` checks power activation, trust and hepm discovery separately from CLI access.
  Without a model, use `hep doctor --harness kiro --env qa` in a terminal if hep is installed.
- `/hep-qa-brain-init` sets hepos Brain up for this git repository.

Use `--env qa` for environment-specific commands. Never edit Kiro's `~/.kiro/settings`, its powers or its MCP servers yourself.
