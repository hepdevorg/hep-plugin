// What OpenCode's terminal app knows about hepos, and the steps it lets the panel take. The app asks the server it is
// connected to, for one folder at a time, and that server can run on another computer.
// Only the host API it calls is typed here, so the plugin needs no host package.
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { openBrowser, started } from "./browser.ts";
import { deferred } from "./hep-tools.ts";
import { mcpFailure, type Gateway, type Mcp } from "./hub.ts";
import type { Actions, PanelContext } from "./panel.ts";
import type { Target } from "./panel-state.ts";

export interface Location { directory: string; workspaceID?: string }
interface Collection<T> { list(location: Location): readonly T[] | undefined; sync(location: Location): Promise<void> }
interface Server { name: string; status: { status: string; error?: string }; integrationID?: string }
interface Integration { id: string; methods: readonly { type: string; id?: string }[]; connections: readonly { status?: { status: string } }[] }
interface Model { id: string; name: string; providerID: string; status: string }
interface Message { type: string; model?: { providerID: string }; error?: unknown; time: { completed?: number } }
interface ServerConfig { type?: string; url?: string }
interface Place { location: { directory: string } }
interface Stop { signal: AbortSignal }
export interface Session { location: Location; subpath?: string }
export interface OpenCode {
  readonly location?: Location;
  readonly client: {
    server: { info(options: Stop): Promise<{ hostname?: string }> };
    file: { list(input: Place & { path: string }, options: Stop): Promise<{ data: readonly { path: string }[] }> };
    config: { get(input: Place): Promise<readonly { info?: { mcp?: { servers?: Record<string, ServerConfig> } } }[]> };
    integration: { oauth: {
      connect(input: Place & { integrationID: string; methodID: string }): Promise<{ data: { attemptID: string; url: string; instructions: string; mode: string } }>;
      status(input: Place & { integrationID: string; attemptID: string }): Promise<{ data: { status: string } }>;
      cancel(input: Place & { integrationID: string; attemptID: string }): Promise<unknown>;
    } };
    experimental: { mcp: { connect(input: Place & { server: string }, options: Stop): Promise<unknown> } };
  };
  readonly data: {
    on(event: string, handler: () => void): () => void;
    session: { get(id: string): Session | undefined; cost(id: string): number; message: { list(id: string): readonly Message[] } };
    location: { default(): Location; model: Collection<Model>; integration: Collection<Integration>; mcp: { server: Collection<Server> } };
  };
  readonly keymap: { dispatch(id: string): void };
  readonly ui: { model: { current(): { providerID: string; modelID: string } | undefined } };
}
export interface OpenCodeContext extends PanelContext { location: Location; away: boolean; session?: string }

// Whether the server works on this computer. The app does not tell, and an address proves nothing: a tunnel makes a
// far server look near. So this asks the server for a file that only this computer has. A container can share that
// folder and has a name of its own, which OpenCode tells since 2.2. Undefined when the server did not answer.
export async function near({ client }: Pick<OpenCode, "client">, { directory, workspaceID }: Location): Promise<boolean | undefined> {
  if (workspaceID !== undefined) return false;
  const signal = AbortSignal.timeout(8000), name = randomUUID();
  const info = await client.server.info({ signal }).catch(() => undefined);
  if (!info) return;
  if (info.hostname !== undefined && info.hostname !== hostname()) return false;
  const path = await mkdtemp(join(tmpdir(), "hepos-"));
  try {
    await writeFile(join(path, name), "");
    const { data } = await client.file.list({ path, location: { directory } }, { signal });
    return data.some(entry => entry.path.endsWith(name));
  } catch {
    // Another computer has no such folder, which is an error there.
    return signal.aborted ? undefined : false;
  } finally {
    await rm(path, { recursive: true, force: true });
  }
}

// OpenCode's own dialogs, by the command that opens each.
const dialogs: Record<string, string> = { "/mcps": "mcp.list", "/models": "model.list", "/connect": "provider.connect" };

