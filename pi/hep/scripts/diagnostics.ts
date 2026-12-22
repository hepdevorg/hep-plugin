import { execFile, type ExecFileException } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

export type Scope = { harness: "omp" | "pi"; environment: "prod" | "qa"; profile?: string };

const run = promisify(execFile);

// Only ENOENT permits a second attempt. A workspace switch may have succeeded
// even if the caller saw a timeout, an interruption or an incomplete response.
export async function runHep(args: string[], cwd: string, signal: AbortSignal, timeout: number, input?: string): Promise<{ code: number; stdout: string }> {
  // Aborting returns at once and sends SIGTERM, never SIGKILL: hep may still be storing
  // a sign-in Accounts already rotated, and losing it ends the hepos session.
  const stop = AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
  const options = { cwd, signal: stop, maxBuffer: 512 * 1024, encoding: "utf8" } as const;
  let file = "hep";
  while (!signal.aborted) {
    try {
      const result = run(file, args, options);
      // hep can exit before it reads its input.
      result.child.stdin?.on("error", () => {}).end(input);
      const { stdout } = await result;
      if (!signal.aborted) return { code: 0, stdout };
    } catch (error) {
      if (signal.aborted) break;
      const { code, stdout } = error as ExecFileException & { stdout: string };
      if (code === "ENOENT" && file === "hep") {
        file = join(homedir(), ".local", "bin", "hep");
        continue;
      }
      if (typeof code !== "number") return { code: code === "ENOENT" ? -1 : -2, stdout: "" };
      // Only a request on stdin has an answer in a refusal: the entries still to classify.
      return { code, stdout: input === undefined ? "" : stdout };
    }
  }
  return { code: 130, stdout: "" };
}

// v1 facts are allowlisted together: e.g. a cached extension report cannot
// claim that an authenticated probe succeeded, even with a valid UUID.
const native = ["unavailable", "requires_running_harness", "harness"] as const;
const unreadable = ["unavailable", "manifest_unreadable", "manifest"] as const;
const incomplete = ["pending", "install_incomplete", "manifest"] as const;
const config = [
  unreadable, incomplete,
  ["unavailable", "different_config_root", "manifest"],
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

const facts = {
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
  "plugin.registration": [native, unreadable],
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
    ["skipped", "not_configured", "checkout"], ["failed", "invalid_configuration", "checkout"], ["ok", "configured", "checkout"],
  ],
  "brain.render": [
    ["skipped", "configuration_unconfirmed", "checkout"], ["unavailable", "output_unreadable", "checkout"],
    ["failed", "invalid_managed_block", "checkout"], ["skipped", "no_managed_block", "checkout"], ["ok", "managed_block_present", "checkout"],
  ],
  "brain.loaded": [native],
} as const;

type Fact = (typeof facts)[keyof typeof facts][number];
export type Check = { state: Fact[0]; reason: Fact[1]; source: Fact[2]; workspace_id?: string; age_seconds?: number };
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

  const checks = new Map<string, Check>();
  for (const row of report.checks) {
    const id = row?.id;
    if (typeof id !== "string" || !Object.hasOwn(facts, id) || checks.has(id)) return;
    const check = readCheck(id as keyof typeof facts, row, probe);
    if (!check) return;
    checks.set(id, check);
  }
  const cli = checks.get("cli.workspace");
  for (const [id, check] of checks) {
    if (id.startsWith("cli.product.") && (cli?.state === "ok") !== (check.reason !== "workspace_unverified")) return;
  }
  const gateway = checks.get("gateway.workspace");
  const comparison = checks.get("gateway.comparison");
  if (comparison) {
    const expected = cli?.state !== "ok" || gateway?.state !== "ok" ? "insufficient_evidence"
      : cli.workspace_id === gateway.workspace_id ? "match" : "workspace_mismatch";
    if (comparison.reason !== expected) return;
  }
  return checks;
}

export async function diagnose(scope: Scope, cwd: string, signal: AbortSignal, probe = false): Promise<Report> {
  const { harness, environment } = scope;
  if (signal.aborted) return { status: "cancelled", checks: new Map() };
  if ((harness !== "omp" && harness !== "pi") || (environment !== "prod" && environment !== "qa")) {
    return { status: "failed", checks: new Map() };
  }
  const args = ["doctor", "--harness", harness, "--env", environment, "--json"];
  let profile = scope.profile;
  if (harness === "omp") {
    profile = (profile ?? process.env.OMP_PROFILE ?? process.env.PI_PROFILE)?.trim() || "default";
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(profile) || profile.endsWith(".") || profile === "all" ||
        /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/.test(profile)) return { status: "failed", checks: new Map() };
    args.push("--omp-profile", profile);
  } else if (profile !== undefined) return { status: "failed", checks: new Map() };
  if (probe) args.push("--probe");
  const started = Date.now();
  const { code, stdout } = await runHep(args, cwd, signal, probe ? 5000 : 2000);
  if (code === 130 || signal.aborted) return { status: "cancelled", checks: new Map() };
  if (code === -1) return { status: "missing", checks: new Map() };
  if (code === 2) return { status: "unsupported", checks: new Map() };
  if (code !== 0) return { status: "failed", checks: new Map() };
  const checks = parse(stdout, { harness, environment, profile }, probe, started);
  return checks ? { status: "ok", checks } : { status: "incompatible", checks: new Map() };
}
