import {
  isMemoryLine,
  isValidMemoryReference,
  memoryTextError,
  stripMemoryBullet,
  type MemoryDocKey,
  type MemoryLine,
  type MemoryLineEdit,
  type MemorySettings,
} from "@learn-pace/domain";
import { MemoryError } from "./service";
import { normalizedMemoryText } from "./recall";
import { hasProfileSources } from "./evidence";

export function modelItems(text: string, property: "facts" | "edits"): unknown[] {
  const json = text.trim().replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i, "$1");
  try {
    const result: unknown = JSON.parse(json);
    const items = asRecord(result)[property];
    if (Array.isArray(items)) return items;
  } catch { /* 统一报告输出结构错误。 */ }
  throw new MemoryError(`模型未返回有效的 ${property} JSON 列表。`);
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value)) : {};
}

export function checkRefs(
  input: unknown,
  allowed: ReadonlySet<string>,
  key: MemoryDocKey,
  settings: MemorySettings["reference"],
  implicit: readonly string[],
): string[] | undefined {
  if (input !== undefined && (!Array.isArray(input) || input.some((ref) => typeof ref !== "string"))) return;
  const requested: string[] = Array.isArray(input)
    ? input.map((value: string) => value.trim().replace(/^[`[({<^]+|[`\])}>]+$/g, "")) : [];
  const valid = (ref: string) => allowed.has(ref) && isValidMemoryReference(ref, key);
  const refs = [...new Set(requested.filter(valid))];
  if (!settings.drop_invalid_refs && requested.some((ref) => !valid(ref))) return;
  const sufficient = (items: string[]) => key.docKey === "profile" ? hasProfileSources(items) : items.length > 0;
  if (refs.length) return sufficient(refs) ? refs : undefined;
  if (!settings.enforce_required) {
    const fallback = [...new Set(implicit.filter(valid))];
    if (sufficient(fallback)) return fallback;
  }
}

