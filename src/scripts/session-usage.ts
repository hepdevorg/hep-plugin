// What this session used, from the harness's own records. It is never added to the Gateway's numbers:
// those count every tool the person uses, and this counts requests that may not go through hepos at all.
export interface ModelUsage { name: string; ours: boolean; input: number; cached: number; output: number; cost: number }
export interface SessionUsage {
  input: number; cached: number; output: number; cost: number;
  // What subagents cost, which the harness records without a model.
  subagents: number;
  models: ModelUsage[];
}
interface Usage { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; cost?: { total?: number } }
interface Entry { type: string; message?: { role?: string; provider?: string; model?: string; usage?: Usage }; provider?: string; model?: string; usage?: Usage }
export interface SessionRecords {
  getEntries?(): readonly Entry[];
  getUsageStatistics?(): { subagentCost?: number };
}

// input counts everything sent, so that cached is a share of it.
export function sessionUsage(records: SessionRecords | undefined, provider: string): SessionUsage | undefined {
  const models = new Map<string, ModelUsage>();
  for (const entry of records?.getEntries?.() ?? []) {
    // Side requests of the harness, such as titles, are recorded apart from the conversation.
    const call = entry.type === "message" && entry.message?.role === "assistant" ? entry.message : entry.type === "model_usage" ? entry : undefined;
    if (!call?.usage || !call.model) continue;
    const { input = 0, output = 0, cacheRead = 0, cacheWrite = 0, cost } = call.usage;
    if (!(input + output + cacheRead + cacheWrite > 0)) continue;
    const key = `${call.provider}/${call.model}`;
    const model = models.get(key) ?? { name: call.model, ours: call.provider === provider, input: 0, cached: 0, output: 0, cost: 0 };
    models.set(key, model);
    model.input += input + cacheRead + cacheWrite;
    model.cached += cacheRead;
    model.output += output;
    model.cost += cost?.total ?? 0;
  }
  const subagents = records?.getUsageStatistics?.().subagentCost ?? 0;
  if (!models.size && !subagents) return;
  const total: SessionUsage = { input: 0, cached: 0, output: 0, cost: subagents, subagents, models: [...models.values()].sort((a, b) => b.input + b.output - a.input - a.output) };
  for (const model of total.models) {
    total.input += model.input; total.cached += model.cached; total.output += model.output; total.cost += model.cost;
  }
  return total;
}
