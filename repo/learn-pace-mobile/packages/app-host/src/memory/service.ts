import { randomBytes } from "@noble/hashes/utils";
import {
  getMemorySection,
  isMemoryEntryId,
  isMemoryLine,
  isValidMemoryReference,
  memoryEntries,
  memoryL3Slots,
  memorySettingsKey,
  memorySurfaces,
  newMemoryEntryId,
  newMemoryUlid,
  parseMemoryDoc,
  parseMemoryDocKey,
  parseMemorySettings,
  renderLineView,
  serializeMemoryDoc,
  type MemoryDocKey,
  type MemoryDocument,
  type MemoryL3Slot,
  type MemorySettings,
  type MemorySurface,
} from "@learn-pace/domain";
import type { AppStore, Clock, StoredMemoryDoc, StoredMemoryMeta } from "@learn-pace/infra";
import type { KnowledgeService } from "../extensions/knowledge/knowledge-service";
import { restoreGateFor } from "../restore-gate";
import { MemoryL1Adapters, MemoryWorkspace } from "./l1-adapters";
import { l2Evidence, l3Evidence, moduleFor, recordedSources, sourcesForRefs, memoryMeta, type L2Evidence } from "./evidence";
import { memoryDocTitle } from "./prompts";
import { appendMemoryQuery, MemoryRecall, normalizedMemoryText, type MemoryQueryInput } from "./recall";

export class MemoryError extends Error {}

export interface MemoryDocumentState {
  row: StoredMemoryDoc | null;
  meta: StoredMemoryMeta | null;
}

export type MemoryPreference = (
  | { op: "add"; text: string }
  | { op: "edit"; text: string; targetId: string }
) & { sessionId: string; turnId: string; reason?: string };

function sameKey(row: StoredMemoryDoc, key: MemoryDocKey) {
  return row.layer === key.layer && row.doc_key === key.docKey;
}

export class MemoryService {
  readonly workspace: MemoryWorkspace;
  readonly recall: MemoryRecall;
  private readonly gate;
  private readonly revision: number;
  private readonly locked = new Set<string>();

  constructor(private readonly store: AppStore, readonly clock: Clock, knowledge?: KnowledgeService,
    private readonly getRandomBytes: (length: number) => Uint8Array = randomBytes,
    private readonly onReset?: () => Promise<void>) {
    this.gate = restoreGateFor(store);
    this.revision = this.gate.revision;
    const adapters = new MemoryL1Adapters(store, knowledge);
    this.workspace = new MemoryWorkspace(store, adapters, (work) => this.transaction(work),
      () => clock.nowSeconds(), () => this.newUlid());
    this.recall = new MemoryRecall(store, clock, adapters, knowledge);
  }

  private idSource() {
    return { timestamp: Math.floor(this.clock.nowSeconds() * 1000), randomBytes: this.getRandomBytes };
  }

  newUlid() { return newMemoryUlid(this.idSource()); }
  newEntryId = () => newMemoryEntryId(this.idSource());

  private transaction<T>(work: (tx: AppStore) => Promise<T>) {
    return this.gate.writeAtRevision(this.revision, () => this.store.runInTransaction(work));
  }

  async lockDocument<T>(key: MemoryDocKey, work: () => Promise<T>): Promise<T> {
    this.assertCurrent();
    const id = `${key.layer}:${key.docKey}`;
    if (this.locked.has(id)) throw new MemoryError("这份记忆文档正在整理或保存。");
    this.locked.add(id);
    try { return await work(); }
    finally { this.locked.delete(id); }
  }

  assertCurrent() {
    if (this.revision !== this.gate.revision) throw new MemoryError("备份已恢复，请重新打开记忆工作台。");
  }

  async readSettings(): Promise<MemorySettings> {
    const raw = await this.store.readSetting(memorySettingsKey);
    try { return parseMemorySettings(raw ? JSON.parse(raw) : undefined); }
    catch { return parseMemorySettings(undefined); }
  }

  async saveSettings(input: unknown): Promise<MemorySettings> {
    const settings = parseMemorySettings(input);
    await this.transaction((tx) => tx.writeSetting(memorySettingsKey, JSON.stringify(settings)));
    return settings;
  }

