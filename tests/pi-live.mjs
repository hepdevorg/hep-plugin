import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readLive } from "../src/scripts/pi-live.ts";

const provider = "hep-qa-infra";
const server = "hepm-qa";
const url = "https://gw.mcp.qa.hep.dev/";
const namespace = { name: "mcp__hepm_qa", aliases: [server] };
const tool = { name: "mcp__hepm_qa__lookup", namespace, exposure: "codemode" };

async function session(t) {
  const root = await mkdtemp(join(tmpdir(), "pi-live-"));
  const agent = join(root, "agent");
  const project = join(root, ".pi");
  const previous = process.env.PI_CODING_AGENT_DIR;
  t.after(async () => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    await rm(root, { recursive: true, force: true });
  });
  process.env.PI_CODING_AGENT_DIR = agent;
  await mkdir(agent);
  await mkdir(project);
  const ctx = { cwd: root, isProjectTrusted: () => true };
  const host = {
    getMcpServers: () => [{ name: server, config: { url } }],
    getPendingNamespaces: () => [],
    getActiveTools: () => ["codemode"],
    getAllTools: () => [tool],
  };
  return {
    host, ctx, agent, project,
    read: (conflict = false) => readLive(host, ctx, provider, server, url, conflict),
    config: (dir, servers) => writeFile(join(dir, "mcp.json"), "\uFEFF" + JSON.stringify({ mcpServers: servers })),
  };
}

test("Code Mode and deferred discovery are distinct from active, hidden and disabled tools", async (t) => {
  const { read, host } = await session(t);
  const code = await read();
  assert.equal(code.mcpReady, true);
  assert.match(code.mcp, /Code Mode/);
  assert.match(code.mcpDetail, /unverified/);
  assert.equal(code.mcpWorkspaceId, undefined);
  host.getActiveTools = () => [];
  assert.equal((await read()).mcpBlocked, true);
  host.getActiveTools = () => ["tool_search"];
  host.getAllTools = () => [{ ...tool, exposure: "deferred" }];
  assert.match((await read()).mcp, /search/);
  host.getAllTools = () => [{ ...tool, exposure: "hidden" }];
  host.getActiveTools = () => [tool.name, "codemode"];
  const hidden = await read();
  assert.equal(hidden.mcpReady, false);
  assert.match(hidden.mcp, /Hidden/);
  host.getAllTools = () => [{ ...tool, exposure: "direct" }];
  assert.equal((await read()).mcpReady, true);
  host.getMcpServers = () => [{ name: server, config: { url, enabled: false } }];
  assert.equal((await read()).mcpBlocked, true);
});

test("pending namespaces do not wait for a connection or infer sign-in after discovery", async (t) => {
  const { host, read } = await session(t);
  host.getPendingNamespaces = () => [{ namespace, ready: new Promise(() => {}) }];
  const pending = await read();
  assert.match(pending.mcp, /Connecting/);
  assert.equal(pending.mcpReady, false);
  assert.equal(pending.mcpBlocked, false);
  host.getPendingNamespaces = () => [{ namespace: { name: "mcp__hepm" } }];
  host.getAllTools = () => [
    { ...tool, namespace: { name: "mcp__hepm" } },
    { ...tool, namespace: { ...namespace, aliases: ["hepm_qa"] } },
    { ...tool, name: "mcp__hepm__lookup" },
  ];
  const result = await read();
  assert.equal(result.mcpReady, false);
  assert.match(result.mcpDetail, /\/mcp/);
  assert.doesNotMatch(result.mcpDetail, /\/mcp login/);
});

test("Pi reload waits for its own namespace and catalog, not other servers or a manual refresh", async t => {
  const { host, ctx } = await session(t);
  const ready = Promise.withResolvers();
  const pending = [{ namespace, ready: ready.promise }, { namespace: { name: "other" }, ready: Promise.withResolvers().promise }];
  host.getPendingNamespaces = () => pending;
  const rows = [];
  ctx.model = { provider, id: "current" };
  ctx.modelRegistry = {
    getProvider: () => ({}), getProviderAuthStatus: () => ({ configured: true }), getAll: () => rows,
    async refresh({ providers }) {
      assert.deepEqual(providers, [provider]);
      rows.push(ctx.model);
      setImmediate(() => { pending.shift(); ready.resolve(); });
    },
  };
  const controller = new AbortController();
  const result = await readLive(host, ctx, provider, server, url, false, controller.signal);
  assert.equal(result.catalogSize, 1);
  assert.match(result.model, /Gateway selected/);
  assert.equal(result.mcpReady, true);
});

