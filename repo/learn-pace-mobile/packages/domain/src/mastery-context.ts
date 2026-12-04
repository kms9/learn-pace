export const HISTORY_TOKEN_BUDGET = 20_000;
export const SUMMARY_TARGET_TOKENS = 4_096;
export const SUMMARY_HARD_CAP_TOKENS = 6_144;
export const TRUNCATION_BACKOFF_SECONDS = 900;

export const masterySummaryFields = ["learner_state", "preferences", "open_items", "teaching_history", "source_anchors"] as const;
type SummaryField = typeof masterySummaryFields[number];
export interface SummaryNote { note: string; archive_ids: string[] }
export type MasteryCompressedSummary = Record<SummaryField, SummaryNote[]> & {
  version: 1; covered_digest: string; covered_archive_ids: string[];
};

export function masteryArchiveId(messageId: string): string { return `hs-tutor-${messageId}`; }
export function masteryArchiveMessageId(id: string): string | undefined {
  return /^hs-tutor-([^\s\u0000-\u001f]+)$/u.exec(id)?.[1];
}

export function estimateMasteryTokens(text: string): number {
  let quarters = 0;
  for (const character of text) quarters += /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff01-\uff60]/u.test(character) ? 4 : 1;
  return Math.ceil(quarters / 4);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function isArchiveList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((id: unknown) => typeof id === "string" && !!masteryArchiveMessageId(id))
    && new Set(value).size === value.length;
}
export function parseMasterySummary(text: string): MasteryCompressedSummary | undefined {
  if (!text || text.length > SUMMARY_HARD_CAP_TOKENS * 8 || estimateMasteryTokens(text) > SUMMARY_HARD_CAP_TOKENS) return;
  let data: unknown;
  try { data = JSON.parse(text); } catch { return; }
  if (!isRecord(data) || data.version !== 1 || typeof data.covered_digest !== "string" || !/^[0-9a-f]{16}$/.test(data.covered_digest)
      || !isArchiveList(data.covered_archive_ids) || !data.covered_archive_ids.length) return;
  const known = new Set(data.covered_archive_ids);
  const fields = new Map<SummaryField, SummaryNote[]>();
  for (const key of masterySummaryFields) {
    const values = data[key];
    if (!Array.isArray(values)) return;
    const notes: SummaryNote[] = [];
    for (const value of values) {
      if (!isRecord(value) || typeof value.note !== "string" || !value.note.trim() || !isArchiveList(value.archive_ids)
          || !value.archive_ids.length || !value.archive_ids.every(id => known.has(id))) return;
      notes.push({ note: value.note, archive_ids: value.archive_ids });
    }
    fields.set(key, notes);
  }
  return { version: 1, covered_digest: data.covered_digest, covered_archive_ids: data.covered_archive_ids,
    learner_state: fields.get("learner_state")!, preferences: fields.get("preferences")!, open_items: fields.get("open_items")!,
    teaching_history: fields.get("teaching_history")!, source_anchors: fields.get("source_anchors")! };
}

export interface MasteryHistoryMessage { id: string; role: "user" | "assistant"; content: string; userId?: string }
export interface MasteryExchange { user: MasteryHistoryMessage; reply: MasteryHistoryMessage; archiveId: string }
export function masteryExchanges(messages: readonly MasteryHistoryMessage[]): MasteryExchange[] {
  const users = new Map<string, MasteryHistoryMessage>();
  const exchanges = new Map<string, MasteryExchange>();
  for (const message of messages) {
    if (message.role === "user") users.set(message.id, message);
    else {
      const user = message.userId && users.get(message.userId);
      if (user) exchanges.set(user.id, { user, reply: message, archiveId: masteryArchiveId(message.id) });
    }
  }
  return [...exchanges.values()];
}

export function masteryHistoryWindow(exchanges: readonly MasteryExchange[], budget = HISTORY_TOKEN_BUDGET) {
  let remaining = budget;
  let start = exchanges.length;
  while (start > 0) {
    const { user, reply } = exchanges[start - 1]!;
    const cost = estimateMasteryTokens(user.content) + estimateMasteryTokens(reply.content) + 8;
    if (cost > remaining) break;
    remaining -= cost;
    start--;
  }
  return { archived: exchanges.slice(0, start), recent: exchanges.slice(start) };
}
