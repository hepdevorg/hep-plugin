import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { diagnose, runHep, startHep } from "../src/scripts/diagnostics.ts";

const omp = { harness: "omp", environment: "qa", profile: "work" };
const pi = { harness: "pi", environment: "prod" };
const session = { id: "cli.session", state: "failed", reason: "signed_out", source: "credential_store" };
const workspace = "b01e42cb-5ae4-437c-9227-77ad05cf56dc";
const signal = new AbortController().signal;

// PATH and HOME both point into this test's disposable directory. Neither a
// local installation nor any real credentials are visible to these commands.
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "hep-doctor-"));
  for (const name of ["HOME", "PATH", "OMP_PROFILE", "PI_PROFILE"]) {
    const saved = process.env[name];
    t.after(() => {
      if (saved === undefined) delete process.env[name];
      else process.env[name] = saved;
    });
  }
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  process.env.HOME = process.env.PATH = cwd;
  const local = join(cwd, ".local", "bin");
  mkdirSync(local, { recursive: true });
  return {
    cwd,
    install(body = "/bin/cat report", fallback = false) {
      writeFileSync(join(fallback ? local : cwd, "hep"), `#!/bin/sh\nprintf '%s\\n' "$@" > args\n${body}\n`, { mode: 0o700 });
    },
    args() { return readFileSync(join(cwd, "args"), "utf8").trimEnd().split("\n"); },
    report(scope, checks, overrides) {
      const json = { schema_version: 1, ...scope, observed_at: new Date().toISOString(), checks, ...overrides };
      writeFileSync(join(cwd, "report"), JSON.stringify(json));
    },
  };
}

test("offline fallback pins the active omp profile and returns only v1 evidence", async (t) => {
  const f = fixture(t);
  f.install(undefined, true);
  process.env.OMP_PROFILE = "";
  process.env.PI_PROFILE = " work ";
  const scope = { harness: "omp", environment: "qa" };
  const history = { state: "stale", reason: "last_catalog_workspace", source: "extension_report", age_seconds: 3600, workspace_id: workspace };
  f.report({ ...scope, profile: "default" }, [
    { ...session, action: "login", error: "private" },
    { id: "gateway.workspace", ...history, action: "touch private" },
  ], { token: "private" });
  assert.deepEqual(await diagnose(scope, f.cwd, signal), {
    status: "ok",
    checks: new Map([
      ["cli.session", { state: "failed", reason: "signed_out", source: "credential_store" }],
      ["gateway.workspace", history],
    ]),
  });
  assert.deepEqual(f.args(), ["doctor", "--harness", "omp", "--env", "qa", "--json", "--omp-profile", "default"]);
  delete process.env.OMP_PROFILE;
  f.report(omp, [session]);
  assert.equal((await diagnose(scope, f.cwd, signal)).status, "ok");
  assert.deepEqual(f.args().slice(-2), ["--omp-profile", "work"]);
});

test("only a current, explicit probe can establish two live identities", async (t) => {
  const f = fixture(t);
  f.install();
  process.env.OMP_PROFILE = "another";
  const cli = { id: "cli.workspace", state: "ok", reason: "authenticated", source: "accounts", workspace_id: workspace };
  const gateway = { ...cli, id: "gateway.workspace", source: "gateway", workspace_id: "b3250636-5173-4b5b-9940-ca714675bf87" };
  const comparison = { id: "gateway.comparison", state: "failed", reason: "workspace_mismatch", source: "comparison" };
  f.report(pi, [cli, gateway, comparison]);
  const result = await diagnose(pi, f.cwd, signal, true);
  assert.equal(result.status, "ok");
  assert.equal(result.checks.get("cli.workspace").workspace_id, workspace);
  assert.equal(result.checks.get("gateway.workspace").workspace_id, gateway.workspace_id);
  assert.equal(result.checks.get("gateway.comparison").reason, "workspace_mismatch");
  assert.deepEqual(f.args(), ["doctor", "--harness", "pi", "--env", "prod", "--json", "--probe"]);
  assert.equal((await diagnose(pi, f.cwd, signal)).status, "incompatible");
  f.report(pi, [cli, gateway, comparison], { observed_at: "2020-01-01T00:00:00Z" });
  assert.equal((await diagnose(pi, f.cwd, signal, true)).status, "incompatible");
  for (const row of [
    { ...gateway, source: "extension_report" }, { ...gateway, workspace_id: undefined },
    { ...gateway, workspace_id: "00000000-0000-0000-0000-000000000000" },
    { ...gateway, workspace_id: "private" }, { ...gateway, workspace_id: workspace },
    { ...gateway, state: "unknown", reason: "last_catalog_workspace", source: "extension_report", age_seconds: 0 },
  ]) {
    f.report(pi, [cli, row, comparison]);
    assert.deepEqual(await diagnose(pi, f.cwd, signal, true), { status: "incompatible", checks: new Map() });
  }
});

