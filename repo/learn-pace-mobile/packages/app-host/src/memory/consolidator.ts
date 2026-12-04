import {
  applyLineEdits,
  applyMemoryOps,
  chunkWithBoundary,
  clampMemoryNumber,
  memoryEntries,
  memorySurfaces,
  memoryTextError,
  parseMemoryDoc,
  renderLineView,
  serializeMemoryDoc,
  type MemoryDocKey,
  type MemoryLineEdit,
  type MemoryDocument,
  type MemorySettings,
  type MemoryOp,
} from "@learn-pace/domain";
import { requestModelId, streamTextCompletion, type TextCompletionRequest } from "@learn-pace/runtime";
import { asRecord, checkRefs, isBullet, modelEdits, modelItems } from "./curation-edits";
import { candidateSources, evidenceRecord, hasProfileSources, l2Evidence, mergeSources, moduleFor, recordedSources, selectEvidence, memoryMeta, type SourceEntities, type L2Evidence } from "./evidence";
import { memoryFingerprint, type MemoryEntity } from "./l1-adapters";
import { curationInstructions, memoryDocTitle, memoryPromptGuidance } from "./prompts";
import { normalizedMemoryText } from "./recall";
import { MemoryError, type MemoryDocumentState, type MemoryService } from "./service";

export type MemoryRunMode = "update" | "audit" | "dedup" | "merge";
type ModelStage = Exclude<MemoryRunMode, "merge">;

export type MemoryRunEvent =
  | { type: "started"; mode: MemoryRunMode; modelId?: string }
  | { type: "stage"; stage: MemoryRunMode; done: number; total: number }
  | { type: "input"; modelId?: string; round: number; stage: ModelStage; instructions: string; prompt: string }
  | { type: "delta"; round: number; delta: string }
  | { type: "filtered"; reason: string }
  | { type: "saved"; undoCount: number }
  | { type: "finished"; status: "completed" | "cancelled" }
  | { type: "failed"; message: string };

export type MemoryTextCompletion = (
  request: Pick<TextCompletionRequest, "instructions" | "prompt" | "signal"> & { config?: TextCompletionRequest["config"] },
  onDelta: (delta: string) => void,
) => Promise<string>;

export type MemoryModelSelection = { modelId: string; label?: string };
export type RunOptions = { budget?: number; iterations?: number; modelOverride?: MemoryModelSelection };
type Session = {
  model?: TextCompletionRequest["config"];
  controller: AbortController;
  settings: MemorySettings;
  key: MemoryDocKey;
  state: MemoryDocumentState;
  emit: (event: MemoryRunEvent) => void;
  answer: (stage: ModelStage, prompt: string) => Promise<string>;
  save: (content: string, meta?: string) => Promise<boolean>;
};
type UpdateSource = { ref: string; cursorKey: string; fingerprint: string; content: string; entities: string[] };
type Cursor = Map<string, string>;
type CurationEvidence = { entities: MemoryEntity[]; l2: L2Evidence[] };

const keyId = ({ layer, docKey }: MemoryDocKey) => `${layer}:${docKey}`;
const silent = () => {};

function defaultDoc(key: MemoryDocKey, state: MemoryDocumentState) {
  const doc = parseMemoryDoc(state.row?.content ?? "");
  doc.title ||= memoryDocTitle(key);
  return doc;
}

function readCursor({ row, meta }: MemoryDocumentState, key: MemoryDocKey): Cursor {
  const cursor: Cursor = new Map();
  if (!row || !meta) return cursor;
  try {
    const saved = asRecord(JSON.parse(meta.meta_json));
    if (saved.version !== 2) return cursor;
    const read = (items: unknown, prefix = "") => {
      for (const [id, fingerprint] of Object.entries(asRecord(items))) {
        if (typeof fingerprint === "string") cursor.set(prefix + id, fingerprint);
      }
    };
    if (key.layer === "L2") read(saved.seen_entity_fingerprints);
    else for (const surface of memorySurfaces) {
      read(asRecord(saved.seen_l2_entry_fingerprints)[surface], `${surface}:`);
    }
  } catch { /* 游标损坏时按未整理处理。 */ }
  return cursor;
}

