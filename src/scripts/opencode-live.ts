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
interface Server { name: string; status: { status: string; error?: string }; integrationID?: string }
interface Integration { id: string; methods: readonly { type: string; id?: string }[]; connections: readonly { status?: { status: string } }[] }
interface Model { id: string; name: string; providerID: string; status: string }
interface Failure { type: string; message: string; status?: number }
interface Message { model: { providerID: string; id: string }; error?: Failure; retry?: { at: number; error: Failure }; time: { created: number; completed?: number } }
interface Ended { id: string; model?: { providerID: string }; outcome?: string; time: { idle?: number } }
interface ServerConfig { type?: string; url?: string }
interface Place { location: { directory: string } }
interface Stop { signal: AbortSignal }
interface Listed<T> { list(input: Place): Promise<{ data: readonly T[] }> }
export interface Session { location: Location; subpath?: string }
export interface OpenCode {
  readonly location?: Location;
  readonly client: {
    server: { info(options: Stop): Promise<{ hostname?: string }> };
    file: { list(input: Place & { path: string }, options: Stop): Promise<{ data: readonly { path: string }[] }> };
    config: { get(input: Place): Promise<readonly { info?: { mcp?: { servers?: Record<string, ServerConfig> } } }[]> };
    mcp: Listed<Server>;
    model: Listed<Model>;
    integration: Listed<Integration> & { oauth: {
      connect(input: Place & { integrationID: string; methodID: string }): Promise<{ data: { attemptID: string; url: string; instructions: string; mode: string } }>;
      status(input: Place & { integrationID: string; attemptID: string }): Promise<{ data: { status: string } }>;
      cancel(input: Place & { integrationID: string; attemptID: string }): Promise<unknown>;
    } };
    session: { list(input: { limit: number; order: "desc" }): Promise<{ data: readonly Ended[] }> };
    message: { list(input: { sessionID: string; type: "assistant"; limit: number; order: "desc" }): Promise<{ data: readonly Message[] }> };
    event: { subscribe(options: Stop & { types: string[] }): AsyncIterable<unknown> };
    rpc?(plugin: { id: string; methods: { list: object }; events: object }): { list(input: object, options: Place & Stop): Promise<unknown> };
    experimental: { mcp: { connect(input: Place & { server: string }, options: Stop): Promise<unknown> } };
  };
  readonly data: {
    on(event: string, handler: () => void): () => void;
    session: { get(id: string): Session | undefined; cost(id: string): number };
    location: { default(): Location };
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

export function openCodeActions({ client, data, keymap, ui }: OpenCode, { provider, server }: Target, url: string, terminalCopy: (text: string) => Promise<boolean>): Actions<OpenCodeContext> & { watch(signal: AbortSignal): void; stop(): void } {
  // OpenCode tells about each change. The panel then reads everything again.
  let changed = deferred<void>();
  const stops = ["mcp.status.changed", "integration.updated", "model.updated", "provider.updated"].map(event => data.on(event, () => { changed.resolve(); changed = deferred(); }));

  // The app says nothing to a plugin when it loses the server, but the events end then.
  async function watch(signal: AbortSignal) {
    while (!signal.aborted) {
      try { for await (const _ of client.event.subscribe({ signal, types: ["server.connected"] })); } catch {}
      if (signal.aborted) return;
      changed.resolve();
      changed = deferred();
      await sleep(1000, undefined, { ref: false });
    }
  }
  // The plugin leaves an entry of the person's own alone. Only its kind and address are read. Undefined when OpenCode
  // does not give its settings: then nobody knows whose address it is.
  async function taken({ directory }: Location): Promise<boolean | undefined> {
    const entries = await client.config.get({ location: { directory } }).catch(() => undefined);
    if (!entries) return;
    const own = entries.findLast(({ info }) => info?.mcp?.servers?.[server])?.info?.mcp?.servers?.[server];
    return own !== undefined && (own.type !== "remote" || own.url !== url);
  }
  const registered = async ({ directory }: Location) => (await client.mcp.list({ location: { directory } })).data.find(({ name }) => name === server);
  async function hepm(location: Location): Promise<Mcp> {
    // Asked of the server each time. What the app keeps can be from before the server started again, and reading it
    // through the app would keep an early answer for the app too.
    const [other, found] = await Promise.all([taken(location), registered(location)]);
    if (!found) return { state: "off", why: "OpenCode does not list it in this folder." };
    const { status, error } = found.status;
    if (status === "disabled") return { state: "off", why: "OpenCode keeps it off in this folder." };
    if (other !== false) return { state: "other", why: other ? undefined : "OpenCode did not give its settings, so nobody can tell where it points. Press r to try again." };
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

  // The newest answer that came over hepos, in this session or in the one that ended last. A message that the person
  // stopped is no answer. Only the kind of a failure leaves here. Fails when OpenCode does not give the messages.
  async function newest(session: string | undefined, chosen: string | undefined): Promise<Gateway["last"]> {
    const { data: ended } = await client.session.list({ limit: 20, order: "desc" });
    const other = ended.filter(({ id, model, outcome, time }) => id !== session && model?.providerID === provider && (outcome === "succeeded" || outcome === "failed") && time.idle !== undefined)
      .reduce<Ended | undefined>((last, one) => last && last.time.idle! > one.time.idle! ? last : one, undefined);
    let last: { at: number; failed?: ReturnType<typeof kind>; away?: boolean } | undefined;
    await Promise.all([session, other?.id].map(async sessionID => {
      if (sessionID === undefined) return;
      const { data } = await client.message.list({ sessionID, type: "assistant", limit: 20, order: "desc" });
      for (const { model, error: ending, retry, time } of data) {
        const error = ending ?? (time.completed === undefined ? retry?.error : undefined), at = time.completed ?? (error && time.created);
        if (model.providerID !== provider || at === undefined || error?.type === "aborted" || at <= (last?.at ?? 0)) continue;
        last = { at, failed: error && kind(error, model.id === chosen), away: sessionID !== session };
      }
    }));
    return last;
  }

  async function gateway({ location, away, session }: OpenCodeContext): Promise<Gateway> {
    const chosen = ui.model.current(), place = { location: { directory: location.directory } };
    const [last, { data: all }, { data: integrations }] = await Promise.all([newest(session, chosen?.modelID).catch(() => null), client.model.list(place), client.integration.list(place)]);
    // A model that hepos no longer lists stays, marked, for the sessions that use it.
    const listed = all.filter(model => model.providerID === provider && model.status !== "deprecated"), ours = chosen?.providerID === provider;
    const facts = {
      id: chosen?.modelID, model: chosen && (all.find(model => model.providerID === chosen.providerID && model.id === chosen.modelID)?.name ?? chosen.modelID), provider: chosen?.providerID, ours,
      slugs: listed.map(model => model.id), count: listed.length, elsewhere: !chosen && all.some(model => model.providerID !== provider), gone: ours && listed.length > 0 && !listed.some(model => model.id === chosen.modelID),
    };
    const integration = integrations.find(({ id }) => id === provider);
    // With a workspace key hep writes the models into the settings, and there is no sign-in.
    if (!integration) return { ...facts, last, ...(listed.length ? { state: "unchecked", key: true } : { state: "missing" }) };
    // The one in use comes first.
    const [connection] = integration.connections;
    if (!connection) return { ...facts, state: "signed_out" };
    if (connection.status?.status === "needs_auth") return { ...facts, state: "expired" };
    return { ...facts, last, state: "unchecked", why: away ? "OpenCode is signed in. Whether hepos accepts it shows with your next message to a hepos model." : undefined };
  }

  // The browser's part of a sign-in, through OpenCode's own: it stores what comes back.
  async function signIn(integrationID: string, { directory }: Location, signal: AbortSignal, opened: (url: string, instructions: string) => void) {
    const location = { directory };
    const { data: integrations } = await client.integration.list({ location });
    const methodID = integrations.find(({ id }) => id === integrationID)?.methods.find(({ type }) => type === "oauth")?.id;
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
    watch(signal) { void watch(signal); },
    stop() { for (const stop of stops) stop(); },
    away: ctx => ctx.away,
    can: ({ away }) => ({ mcp: true, mcpSignIn: !away && !far, gatewayRefresh: true, gatewayProbe: !away, gatewaySignIn: !away && !far, models: false }),
    async live(ctx) {
      const pending = changed.promise, chosen = ui.model.current();
      // A server that starts answers before it can say all of this.
      for (let i = 0; i < 10; i++) {
        if (!await client.server.info({ signal: AbortSignal.timeout(3000) }).then(() => true, () => false)) break;
        try {
          const [mcp, now] = await Promise.all([hepm(ctx.location), gateway(ctx)]);
          return { mcp: { ...mcp, pending }, gateway: now };
        } catch { await sleep(500); }
      }
      return { lost: true, mcp: { state: "unknown", pending }, gateway: { id: chosen?.modelID, model: chosen?.modelID, provider: chosen?.providerID, ours: chosen?.providerID === provider, elsewhere: true, count: 0, state: "unchecked" } };
    },
    // hep's Gateway plugin in the server answers when it has a new list. An older one does not know the question.
    async refreshModels({ location: { directory } }, signal) {
      if (!client.rpc) return false;
      const plugin = client.rpc({ id: `hepos.gateway.${provider}`, methods: { list: {} }, events: {} });
      const answer = await plugin.list({}, { location: { directory }, signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) }).catch((error: { type?: unknown }) => error);
      const { type } = (answer ?? {}) as { type?: unknown };
      if (type === "rpc.unavailable" || type === "rpc.method_not_found") return false;
    },
    async signInMcp({ location }, signal, opened) {
      // The settings can have changed since the panel read them. A sign-in must not go to another server.
      const now = await hepm(location), id = (await registered(location))?.integrationID;
      if (now.state !== "signed_out" || id === undefined) return now;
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
// here is false for another model than the one in use now.
function kind({ type, status, message }: Failure, here: boolean): "budget" | "sign-in" | "model" | "other" {
  if (type === "provider.quota" || status === 402 || (status === 429 && /\b(?:quota|budget)\b/.test(message))) return "budget";
  if (status === 401) return "sign-in";
  return here && (status === 403 || status === 404) && /\bmodel (?:denied|is not available)\b/.test(message) ? "model" : "other";
}
const browse = (address: string) => openBrowser(address, () => started("rundll32", "url.dll,FileProtocolHandler", address));