  async readDocument(key: MemoryDocKey) {
    const row = await this.store.getMemoryDoc(key);
    const content = row?.content ?? "";
    const doc = parseMemoryDoc(content);
    if (!doc.title) doc.title = memoryDocTitle(key);
    return { key, content, doc, lines: renderLineView(doc), count: memoryEntries(doc).length, updatedAt: row?.updated_at };
  }

  async readState(key: MemoryDocKey): Promise<MemoryDocumentState> {
    const [row, meta] = await Promise.all([this.store.getMemoryDoc(key), this.store.getMemoryMeta(key)]);
    return { row, meta };
  }

  async readL2Evidence(surface: MemorySurface): Promise<L2Evidence> {
    const { row, meta } = await this.readState({ layer: "L2", docKey: surface });
    const doc = parseMemoryDoc(row?.content ?? "");
    return l2Evidence(surface, doc, await this.workspace.snapshot(surface), memoryMeta(meta));
  }

  readAllL2Evidence() {
    return Promise.all(memorySurfaces.map((surface) => this.readL2Evidence(surface)));
  }

  projectL3(slot: MemoryL3Slot, doc: MemoryDocument, meta: StoredMemoryMeta | null, sources: readonly L2Evidence[]) {
    return slot === "preferences" ? doc : l3Evidence(doc, sources, memoryMeta(meta), slot === "profile");
  }

  async writeState(key: MemoryDocKey, { row, meta }: MemoryDocumentState): Promise<void> {
    await this.transaction(async (tx) => {
      if (row) await tx.saveMemoryDoc(row);
      else await tx.deleteMemoryDoc(key);
      if (meta) await tx.saveMemoryMeta(meta);
      else await tx.deleteMemoryMeta(key);
    });
    if (!row) await this.onReset?.();
  }

