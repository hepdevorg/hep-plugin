// Doctor v1 as every harness's panel reads it. No runtime import: Claude Code loads this file into
// a mod, which has no Node.js.
export type Harness = "omp" | "pi" | "claude-code" | "opencode";
export type Scope = { harness: Harness; environment: "prod" | "qa"; profile?: string };
export type Result = { code: number; stdout: string };

// v1 facts are allowlisted together: e.g. a cached extension report cannot
// claim that an authenticated probe succeeded, even with a valid UUID.
const native = ["unavailable", "requires_running_harness", "harness"] as const;
const unreadable = ["unavailable", "manifest_unreadable", "manifest"] as const;
const incomplete = ["pending", "install_incomplete", "manifest"] as const;
const elsewhere = ["unavailable", "different_config_root", "manifest"] as const;
const settings = ["unavailable", "settings_unreadable", "settings"] as const;
const config = [
  unreadable, incomplete, elsewhere,
  ["failed", "configuration_changed", "settings"],
] as const;
const product = [
  ["skipped", "workspace_unverified", "accounts"],
  ["unknown", "product_not_reported", "accounts"],
  ["ok", "enabled", "accounts"],
  ["failed", "product_disabled", "accounts"],
] as const;
function connection(source: "accounts" | "gateway") {
  return [
    ["skipped", "probe_not_requested", source],
    ["skipped", "no_cli_session", "credential_store"],
    ["unavailable", "no_cached_access", "credential_store"],
    ["stale", "session_changed", "credential_store"],
    ["unavailable", "probe_timeout", source],
    ["failed", "credential_refused", source],
    ["failed", "permission_denied", source],
    ["unknown", "workspace_unconfirmed", source],
    ["unavailable", "service_unreachable", source],
    ["unavailable", "unsupported_by_service", source],
  ] as const;
}
const gateway = [
  ...connection("gateway"), native,
  ["skipped", "configuration_unconfirmed", "manifest"],
  ["unavailable", "unknown_auth_mode", "manifest"],
  ["failed", "missing_key", "credential_store"],
  ["failed", "invalid_key", "credential_store"],
  ["unavailable", "credential_unreadable", "credential_store"],
  ["stale", "key_changed", "credential_store"],
  ["unavailable", "invalid_report", "extension_report"],
  ["unknown", "no_report", "extension_report"],
  ["unknown", "invalid_report_time", "extension_report"],
] as const;
const authenticated = ["ok", "authenticated", "gateway"] as const;
function history<T extends string>(reason: T) {
  return [["unknown", reason, "extension_report"], ["stale", reason, "extension_report"]] as const;
}

// Every reason needs a decision in tests/headline.mjs: how the panel stands with it, or why no row uses it.
export const facts = {
  "cli.session": [
    ["ok", "credential_present", "credential_store"],
    ["unavailable", "credential_unreadable", "credential_store"],
    ["failed", "signed_out", "credential_store"],
  ],
  "cli.workspace": [
    ...connection("accounts"), ["ok", "authenticated", "accounts"],
    ["unavailable", "invalid_origin", "accounts"], ["unknown", "ambiguous_workspace", "accounts"],
  ],
  "cli.product.gateway": product,
  "cli.product.hepm": product,
  "cli.product.registry": product,
  "cli.product.brain": product,
  "plugin.registration": [
    native, unreadable, settings,
    ["failed", "not_registered", "settings"], ["failed", "disabled", "settings"], ["ok", "enabled", "settings"],
  ],
  "plugin.loaded": [native],
  "gateway.config": [...config, ["failed", "not_installed", "manifest"], ["ok", "configured", "settings"]],
  "gateway.provider": [native],
  "gateway.selection": [native, ["unknown", "another_provider_configured", "settings"]],
  "gateway.turn": [["skipped", "no_inference", "cli"]],
  "gateway.session": [
    ...gateway, authenticated, ...history("reported_signed_in"), ...history("reported_signed_out"),
    ["ok", "key_present", "credential_store"], ["ok", "uses_cli_session", "credential_store"],
  ],
  "gateway.workspace": [...gateway, authenticated, ...history("last_catalog_workspace")],
  "gateway.catalog": [
    ...gateway, ...history("reported_catalog_failure"), ...history("reported_models_listed"), ...history("reported_empty_catalog"),
    ["skipped", "no_signed_in_report", "extension_report"], ["pending", "awaiting_catalog_report", "extension_report"],
    ["failed", "catalog_refused", "gateway"], ["ok", "empty", "gateway"], ["ok", "models_listed", "gateway"],
  ],
  "gateway.comparison": [
    ["unknown", "insufficient_evidence", "comparison"], ["ok", "match", "comparison"], ["failed", "workspace_mismatch", "comparison"],
  ],
  "hepm.stdio": [...config, ["skipped", "not_installed", "manifest"], ["ok", "stdio_configured", "settings"]],
  "hepm.registration": [native],
  "hepm.session": [native],
  "hepm.workspace": [native],
  "hepm.discovery": [native],
  "hepm.read": [native],
  "registry.installs": [unreadable, incomplete, ["ok", "empty", "manifest"], ["ok", "installed", "manifest"]],
  "registry.loaded": [native],
  "brain.config": [
    ["unavailable", "no_accessible_checkout", "checkout"], ["unavailable", "checkout_unreadable", "checkout"],
    ["skipped", "not_configured", "checkout"], ["skipped", "turned_off", "checkout"], ["failed", "invalid_configuration", "checkout"], ["ok", "configured", "checkout"],
  ],
  "brain.render": [
    ["skipped", "configuration_unconfirmed", "checkout"], ["unavailable", "output_unreadable", "checkout"],
    ["failed", "invalid_managed_block", "checkout"], ["skipped", "no_managed_block", "checkout"], ["ok", "managed_block_present", "checkout"],
  ],
  "brain.access": [
    unreadable, incomplete, elsewhere, settings,
    ["skipped", "restricted_by_rule", "settings"], ["failed", "configuration_changed", "settings"],
    ["skipped", "approval_required", "settings"], ["ok", "preapproved", "settings"],
  ],
  "brain.loaded": [native],
} as const;