function editPosition(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

type Bullet = Extract<MemoryLine, { kind: "bullet" }>;

export function isBullet(line: MemoryLine): line is Bullet { return line.kind === "bullet"; }

export function modelEdits(
  items: unknown[],
  view: readonly MemoryLine[],
  bullets: readonly Bullet[],
  { key, allowed, settings, dedup, report, accept, onMerge }: {
    key: MemoryDocKey;
    allowed: ReadonlySet<string>;
    settings: MemorySettings["reference"];
    dedup: boolean;
    report: (reason: string) => void;
    accept: (edit: MemoryLineEdit, ids: unknown) => boolean;
    onMerge: (receiver: Bullet, removed: Bullet[]) => void;
  },
): MemoryLineEdit[] {
  const visible = new Map(bullets.map((line) => [line.number, line]));
  const edits: MemoryLineEdit[] = [];
  const failed = new Set<number>();
  for (const item of items) {
    const edit = asRecord(item);
    const reason = typeof edit.reason === "string" ? edit.reason : undefined;
    if (edit.op === "delete") {
      const { line_start, line_end } = edit;
      if (!editPosition(line_start) || !editPosition(line_end) || line_start < 1 || line_end > view.length || line_end < line_start) {
        report("删除范围无效。");
        continue;
      }
      const covered = view.slice(line_start - 1, line_end).filter(isBullet);
      if (!covered.length || covered.some(({ number }) => !visible.has(number))) {
        report("删除范围包含本轮不可编辑的行。");
        continue;
      }
      edits.push({ op: "delete", line_start, line_end, reason });
      continue;
    }
    if (edit.op !== "replace" && edit.op !== "insert") {
      report("未知的行编辑操作。");
      continue;
    }
    if (edit.op === "insert" && dedup) {
      report("去重禁止插入条目。");
      continue;
    }
    const position = edit.op === "replace" ? edit.line : edit.after_line;
    const raw = edit.op === "replace" ? edit.new_text : edit.text;
    if (!editPosition(position) || !visible.has(position) || typeof raw !== "string") {
      if (edit.op === "replace" && editPosition(position)) failed.add(position);
      report("行号或条目文本无效。");
      continue;
    }
    const text = stripMemoryBullet(raw);
    const error = memoryTextError(text, key);
    const existing = visible.get(position)?.entry.refs ?? [];
    const refs = checkRefs(edit.refs, allowed, key, settings, existing);
    if (error || !refs) {
      if (edit.op === "replace") failed.add(position);
      report(error ?? "条目缺少本轮可用的合法引用。");
      continue;
    }
    const section = typeof edit.section === "string" && isMemoryLine(edit.section, 80) ? edit.section : undefined;
    const parsed: MemoryLineEdit = edit.op === "replace" ? { op: "replace", line: position, new_text: text, refs, reason }
      : { op: "insert", after_line: position, text, section, refs, reason };
    if (accept(parsed, edit.evidence_ids)) edits.push(parsed);
    else if (edit.op === "replace") failed.add(position);
  }
  if (!dedup) return edits;
  const replacements = new Map(edits.flatMap((edit) => edit.op === "replace" ? [[edit.line, edit] as const] : []));
  const deleted = new Set(edits.flatMap((edit) => edit.op === "delete"
    ? bullets.filter(({ number }) => number >= edit.line_start && number <= edit.line_end).map(({ number }) => number)
    : []));
  for (const [line, edit] of replacements) {
    const existing = visible.get(line)?.entry.refs ?? [];
    edit.refs = [...new Set([...existing.filter((ref) => allowed.has(ref)), ...edit.refs])];
  }
  const kept = edits.filter((edit) => {
    if (edit.op !== "delete") return true;
    const receiverNumber = /(?:合并到\s*(?:第|L)?\s*|merge(?:d)?\s+into\s+L?\s*)(\d+)/i.exec(edit.reason ?? "")?.[1];
    const receiverLine = receiverNumber ? Number(receiverNumber)
      : replacements.size === 1 && /合并|重复|duplicate|merge/i.test(edit.reason ?? "")
        ? replacements.keys().next().value : undefined;
    const receiver = receiverLine === undefined || deleted.has(receiverLine) ? undefined : visible.get(receiverLine);
    const merged = bullets.filter(({ number }) => number >= edit.line_start && number <= edit.line_end);
    const receivers = new Map<Bullet, Bullet[]>();
    if (receiverLine !== undefined) {
      if (!receiver) { report("合并缺少有效的保留行。"); return false; }
      receivers.set(receiver, merged);
    } else {
      for (const removed of merged) {
        const survivor = bullets.find(({ number, entry }) => !deleted.has(number) &&
          normalizedMemoryText(entry.text) === normalizedMemoryText(removed.entry.text));
        if (!survivor) {
          if (/合并|重复|duplicate|merge/i.test(edit.reason ?? "")) {
            report("无法确认重复条目的保留行。");
            return false;
          }
          continue;
        }
        receivers.set(survivor, [...receivers.get(survivor) ?? [], removed]);
      }
    }
    const merges = [...receivers].map(([line, removed]) => {
      const replacement = replacements.get(line.number);
      const text = replacement?.new_text ?? line.entry.text;
      const refs = [...new Set([...(replacement?.refs ?? line.entry.refs), ...removed.flatMap(({ entry }) => entry.refs)])];
      return { line, removed, replacement, text, refs };
    });
    if (merges.some(({ line, text, refs }) => failed.has(line.number) || memoryTextError(text, key) ||
        refs.some((ref) => !allowed.has(ref) || !isValidMemoryReference(ref, key)))) {
      report("保留行或来源无效，取消对应删除。");
      return false;
    }
    for (const { line, removed, replacement, text, refs } of merges) {
      if (replacement) replacement.refs = refs;
      else replacements.set(line.number, { op: "replace", line: line.number, new_text: text, refs });
      onMerge(line, removed);
    }
    return true;
  });
  const replacementsInOutput = new Set(edits.flatMap((edit) => edit.op === "replace" ? [edit.line] : []));
  return [...kept, ...[...replacements.values()].filter((edit) => !replacementsInOutput.has(edit.line))];
}