  async saveRaw(key: MemoryDocKey, raw: string) {
    const doc = parseMemoryDoc(raw);
    const entries = memoryEntries(doc);
    const lines = raw.split(/\r\n|\r|\n/).map((line) => line.trim()).filter(Boolean);
    const valid = lines.every((line) => /^(?:#{1,2}\s+\S|[-]\s+\S|---$|\[\^.+\]:\s*\S)/.test(line));
    const ids = new Set(entries.map(({ id }) => id));
    const legacyL3Ref = (ref: string) => key.layer === "L3" && key.docKey !== "preferences" && isMemoryEntryId(ref);
    if (!valid || entries.length !== ids.size || entries.length !== lines.filter((line) => line.startsWith("- ")).length ||
        entries.some(({ text, refs }) => !isMemoryLine(text, 240) || !refs.length ||
          refs.some((ref) => !isValidMemoryReference(ref, key) && !legacyL3Ref(ref)))) {
      throw new MemoryError("请检查 Markdown 标题、条目锚点和来源脚注。每条记忆须为一行且不超过 240 字符。");
    }
    await this.lockDocument(key, async () => {
      const state = await this.readState(key);
      const row = this.documentRow(key, serializeMemoryDoc(doc));
      if (key.layer !== "L3" || key.docKey === "preferences") {
        await this.writeState(key, { meta: state.meta, row });
        return;
      }
      const sources = await this.readAllL2Evidence();
      const previous = parseMemoryDoc(state.row?.content ?? "");
      const saved = memoryMeta(state.meta);
      const known = new Map(memoryEntries(previous).map((entry) => [entry.id, entry]));
      const source_entities = Object.fromEntries(entries.map(({ id, refs }) => {
        const original = known.get(id);
        const prior = original ? recordedSources(saved, original, sources) : {};
        const groups = sourcesForRefs(refs, sources);
        for (const ref of refs) {
          const surface = moduleFor(ref, sources);
          if (surface && original?.refs.includes(ref)) groups[surface] = prior[surface] ?? [];
        }
        return [id, groups];
      }));
      delete saved.l2_evidence;
      const meta = { layer: key.layer, doc_key: key.docKey, updated_at: row.updated_at,
        meta_json: JSON.stringify({ ...saved, source_entities }) } satisfies StoredMemoryMeta;
      await this.writeState(key, { meta, row });
    });
    return this.readDocument(key);
  }

  documentRow(key: MemoryDocKey, content: string): StoredMemoryDoc {
    const fields = { content, updated_at: this.clock.nowSeconds() };
    return key.layer === "L2"
      ? { layer: key.layer, doc_key: key.docKey, ...fields }
      : { layer: key.layer, doc_key: key.docKey, ...fields };
  }

  async reset(key: MemoryDocKey) {
    return this.lockDocument(key, () => this.writeState(key, { row: null, meta: null }));
  }

  async documentCounts() {
    const docs = await this.store.listMemoryDocs();
    return docs.flatMap((row) => {
      const key = parseMemoryDocKey(row.layer, row.doc_key);
      return key ? [{ key, count: memoryEntries(parseMemoryDoc(row.content)).length }] : [];
    });
  }

  async overview() {
    const [surfaces, documents] = await Promise.all([
      Promise.all(memorySurfaces.map(async (surface) => ({ surface, ...await this.workspace.inspect(surface) }))),
      this.documentCounts(),
    ]);
    return {
      layers: {
        L1: surfaces.reduce((total, { entities }) => total + entities.length, 0),
        L2: documents.filter(({ key }) => key.layer === "L2").reduce((total, { count }) => total + count, 0),
        L3: documents.filter(({ key }) => key.layer === "L3").reduce((total, { count }) => total + count, 0),
      },
      pending: surfaces.reduce((total, { pending }) => total + pending.length, 0),
      documents,
    };
  }

  async readL3(selected: readonly MemoryL3Slot[] = memoryL3Slots) {
    const docs = await this.store.listMemoryDocs();
    const sources = selected.some((slot) => slot !== "preferences" && docs.some((row) => sameKey(row, { layer: "L3", docKey: slot })))
      ? await this.readAllL2Evidence() : [];
    return Promise.all(selected.map(async (slot) => {
      const row = docs.find((item) => sameKey(item, { layer: "L3", docKey: slot }));
      const content = row?.content ?? "";
      const doc = parseMemoryDoc(content);
      const meta = row && slot !== "preferences" ? await this.store.getMemoryMeta({ layer: "L3", docKey: slot }) : null;
      const visible = this.projectL3(slot, doc, meta, sources);
      const count = memoryEntries(visible).length;
      return { slot, content: count ? serializeMemoryDoc(visible).trim() : "", count };
    }));
  }

  async hasAnyL3Content() { return (await this.readL3()).some(({ count }) => count > 0); }

  async recordQuery(input: MemoryQueryInput) {
    await this.transaction((tx) => appendMemoryQuery(tx, this.clock, () => this.newUlid(), input));
  }

  async writePreference(input: MemoryPreference): Promise<{ entryId: string; alreadySaved: boolean }> {
    const key = { layer: "L3", docKey: "preferences" } as const;
    return this.lockDocument(key, () => this.transaction(async (tx) => {
      const row = await tx.getMemoryDoc(key);
      const doc = parseMemoryDoc(row?.content ?? "");
      doc.title ||= memoryDocTitle(key);
      const text = input.text;
      if (!isMemoryLine(text, 240)) throw new MemoryError("偏好必须为单行且长度为 1–240 字符。");
      const entries = memoryEntries(doc);
      const previous = input.op === "edit" ? entries.find(({ id }) => id === input.targetId) : undefined;
      if (input.op === "edit" && !previous) throw new MemoryError("找不到指定的偏好条目。");
      const duplicate = entries.find((entry) => normalizedMemoryText(entry.text) === normalizedMemoryText(text));
      if (duplicate) return { entryId: duplicate.id, alreadySaved: true };
      const traceId = `chat:${this.newUlid()}`;
      const refs = [...(previous?.refs ?? []), traceId];
      const entryId = previous?.id ?? this.newEntryId();
      if (previous) {
        previous.text = text.trim();
        previous.refs = refs;
      } else {
        const section = getMemorySection(doc, "显式偏好");
        section.entries.push({ id: entryId, section: section.name, text: text.trim(), refs });
      }
      await tx.appendMemoryTrace({
        trace_id: traceId, surface: "chat", kind: "preference_stated",
        payload_json: JSON.stringify({ text: text.trim(), op: input.op }),
        session_id: input.sessionId, turn_id: input.turnId, created_at: this.clock.nowSeconds(),
      });
      await tx.saveMemoryDoc(this.documentRow(key, serializeMemoryDoc(doc)));
      return { entryId, alreadySaved: false };
    }));
  }
}
