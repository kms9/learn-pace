import { isMemoryEntryId, type MemoryDocKey, type MemoryEntryId } from "./ids";
import { isMemoryLine, isValidMemoryReference, memoryTextError } from "./guards";

export interface MemoryEntry {
  id: MemoryEntryId;
  section: string;
  text: string;
  refs: string[];
}

export interface MemorySection {
  name: string;
  entries: MemoryEntry[];
}

export interface MemoryDocument {
  title: string;
  sections: MemorySection[];
}

export type MemoryOp =
  | { op: "add"; section: string; text: string; refs: string[] }
  | { op: "edit"; target_id: string; new_text: string; new_refs: string[] }
  | { op: "delete"; target_id: string; reason: "contradicted" | "superseded" | "stale" | "low-signal" };

const definition = /^\[\^([^\]]+)\]:\s*(.*?)\s*$/;
const bulletAnchor = /^\s*-\s+(.+?)\s*<!--\s*(m_[^\s]+?)\s*-->\s*$/;
const legacyBullet = /^\s*-\s+(.*?)\s*\[\^(m_[^\s\]]+)\]\s*$/;
const trailingMarkers = /(\s*(?:\[\^\d+\]\s*,?\s*)+)$/;

export function parseMemoryDoc(markdown: string): MemoryDocument {
  const lines = markdown.split(/\r\n|\r|\n/);
  const refsByLabel = new Map<string, string[]>();
  for (const line of lines) {
    const [, label, value] = definition.exec(line) ?? [];
    if (label === undefined || value === undefined) continue;
    refsByLabel.set(label, isMemoryEntryId(label)
      ? value.split(",").map((ref) => ref.trim()).filter(Boolean)
      : [value].filter(Boolean));
  }

  const doc: MemoryDocument = { title: "", sections: [] };
  let section: MemorySection | undefined;
  for (const line of lines) {
    const title = /^#\s+(.+?)\s*$/.exec(line)?.[1];
    if (title && !doc.title) {
      doc.title = title.trim();
      continue;
    }
    const name = /^##\s+(.+?)\s*$/.exec(line)?.[1];
    if (name) {
      section = getMemorySection(doc, name.trim());
      continue;
    }
    if (!section) continue;

    const [, body, id] = bulletAnchor.exec(line) ?? [];
    if (body !== undefined && id && isMemoryEntryId(id)) {
      const marker = trailingMarkers.exec(body);
      const text = marker ? body.slice(0, marker.index) : body;
      const labels = Array.from((marker?.[0] ?? "").matchAll(/\[\^(\d+)\]/g), (match) => match[1] ?? "");
      const refs = [...new Set(labels.flatMap((label) => refsByLabel.get(label) ?? []))];
      section.entries.push({ id, section: section.name, text: text.trim(), refs });
      continue;
    }
    const [, legacyText, legacyId] = legacyBullet.exec(line) ?? [];
    if (legacyText !== undefined && legacyId && isMemoryEntryId(legacyId)) {
      const refs = [...new Set(refsByLabel.get(legacyId) ?? [])];
      section.entries.push({ id: legacyId, section: section.name, text: legacyText.trim(), refs });
    }
  }
  return doc;
}

export function serializeMemoryDoc(doc: MemoryDocument): string {
  const lines: string[] = [];
  const labels = new Map<string, number>();
  if (doc.title) lines.push(`# ${doc.title}`, "");
  for (const section of doc.sections) {
    if (!section.entries.length) continue;
    lines.push(`## ${section.name}`, "");
    for (const entry of section.entries) {
      const markers = [...new Set(entry.refs)].map((ref) => {
        const label = labels.get(ref) ?? labels.size + 1;
        labels.set(ref, label);
        return `[^${label}]`;
      });
      const citation = markers.length ? ` ${markers.join(", ")}` : "";
      lines.push(`- ${entry.text}${citation} <!--${entry.id}-->`);
    }
    lines.push("");
  }
  if (labels.size) {
    lines.push("---", "");
    for (const [ref, label] of labels) lines.push(`[^${label}]: ${ref}`);
  }
  const markdown = lines.join("\n").trimEnd();
  return markdown ? `${markdown}\n` : "";
}

export function memoryEntries(doc: MemoryDocument): MemoryEntry[] {
  return doc.sections.flatMap((section) => section.entries);
}

export function copyMemoryDoc(doc: MemoryDocument): MemoryDocument {
  return {
    title: doc.title,
    sections: doc.sections.map((section) => ({
      name: section.name,
      entries: section.entries.map((entry) => ({ ...entry, refs: [...entry.refs] })),
    })),
  };
}

export function getMemorySection(doc: MemoryDocument, name: string): MemorySection {
  const existing = doc.sections.find((section) => section.name === name);
  if (existing) return existing;
  const section: MemorySection = { name, entries: [] };
  doc.sections.push(section);
  return section;
}

export function applyMemoryOps(
  source: MemoryDocument,
  ops: readonly MemoryOp[],
  options: { newId: () => MemoryEntryId; key?: MemoryDocKey },
): { accepted: true; doc: MemoryDocument; addedIds: MemoryEntryId[] }
  | { accepted: false; doc: MemoryDocument; reason: string } {
  const doc = copyMemoryDoc(source);
  const addedIds: MemoryEntryId[] = [];
  const entries = new Map<string, MemoryEntry>(memoryEntries(doc).map((entry) => [entry.id, entry]));
  const touched = new Map<string, "edit" | "delete">();
  const reject = (reason: string) => ({ accepted: false as const, doc: source, reason });
  for (const op of ops) {
    if (op.op === "add") {
      if (!isMemoryLine(op.section, 80)) return reject("无效分区");
    } else {
      if (!entries.has(op.target_id)) return reject(`找不到条目 ${op.target_id}`);
      const previous = touched.get(op.target_id);
      if (previous && (previous === "delete" || op.op === "delete")) {
        return reject(`条目操作冲突：${op.target_id}`);
      }
      touched.set(op.target_id, op.op);
    }
    if (op.op === "delete") continue;
    const text = op.op === "add" ? op.text : op.new_text;
    const refs = op.op === "add" ? op.refs : op.new_refs;
    const error = memoryTextError(text);
    if (error) return reject(error);
    if (!refs.length || refs.some((ref) => !isValidMemoryReference(ref, options.key))) {
      return reject("条目需要合法的来源引用");
    }
  }

  for (const op of ops) {
    if (op.op === "add") {
      const id = options.newId();
      if (entries.has(id)) return reject(`记忆条目 ID 重复：${id}`);
      const section = getMemorySection(doc, op.section.trim());
      const entry = { id, section: section.name, text: op.text.trim(), refs: [...new Set(op.refs)] };
      section.entries.push(entry);
      entries.set(id, entry);
      addedIds.push(id);
    } else if (op.op === "edit") {
      const entry = entries.get(op.target_id);
      if (!entry) return reject(`找不到条目 ${op.target_id}`);
      entry.text = op.new_text.trim();
      entry.refs = [...new Set(op.new_refs)];
    }
  }
  doc.sections = doc.sections.filter((section) => {
    section.entries = section.entries.filter((entry) => touched.get(entry.id) !== "delete");
    return section.entries.length > 0;
  });
  return { accepted: true, doc, addedIds };
}