test("Pi reload can be canceled during a stalled namespace without reading the old session", async t => {
  const { host, ctx } = await session(t);
  const controller = new AbortController();
  host.getPendingNamespaces = () => {
    setImmediate(() => controller.abort());
    return [{ namespace, ready: Promise.withResolvers().promise }];
  };
  await assert.rejects(readLive(host, ctx, provider, server, url, false, controller.signal), { name: "AbortError" });
});

test("file namespace overrides win over apparently active tools only in trusted projects", async (t) => {
  const { read, config, project, ctx, agent } = await session(t);
  await config(project, { hepm_qa: { url } });
  assert.equal((await read()).mcpBlocked, true);
  ctx.isProjectTrusted = () => false;
  assert.equal((await read()).mcpReady, true);
  await config(agent, { [server]: { url: "https://private.example.org", headers: { Authorization: "secret" } } });
  const override = await read();
  assert.match(override.mcp, /override/);
  assert.equal(override.mcpReady, false);
  assert.doesNotMatch(JSON.stringify(override), /private|secret|Authorization/);
  await writeFile(join(agent, "mcp.json"), "secret malformed content");
  const malformed = await read();
  assert.equal(malformed.mcpBlocked, true);
  assert.doesNotMatch(JSON.stringify(malformed), /secret|malformed/);
});

test("a partial project disable overrides only a user-level server, not a registration", async (t) => {
  const { read, config, project, agent } = await session(t);
  await config(project, { [server]: { enabled: false } });
  assert.equal((await read()).mcpReady, true);
  await config(agent, { [server]: { url } });
  const disabled = await read();
  assert.match(disabled.mcp, /disabled/);
  assert.equal(disabled.mcpBlocked, true);
  await config(project, { [server]: { enabled: true } });
  assert.match((await read()).mcpDetail, /mcp.json/);
});

test("startup conflicts and --no-mcp take precedence over matching tools", async (t) => {
  const { read } = await session(t);
  assert.equal((await read(true)).mcpBlocked, true);
  process.argv.push("--no-mcp");
  t.after(() => process.argv.pop());
  const result = await read();
  assert.equal(result.mcpReady, false);
  assert.match(result.mcp, /disabled/);
});

test("provider, credential, catalog and current model vary independently without reading keys", async (t) => {
  const { read, ctx } = await session(t);
  const prod = { provider: "hep", id: "private-model" };
  const qa = { provider, id: "qa-model" };
  ctx.model = prod;
  ctx.modelRegistry = {
    getProvider: (id) => id === provider ? {} : undefined,
    getProviderAuthStatus: (id) => ({ configured: id === provider, label: "secret" }),
    getAll: () => [prod, qa],
  };
  const result = await read();
  assert.equal(result.gatewaySelected, false);
  assert.equal(result.gatewayLoaded, true);
  assert.equal(result.catalogSize, 1);
  assert.match(result.modelDetail, /Other provider selected.*Credential configured.*unverified/);
  assert.doesNotMatch(JSON.stringify(result), /secret|private-model|qa-model/);
  ctx.model = { provider, id: prod.id };
  const stale = await read();
  assert.equal(stale.gatewaySelected, true);
  assert.match(stale.model, /not listed/);
  ctx.model = qa;
  ctx.modelRegistry.getProviderAuthStatus = () => ({ configured: false, source: "stored" });
  const unresolved = await read();
  assert.match(unresolved.modelDetail, /unresolved/);
  assert.match(unresolved.model, /selected/);
  ctx.modelRegistry.getAll = () => [];
  assert.equal((await read()).gatewayLoaded, true);
  ctx.modelRegistry.getProvider = () => undefined;
  assert.equal((await read()).gatewayLoaded, false);
});