function cursorMeta(key: MemoryDocKey, cursor: Cursor, now: number) {
  const fingerprints = key.layer === "L2"
    ? { seen_entity_fingerprints: Object.fromEntries(cursor) }
    : { seen_l2_entry_fingerprints: Object.fromEntries(memorySurfaces.map((surface) => [
      surface,
      Object.fromEntries([...cursor].filter(([id]) => id.startsWith(`${surface}:`))
        .map(([id, fingerprint]) => [id.slice(surface.length + 1), fingerprint])),
    ])) };
  return { version: 2, ...fingerprints, last_update_at: now };
}

function budgetFor(mode: "update" | "audit", { key, settings }: Session, options: RunOptions) {
  const fallback = key.layer === "L2" ? settings[mode].l2_budget : settings[mode].l3_budget;
  return clampMemoryNumber(options.budget, { min: 1, max: 200, fallback });
}

function visibleLine(line: ReturnType<typeof renderLineView>[number]): string {
  return `${line.number}: ${line.text}${line.kind === "bullet" ? ` | refs=${JSON.stringify(line.entry.refs)}` : ""}`;
}

export class MemoryRunController {
  private readonly active = new Map<string, AbortController>();
  private readonly checkpoints = new Map<string, { before: MemoryDocumentState; after: MemoryDocumentState }[]>();
  private readonly history = new Map<string, MemoryRunEvent[]>();
  private readonly listeners = new Map<string, Set<(event: MemoryRunEvent) => void>>();

  constructor(private readonly memory: MemoryService, private readonly complete: MemoryTextCompletion,
    private readonly selectModel?: (modelId?: string) => Promise<TextCompletionRequest["config"] | null>) {}

  running(key: MemoryDocKey) { return this.active.has(keyId(key)); }
  undoCount(key: MemoryDocKey) { return this.checkpoints.get(keyId(key))?.length ?? 0; }
  cancel(key: MemoryDocKey) { this.active.get(keyId(key))?.abort(); }

