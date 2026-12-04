import { parseMemoryDoc } from "./document";
import type { MemoryL3Slot } from "./ids";

const slotOrder = ["preferences", "scope", "profile", "recent"] as const;
const placeholders = new Set(["新对话", "新建对话", "新问答", "未命名", "无标题", "new chat", "new conversation", "untitled", "untitled draft"]);
export const maxSuggestionMaterialChars = 6000;
export const memorySuggestionsKey = "memory-starter-suggestions";
export type MemorySuggestion = { title: string; prompt: string; source_hint: string };

export function suggestionTopics(values: readonly string[]): string[] {
  const seen = new Set<string>();
  return values.flatMap(value => {
    const label = value.trim().replace(/\s+/gu, " ").slice(0, 240);
    const key = label.normalize("NFKC").toLowerCase();
    if (key.length < 3 || placeholders.has(key) || seen.has(key)) return [];
    seen.add(key);
    return [label];
  });
}

export function suggestionL3Text(docs: readonly { slot: MemoryL3Slot; content: string }[]): string {
  let text = "";
  for (const [index, slot] of slotOrder.entries()) {
    const doc = parseMemoryDoc(docs.find(item => item.slot === slot)?.content ?? "");
    const limit = (index + 1) * maxSuggestionMaterialChars / slotOrder.length;
    let firstSection = true;
    for (const section of doc.sections) {
      let first = true;
      for (const entry of section.entries) {
        const heading = (firstSection ? (text ? "\n\n" : "") + "## " + (doc.title || slot) + "\n" : "") +
          (first ? "### " + section.name + "\n" : "");
        const line = heading + "- " + entry.text.replace(/\s+/gu, " ").trim() + "\n";
        if (text.length + line.length > limit) break;
        text += line;
        firstSection = false;
        first = false;
      }
    }
  }
  return text.trimEnd();
}

function suggestionField(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return trimmed.length <= max && !/[\r\n]/u.test(trimmed) ? trimmed : "";
}

export function parseMemorySuggestions(raw: string): MemorySuggestion[] {
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object" || !("items" in data) || !Array.isArray(data.items) ||
        data.items.length < 1 || data.items.length > 3) return [];
    const items: MemorySuggestion[] = [];
    for (const row of data.items as unknown[]) {
      if (!row || typeof row !== "object" || !("title" in row) || !("prompt" in row) || !("source_hint" in row)) continue;
      const title = suggestionField(row.title, 95);
      const prompt = suggestionField(row.prompt, 120);
      const source_hint = suggestionField(row.source_hint, 120);
      if (!title || !prompt || !source_hint || items.some(item => item.prompt === prompt)) continue;
      items.push({ title, prompt, source_hint });
    }
    return items;
  } catch { return []; }
}
