import { hep, hepCommand } from "./cli.js";

const description = "Check hepos ({{env}}) and show setup steps";
{{#if qa}}
const branch = "openclaw-qa";
{{else}}
const branch = "openclaw";
{{/if}}
const topics = {
  setup: "Run hep login --env {{env}} privately for workspace access. Choose a Gateway credential separately. Never paste codes or keys into chat.",
  doctor: "Local checks: hep doctor --harness openclaw --env {{env}}. Add --probe to verify access online.",
  workspace: "Review hep workspaces list --env {{env}}. Switching affects all CLI sessions and login-backed services, not independent keys.",
  gateway: "List models: openclaw models list --all --provider {{provider}} --refresh\nSelect: /model {{provider}}/<exact-id> (keep nested slashes).",
  hepm: "Use {{hepm}} only on a private host. Check for overrides with openclaw mcp list before enabling tools.",
  registry: "Review sources first: every agent of the default profile can load an installed skill, channels included. Install: hep install registry --harness openclaw --env {{env}}\nInspect a skill: openclaw skills info <name> --agent <agent>.",
  update: `Git install: openclaw plugins install git:github.com/hepdevorg/hep-plugin@${branch}\nReview the source and capabilities. For Git updates, stop the Gateway, review openclaw plugins update {{plugin}} --dry-run, then run openclaw plugins update {{plugin}}.\nCheck install.gitCommit against the reviewed branch head with openclaw plugins inspect {{plugin}} --json before restarting the Gateway.`,
  brain: "In the intended checkout, review hep brain sync --check --env {{env}}. For a new project use /skill {{plugin}}-brain-init.",
};
// Fixed text for the system prompt. OpenClaw sends it to every surface, so it holds no
// Brain content or local state, and says where recall must wait for the owner.
const brainGuidance = "{{brain_guidance}}";
const brainGuidanceCli = "{{brain_guidance_cli}}";

function guidance() {
  const command = hepCommand();
  return command ? brainGuidanceCli.replace("`hep ", `\`${command} `) : brainGuidance;
}
const choices = Object.keys(topics).join(" | ");
const descriptor = { name: "{{plugin}}", description, hasSubcommands: false };

// Even authorized chat may be remote or shared. Never echo arguments, consult
// local state or invoke a subprocess here; diagnostics belong to the CLI.
function chat({ args }) {
  const topic = args?.trim().toLowerCase();
  return { text: Object.hasOwn(topics, topic)
    ? `${topics[topic]}\nFor local status run openclaw {{plugin}} ${topic} in a private terminal.`
    : `hepos ({{env}}) · /{{plugin}} ${choices}\nLocal status: openclaw {{plugin}} doctor` };
}

const facts = {
  "cli.session": {
    "ok:credential_present:credential_store": "CLI credential present (not verified)",
    "failed:signed_out:credential_store": "Signed out. Run hep login --env {{env}} privately.",
    "unavailable:credential_unreadable:credential_store": "Cannot read the CLI credential store.",
  },
  "brain.config": {
    "ok:configured:checkout": "Brain configured in this checkout",
    "skipped:not_configured:checkout": "Brain not configured in this checkout",
    "failed:invalid_configuration:checkout": "Review this checkout's Brain configuration.",
    "unavailable:no_accessible_checkout:checkout": "Run this check inside a Git checkout.",
    "unavailable:checkout_unreadable:checkout": "Cannot read this checkout.",
  },
};

export function doctor(stdout) {
  const failed = "Local checks unavailable. Check hep on PATH and run hep doctor --harness openclaw --env {{env}}.";
  if (!stdout) return failed;
  let report;
  try { report = JSON.parse(stdout); } catch { return failed; }
  if (report?.schema_version !== 1 || report.environment !== "{{env}}" || report.harness !== "openclaw" || !Array.isArray(report.checks)) return failed;
  const lines = [];
  for (const [id, messages] of Object.entries(facts)) {
    const rows = report.checks.filter(row => row?.id === id);
    if (rows.length !== 1) return failed;
    const { state, reason, source } = rows[0];
    const message = messages[`${state}:${reason}:${source}`];
    if (!message) return failed;
    lines.push(message);
  }
  return lines.join("\n");
}

export function workspace(stdout) {
  const unavailable = "Current CLI workspace unavailable. Check hep login and workspace membership privately.";
  let data;
  try { data = JSON.parse(stdout); } catch { return unavailable; }
  if (data?.env !== "{{env}}" || !Array.isArray(data.workspaces)) return unavailable;
  const current = data.workspaces.filter(row => row?.current === true);
  if (current.length !== 1) return unavailable;
  const { id, name } = current[0];
  if (typeof id !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id) ||
      /^0{8}-(?:0{4}-){3}0{12}$/.test(id) || data.workspaces.some(row => row !== current[0] && row?.id === id)) return unavailable;
  const label = typeof name === "string" && /^[\p{L}\p{M}\p{N} ._()-]{1,100}$/u.test(name) ? name.trim() : "";
  return `Current CLI workspace: ${label ? `${label} · ` : ""}${id}`;
}

function mcp(server) {
  if (!server) return "After reviewing existing servers, add {{hepm}} on a trusted host:\n" +
    "openclaw mcp add {{hepm}} --url {{hepm_url}} --auth oauth --oauth-scope 'mcp mcp.read mcp.write' --no-probe\n" +
    "Then run openclaw mcp login {{hepm}} privately.";
  const scopes = new Set(server.oauth?.scope?.split(/\s+/));
  if (server.enabled === false || server.url !== "{{hepm_url}}" || server.auth !== "oauth" ||
      server.command || server.headers || server.oauth?.redirectUrl || server.oauth?.clientMetadataUrl ||
      scopes.size !== 3 || !["mcp", "mcp.read", "mcp.write"].every(scope => scopes.has(scope))) {
    return "{{hepm}}: disabled or different settings. Review openclaw mcp show {{hepm}} privately before signing in; do not overwrite.";
  }
  return "{{hepm}}: OAuth configured; access not verified. Run openclaw mcp doctor {{hepm}}, then openclaw mcp login {{hepm}} if needed.";
}

async function local(topic, config) {
  if (topic && !Object.hasOwn(topics, topic)) throw new Error(`Choose: ${choices}`);
  const server = config.mcp?.servers?.["{{hepm}}"];
  const all = !topic || topic === "doctor" || topic === "setup";
  const lines = ["hepos ({{env}}) · OpenClaw"];
  if (topic === "workspace") {
    lines.push(workspace(await hep(["workspaces", "list", "--env", "{{env}}", "--json"])));
  }
  if (all || topic === "brain") {
    lines.push(doctor(await hep(["doctor", "--harness", "openclaw", "--env", "{{env}}", "--json"])));
  }
  if (all || topic === "gateway") {
    lines.push(`Gateway: {{provider}} · {{gateway_key}} ${process.env.{{gateway_key}} ? "present (not verified)" : "not set"}`,
      "Inspect agent credentials: openclaw models auth list --provider {{provider}}",
      "Set a scoped key: openclaw models auth paste-api-key --provider {{provider}} --agent <agent>",
      "Or allow local login on a trusted private host: openclaw models auth login --provider {{provider}} --method hep-login --agent <agent>");
  }
  if (all || topic === "hepm") lines.push(mcp(server));
  lines.push(...(all ? Object.values(topics) : [topics[topic]]));
  return lines.join("\n");
}

export function registerCommands(api) {
  const server = api.config?.mcp?.servers?.["{{hepm}}"];
  api.registerCommand({
    name: "{{plugin}}", description, acceptsArgs: true, requireAuth: true, handler: chat,
    ...(server && server.enabled !== false ? { agentPromptGuidance: [guidance()] } : {}),
  });
  api.registerCli(({ program, config }) => {
    program.command("{{plugin}}")
      .description(description)
      .argument("[topic]", choices)
      .action(async topic => console.log(await local(topic, config)));
  }, { descriptors: [descriptor] });
}