test("invalid scope, schema or check discards the entire report", async (t) => {
  const f = fixture(t);
  f.install();
  for (const overrides of [
    { environment: "prod" }, { harness: "pi" }, { profile: "other" }, { profile: undefined },
    { schema_version: "1" }, { schema_version: 2 }, { observed_at: undefined },
    { observed_at: "2026-02-30T00:00:00Z" }, { observed_at: "2026-05-01" },
    { checks: [] }, { checks: [session, session] }, { checks: [session, null] },
    ...[{ id: "__proto__" }, { state: "ok" }, { reason: "private" }, { source: "private" },
      { workspace_id: workspace }, { age_seconds: 1 }].map((bad) => ({ checks: [{ ...session, ...bad }] })),
  ]) {
    f.report(omp, [session], overrides);
    assert.deepEqual(await diagnose(omp, f.cwd, signal), { status: "incompatible", checks: new Map() });
  }
  f.report(pi, [session], { profile: "default" });
  assert.equal((await diagnose(pi, f.cwd, signal)).status, "incompatible");
  f.install("echo 'not JSON: private'");
  assert.deepEqual(await diagnose(omp, f.cwd, signal), { status: "incompatible", checks: new Map() });
});

test("checks a newer hep adds are ignored, and never loosen the known ones", async (t) => {
  const f = fixture(t);
  f.install();
  const access = { id: "brain.access", state: "not_applicable", reason: "no_installer", source: "cli" };
  const future = { id: "future.check", state: "ok", reason: "private", source: "private", workspace_id: "private", age_seconds: -1 };
  const { id, ...known } = session;
  f.report(omp, [access, session, future]);
  assert.deepEqual(await diagnose(omp, f.cwd, signal), { status: "ok", checks: new Map([[id, known]]) });
  for (const checks of [[access], [access, { ...session, reason: "private" }], [access, session, session]]) {
    f.report(omp, checks);
    assert.deepEqual(await diagnose(omp, f.cwd, signal), { status: "incompatible", checks: new Map() });
  }
});

test("a reason a newer hep adds to a known check leaves only that check unread, and what rests on it without an answer", async (t) => {
  const f = fixture(t);
  f.install();
  const { id, ...known } = session, unread = { state: "unknown", reason: "unread", source: "cli" }, brain = { state: "skipped", reason: "turned_off", source: "checkout" };
  f.report(omp, [session, { id: "brain.config", ...brain }, { id: "brain.render", ...brain, reason: "future" }]);
  assert.deepEqual(await diagnose(omp, f.cwd, signal), { status: "ok", checks: new Map([[id, known], ["brain.config", brain], ["brain.render", unread]]) });
  const place = { id: "cli.workspace", state: "ok", reason: "future", source: "accounts", workspace_id: workspace };
  const product = { id: "cli.product.brain", state: "ok", reason: "enabled", source: "accounts" };
  const comparison = { id: "gateway.comparison", state: "ok", reason: "match", source: "comparison" };
  f.report(omp, [session, place, product, comparison]);
  assert.deepEqual(await diagnose(omp, f.cwd, signal, true), { status: "ok", checks: new Map([[id, known], ["cli.workspace", unread]]) });
  f.report(omp, [session, place, { ...place, reason: "authenticated" }]);
  assert.equal((await diagnose(omp, f.cwd, signal, true)).status, "incompatible", "two rows for one check");
});

