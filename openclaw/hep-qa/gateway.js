import { hep } from "./cli.js";

export const provider = "hep-qa-infra";
export const connection = {
  api: "openai-completions",
  baseUrl: "https://gw.llm.qa.hep.dev/v1",
  headers: { "X-Harness-ID": "openclaw" },
};

// Only a non-secret marker enters the selected agent's auth profile. Never
// exchange a similarly named env var, another profile or another host's key.
const login = "hep-qa-infra-local-login";
const profileId = `${provider}:hep-login`;

function checkEndpoint(config, baseUrl) {
  const override = config?.models?.providers?.[provider]?.baseUrl;
  if ((override && override !== connection.baseUrl) || baseUrl !== connection.baseUrl) {
    throw new Error("Unexpected hepos Gateway endpoint.");
  }
}

export function validateApiKey(key) {
  if (!/^hep_[A-Za-z0-9_-]{88}$/.test(key)) return "Use a scoped hepos workspace key.";
}

async function loginToken(signal) {
  const token = (await hep(["gateway", "token", "--harness", "openclaw", "--auth", "login", "--env", "qa", "--realm", "qa.hep.dev"], signal))?.trim();
  signal?.throwIfAborted();
  if (!token || !/^[A-Za-z0-9._~+/-]+=*$/.test(token)) throw new Error("Gateway sign-in unavailable. Check hep login --env qa privately.");
  return token;
}

export const loginMethod = {
  id: "hep-login",
  kind: "custom",
  label: "Use this machine's hep login (private hosts only)",
  async run(ctx) {
    if (!process.stdin.isTTY || ctx.nodes) throw new Error("Use models auth login in a private terminal.");
    checkEndpoint(ctx.config, connection.baseUrl);
    ctx.assertCurrent?.();
    await loginToken(ctx.signal);
    ctx.assertCurrent?.();
    return { profiles: [{ profileId, credential: { type: "api_key", provider, key: login } }] };
  },
};

async function credential(key, profile, signal) {
  if (key === login && profile === profileId) return loginToken(signal);
  const error = validateApiKey(key);
  if (error) throw new Error(error);
  return key;
}

export async function prepareRuntimeAuthV2(ctx) {
  if (ctx.provider !== provider || ctx.model.provider !== provider) return;
  checkEndpoint(ctx.config, ctx.model.baseUrl);
  return {
    apiKey: await credential(ctx.apiKey, ctx.profileId, ctx.signal),
    request: { headers: connection.headers },
  };
}

const efforts = new Set(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);

// Older listings also include each slug's member rows. They provide the
// slug's capabilities, not additional choices in the model picker.
export function projectRows(rows) {
  const members = new Map();
  for (const row of rows) if (row?.id && row.members == null) members.set(row.id, row);
  const models = new Map();
  for (const row of rows) {
    const id = row?.id;
    if (typeof id !== "string" || !/^[A-Za-z0-9._:/@+-]{1,128}$/.test(id) || models.has(id)) continue;
    if (row.members == null && row.model_slug != null) continue;
    const facts = Array.isArray(row.members) ? members.get(row.members[0]) ?? row : row;
    const protocols = facts.protocols;
    if (protocols != null && (!Array.isArray(protocols) ||
        (protocols.length && !protocols.some(p => ["chat", "messages", "responses"].includes(p))))) continue;
    const name = row.display_name || row.name;
    const levels = Array.isArray(facts.supported_reasoning_levels)
      ? facts.supported_reasoning_levels.filter(level => efforts.has(level)) : [];
    const context = Number.isSafeInteger(facts.context_length) && facts.context_length > 0 ? facts.context_length : undefined;
    models.set(id, {
      id, name: typeof name === "string" && name.length <= 160 && !/[<>\p{Cc}\p{Bidi_Control}]/u.test(name) ? name : id,
      reasoning: levels.some(level => level !== "none"),
      ...(levels.length ? { compat: { supportedReasoningEfforts: levels } } : {}),
      input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      ...(context ? { contextWindow: context } : {}),
      maxTokens: Math.min(32768, context ?? 32768),
    });
  }
  return Array.from(models.values());
}

// OpenClaw can start a turn before it has the live list, and then knows none of our
// models. Take the name as given for that turn. The Gateway refuses one it does not serve.
// With a list, OpenClaw's own error for an unknown name says more.
export function resolveDynamicModel(ctx) {
  if (ctx.provider !== provider || ctx.modelRegistry.getAll().some(row => row.provider === provider)) return;
  const [model] = projectRows([{ id: ctx.modelId }]);
  return model && { ...model, ...connection, provider };
}

export async function discoveryRequest(ctx, auth) {
  // OpenClaw resolves the selected agent/profile or the declared env var.
  // apiKey can be a SecretRef marker; only discoveryApiKey is wire material.
  if (!auth.discoveryApiKey) return;
  checkEndpoint(ctx.config, connection.baseUrl);
  return {
    providerId: provider,
    endpoint: `${connection.baseUrl}/models?view=harness`,
    providerConfig: connection,
    models: [],
    discoveryApiKey: await credential(auth.discoveryApiKey, auth.profileId, ctx.signal),
    buildRequestHeaders: ({ discoveryApiKey }) => ({ ...connection.headers, Authorization: `Bearer ${discoveryApiKey}` }),
    discoveryMode: "strict",
    signal: ctx.signal,
    projectRows,
  };
}
