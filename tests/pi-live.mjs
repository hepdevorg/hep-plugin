import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { piActions } from "../src/scripts/pi-live.ts";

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
    read: (conflict = false) => piActions(host, provider, server, url, conflict, "qa").live(ctx),
    config: (dir, servers) => writeFile(join(dir, "mcp.json"), "\uFEFF" + JSON.stringify({ mcpServers: servers })),
  };
}

const mcp = async read => (await read()).mcp;

test("listed tools are counted by how the agent reaches them, and are there only after a connection in this session", async (t) => {
  const { read, host } = await session(t);
  const { since, ...seen } = await mcp(read);
  assert.deepEqual(seen, { state: "connected", tools: 1, hidden: 0 });
  assert.ok(Math.abs(Date.now() - since) < 5000);
  host.getActiveTools = () => [];
  assert.equal((await mcp(read)).state, "off");
  host.getActiveTools = () => ["tool_search"];
  host.getAllTools = () => [{ ...tool, exposure: "deferred" }];
  assert.equal((await mcp(read)).tools, 1);
  host.getAllTools = () => [{ ...tool, exposure: "hidden" }];
  host.getActiveTools = () => [tool.name, "codemode"];
  assert.match((await mcp(read)).why, /hides/);
  host.getAllTools = () => [{ ...tool, exposure: "direct" }];
  assert.equal((await mcp(read)).tools, 1);
  host.getMcpServers = () => [{ name: server, config: { url, enabled: false } }];
  assert.equal((await mcp(read)).state, "off");
});

test("pending namespaces do not wait for a connection or infer sign-in after discovery", async (t) => {
  const { host, read } = await session(t);
  host.getPendingNamespaces = () => [{ namespace, ready: new Promise(() => {}) }];
  assert.equal((await mcp(read)).state, "connecting");
  host.getPendingNamespaces = () => [{ namespace: { name: "mcp__hepm" } }];
  host.getAllTools = () => [
    { ...tool, namespace: { name: "mcp__hepm" } },
    { ...tool, namespace: { ...namespace, aliases: ["hepm_qa"] } },
    { ...tool, name: "mcp__hepm__lookup" },
  ];
  assert.deepEqual(await mcp(read), { state: "unknown" });
});

test("Pi reload waits for its own namespace and catalog, not other servers or a manual refresh", async t => {
  const { host, ctx } = await session(t);
  const ready = Promise.withResolvers();
  const pending = [{ namespace, ready: ready.promise }, { namespace: { name: "other" }, ready: Promise.withResolvers().promise }];
  host.getPendingNamespaces = () => pending;
  const rows = [];
  ctx.model = { provider, id: "current" };
  ctx.modelRegistry = {
    getProvider: () => ({}), getRegisteredProviderConfig: () => ({ refreshModels() {} }), getProviderAuthStatus: () => ({ configured: true }), getAll: () => rows,
    async refresh({ providers }) {
      setImmediate(() => { pending.shift(); ready.resolve(); });
      assert.deepEqual(providers, [provider]);
      rows.push(ctx.model);
      return { aborted: false, errors: new Map() };
    },
  };
  const controller = new AbortController();
  const result = await piActions(host, provider, server, url, false, "qa").live(ctx, controller.signal);
  assert.equal(result.gateway.count, 1);
  assert.equal(result.gateway.ours, true);
  assert.equal(result.mcp.state, "connected");
});

test("Pi reload can be canceled during a stalled namespace without reading the old session", async t => {
  const { host, ctx } = await session(t);
  const controller = new AbortController();
  host.getPendingNamespaces = () => {
    setImmediate(() => controller.abort());
    return [{ namespace, ready: Promise.withResolvers().promise }];
  };
  await assert.rejects(piActions(host, provider, server, url, false, "qa").live(ctx, controller.signal), { name: "AbortError" });
});

test("file namespace overrides win over apparently active tools only in trusted projects", async (t) => {
  const { read, config, project, ctx, agent } = await session(t);
  await config(project, { hepm_qa: { url } });
  assert.equal((await mcp(read)).state, "other");
  ctx.isProjectTrusted = () => false;
  assert.equal((await mcp(read)).state, "connected");
  await config(agent, { [server]: { url: "https://private.example.org", headers: { Authorization: "secret" } } });
  assert.deepEqual(await mcp(read), { state: "other" });
  await writeFile(join(agent, "mcp.json"), "secret malformed content");
  assert.deepEqual(await mcp(read), { state: "other" });
});

test("a partial project disable overrides only a user-level server, not a registration", async (t) => {
  const { read, config, project, agent } = await session(t);
  await config(project, { [server]: { enabled: false } });
  assert.equal((await mcp(read)).state, "connected");
  await config(agent, { [server]: { url } });
  assert.deepEqual(await mcp(read), { state: "off", why: "mcp.json turns it off." });
});

test("startup conflicts and --no-mcp take precedence over matching tools", async (t) => {
  const { read } = await session(t);
  assert.equal((await read(true)).mcp.state, "other");
  process.argv.push("--no-mcp");
  t.after(() => process.argv.pop());
  assert.equal((await mcp(read)).state, "off");
});

test("provider, credential, catalog and current model vary independently without reading keys", async (t) => {
  const { read, ctx } = await session(t);
  const gateway = async () => (await read()).gateway;
  const prod = { provider: "hep", id: "other-model" }, qa = { provider, id: "qa-model" };
  ctx.model = prod;
  ctx.modelRegistry = {
    getProvider: (id) => id === provider ? {} : undefined,
    getProviderAuthStatus: (id) => ({ configured: id === provider, label: "secret" }),
    getAll: () => [prod, qa],
  };
  assert.deepEqual(await gateway(), { id: "other-model", slugs: ["qa-model"], model: "other-model", provider: "hep", ours: false, count: 1, elsewhere: false, gone: false, state: "unchecked", why: undefined }, "a stored sign-in that nobody tried is not a working one");
  ctx.model = { provider, id: "removed" };
  assert.equal((await gateway()).gone, true);
  ctx.model = qa;
  ctx.modelRegistry.getProviderAuthStatus = () => ({ configured: false, source: "stored" });
  assert.equal((await gateway()).state, "expired");
  ctx.modelRegistry.getProviderAuthStatus = () => ({ configured: false });
  assert.equal((await gateway()).state, "signed_out");
  ctx.modelRegistry.getProvider = () => undefined;
  assert.equal((await gateway()).state, "missing");
});