test("a probe a service does not offer yet is evidence of nothing else", async (t) => {
  const f = fixture(t);
  f.install();
  const missing = { id: "gateway.workspace", state: "unavailable", reason: "unsupported_by_service", source: "gateway" };
  const comparison = { id: "gateway.comparison", state: "unknown", reason: "insufficient_evidence", source: "comparison" };
  f.report(omp, [session, missing, comparison]);
  const { status, checks } = await diagnose(omp, f.cwd, signal, true);
  assert.equal(status, "ok");
  assert.equal(checks.get("gateway.workspace").reason, "unsupported_by_service");
  f.report(omp, [session, missing, { ...comparison, state: "ok", reason: "match" }]);
  assert.equal((await diagnose(omp, f.cwd, signal, true)).status, "incompatible");
});

test("missing, older, interrupted and failing commands stay distinct and do not retry", async (t) => {
  const f = fixture(t);
  assert.equal((await diagnose(omp, f.cwd, signal)).status, "missing");
  f.install(": > retry", true);
  for (const [code, status] of [[2, "unsupported"], [130, "cancelled"], [5, "failed"]]) {
    f.install(`echo private; echo private >&2; exit ${code}`);
    assert.deepEqual(await diagnose(omp, f.cwd, signal), { status, checks: new Map() });
  }
  f.install("echo private; exit 4");
  assert.deepEqual(await runHep(["workspaces", "use", workspace, "--env", "qa"], f.cwd, signal, 1000), { code: 4, stdout: "" });
  assert.equal(existsSync(join(f.cwd, "retry")), false);
});

test("pre-cancellation avoids execution; active abort, timeout and oversized output discard partial data", async (t) => {
  const f = fixture(t);
  f.install("echo private; exec /bin/sleep 10");
  assert.equal((await diagnose(pi, f.cwd, AbortSignal.abort())).status, "cancelled");
  assert.equal(existsSync(join(f.cwd, "args")), false);
  assert.deepEqual(await runHep([], f.cwd, AbortSignal.timeout(30), 1000), { code: 130, stdout: "" });
  assert.deepEqual(await runHep([], f.cwd, signal, 30), { code: -2, stdout: "" });
  f.install("printf '%1048576s' private");
  assert.deepEqual(await runHep([], f.cwd, signal, 1000), { code: -2, stdout: "" });
});

test("a timeout or an abort returns at once and lets hep store a rotated sign-in", async (t) => {
  const f = fixture(t);
  f.install("trap '/bin/sleep 0.3; : > stored; exit 130' TERM\n: > ready\n/bin/sleep 10 > /dev/null 2>&1 &\nwait");
  for (const run of [() => runHep([], f.cwd, signal, 400), () => runHep([], f.cwd, AbortSignal.timeout(400), 5000)]) {
    const started = Date.now();
    assert.equal((await run()).stdout, "");
    assert.ok(Date.now() - started < 3000);
    assert.ok(existsSync(join(f.cwd, "ready")));
    for (let i = 0; i < 60 && !existsSync(join(f.cwd, "stored")); i++) await sleep(50);
    assert.ok(existsSync(join(f.cwd, "stored")));
    rmSync(join(f.cwd, "stored"));
  }
});

test("hep gets one signal however often it is stopped, and one line is its whole answer", async (t) => {
  const f = fixture(t);
  f.install("trap 'echo x >> signals' TERM\necho first; echo second\nfor i in 1 2 3 4 5 6; do /bin/sleep 0.1; done");
  const stop = new AbortController();
  const started = startHep(["overview"], f.cwd, stop.signal, 200, undefined, { line: true });
  assert.deepEqual(await started.result, { code: 0, stdout: "first" });
  stop.abort();
  await started.exited;
  const late = startHep([], f.cwd, AbortSignal.any([AbortSignal.timeout(350)]), 200);
  assert.equal((await late.result).code, -2);
  await late.exited;
  assert.equal(readFileSync(join(f.cwd, "signals"), "utf8"), "x\nx\n");
});
