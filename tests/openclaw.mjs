import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { doctor, registerCommands, workspace } from "../openclaw/hep-qa/commands.js";
import { discoveryRequest, prepareRuntimeAuthV2, projectRows } from "../openclaw/hep-qa/gateway.js";
import * as prod from "../openclaw/hep/gateway.js";

const provider = "hep-qa-infra";
const baseUrl = "https://gw.llm.qa.hep.dev/v1";
const model = { id: "hep/virtual/implementation", provider, baseUrl };
const key = `hep_${"A".repeat(88)}`;
const profileId = `${provider}:hep-login`;
const marker = `${provider}-local-login`;

function cli(t) {
  const dir = mkdtempSync(join(tmpdir(), "hep-openclaw-"));
  const { HOME, PATH } = process.env;
  t.after(() => {
    for (const [name, value] of Object.entries({ HOME, PATH })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  });
  process.env.HOME = process.env.PATH = dir;
  return {
    dir,
    install(body, bin = "") {
      mkdirSync(join(dir, bin), { recursive: true });
      writeFileSync(join(dir, bin, "hep"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "$HOME/calls"\n${body}\n`, { mode: 0o700 });
    },
    calls() {
      const file = join(dir, "calls");
      return existsSync(file) ? readFileSync(file, "utf8").trimEnd().split("\n") : [];
    },
  };
}

test("catalog projects slugs, translated rows and their limits without inventing extra member choices", () => {
  const rows = projectRows([
    { id: model.id, display_name: "Implementation", members: ["vendor/first"] },
    { id: "vendor/first", model_slug: model.id, protocols: ["messages"], context_length: 96000, supported_reasoning_levels: ["low", "high"] },
    { id: "vendor/no-limit", supported_endpoint_types: ["openai"] },
    { id: "vendor/embed", protocols: ["embeddings"] },
    { id: "vendor/no-limit", context_length: 0 }, { id: "unsafe\nmodel" }, null,
  ]);
  assert.deepEqual(rows.map(r => r.id), [model.id, "vendor/no-limit"]);
  assert.equal(rows[0].contextWindow, 96000);
  assert.equal(rows[0].reasoning, true);
  assert.deepEqual(rows[0].compat.supportedReasoningEfforts, ["low", "high"]);
  assert.equal(rows[1].contextWindow, undefined);
});

test("agent discovery uses resolved credentials only and never serializes them into provider configuration", async () => {
  assert.equal(await discoveryRequest({}, { apiKey: "HEPOS_QA_GATEWAY_API_KEY" }), undefined);
  const request = await discoveryRequest({}, { apiKey: "secret-ref", discoveryApiKey: key });
  assert.equal(request.endpoint, `${baseUrl}/models?view=harness`);
  assert.deepEqual(request.buildRequestHeaders(request), { Authorization: `Bearer ${key}`, "X-Harness-ID": "openclaw" });
  assert.equal(request.apiKey, undefined);
  assert.equal(request.providerConfig.api, "openai-completions");
  assert.equal(request.providerConfig.baseUrl, baseUrl);
  assert.ok(!JSON.stringify(request.providerConfig).includes(key));
  const runtime = await prepareRuntimeAuthV2({ provider, model, apiKey: key });
  assert.equal(runtime.apiKey, key);
  assert.equal(runtime.request.headers["X-Harness-ID"], "openclaw");
  assert.equal(await prod.prepareRuntimeAuthV2({ provider, model, apiKey: key }), undefined);
});

// A turn before OpenClaw has the list: each has its own registry, as in OpenClaw.
function turn(change = {}) {
  const read = [];
  const ctx = { provider: "hep", modelId: "vendor/model", agentDir: `/agents/${Math.random()}`, authProfileId: "hep:work",
    modelRegistry: { getAll: () => [] }, ...change };
  const sdk = {
    resolveApiKey: async params => { read.push(params); return { apiKey: key, profileId: params.profileId }; },
    list: async request => {
      read.push(request);
      return { models: request.projectRows([{ id: "vendor/model", context_length: 16000, supported_reasoning_levels: ["low", "high"] }]) };
    },
  };
  return { ctx, sdk, read };
}

test("the first turn gets the listed model's own limits, read with the turn's agent and credential", async () => {
  const { ctx, sdk, read } = turn();
  const model = await prod.prepareDynamicModel(ctx, sdk);
  assert.equal(model.maxTokens, 16000);
  assert.equal(model.reasoning, true);
  assert.deepEqual(model.compat.supportedReasoningEfforts, ["low", "high"]);
  assert.equal(model.provider, "hep");
  assert.equal(model.baseUrl, "https://gw.llm.hep.dev/v1");
  assert.equal(read[0].agentDir, ctx.agentDir);
  assert.equal(read[0].profileId, "hep:work");
  assert.equal(read[1].discoveryApiKey, key);
  assert.ok(!JSON.stringify(model).includes(key));
});

test("a name our list does not have is never sent as a guess", async () => {
  const { ctx, sdk } = turn({ modelId: "vendor/typo" });
  assert.equal(await prod.prepareDynamicModel(ctx, sdk), undefined);
  assert.equal(prod.resolveDynamicModel(ctx), undefined);
});

test("no credential is read for another provider or a changed address", async () => {
  const config = { models: { providers: { hep: { baseUrl: "https://gw.llm.hep.dev.example/v1" } } } };
  for (const change of [{ provider: "openai" }, { config }]) {
    const { ctx, sdk, read } = turn(change);
    assert.equal(await prod.prepareDynamicModel(ctx, sdk), undefined);
    assert.deepEqual(read, []);
  }
});

test("a list that cannot be read leaves a short guess, and is not asked for again at once", async () => {
  const { ctx, sdk } = turn();
  let asked = 0;
  sdk.list = async () => { asked++; throw new Error("unavailable"); };
  assert.equal(await prod.prepareDynamicModel(ctx, sdk), undefined);
  assert.equal(await prod.prepareDynamicModel(ctx, sdk), undefined);
  assert.equal(asked, 1);
  const guess = prod.resolveDynamicModel(ctx);
  assert.equal(guess.id, "vendor/model");
  assert.ok(guess.maxTokens <= 4096);
});

test("a turn before the live list takes the model name as given, for this provider only", () => {
  const resolve = (ctx, known = [{ provider: "openai", id: "other" }]) =>
    prod.resolveDynamicModel({ modelRegistry: { getAll: () => known }, ...ctx });
  const found = resolve({ provider: "hep", modelId: "vendor/new-model" });
  assert.equal(found.id, "vendor/new-model");
  assert.equal(found.provider, "hep");
  assert.equal(found.baseUrl, "https://gw.llm.hep.dev/v1");
  assert.equal(found.api, "openai-completions");
  assert.equal(resolve({ provider: "openai", modelId: "vendor/new-model" }), undefined);
  assert.equal(resolve({ provider: "hep", modelId: "unsafe\nmodel" }), undefined);
  assert.equal(resolve({ provider: "hep", modelId: "vendor/new-model" }, [{ provider: "hep", id: "vendor/model" }]), undefined);
});

test("overrides and cross-profile markers cannot acquire a CLI token or redirect a key", async t => {
  const fixture = cli(t);
  fixture.install("echo unexpected");
  const override = { baseUrl: `${baseUrl}.example` };
  const config = { models: { providers: { [provider]: override } } };
  for (const apiKey of [key, marker]) {
    await assert.rejects(discoveryRequest({ config }, { discoveryApiKey: apiKey, profileId }), /endpoint/);
    await assert.rejects(prepareRuntimeAuthV2({ provider, model: { ...model, ...override }, profileId, apiKey }), /endpoint/);
  }
  await assert.rejects(discoveryRequest({}, { discoveryApiKey: marker, profileId: "hep:hep-login" }), /scoped/);
  await assert.rejects(prepareRuntimeAuthV2({ provider, model, apiKey: marker }), /scoped/);
  assert.deepEqual(fixture.calls(), []);
});

test("login profile refreshes at each effect, pins the environment, and suppresses subprocess output on failure", async t => {
  const fixture = cli(t);
  fixture.install("echo temporary-one");
  const first = await discoveryRequest({}, { discoveryApiKey: marker, profileId });
  assert.equal(first.discoveryApiKey, "temporary-one");
  assert.ok(!JSON.stringify(first.providerConfig).includes("temporary-one"));
  const ctx = { provider, model, apiKey: marker, profileId };
  fixture.install("echo temporary-two");
  assert.equal((await prepareRuntimeAuthV2(ctx)).apiKey, "temporary-two");
  fixture.install("echo sensitive-stdout; echo sensitive-stderr >&2; exit 5");
  await assert.rejects(prepareRuntimeAuthV2(ctx), error => /sign-in/.test(error.message) && !error.stack.includes("sensitive-"));
  assert.deepEqual(fixture.calls(), Array(3).fill("gateway token --harness openclaw --auth login --env qa --realm qa.hep.dev"));
});

test("a cancelled turn returns at once and lets hep store a rotated sign-in; hep in ~/.local/bin is found", async t => {
  const fixture = cli(t);
  const ctx = { provider, model, apiKey: marker, profileId };
  fixture.install("trap '/bin/sleep 0.3; : > \"$HOME/stored\"; exit 130' TERM\n/bin/sleep 10 > /dev/null 2>&1 &\nwait", ".local/bin");
  const started = Date.now();
  await assert.rejects(prepareRuntimeAuthV2({ ...ctx, signal: AbortSignal.timeout(500) }));
  assert.ok(Date.now() - started < 3000);
  for (let i = 0; i < 60 && !existsSync(join(fixture.dir, "stored")); i++) await sleep(50);
  assert.ok(existsSync(join(fixture.dir, "stored")));
  fixture.install("echo temporary", ".local/bin");
  assert.equal((await prepareRuntimeAuthV2(ctx)).apiKey, "temporary");
});

test("the agent is told to recall from Brain, without reading any, only once hepm is configured", async t => {
  const fixture = cli(t);
  fixture.install("echo private");
  const guidance = servers => {
    let command;
    registerCommands({ config: { mcp: { servers } }, registerCommand(value) { command = value; }, registerCli() {} });
    return command.agentPromptGuidance;
  };
  assert.equal(guidance({}), undefined);
  assert.equal(guidance({ hepm: {} }), undefined); // prod's server, not this plugin's
  assert.equal(guidance({ "hepm-qa": { enabled: false } }), undefined);
  const [text, ...rest] = guidance({ "hepm-qa": {} });
  assert.deepEqual(rest, []);
  assert.match(text, /private session with the owner, use it by default.*brain_recall.*hep-qa-brain skill/);
  assert.match(text, /any session others can read, use Brain only when the owner asks/);
  // A shell command would use the host owner's own sign-in, whichever agent runs it.
  assert.doesNotMatch(text, /hep brain|terminal|shell/);
  assert.deepEqual(fixture.calls(), []);
});

test("even authorized direct chat returns guidance without invoking local commands or echoing arguments", async t => {
  const fixture = cli(t);
  fixture.install("echo private");
  let command;
  registerCommands({ registerCommand(value) { command = value; }, registerCli() {} });
  for (const args of ["workspace", "doctor", "gateway", "registry", "update", "workspace private", "__proto__"]) {
    const reply = await command.handler({ args, isAuthorizedSender: true, senderId: "do-not-show", channel: "telegram" });
    assert.match(reply.text, /openclaw hep-qa/);
    assert.doesNotMatch(reply.text, /workspace private|do-not-show|signed out|credential present/i);
    if (args === "update") {
      assert.match(reply.text, /hep-plugin@openclaw-qa\b/);
      assert.match(reply.text, /plugins update hep-qa --dry-run/);
      assert.doesNotMatch(reply.text, /--force|--accept-capabilities/);
    }
    if (args === "registry") assert.match(reply.text, /install registry --harness openclaw --env qa/);
  }
  assert.deepEqual(fixture.calls(), []);
});

test("doctor rejects mixed reports and does not forward arbitrary diagnostic text", () => {
  const checks = [
    { id: "cli.session", state: "failed", reason: "signed_out", source: "credential_store", action: "secret" },
    { id: "brain.config", state: "skipped", reason: "not_configured", source: "checkout" },
  ];
  const report = { harness: "openclaw", environment: "qa", schema_version: 1, checks };
  const output = doctor(JSON.stringify(report));
  assert.match(output, /Signed out/);
  assert.doesNotMatch(output, /secret/);
  for (const change of [{ environment: "prod" }, { harness: "hermes" }, { schema_version: 2 }, { checks: [...checks, checks[0]] }]) {
    assert.match(doctor(JSON.stringify({ ...report, ...change })), /unavailable/);
  }
});

test("a result from a later hep does not hide the others, and its text is not shown", () => {
  const report = brain => doctor(JSON.stringify({ harness: "openclaw", environment: "qa", schema_version: 1, checks: [
    { id: "cli.session", state: "failed", reason: "signed_out", source: "credential_store" },
    { id: "brain.config", source: "checkout", ...brain },
  ] }));
  assert.match(report({ state: "skipped", reason: "turned_off" }), /Signed out.*\nBrain is turned off/);
  const unknown = report({ state: "odd", reason: "private-reason" });
  assert.match(unknown, /Signed out/);
  assert.doesNotMatch(unknown, /unavailable|odd|private-reason/);
});

test("the terminal command suggests Brain setup only where there is no .brain.yaml, and doctor leaves the steps out", async t => {
  const fixture = cli(t);
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  const report = reason => fixture.install(`echo '${JSON.stringify({ harness: "openclaw", environment: "qa", schema_version: 1, checks: [
    { id: "cli.session", state: "ok", reason: "credential_present", source: "credential_store" },
    { id: "brain.config", state: "skipped", reason, source: "checkout" },
  ] })}'`);
  const run = async topic => {
    let action;
    const program = { command: () => program, description: () => program, argument: () => program, action(value) { action = value; } };
    registerCommands({ registerCommand() {}, registerCli(register) { register({ program, config: {} }); } });
    const log = t.mock.method(console, "log", () => {});
    await action(topic);
    log.mock.restore();
    return log.mock.calls[0].arguments[0];
  };
  const checkout = join(fixture.dir, "repo");
  mkdirSync(join(checkout, ".git"), { recursive: true });
  mkdirSync(join(checkout, "sub"));
  process.chdir(join(checkout, "sub"));
  report("not_configured");
  assert.match(await run("brain"), /not set up, or turned off, in this repository\n.*\$hep-qa-brain-init/);
  const status = await run("doctor");
  assert.match(status, /credential present/);
  assert.doesNotMatch(status, /plugins install|paste-api-key|brain-init/);
  writeFileSync(join(checkout, ".brain.yaml"), "version: 1\nenabled: false\n");
  for (const reason of ["not_configured", "turned_off"]) {
    report(reason);
    for (const topic of ["brain", "setup", undefined]) assert.doesNotMatch(await run(topic), /brain-init|brain sync/);
  }
});

test("workspace shows exactly one matching current membership and excludes terminal and markup injection", () => {
  const current = { current: true, id: "3bdce098-fbfb-44fd-8a5e-ad0d076ac37a", name: "Team One" };
  const show = (workspaces, env = "qa") => workspace(JSON.stringify({ env, workspaces }));
  assert.match(show([current]), /Team One/);
  assert.match(show([current], "prod"), /unavailable/);
  assert.match(show([current, current]), /unavailable/);
  assert.match(show([{ ...current, current: false }]), /unavailable/);
  assert.doesNotMatch(show([{ ...current, name: "\u001b[31m<script>\nprivate" }]), /\u001b|<script>|private/);
});
