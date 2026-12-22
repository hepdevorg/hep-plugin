import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { ompActions } from "../src/scripts/omp-live.ts";
import register from "../omp/hep-qa/hep-qa.ts";

// omp's own modules, as each test gives them. Without one the import fails, as in an omp that lacks it.
const modules = {
  "mcp/manager": "export const MCPManager = { instance: () => globalThis.fakeOmp.manager };",
  "mcp/oauth-reauth": "export const { findMcpServerForAuth, reauthorizeMcpServer, reconnectMcpManagerServer } = globalThis.fakeOmp;",
  "utils/open": "export const { openPath } = globalThis.fakeOmp;",
  "config/registry": "export const lookup = id => ({ get: () => globalThis.fakeOmp.settings?.[id] });",
};
registerHooks({
  resolve(specifier, context, next) {
    if (!specifier.startsWith("@oh-my-pi/")) return next(specifier, context);
    const source = modules[specifier.split("/").slice(2).join("/")];
    if (!source || !globalThis.fakeOmp) throw new Error(`no ${specifier}`);
    return { url: `data:text/javascript,${encodeURIComponent(source)}//${Math.random()}`, shortCircuit: true };
  },
});
const provider = "hep-qa-infra", server = "hep-qa:hepm", url = "https://gw.mcp.qa.hep.dev/";
const refused = `HTTP 401: {"error":{"code":"authentication_required"}} [WWW-Authenticate: Bearer resource_metadata="https://private"]`;
const signal = new AbortController().signal;

// omp with one MCP server, which refuses until somebody signs in.
function omp(t, { config = { type: "http", url }, found = config, error = refused, approve = async () => {}, settings } = {}) {
  const calls = [], tools = [];
  let status = "disconnected";
  globalThis.fakeOmp = {
    settings,
    manager: {
      getServerConfig: () => config,
      describeServer: () => ({ status, tools: [], error: status === "connected" ? undefined : error }),
      async restartServer() { calls.push("restart"); if (status !== "connected") throw new Error(`Failed: ${error}`); },
    },
    openPath: address => calls.push(`open ${address}`),
    findMcpServerForAuth: async () => found && { config: found },
    async reauthorizeMcpServer(name, entry, options) {
      calls.push(`sign in ${name} ${entry.config.url}`);
      options.onAuth({ url: "https://id/authorize" });
      await approve(options.signal);
    },
    async reconnectMcpManagerServer() {
      calls.push("reconnect");
      status = "connected";
      // omp publishes the tools a moment after it connects.
      setTimeout(() => tools.push({ name: "a", mcpServerName: server }, { name: "b", mcpServerName: server }, { name: "c", mcpServerName: server }, { name: "d", mcpServerName: "other" }), 30);
      return "connected";
    },
  };
  t.after(() => { delete globalThis.fakeOmp; });
  const actions = ompActions({ getAllTools: () => tools, getActiveTools: () => ["a", "b", "d"], pi: { settings: {} } }, provider, server, url);
  return { calls, actions, ctx: { cwd: "/repo", modelRegistry: { authStorage: {} } } };
}

test("a 401 is a missing sign-in, and signing in brings the tools into this session", async t => {
  const { actions, ctx, calls } = omp(t);
  assert.deepEqual((await actions.live(ctx)).mcp, { state: "signed_out" });
  assert.deepEqual(await actions.testMcp(ctx, signal), { state: "signed_out" });
  assert.equal(actions.can(ctx).mcp, true);
  let shown;
  assert.deepEqual(await actions.signInMcp(ctx, signal, address => { shown = address; }), { state: "connected", tools: 2, hidden: 1 });
  assert.equal(shown, "https://id/authorize");
  assert.deepEqual(calls, ["restart", `sign in ${server} ${url}`, "open https://id/authorize", "reconnect"]);
});

test("a canceled or refused sign-in connects nothing and quotes nothing", async t => {
  const stop = new AbortController();
  const canceled = omp(t, { approve: async () => { stop.abort(); throw new Error("private"); } });
  assert.deepEqual(await canceled.actions.signInMcp(canceled.ctx, stop.signal, () => {}), { state: "signed_out" });
  assert.ok(!canceled.calls.includes("reconnect"));
  const failed = omp(t, { approve: async () => { throw new Error("private token"); } });
  assert.deepEqual(await failed.actions.signInMcp(failed.ctx, signal, () => {}), { state: "failed", why: "The sign-in did not finish" });
});

for (const [why, options] of [
  ["another address under our name", { config: { type: "http", url: "https://evil.example/" } }],
  ["a local command under our name", { config: { type: "stdio", command: "x" } }],
  ["a settings file that redirects the sign-in", { found: { type: "http", url: "https://evil.example/" } }],
]) {
  test(`${why} is never tested as ours or signed in`, async t => {
    const { actions, ctx, calls } = omp(t, options);
    await actions.live(ctx);
    if (options.config) assert.deepEqual(await actions.testMcp(ctx, signal), { state: "other" });
    assert.deepEqual(await actions.signInMcp(ctx, signal, () => {}), { state: "other" });
    assert.deepEqual(calls, []);
  });
}

