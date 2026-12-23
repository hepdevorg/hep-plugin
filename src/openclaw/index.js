import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { createProviderApiKeyAuthMethod } from "openclaw/plugin-sdk/provider-auth";
import { buildLiveModelProviderConfig, runLiveProviderCatalog } from "openclaw/plugin-sdk/provider-catalog-live-runtime";
import { connection, discoveryRequest, loginMethod, prepareDynamicModel, prepareRuntimeAuthV2, provider, resolveDynamicModel, validateApiKey } from "./gateway.js";
import { registerCommands } from "./commands.js";

async function catalog(ctx) {
  if (ctx.providerIds && !ctx.providerIds.includes(provider)) return null;
  const auth = ctx.resolveProviderAuth(provider);
  return runLiveProviderCatalog({
    providerId: provider,
    profileId: auth.profileId,
    async run() {
      const request = await discoveryRequest(ctx, auth);
      return request ? { provider: await buildLiveModelProviderConfig(request) } : null;
    },
  });
}

// Loaded on use: a later OpenClaw without this module loses only the prepared entry.
async function resolveApiKey(params) {
  const { resolveApiKeyForProvider } = await import("openclaw/plugin-sdk/provider-auth-runtime");
  return resolveApiKeyForProvider(params);
}

export default definePluginEntry({
  id: "{{plugin}}",
  name: "hepos ({{env}})",
  description: "hepos Gateway models, workspace tools and skills for {{env}}.",
  register(api) {
    registerCommands(api);
    api.registerProvider({
      id: provider,
      label: "hepos Gateway ({{env}})",
      envVars: ["{{gateway_key}}"],
      auth: [createProviderApiKeyAuthMethod({
        providerId: provider,
        methodId: "api-key",
        label: "hepos Gateway ({{env}}) workspace key",
        envVar: "{{gateway_key}}",
        promptMessage: "Enter your scoped hepos {{env}} Gateway key",
        validateApiKey,
      }), loginMethod],
      catalog: { order: "simple", run: catalog },
      staticCatalog: { order: "simple", run: async () => ({ provider: { ...connection, models: [] } }) },
      prepareRuntimeAuthV2,
      prepareDynamicModel: ctx => prepareDynamicModel(ctx, { resolveApiKey, list: buildLiveModelProviderConfig }),
      resolveDynamicModel,
    });
  },
});