type Fact = (typeof facts)[keyof typeof facts][number];
// unread: hep answered with a reason that this version does not know.
export type Check = { state: Fact[0]; reason: Fact[1] | "unread"; source: Fact[2]; workspace_id?: string; age_seconds?: number };
export type Report = { status: "ok" | "missing" | "unsupported" | "incompatible" | "failed" | "cancelled"; checks: Map<string, Check> };

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const timestamp = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

function readCheck(id: keyof typeof facts, row: Record<string, unknown>, probe: boolean): Check | undefined {
  const fact = facts[id].find(([state, reason, source]) => row.state === state && row.reason === reason && row.source === source);
  if (!fact) return;
  const [state, reason, source] = fact;
  if (id === "cli.workspace" && probe === (reason === "probe_not_requested")) return;
  if (source === "gateway" && probe === (reason === "probe_not_requested")) return;
  const check: Check = { state, reason, source };
  const { age_seconds, workspace_id } = row;
  if (reason.startsWith("reported_") || reason === "last_catalog_workspace") {
    if (typeof age_seconds !== "number" || !Number.isSafeInteger(age_seconds) || age_seconds < 0 ||
        (state === "stale") !== (age_seconds >= 3600)) return;
    check.age_seconds = age_seconds;
  } else if (age_seconds !== undefined) return;
  if (reason === "last_catalog_workspace" || (reason === "authenticated" && id !== "gateway.session")) {
    if (typeof workspace_id !== "string" || !uuid.test(workspace_id) || workspace_id === "00000000-0000-0000-0000-000000000000") return;
    check.workspace_id = workspace_id.toLowerCase();
  } else if (workspace_id !== undefined) return;
  return check;
}

function parse(stdout: string, scope: Scope, probe: boolean, started: number): Map<string, Check> | undefined {
  let report;
  try {
    report = JSON.parse(stdout);
  } catch {
    return;
  }
  if (report?.schema_version !== 1 || report.harness !== scope.harness || report.environment !== scope.environment ||
      report.profile !== scope.profile || !Array.isArray(report.checks) || !report.checks.length) return;
  const at = report.observed_at;
  if (typeof at !== "string" || !timestamp.test(at)) return;
  const observed = Date.parse(at);
  if (!Number.isFinite(observed) || new Date(at.slice(0, 10)).getUTCDate() !== Number(at.slice(8, 10))) return;
  // The CLI stamps the report before probing. Allow second-resolution clocks.
  if (probe && (observed < started - 1000 || observed > Date.now() + 1000)) return;

  const checks = new Map<string, Check>(), unread = (id: string) => checks.get(id)?.reason === "unread";
  for (const row of report.checks) {
    const id = row?.id;
    if (typeof id !== "string" || checks.has(id)) return;
    // A newer hep adds checks within v1. They are no evidence here, and never void the ones known.
    // Nor is a check that does not apply to the harness.
    if (!Object.hasOwn(facts, id) || row.state === "not_applicable") continue;
    // A newer hep also adds reasons to a known check. Then only that check stays unread, while a known
    // reason beside anything it cannot come with voids the report.
    if (typeof row.reason === "string" && !facts[id as keyof typeof facts].some(([, reason]) => reason === row.reason)) {
      checks.set(id, { state: "unknown", reason: "unread", source: "cli" });
      continue;
    }
    const check = readCheck(id as keyof typeof facts, row, probe);
    if (!check) return;
    checks.set(id, check);
  }
  // What rests on an unread check proves nothing.
  if (unread("cli.workspace")) for (const id of checks.keys()) if (id.startsWith("cli.product.")) checks.delete(id);
  if (unread("cli.workspace") || unread("gateway.workspace")) checks.delete("gateway.comparison");
  const cli = checks.get("cli.workspace");
  for (const [id, check] of checks) {
    if (id.startsWith("cli.product.") && check.reason !== "unread" && (cli?.state === "ok") !== (check.reason !== "workspace_unverified")) return;
  }
  const gateway = checks.get("gateway.workspace");
  const comparison = checks.get("gateway.comparison");
  if (comparison && !unread("gateway.comparison")) {
    const expected = cli?.state !== "ok" || gateway?.state !== "ok" ? "insufficient_evidence"
      : cli.workspace_id === gateway.workspace_id ? "match" : "workspace_mismatch";
    if (comparison.reason !== expected) return;
  }
  return [...checks.values()].some(check => check.reason !== "unread") ? checks : undefined;
}

// The fixed command that asks for a report, and how long a panel waits for it.
export function doctor({ harness, environment, profile }: Scope, probe: boolean) {
  const args = ["doctor", "--harness", harness, "--env", environment, "--json"];
  if (profile !== undefined) args.push("--omp-profile", profile);
  if (probe) args.push("--probe");
  return { args, timeout: probe ? 5000 : 2000 };
}

// code is hep's exit code, or -1 when it is not installed and 130 when the person canceled.
const problems: Record<number, Report["status"]> = { [-1]: "missing", 2: "unsupported", 130: "cancelled" };
export function readReport({ code, stdout }: Result, scope: Scope, probe: boolean, started: number): Report {
  const checks = code === 0 ? parse(stdout, scope, probe, started) : undefined;
  return checks ? { status: "ok", checks } : { status: code === 0 ? "incompatible" : problems[code] ?? "failed", checks: new Map() };
}