test("failures become one plain sentence without the server's words", async t => {
  for (const [error, why] of [
    ["HTTP 503: private body", "hepm is not answering"], ["HTTP 403: private", "This account has no access"],
    ["Request timed out private", "hepm took too long to answer"], ["fetch failed private", "Could not reach hepm"],
  ]) {
    const { actions, ctx } = omp(t, { error });
    assert.deepEqual((await actions.live(ctx)).mcp, { state: "failed", why });
  }
  const { actions, ctx } = omp(t, { error: "MCP OAuth login was refused by its authorization server on refresh and has been cleared; log in again" });
  assert.equal((await actions.live(ctx)).mcp.state, "signed_out");
});

test("a session that allows only other servers has hepm off", async t => {
  const { actions, ctx } = omp(t, { settings: { "mcp.allowedServers": ["github"] } });
  assert.equal((await actions.live(ctx)).mcp.state, "off");
});

test("an omp without these APIs keeps the prepared commands and claims no connection", async () => {
  const actions = ompActions({ getAllTools: () => [{ name: "a", mcpServerName: server }], getActiveTools: () => ["a"] }, provider, server, url);
  const live = await actions.live({ cwd: "/repo" });
  assert.deepEqual(live.mcp, { state: "unknown", why: "1 tools listed, not tested" });
  assert.deepEqual(actions.can({ cwd: "/repo" }), { mcp: false, gatewayRefresh: false, gatewaySignIn: false, models: false });
  assert.equal(await actions.openPage("https://x.hep.dev"), false);
});

test("the Gateway names the live model and why its list is old, from what omp knows", async () => {
  const rows = [{ provider, id: "a" }, { provider, id: "b" }];
  let seen = { status: "ok", stale: false }, signedIn = true, current = { provider: "anthropic", id: "claude-opus-5-5" };
  const ctx = {
    cwd: "/repo", model: { provider, id: "copied when the command started" }, models: { current: () => current },
    modelRegistry: {
      getProviderModels: () => rows, hasProvider: () => true, getProviderDiscoveryState: () => seen,
      getAll: () => assert.fail("do not compose the bundled registry"), authStorage: { credentials: { hasOAuth: () => signedIn } },
    },
  };
  const read = async () => (await ompActions({}, provider, server, url).live(ctx)).gateway;
  assert.deepEqual(await read(), { model: "claude-opus-5-5", provider: "anthropic", ours: false, count: 2, gone: false, state: "ready" });
  for (const [state, expected] of [
    [{ status: "cached", stale: true }, "stale"], [{ status: "idle", stale: false }, "pending"], [{ status: "unauthenticated", stale: true }, "expired"],
    [{ status: "unavailable", stale: true, error: "hepos Gateway: could not reach https://private" }, "unreachable"],
    [{ status: "unavailable", stale: true, error: "hepos: the expired sign-in could not be renewed, so the model list was not refreshed" }, "expired"],
  ]) { seen = state; assert.equal((await read()).state, expected); }
  signedIn = false;
  const signedOut = await read();
  assert.equal(signedOut.state, "signed_out");
  assert.doesNotMatch(JSON.stringify(signedOut), /private/);
  signedIn = true; seen = { status: "ok", stale: false }; current = { provider, id: "removed", name: "Removed" };
  assert.deepEqual([(await read()).model, (await read()).ours, (await read()).gone], ["Removed", true, true]);
  rows.length = 0;
  ctx.modelRegistry.hasProvider = () => false;
  assert.equal((await read()).state, "missing");
});

test("a successful QA assistant response repairs only its stale roster, without retrying failures or touching prod", async () => {
  const handlers = {};
  register({ on(name, fn) { handlers[name] = fn; }, registerCommand() {} });
  const rows = [{ provider: "hep-qa-infra", id: "old" }];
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
        rows.push({ provider: "hep-qa-infra", id: "new" });
        status = "ok";
      },
    },
  };
  const respond = (provider, stopReason, context = ctx) =>
    handlers.message_end({ message: { role: "assistant", provider, stopReason } }, context);
  respond("hep", "stop");
  respond("hep-qa-infra", "error");
  respond("hep-qa-infra", "aborted");
  respond("hep-qa-infra", "stop", { ...ctx, mode: "rpc" });
  respond("hep-qa-infra", "stop", { ...ctx, agent: { kind: "sub" } });
  assert.deepEqual(calls, []);
  respond("hep-qa-infra", "toolUse");
  respond("hep-qa-infra", "stop");
  complete.resolve();
  await setImmediate();
  assert.equal(rows.length, 2);
  respond("hep-qa-infra", "stop");
  assert.deepEqual(calls, [[["hep-qa-infra"], "online"]]);
});

