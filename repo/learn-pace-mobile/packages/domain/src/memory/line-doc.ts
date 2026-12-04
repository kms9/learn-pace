import {
  copyMemoryDoc,
  getMemorySection,
  type MemoryDocument,
  type MemoryEntry,
} from "./document";
import { isMemoryLine, isValidMemoryReference, memoryTextError } from "./guards";
import type { MemoryDocKey, MemoryEntryId } from "./ids";

type LineContent =
  | { kind: "title" | "blank"; text: string }
  | { kind: "section"; text: string; section: string }
  | { kind: "bullet"; text: string; entry: MemoryEntry };

export type MemoryLine = LineContent & { number: number };

export type MemoryLineEdit =
  | { op: "replace"; line: number; new_text: string; refs: string[]; reason?: string }
  | { op: "delete"; line_start: number; line_end: number; reason?: string }
  | { op: "insert"; after_line: number; section?: string; text: string; refs: string[]; reason?: string };

export function renderLineView(doc: MemoryDocument): MemoryLine[] {
  const lines: MemoryLine[] = [];
  const add = (line: LineContent) => lines.push({ ...line, number: lines.length + 1 });
  if (doc.title) {
    add({ kind: "title", text: `# ${doc.title}` });
    add({ kind: "blank", text: "" });
  }
  for (const section of doc.sections) {
    if (!section.entries.length) continue;
    add({ kind: "section", text: `## ${section.name}`, section: section.name });
    for (const entry of section.entries) {
      add({ kind: "bullet", text: `- ${entry.text} [^${entry.id}]`, entry });
    }
    add({ kind: "blank", text: "" });
  }
  if (lines.at(-1)?.kind === "blank") lines.pop();
  return lines;
}

export function stripMemoryBullet(text: string): string {
  return text.replace(/^(?:[ \t]*[-*•][ \t]+)+/u, "");
}

function linePosition(edit: MemoryLineEdit): number {
  if (edit.op === "replace") return edit.line;
  if (edit.op === "insert") return edit.after_line;
  return edit.line_end;
}

export function applyLineEdits(
  source: MemoryDocument,
  edits: readonly MemoryLineEdit[],
  { view = renderLineView(source), allowInsert = true, newId, key }: {
    view?: readonly MemoryLine[];
    allowInsert?: boolean;
    newId: () => MemoryEntryId;
    key?: MemoryDocKey;
  },
): { doc: MemoryDocument; applied: MemoryLineEdit[]; editedIds: Map<MemoryLineEdit, MemoryEntryId>; rejected: { edit: MemoryLineEdit; reason: string }[] } {
  const doc = copyMemoryDoc(source);
  const applied: MemoryLineEdit[] = [];
  const editedIds = new Map<MemoryLineEdit, MemoryEntryId>();
  const rejected: { edit: MemoryLineEdit; reason: string }[] = [];
  const originals = new Map(view.map((line) => [line.number, line]));
  const entries = new Map<MemoryEntryId, { section: MemoryDocument["sections"][number]; entry: MemoryEntry }>();
  for (const section of doc.sections) {
    for (const entry of section.entries) entries.set(entry.id, { section, entry });
  }

  function apply(edit: MemoryLineEdit): string | undefined {
    if (edit.op === "delete") {
      if (!Number.isInteger(edit.line_start) || !Number.isInteger(edit.line_end)
        || edit.line_start < 1 || edit.line_end < edit.line_start || edit.line_end > view.length) {
        return "删除行范围无效";
      }
      let count = 0;
      for (let number = edit.line_start; number <= edit.line_end; number++) {
        const line = originals.get(number);
        if (line?.kind !== "bullet") continue;
        const target = entries.get(line.entry.id);
        if (!target) continue;
        target.section.entries = target.section.entries.filter((entry) => entry.id !== target.entry.id);
        entries.delete(target.entry.id);
        count++;
      }
      return count ? undefined : "删除范围无可编辑条目";
    }

    if (edit.op === "insert" && !allowInsert) return "本次整理禁止插入条目";
    const text = stripMemoryBullet(edit.op === "replace" ? edit.new_text : edit.text);
    const error = memoryTextError(text, key);
    if (error) return error;
    if (!edit.refs.length || edit.refs.some((ref) => !isValidMemoryReference(ref, key))) {
      return "条目需要合法的来源引用";
    }
    const refs = [...new Set(edit.refs)];
    const line = originals.get(linePosition(edit));
    const target = line?.kind === "bullet" ? entries.get(line.entry.id) : undefined;
    if (edit.op === "replace") {
      if (!target) return "替换行未指向现有条目";
      target.entry.text = text.trim();
      target.entry.refs = refs;
      editedIds.set(edit, target.entry.id);
      return;
    }

    if (!line && edit.after_line !== 0) return "插入行号超出范围";
    const name = edit.section ?? (line?.kind === "bullet" ? line.entry.section : line?.kind === "section" ? line.section : "");
    if (!isMemoryLine(name, 80)) return "插入需要合法分区";
    const id = newId();
    if (entries.has(id)) return "插入的条目 ID 重复";
    const section = target?.section.name === name.trim() ? target.section : getMemorySection(doc, name.trim());
    const entry = { id, section: section.name, text: text.trim(), refs };
    const index = target?.section === section ? section.entries.indexOf(target.entry) + 1 : section.entries.length;
    section.entries.splice(index, 0, entry);
    editedIds.set(edit, entry.id);
    entries.set(id, { section, entry });
  }

  for (const edit of [...edits].sort((a, b) => linePosition(b) - linePosition(a))) {
    const reason = apply(edit);
    if (reason) rejected.push({ edit, reason });
    else applied.push(edit);
  }
  doc.sections = doc.sections.filter((section) => section.entries.length);
  return { doc, applied, editedIds, rejected };
}