  subscribe(key: MemoryDocKey, listener: (event: MemoryRunEvent) => void): () => void {
    const id = keyId(key);
    const listeners = this.listeners.get(id) ?? new Set();
    listeners.add(listener);
    this.listeners.set(id, listeners);
    for (const event of this.history.get(id) ?? []) listener(event);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) this.listeners.delete(id);
    };
  }

  invalidate() {
    for (const controller of this.active.values()) controller.abort();
    this.active.clear();
    this.checkpoints.clear();
    this.history.clear();
  }

  async undo(key: MemoryDocKey): Promise<boolean> {
    return this.memory.lockDocument(key, async () => {
      const stack = this.checkpoints.get(keyId(key));
      const latest = stack?.at(-1);
      if (!latest) return false;
      const current = await this.memory.readState(key);
      if (current.row?.content !== latest.after.row?.content || current.meta?.meta_json !== latest.after.meta?.meta_json) {
        this.checkpoints.delete(keyId(key));
        throw new MemoryError("文档在整理后已修改，旧撤销记录已清除。");
      }
      await this.memory.writeState(key, latest.before);
      stack?.pop();
      return true;
    });
  }

  async reset(key: MemoryDocKey): Promise<void> {
    await this.memory.lockDocument(key, async () => {
      await this.memory.writeState(key, { row: null, meta: null });
      this.checkpoints.delete(keyId(key));
      this.history.delete(keyId(key));
    });
  }

  async run(key: MemoryDocKey, mode: MemoryRunMode, options: RunOptions = {}, onEvent: (event: MemoryRunEvent) => void = silent) {
    if (key.layer === "L3" && key.docKey === "preferences" && (mode === "update" || mode === "audit")) {
      throw new MemoryError("显式偏好由学习者提供，只支持去重和归并。");
    }
    const id = keyId(key);
    const emit = (event: MemoryRunEvent) => {
      if (this.active.has(id)) this.history.get(id)?.push(event);
      for (const notify of [onEvent, ...this.listeners.get(id) ?? []]) {
        try { notify(event); }
        catch { /* 视图观察器的异常不会改变已提交的整理结果。 */ }
      }
    };
    return this.memory.lockDocument(key, async () => {
      const controller = new AbortController();
      this.active.set(id, controller);
      this.history.set(id, []);
      try {
        const model = mode === "merge" ? undefined : await this.selectModel?.(options.modelOverride?.modelId);
        if (mode !== "merge" && ((this.selectModel && !model) || (options.modelOverride && model?.model !== options.modelOverride.modelId)))
          throw new MemoryError("本次选择的模型不可用，请检查模型服务设置。");
        emit({ type: "started", mode, modelId: model ? requestModelId(model) : undefined });
        const [settings, state] = await Promise.all([this.memory.readSettings(), this.memory.readState(key)]);
        const session: Session = {
          key, settings, state, controller, emit, model: model ?? undefined,
          answer: (stage, prompt) => this.request(session, stage, prompt, ++round),
          save: (content, meta) => this.save(session, content, meta),
        };
        let round = 0;
        let merge = mode === "merge";
        if (mode === "update") {
          const added = await this.update(session, options);
          const dedup = added && settings.dedup.auto_after_update;
          if (dedup) await this.dedup(session, options);
          merge = settings.merge.auto_after_update || (dedup && settings.merge.auto_after_dedup);
        } else if (mode === "audit") {
          await this.audit(session, options);
          merge = settings.merge.auto_after_audit;
        } else if (mode === "dedup") {
          await this.dedup(session, options);
          merge = settings.merge.auto_after_dedup;
        }
        controller.signal.throwIfAborted();
        if (merge) await this.merge(session);
        emit({ type: "finished", status: "completed" });
        return "completed" as const;
      } catch (error) {
        if (controller.signal.aborted) {
          emit({ type: "finished", status: "cancelled" });
          return "cancelled" as const;
        }
        emit({ type: "failed", message: error instanceof MemoryError ? error.message : "记忆整理失败，请检查网络和模型配置后重试。" });
        throw error;
      } finally {
        if (this.active.get(id) === controller) this.active.delete(id);
      }
    });
  }

  private async request(session: Session, stage: ModelStage, prompt: string, round: number) {
    const signal = session.controller.signal;
    signal.throwIfAborted();
    const today = new Date(this.memory.clock.nowSeconds() * 1000).toISOString().slice(0, 10);
    const instructions = curationInstructions(stage, session.key, today);
    session.emit({ type: "input", round, stage, instructions, prompt, modelId: session.model ? requestModelId(session.model) : undefined });
    const answer = await this.complete({ signal, instructions, prompt, config: session.model }, (delta) => {
      if (!signal.aborted) session.emit({ type: "delta", round, delta });
    });
    signal.throwIfAborted();
    return answer;
  }

  private async save(session: Session, content: string, nextMeta?: string): Promise<boolean> {
    session.controller.signal.throwIfAborted();
    this.memory.assertCurrent();
    const previous = session.state;
    const row = previous.row?.content === content ? previous.row : this.memory.documentRow(session.key, content);
    const { content: _content, ...metaFields } = row;
    const meta = nextMeta === undefined || nextMeta === previous.meta?.meta_json
      ? previous.meta
      : { ...metaFields, updated_at: this.memory.clock.nowSeconds(), meta_json: nextMeta };
    if (row === previous.row && meta === previous.meta) return false;
    const next: MemoryDocumentState = { row, meta };
    await this.memory.writeState(session.key, next);
    this.memory.assertCurrent();
    session.state = next;
    const id = keyId(session.key);
    const stack = this.checkpoints.get(id) ?? [];
    stack.push({ before: previous, after: next });
    this.checkpoints.set(id, stack);
    session.emit({ type: "saved", undoCount: stack.length });
    return true;
  }

  private async evidenceFor(key: MemoryDocKey): Promise<CurationEvidence> {
    if (key.layer === "L2") return { entities: await this.memory.workspace.snapshot(key.docKey), l2: [] };
    return { entities: [], l2: key.docKey === "preferences" ? [] : await this.memory.readAllL2Evidence() };
  }

  private modelDoc(session: Session, doc: MemoryDocument, evidence: CurationEvidence) {
    const { key, state } = session;
    return key.layer === "L2"
      ? l2Evidence(key.docKey, doc, evidence.entities, memoryMeta(state.meta)).doc
      : this.memory.projectL3(key.docKey, doc, state.meta, evidence.l2);
  }

  private async answerWithEvidence(session: Session, stage: ModelStage, prompt: string, evidence: CurationEvidence) {
    const signature = ({ entities, l2 }: CurationEvidence) => memoryFingerprint([
      entities.map(({ id, fingerprint, restricted, choiceEvidence }) => [id, fingerprint, restricted, choiceEvidence]),
      l2.map(({ surface, fingerprints, complete, entities }) => [surface, fingerprints, complete,
        [...entities.values()].map(({ id, fingerprint }) => [id, fingerprint])]),
    ]);
    const expected = signature(evidence);
    const validate = async () => {
      if (signature(await this.evidenceFor(session.key)) !== expected) {
        throw new MemoryError("记忆来源已变化，请重新运行整理。");
      }
    };
    await validate();
    const answer = await session.answer(stage, prompt);
    await validate();
    return answer;
  }

  private async saveCuration(
    session: Session, previous: MemoryDocument, next: MemoryDocument, evidence: CurationEvidence,
    cursor?: Cursor, attribution: ReadonlyMap<string, SourceEntities> = new Map(),
  ) {
    const entries = memoryEntries(next);
    const originals = new Map(memoryEntries(previous).map((entry) => [entry.id, entry]));
    const meta = memoryMeta(session.state.meta);
    if (cursor) Object.assign(meta, cursorMeta(session.key, cursor, this.memory.clock.nowSeconds()));
    if (session.key.docKey === "quiz") {
      const known = evidenceRecord(meta.choice_evidence);
      const choices = new Map(evidence.entities.filter(({ choiceEvidence }) => choiceEvidence)
        .map(({ id, fingerprint }) => [`quiz:${id}`, fingerprint]));
      const verified = entries.flatMap(({ id, refs }) => {
        const previousRefs = originals.get(id)?.refs ?? [];
        const recorded = evidenceRecord(known[id]);
        const pins = refs.flatMap((ref) => {
          const fingerprint = choices.get(ref);
          return fingerprint && (!previousRefs.includes(ref) || recorded[ref] === fingerprint) ? [[ref, fingerprint]] : [];
        });
        return pins.length ? [[id, Object.fromEntries(pins)]] : [];
      });
      if (verified.length || Object.hasOwn(meta, "choice_evidence")) meta.choice_evidence = Object.fromEntries(verified);
    } else if (session.key.layer === "L3" && session.key.docKey !== "preferences") {
      meta.source_entities = Object.fromEntries(entries.map((entry) => {
        const original = originals.get(entry.id);
        const dependencies = attribution.get(entry.id) ?? (original ? recordedSources(meta, original, evidence.l2) : {});
        const modules = new Set(entry.refs.map((ref) => moduleFor(ref, evidence.l2)));
        return [entry.id, Object.fromEntries(Object.entries(dependencies).filter(([surface]) => modules.has(surface)))];
      }));
      delete meta.l2_evidence;
    }
    const serialized = Object.keys(meta).length ? JSON.stringify(meta) : undefined;
    return session.save(serializeMemoryDoc(next), serialized);
  }

  private sources(key: MemoryDocKey, evidence: CurationEvidence): UpdateSource[] {
    if (key.layer === "L2") {
      return evidence.entities.filter(({ restricted }) => !restricted).map((entity) => {
        const ref = `${key.docKey}:${entity.id}`;
        return {
          ref, cursorKey: ref, fingerprint: entity.fingerprint, entities: [ref],
          content: `=== @entity ${ref} ===\n${entity.label} · ${new Date(entity.timestamp * 1000).toISOString()}\n\n${entity.memoryContent ?? entity.content}`,
        };
      });
    }
    return evidence.l2.flatMap(({ surface, doc, fingerprints, entities }) => memoryEntries(doc).map((entry) => {
      const cursorKey = `${surface}:${entry.id}`;
      const dates = entry.refs.flatMap((ref) => {
        const timestamp = entities.get(ref)?.timestamp;
        return timestamp === undefined ? [] : [timestamp];
      });
      const activity = key.docKey === "recent" && dates.length
        ? " · 原始活动日期 " + new Date(Math.max(...dates) * 1000).toISOString().slice(0, 10) : "";
      return {
        entities: entry.refs, ref: surface, cursorKey, fingerprint: fingerprints[cursorKey]!,
        content: `### surface: ${surface}\n- [${entry.section}${activity}] ${entry.text}`,
      };
    }));
  }

  private async update(session: Session, options: RunOptions): Promise<boolean> {
    const { key, settings, controller, emit } = session;
    const cursor = readCursor(session.state, key);
    const evidence = await this.evidenceFor(key);
    const available = this.sources(key, evidence);
    const profile = key.docKey === "profile";
    if (profile && !hasProfileSources(available.map(({ ref }) => ref))) return false;
    const sources = available.filter(({ cursorKey, fingerprint }) => cursor.get(cursorKey) !== fingerprint);
    if (!sources.length) return false;
    let offset = 0;
    const indexed = sources.map((source) => {
      const start = offset;
      const end = start + source.content.length;
      offset = end + 2;
      return { source, start, end };
    });
    const chunks = chunkWithBoundary(sources.map(({ content }) => content).join("\n\n"), {
      budget: budgetFor("update", session, options),
      boundary: settings.chunking.boundary, overlapRatio: settings.chunking.overlap_ratio,
      minChunkChars: settings.chunking.min_chunk_chars, maxChunkChars: settings.chunking.max_chunk_chars,
    });
    const work = chunks.map((chunk) => ({
      chunk, sources: indexed.filter(({ start, end }) => start < chunk.end && end > chunk.start).map(({ source }) => source),
    }));
    const lastChunk = new Map<string, number>();
    for (const { chunk, sources: local } of work) for (const source of local) lastChunk.set(source.cursorKey, chunk.index);
    const failed = new Set<string>();
    let added = false;
    for (const { chunk, sources: local } of work) {
      controller.signal.throwIfAborted();
      emit({ type: "stage", stage: "update", done: chunk.index, total: work.length });
      const doc = defaultDoc(key, session.state);
      const visible = this.modelDoc(session, doc, evidence);
      const allowed = new Set(local.map(({ ref }) => ref));
      const supporting = profile ? memorySurfaces.flatMap((surface) => {
        if (allowed.has(surface)) return [];
        const entries = available.filter(({ ref }) => ref === surface);
        if (!entries.length) return [];
        allowed.add(surface);
        return entries.slice(-Math.max(1, Math.floor(settings.chunking.max_chunk_chars / 300)));
      }) : [];
      const candidates = [...local, ...supporting];
      const labeled = (source: UpdateSource) => `[E${candidates.indexOf(source) + 1}] ${source.content}`;
      const input = JSON.stringify({
        已有记忆: memoryEntries(visible).length ? serializeMemoryDoc(visible) : "",
        可引用来源: [...allowed],
        分块: `${chunk.index + 1}/${work.length}`,
        学习材料: key.layer === "L3" ? local.map(labeled).join("\n\n") : chunk.text,
        ...(supporting.length ? { 补充来源: supporting.map(labeled).join("\n\n") } : {}),
      }, null, 2);
      const facts = modelItems(await this.answerWithEvidence(session, "update", input, evidence), "facts");
      const known = new Set(memoryEntries(visible).map(({ text, refs }) => JSON.stringify([normalizedMemoryText(text), [...refs].sort()])));
      const ops: MemoryOp[] = [];
      const dependencies: SourceEntities[] = [];
      let rejected = 0;
      const sections: readonly string[] = memoryPromptGuidance[key.docKey].sections;
      for (const item of facts) {
        const fact = asRecord(item);
        const text = typeof fact.text === "string" ? fact.text : "";
        const error = memoryTextError(text);
        const refs = checkRefs(fact.refs, allowed, key, settings.reference, allowed.size === 1 ? [...allowed] : []);
        const section = typeof fact.section === "string" ? fact.section.trim() : "";
        if (error || !refs || !sections.includes(section)) {
          const reason = profile && !refs ? "画像至少需要两个本轮可用的模块引用。" : "事实的分区或引用不在本轮范围内。";
          emit({ type: "filtered", reason: error ?? reason });
          rejected++;
          continue;
        }
        const selection = key.layer === "L3" ? selectEvidence(refs, fact.evidence_ids, candidates) : [];
        if (!selection) {
          emit({ type: "filtered", reason: "evidence_ids 未标明实际引用的本轮来源。" });
          rejected++;
          continue;
        }
        const hash = JSON.stringify([normalizedMemoryText(text), [...refs].sort()]);
        if (known.has(hash)) continue;
        known.add(hash);
        ops.push({ op: "add", text, section, refs });
        dependencies.push(candidateSources(selection));
      }
      const applied = applyMemoryOps(doc, ops, { newId: this.memory.newEntryId, key });
      if (!applied.accepted) throw new MemoryError(applied.reason);
      if (rejected) for (const { cursorKey } of local) failed.add(cursorKey);
      let changed = false;
      for (const source of local) {
        if (lastChunk.get(source.cursorKey) !== chunk.index || failed.has(source.cursorKey)) continue;
        cursor.set(source.cursorKey, source.fingerprint);
        changed = true;
      }
      if (changed || ops.length) {
        await this.saveCuration(session, doc, applied.doc, evidence, changed ? cursor : undefined,
          new Map(applied.addedIds.map((id, index) => [id, dependencies[index]!])));
      }
      added ||= ops.length > 0;
      emit({ type: "stage", stage: "update", done: chunk.index + 1, total: work.length });
    }
    return added;
  }

  private async audit(session: Session, options: RunOptions) {
    const doc = defaultDoc(session.key, session.state);
    const view = renderLineView(doc);
    const evidence = await this.evidenceFor(session.key);
    const visible = new Set(memoryEntries(this.modelDoc(session, doc, evidence)).map(({ id }) => id));
    const bullets = view.filter(isBullet).filter(({ entry }) => visible.has(entry.id));
    if (!bullets.length) return;
    const available = new Map<string, string>();
    const aliases = new Map<string, string>();
    if (session.key.layer === "L2") {
      for (const entity of evidence.entities.filter(({ restricted }) => !restricted)) {
        available.set(`${entity.surface}:${entity.id}`, entity.memoryContent ?? entity.content);
      }
    } else {
      for (const { surface, doc: source } of evidence.l2) {
        if (memoryEntries(source).length) available.set(surface, serializeMemoryDoc(source));
        for (const entry of memoryEntries(source)) {
          aliases.set(entry.id, surface);
          aliases.set(`${surface}:${entry.id}`, surface);
        }
      }
    }
    const budget = budgetFor("audit", session, options);
    const groups = new Map<string, typeof bullets>();
    const groupKey = (line: typeof bullets[number]) => JSON.stringify([...line.entry.refs].sort());
    for (const line of bullets) {
      const key = groupKey(line);
      const group = groups.get(key) ?? [];
      group.push(line);
      groups.set(key, group);
    }
    const batches: (typeof bullets)[] = [];
    let batchLines: typeof bullets = [];
    let size = 0;
    let included = new Set<string>();
    const sourceSize = (refs: string[]) => refs.reduce((sum, ref) => sum + (available.get(ref)?.length ?? 0), 0);
    for (const group of groups.values()) for (const line of group) {
      const refs = line.entry.refs.map((ref) => aliases.get(ref) ?? ref);
      const cost = visibleLine(line).length;
      if (batchLines.length && (size + cost + sourceSize(refs.filter((ref) => !included.has(ref))) >
          session.settings.chunking.max_chunk_chars || (!refs.some((ref) => included.has(ref)) && batchLines.length >= budget))) {
        batches.push(batchLines);
        batchLines = [];
        size = 0;
        included = new Set();
      }
      size += cost + sourceSize(refs.filter((ref) => !included.has(ref)));
      refs.forEach((ref) => included.add(ref));
      batchLines.push(line);
    }
    if (batchLines.length) batches.push(batchLines);
    const total = batches.length;
    let current = doc;
    for (const [index, batch] of batches.entries()) {
      session.controller.signal.throwIfAborted();
      session.emit({ type: "stage", stage: "audit", done: index, total });
      const referenced = new Set(batch.flatMap(({ entry }) => entry.refs.map((ref) => aliases.get(ref) ?? ref)));
      const allowed = new Set([...referenced].filter((ref) => available.has(ref)));
      const sources = [...referenced].map((ref) => `来源 ${ref}\n${available.get(ref) ?? "该来源已不可用。"}`);
      const candidates = session.key.layer === "L3" ? this.sources(session.key, evidence).filter(({ ref }) => allowed.has(ref)) : [];
      const related = [...new Set(batch.flatMap((line) => groups.get(groupKey(line)) ?? []))].filter((line) => !batch.includes(line));
      const context = related.length ? ["同源其他条目（只读）", ...related.map(visibleLine)] : [];
      const labels = candidates.map((candidate, i) => `[E${i + 1}] ${candidate.content}`);
      const prompt = [...context, batch.map(visibleLine).join("\n"), ...labels, `可引用来源：${JSON.stringify([...allowed])}`, ...sources].join("\n\n");
      const output = modelItems(await this.answerWithEvidence(session, "audit", prompt, evidence), "edits");
      const result = this.edit(session, current, view, batch, output, allowed, false, evidence, candidates);
      if (result.changed) await this.saveCuration(session, current, result.doc, evidence, undefined, result.attribution);
      current = result.doc;
      session.emit({ type: "stage", stage: "audit", done: index + 1, total });
    }
  }

  private async dedup(session: Session, options: RunOptions) {
    const total = clampMemoryNumber(options.iterations, { min: 1, max: 20, fallback: session.settings.dedup.iterations });
    const evidence = await this.evidenceFor(session.key);
    for (let index = 0; index < total; index++) {
      session.controller.signal.throwIfAborted();
      const doc = defaultDoc(session.key, session.state);
      const view = renderLineView(doc);
      const projected = memoryEntries(this.modelDoc(session, doc, evidence));
      const visible = new Set(projected.map(({ id }) => id));
      const sections = new Set(projected.map(({ section }) => section));
      const bullets = view.filter(isBullet).filter(({ entry }) => visible.has(entry.id)).map((line) => {
        if (session.key.layer !== "L3" || session.key.docKey === "preferences") return line;
        const refs = [...new Set(line.entry.refs.map((ref) => moduleFor(ref, evidence.l2) ?? ref))];
        return { ...line, entry: { ...line.entry, refs } };
      });
      if (!bullets.length) return;
      const allowed = new Set(bullets.flatMap(({ entry }) => entry.refs));
      session.emit({ type: "stage", stage: "dedup", done: index, total });
      const lines = view.filter((line) => line.kind === "section" ? sections.has(line.section)
        : !isBullet(line) || visible.has(line.entry.id));
      const prompt = `第 ${index + 1}/${total} 轮\n${lines.map((line) => visibleLine(bullets.find((item) => item.number === line.number) ?? line)).join("\n")}`;
      const output = modelItems(await this.answerWithEvidence(session, "dedup", prompt, evidence), "edits");
      const result = this.edit(session, doc, view, bullets, output, allowed, true, evidence);
      if (result.changed) await this.saveCuration(session, doc, result.doc, evidence, undefined, result.attribution);
      session.emit({ type: "stage", stage: "dedup", done: index + 1, total });
      if (!result.changed) return;
    }
  }

  private edit(
    session: Session, doc: MemoryDocument, view: ReturnType<typeof renderLineView>,
    bullets: Extract<ReturnType<typeof renderLineView>[number], { kind: "bullet" }>[],
    output: unknown[], allowed: ReadonlySet<string>, dedup: boolean, evidence: CurationEvidence,
    candidates: readonly UpdateSource[] = [],
  ) {
    const report = (reason: string) => session.emit({ type: "filtered", reason });
    const attribution = new Map<string, SourceEntities>();
    const byEdit = new Map<MemoryLineEdit, SourceEntities>();
    const meta = memoryMeta(session.state.meta);
    const derived = session.key.layer === "L3" && session.key.docKey !== "preferences";
    const originals = new Map(memoryEntries(doc).map((entry) => [entry.id, entry]));
    const existingSources = (id: Parameters<typeof originals.get>[0]) => {
      const entry = originals.get(id);
      return entry ? recordedSources(meta, entry, evidence.l2) : {};
    };
    const edits = modelEdits(output, view, bullets, {
      key: session.key, allowed, settings: session.settings.reference, dedup, report,
      accept: (edit, ids) => {
        if (edit.op === "delete") return true;
        if (edit.op === "insert" && memoryEntries(doc).some((entry) => normalizedMemoryText(entry.text) === normalizedMemoryText(edit.text))) return false;
        if (!derived) return true;
        const line = edit.op === "replace" ? view[edit.line - 1] : undefined;
        const prior = line?.kind === "bullet" ? existingSources(line.entry.id) : {};
        if (dedup) return true;
        const refs = ids === undefined ? edit.refs.filter((ref) => !prior[ref]?.length) : edit.refs;
        const selected = selectEvidence(refs, ids, candidates);
        if (!selected) {
          report("evidence_ids 未标明实际引用的本轮来源。");
          return false;
        }
        byEdit.set(edit, ids === undefined ? mergeSources(prior, candidateSources(selected)) : candidateSources(selected));
        return true;
      },
      onMerge: (receiver, removed) => {
        if (!derived) return;
        attribution.set(receiver.entry.id, mergeSources(attribution.get(receiver.entry.id) ?? existingSources(receiver.entry.id),
          ...removed.map(({ entry }) => existingSources(entry.id))));
      },
    });
    const result = applyLineEdits(doc, edits, { view, allowInsert: !dedup, newId: this.memory.newEntryId, key: session.key });
    for (const item of result.rejected) report(item.reason);
    for (const [edit, id] of result.editedIds) {
      const sources = byEdit.get(edit);
      if (sources) attribution.set(id, sources);
    }
    return { doc: result.doc, changed: attribution.size > 0 || serializeMemoryDoc(result.doc) !== serializeMemoryDoc(doc), attribution };
  }

  private async merge(session: Session) {
    session.emit({ type: "stage", stage: "merge", done: 0, total: 1 });
    if (session.state.row) {
      const doc = defaultDoc(session.key, session.state);
      if (session.key.layer === "L3" && session.key.docKey !== "preferences") {
        const evidence = await this.evidenceFor(session.key);
        const previous = defaultDoc(session.key, session.state);
        const visible = new Set(memoryEntries(this.modelDoc(session, previous, evidence)).map(({ id }) => id));
        for (const entry of memoryEntries(doc)) {
          if (visible.has(entry.id)) entry.refs = [...new Set(entry.refs.map((ref) => moduleFor(ref, evidence.l2) ?? ref))];
        }
        if (serializeMemoryDoc(previous) !== serializeMemoryDoc(doc)) {
          await this.saveCuration(session, previous, doc, evidence);
        } else {
          await session.save(serializeMemoryDoc(doc));
        }
      } else {
        await session.save(serializeMemoryDoc(doc));
      }
    }
    session.emit({ type: "stage", stage: "merge", done: 1, total: 1 });
  }
}

export function modelMemoryCompletion(
  fetch?: typeof globalThis.fetch,
): MemoryTextCompletion {
  return async (request, onDelta) => {
    const model = request.config;
    if (!model) throw new MemoryError("请先保存 DeepSeek Flash 配置。");
    return streamTextCompletion({ ...request, config: model, fetch, json: true }, onDelta);
  };
}
