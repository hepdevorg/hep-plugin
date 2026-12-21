import assert from "node:assert/strict";
import test from "node:test";
import { readLive } from "../src/scripts/omp-live.ts";
import register from "../omp/hep-qa/hep-qa.ts";
import { setImmediate } from "node:timers/promises";

const prod = ["hep", "hep:hepm", "https://gw.mcp.hep.dev/", false];
const qa = ["hep-qa-infra", "hep-qa:hepm", "https://gw.mcp.qa.hep.dev/", false];

test("omp re-reads background discovery and counts enabled methods by raw server, not sanitized prefix", async () => {
  const tools = [
    { name: "mcp__hep_qa_hepm_read", mcpServerName: "hep-qa:hepm" },
    { name: "mcp__hep_hepm_read", mcpServerName: "hep_hepm" },
    { name: "mcp__hep_hepm_spoof" },
  ];
  const active = tools.map(tool => tool.name);
  const host = { getAllTools: () => tools, getActiveTools: () => active };
  const initial = await readLive(host, {}, ...prod);
  assert.equal(initial.mcpReady, false);
  assert.equal(initial.mcpBlocked, false);
  assert.match(initial.mcpDetail, /pending/);
  assert.equal((await readLive(host, {}, ...qa)).mcpReady, true);

  for (let i = 0; i < 13; i++) {
    const name = `mcp__hep_hepm_method_${i}`;
    tools.push({ name, mcpServerName: "hep:hepm" });
  }
  const hidden = await readLive(host, {}, ...prod);
  assert.equal(hidden.mcpReady, false);
  assert.equal(hidden.mcpBlocked, true);
  assert.match(hidden.mcp, /hidden/);
  active.push("eval", ...tools.slice(-12).map(tool => tool.name));
  const twelve = await readLive(host, {}, ...prod);
  assert.match(twelve.mcp, /12 enabled/);
  assert.match(twelve.mcpDetail, /1 hidden/);
  active.push(tools[3].name);
  const thirteen = await readLive(host, {}, ...prod);
  assert.match(thirteen.mcp, /13 namespace/);
  assert.equal(thirteen.mcpReady, true);
  assert.equal(thirteen.mcpWorkspaceId, undefined);
  assert.match(thirteen.mcpDetail, /cached/);
});

test("omp does not equate a registered or conflicting tool with an enabled tool", async () => {
  const host = { getAllTools: () => [{ name: "private", mcpServerName: "hep:hepm" }] };
  const unknown = await readLive(host, {}, ...prod);
  assert.equal(unknown.mcpReady, false);
  assert.match(unknown.mcpDetail, /unknown/);
  const conflict = await readLive({ ...host, getActiveTools: () => ["private"] }, {}, "hep", prod[1], prod[2], true);
  assert.equal(conflict.mcpReady, false);
  assert.equal(conflict.mcpBlocked, true);
  assert.doesNotMatch(JSON.stringify(conflict), /private/);
});

test("a successful QA assistant response repairs only its stale roster, without retrying failures or touching prod", async () => {
  const handlers = {};
  register({ on(name, fn) { handlers[name] = fn; }, registerCommand() {} });
  const rows = [{ provider: qa[0], id: "old" }];
  let status = "cached";
  const complete = Promise.withResolvers();
  const calls = [];
  const ctx = {
    hasUI: true, mode: "tui", model: rows[0],
    modelRegistry: {
      getProviderDiscoveryState: () => ({ status, stale: false }),
      getProviderModels: () => rows,
      async refreshDiscoverableProviders(ids, strategy) {
        calls.push([ids, strategy]);
        await complete.promise;
        rows.push({ provider: qa[0], id: "new" });
        status = "ok";
      },
    },
  };
  const respond = (provider, stopReason, context = ctx) =>
    handlers.message_end({ message: { role: "assistant", provider, stopReason } }, context);
  respond(prod[0], "stop");
  respond(qa[0], "error");
  respond(qa[0], "aborted");
  respond(qa[0], "stop", { ...ctx, mode: "rpc" });
  respond(qa[0], "stop", { ...ctx, agent: { kind: "sub" } });
  assert.deepEqual(calls, []);
  respond(qa[0], "toolUse");
  respond(qa[0], "stop");
  complete.resolve();
  await setImmediate();
  assert.match((await readLive({}, ctx, ...qa)).model, /2 listed/);
  respond(qa[0], "stop");
  assert.deepEqual(calls, [[[qa[0]], "online"]]);
});

test("omp distinguishes discovery-only providers, cached catalogs and a selected model no longer listed", async () => {
  const rows = [];
  const discovery = { status: "idle", stale: false };
  const ctx = {
    modelRegistry: {
      hasProvider: provider => provider === "hep",
      getProviderModels: provider => rows.filter(row => row.provider === provider),
      getProviderDiscoveryState: provider => provider === "hep" ? discovery : undefined,
      getAll: () => assert.fail("do not compose the bundled registry"),
    },
  };
  const pending = await readLive({}, ctx, ...prod);
  assert.equal(pending.gatewayLoaded, true);
  assert.equal(pending.gatewaySelected, false);
  assert.match(pending.model, /pending/);
  assert.match(pending.modelDetail, /No model selected/);
  assert.equal((await readLive({}, ctx, ...qa)).gatewayLoaded, false);

  rows.push({ provider: "hep", id: "shared" }, { provider: "hep-qa-infra", id: "shared" });
  ctx.model = rows[1];
  discovery.status = "cached";
  const cached = await readLive({}, ctx, ...prod);
  assert.equal(cached.catalogSize, 1);
  assert.equal(cached.gatewaySelected, false);
  assert.match(cached.model, /cached/);
  assert.match(cached.modelDetail, /Another provider/);
  assert.equal((await readLive({}, ctx, ...qa)).gatewaySelected, true);

  ctx.model = { provider: "hep", id: "private\x1b[32m" };
  discovery.status = "unavailable";
  discovery.error = "private credential";
  const stale = await readLive({}, ctx, ...prod);
  assert.equal(stale.gatewaySelected, true);
  assert.match(stale.model, /unavailable/);
  assert.match(stale.modelDetail, /not listed.*stale/);
  assert.doesNotMatch(JSON.stringify(stale), /private/);
});