export function openCodeActions({ client, data, keymap, ui }: OpenCode, { provider, server }: Target, url: string, terminalCopy: (text: string) => Promise<boolean>): Actions<OpenCodeContext> & { stop(): void } {
  const { mcp: { server: servers }, integration: integrations, model: models } = data.location;
  // OpenCode tells about each change. The panel then reads everything again.
  let changed = deferred<void>();
  const stops = ["mcp.status.changed", "integration.updated", "model.updated", "provider.updated"].map(event => data.on(event, () => { changed.resolve(); changed = deferred(); }));

  // The plugin leaves an entry of the person's own alone. Only its kind and address are read.
  async function taken({ directory }: Location): Promise<boolean> {
    const entries = await client.config.get({ location: { directory } }).catch(() => []);
    const own = entries.findLast(({ info }) => info?.mcp?.servers?.[server])?.info?.mcp?.servers?.[server];
    return own !== undefined && (own.type !== "remote" || own.url !== url);
  }
  async function hepm(location: Location): Promise<Mcp> {
    const [other] = await Promise.all([taken(location), servers.sync(location)]);
    const found = servers.list(location)?.find(({ name }) => name === server);
    if (!found) return { state: "off", why: "OpenCode does not list it in this folder." };
    const { status, error } = found.status;
    if (status === "disabled") return { state: "off", why: "OpenCode keeps it off in this folder." };
    if (other) return { state: "other" };
    switch (status) {
    case "connected": return { state: "connected" };
    case "pending": return { state: "connecting" };
    case "needs_auth": return { state: "signed_out", own: found.integrationID === undefined ? "Your settings for this server turn its sign-in off." : undefined };
    }
    return mcpFailure(error);
  }
  // Until OpenCode has connected or given up. just is after a sign-in, which OpenCode takes a moment to use.
  async function settled(location: Location, signal: AbortSignal, just = false): Promise<Mcp> {
    for (let i = 0; i < 150 && !signal.aborted; i++) {
      const now = await hepm(location);
      if (now.state !== "connecting" && !(just && now.state === "signed_out" && i < 25)) return now;
      await sleep(200);
    }
    return { state: "failed", why: "hepm took too long to answer" };
  }

  async function gateway({ location, away, session }: OpenCodeContext): Promise<Gateway> {
    await Promise.all([models.sync(location), integrations.sync(location)]);
    const all = models.list(location) ?? [], chosen = ui.model.current();
    // A model that hepos no longer lists stays, marked, for the sessions that use it.
    const listed = all.filter(model => model.providerID === provider && model.status !== "deprecated"), ours = chosen?.providerID === provider;
    const facts = {
      id: chosen?.modelID, model: chosen && (all.find(model => model.providerID === chosen.providerID && model.id === chosen.modelID)?.name ?? chosen.modelID), provider: chosen?.providerID, ours,
      slugs: listed.map(model => model.id), count: listed.length, elsewhere: !chosen && all.some(model => model.providerID !== provider), gone: ours && listed.length > 0 && !listed.some(model => model.id === chosen.modelID),
    };
    const integration = integrations.list(location)?.find(({ id }) => id === provider);
    // With a workspace key hep writes the models into the settings, and there is no sign-in.
    if (!integration) return { ...facts, ...(listed.length ? { state: "unchecked", key: true } : { state: "missing" }) };
    // The one in use comes first.
    const [connection] = integration.connections;
    if (!connection) return { ...facts, state: "signed_out" };
    if (connection.status?.status === "needs_auth") return { ...facts, state: "expired" };
    // An answer in this session proves it. Without one hep's report has to.
    const answered = session !== undefined && data.session.message.list(session).some(({ type, model, error, time }) =>
      type === "assistant" && model?.providerID === provider && !error && time.completed !== undefined && Date.now() - time.completed < 3_600_000);
    return { ...facts, state: answered ? "ready" : "unchecked", why: away ? "OpenCode is signed in. Whether hepos accepts it shows with your next message to a hepos model." : undefined };
  }

  // The browser's part of a sign-in, through OpenCode's own: it stores what comes back.
  async function signIn(integrationID: string, { directory }: Location, signal: AbortSignal, opened: (url: string, instructions: string) => void) {
    const location = { directory };
    await integrations.sync(location);
    const methodID = integrations.list(location)?.find(({ id }) => id === integrationID)?.methods.find(({ type }) => type === "oauth")?.id;
    if (methodID === undefined) throw new Error("no sign-in");
    const { data: { attemptID, url, instructions, mode } } = await client.integration.oauth.connect({ integrationID, methodID, location });
    const attempt = { integrationID, attemptID, location };
    let open = true;
    try {
      if (mode !== "auto") throw new Error("a code to type in");
      if (!signal.aborted) {
        opened(url, instructions);
        void browse(url);
      }
      while (!signal.aborted) {
        const { data: { status } } = await client.integration.oauth.status(attempt);
        open = status === "pending";
        if (status === "complete") return;
        if (!open) throw new Error(status);
        await sleep(500);
      }
    } finally {
      if (open) await client.integration.oauth.cancel(attempt).catch(() => {});
    }
  }
  const { env } = process;
  // The browser then comes back to the wrong computer. OpenCode's own dialogs take the address it ended on.
  const far = Boolean(env.SSH_CONNECTION || env.SSH_CLIENT || env.SSH_TTY);

  return {
    stop() { for (const stop of stops) stop(); },
    away: ctx => ctx.away,
    can: ({ away }) => ({ mcp: true, mcpSignIn: !away && !far, gatewayRefresh: false, gatewayProbe: !away, gatewaySignIn: !away && !far, models: false }),
    async live(ctx) {
      const pending = changed.promise;
      const [mcp, now] = await Promise.all([hepm(ctx.location), gateway(ctx)]);
      return { mcp: { ...mcp, pending }, gateway: now };
    },
    async signInMcp({ location }, signal, opened) {
      const id = servers.list(location)?.find(({ name }) => name === server)?.integrationID;
      if (id === undefined) return hepm(location);
      const failed = await signIn(id, location, signal, address => opened(address)).then(() => false, () => true);
      return failed ? { state: "signed_out", why: "The sign-in did not finish" } : settled(location, signal, true);
    },
    async reconnectMcp({ location }, signal) {
      await client.experimental.mcp.connect({ server, location: { directory: location.directory } }, { signal });
      return settled(location, signal);
    },
    signInGateway: ({ location }, signal, opened) => signIn(provider, location, signal, opened),
    openPage: browse,
    terminalCopy,
    async command(_, line) { keymap.dispatch(dialogs[line]!); },
    cost: async ({ session }) => session === undefined ? undefined : { usd: data.session.cost(session) },
  };
}
const browse = (address: string) => openBrowser(address, () => started("rundll32", "url.dll,FileProtocolHandler", address));
