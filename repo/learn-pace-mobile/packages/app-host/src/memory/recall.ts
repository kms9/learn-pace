import { memorySurfaces, type MemorySurface } from "@learn-pace/domain";
import type { AppStore, Clock, StoredMessage } from "@learn-pace/infra";
import type { KnowledgeService } from "../extensions/knowledge/knowledge-service";
import { createProvenanceFilter, messageKnowledgeProvenances } from "../extensions/knowledge/provenance";
import { limitText } from "../chat-turns";
import type { MemoryL1Adapters } from "./l1-adapters";

export interface MemoryQuery {
  id: string;
  surface: "chat" | "kb";
  query: string;
  sessionId: string | null;
  turnId: string | null;
  createdAt: number;
}

export function traceQuery(payload: string): string {
  try {
    const parsed: unknown = JSON.parse(payload);
    if (typeof parsed === "object" && parsed !== null && "query" in parsed && typeof parsed.query === "string") {
      return parsed.query;
    }
  } catch { /* 跳过损坏的查询记录。 */ }
  return "";
}

export function normalizedMemoryText(text: string): string {
  return text.normalize("NFKC").replace(/\s/g, "").toLowerCase();
}

export type MemoryQueryInput = {
  bindingId?: string;
  connectionId?: string;
  surface: "chat" | "kb";
  query: string;
  sessionId: string | null;
  turnId: string | null;
};

export async function appendMemoryQuery(store: AppStore, clock: Clock, id: () => string, input: MemoryQueryInput) {
  const query = limitText(input.query.trim(), 2000);
  if (!query) return;
  await store.appendMemoryTrace({
    trace_id: `${input.surface}:${id()}`, surface: input.surface, kind: "query",
    payload_json: JSON.stringify({ query, binding_id: input.bindingId, connection_id: input.connectionId }), session_id: input.sessionId,
    turn_id: input.turnId, created_at: clock.nowSeconds(),
  });
}

function unique<T>(records: T[], key: (item: T) => string, limit: number): T[] {
  const seen = new Set<string>();
  return records.filter((record) => {
    const id = key(record);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  }).slice(0, Math.max(0, limit));
}

export class MemoryRecall {
  constructor(private readonly store: AppStore, private readonly clock: Clock, private readonly adapters: MemoryL1Adapters,
    private readonly knowledge?: KnowledgeService) {}

  async recent(days = 7, limit = 25, authorizedOnly = false) {
    const since = this.clock.nowSeconds() - Math.max(0, days) * 86400;
    const activity = (await Promise.all(memorySurfaces.map((surface) => this.adapters.activity(surface, authorizedOnly)))).flat()
      .filter(({ label, timestamp }) => timestamp >= since && label.trim())
      .sort((a, b) => b.timestamp - a.timestamp || a.id.localeCompare(b.id));
    return unique(activity, ({ surface, id }) => `${surface}:${id}`, limit);
  }

  async recentQueries(days = 7, limit = 25, surface?: Extract<MemorySurface, "chat" | "kb">): Promise<MemoryQuery[]> {
    const since = this.clock.nowSeconds() - Math.max(0, days) * 86400;
    const traces = await this.store.listMemoryTraces(surface, since);
    const available = new Map((await this.knowledge?.listAvailableBindings() ?? []).map(row => [row.binding_id, row]));
    const histories = new Map<string, StoredMessage[]>();
    const valid = await createProvenanceFilter(this.store, this.knowledge);
    const queries: MemoryQuery[] = [];
    for (const trace of traces) {
      const query = trace.kind === "query" ? traceQuery(trace.payload_json) : "";
      if (!query.trim()) continue;
      const { binding_id, connection_id } = JSON.parse(trace.payload_json);
      if (binding_id !== undefined) {
        const binding = available.get(binding_id);
        if (!binding || (connection_id !== undefined && binding.connection_id !== connection_id)) continue;
      } else if (trace.surface === "kb") {
        if (!trace.session_id || !trace.turn_id) continue;
        let messages = histories.get(trace.session_id);
        if (!messages) {
          messages = await this.store.listMessages(trace.session_id);
          histories.set(trace.session_id, messages);
        }
        const replies = messages.filter(row => row.turn_id === trace.turn_id && row.role === "assistant");
        if (!replies.length || !replies.every(row => messageKnowledgeProvenances(row).length && valid(row))) continue;
      }
      queries.push({
        id: trace.trace_id, surface: trace.surface, query, sessionId: trace.session_id,
        turnId: trace.turn_id, createdAt: trace.created_at,
      });
    }
    return unique(queries, (query) => `${query.surface}:${normalizedMemoryText(query.query)}`, limit);
  }
}
