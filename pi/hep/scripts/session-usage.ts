// What this session used, from the harness's own records. It is never added to the Gateway's numbers:
// those count every tool the person uses, and this counts requests that may not go through hepos at all.
export interface ModelUsage { name: string; ours: boolean; input: number; cached: number; output: number; cost: number }
export interface SessionUsage {
  input: number; cached: number; output: number; cost: number;
  // Subagents' part of the totals. One can use several models, so none is named.
  subagents?: { input: number; cached: number; output: number; cost: number };
  // Subagents in the background, below another one or started by eval leave no usage here: the totals are a lower bound.
  hidden: boolean;
  models: ModelUsage[];
}
interface Usage { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; cost?: { total?: number } }
interface Eval { cells?: readonly { code?: string; statusEvents?: readonly { op?: string }[] }[] }
interface Task { usage?: Usage; async?: unknown; results?: readonly { extractedToolData?: { task?: unknown } }[] }
interface Entry {
  type: string; provider?: string; model?: string; usage?: Usage;
  message?: { role?: string; provider?: string; model?: string; usage?: Usage; toolName?: string; details?: unknown };
}
export interface SessionRecords { getEntries?(): readonly Entry[] }

// input counts everything sent, so that cached is a share of it.
export function sessionUsage(records: SessionRecords | undefined, provider: string): SessionUsage | undefined {
  const models = new Map<string, ModelUsage>();
  let subagents: SessionUsage["subagents"], hidden = false;
  for (const entry of records?.getEntries?.() ?? []) {
    // agent() and workpool() in an eval cell start subagents too, and omp keeps no usage of those here.
    if (entry.type === "message" && entry.message?.role === "toolResult" && entry.message.toolName === "eval" && !hidden) {
      const { cells } = (entry.message.details ?? {}) as Eval;
      hidden = Array.isArray(cells) && cells.some(cell => cell?.statusEvents?.some((event: { op?: string }) => event?.op === "agent") || /\b(?:agent|workpool)\s*\(/.test(cell?.code ?? ""));
      continue;
    }
    if (entry.type === "message" && entry.message?.role === "toolResult" && entry.message.toolName === "task") {
      const { usage, async: background, results } = (entry.message.details ?? {}) as Task;
      hidden ||= background !== undefined || (Array.isArray(results) && results.some(result => result?.extractedToolData?.task !== undefined));
      if (usage) {
        const { input = 0, output = 0, cacheRead = 0, cacheWrite = 0, cost } = usage;
        subagents ??= { input: 0, cached: 0, output: 0, cost: 0 };
        subagents.input += input + cacheRead + cacheWrite;
        subagents.cached += cacheRead;
        subagents.output += output;
        subagents.cost += cost?.total ?? 0;
      }
      continue;
    }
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
  if (!models.size && !subagents) return;
  const total: SessionUsage = { input: 0, cached: 0, output: 0, cost: 0, subagents, hidden, models: [...models.values()].sort((a, b) => b.input + b.output - a.input - a.output) };
  for (const part of subagents ? [...total.models, subagents] : total.models) {
    total.input += part.input; total.cached += part.cached; total.output += part.output; total.cost += part.cost;
  }
  return total;
}
