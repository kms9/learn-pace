import { bytesToHex } from "@noble/hashes/utils";
import { sha1 } from "@noble/hashes/sha1";
import { effectiveAssessments, findKnowledgePoint, resolveAnswer, type MemorySurface, type PendingOption } from "@learn-pace/domain";
import type { AppStore, StoredMemoryChange, StoredMessage, StoredSession } from "@learn-pace/infra";
import type { KnowledgeService } from "../extensions/knowledge/knowledge-service";
import { createProvenanceFilter, knowledgeProvenance, unavailableSourceText, type ProvenanceFilter } from "../extensions/knowledge/provenance";
import { messageQuotes, promptWithQuotes, scopedLearningReply, scopedMemoryReply } from "../chat-turns";
import { publicQuickCheck } from "../chat-quick-check";
import { evidenceKey, questionLeaves } from "../mastery/study";

export type MemoryOrigin =
  | { kind: "chat"; sessionId: string; messageId?: string }
  | { kind: "mastery_session"; pathId: string; sessionId: string }
  | { kind: "mastery"; pathId: string; objectiveId: string; evidenceId: string }
  | { kind: "notebook"; cardId: string }
  | { kind: "kb" };

export interface MemoryActivity {
  surface: MemorySurface;
  id: string;
  label: string;
  timestamp: number;
  origin: MemoryOrigin;
}

export interface MemoryEntity extends MemoryActivity {
  content: string;
  memoryContent?: string;
  fingerprint: string;
  restricted?: boolean;
  choiceEvidence?: boolean;
}

interface Source extends MemoryActivity {
  contents: (forMemory?: boolean) => string;
  seed?: string | number;
  restricted?: boolean;
  choiceEvidence?: boolean;
}

export function memoryFingerprint(value: unknown): string {
  return bytesToHex(sha1(JSON.stringify(value))).slice(0, 16);
}

function chatSessions(store: AppStore): Promise<StoredSession[]> {
  return store.listSessions().then((sessions) => sessions.filter(({ kind }) => kind === "lf01"));
}

function canUseMessage(message: StoredMessage, filter: ProvenanceFilter): boolean {
  return filter(message) && messageQuotes(message).every(({ provenance, provenances, source_message_id }) =>
    filter(provenances ?? knowledgeProvenance(provenance), source_message_id));
}

function masteryDialogue(message: StoredMessage): string {
  const meta = message.metadata;
  if (meta?.mastery_answer || meta?.mastery_skip || meta?.mastery_assessment_pending) return "";
  const internal = (text: string) => /^\s*[\[{]/.test(text) &&
    /"(?:question_id|interaction_id|submission_id|draft_answers|expected_answer|mastery_[a-z_]+)"\s*:/.test(text);
  const text = message.content.replace(/\x60{3}(?:json)?\s*([\s\S]*?)\x60{3}/gi,
    (block: string, body: string) => internal(body) ? "" : block).trim();
  return internal(text) ? "" : text;
}

async function chatSource(store: AppStore, knowledge: KnowledgeService | undefined, includeContent: boolean): Promise<Source[]> {
  const sessions = (await store.listSessions()).filter(session => session.kind === "lf01" || (session.kind === "mastery" && session.path_id));
  const results = await Promise.all(sessions.map(async ({ session_id, path_id, kind, title, updated_at }): Promise<Source | undefined> => {
    const mastery = kind === "mastery" && path_id !== null;
    const messages = (await store.listMessages(session_id)).flatMap(message => {
      if (message.status !== "committed" || !["user", "assistant"].includes(message.role) || message.metadata?.quick_check !== undefined) return [];
      const content = mastery ? masteryDialogue(message) : message.content;
      return content.trim() ? [{ ...message, content }] : [];
    });
    if (!messages.some(({ role }) => role === "assistant")) return;
    const filter = includeContent ? await createProvenanceFilter(store, knowledge, messages) : undefined;
    return {
      surface: "chat", id: mastery ? "mastery:" + session_id : session_id,
      label: mastery ? "精通辅导 · " + ((await store.get(path_id))?.name || title) : title, timestamp: updated_at,
      origin: mastery ? { kind: "mastery_session", pathId: path_id, sessionId: session_id } : { kind: "chat", sessionId: session_id },
      seed: [messages.at(-1)?.message_id, updated_at, messages.length].join(":"),
      restricted: filter && messages.some((message) => !canUseMessage(message, filter)),
      contents: () => messages.map((message) => {
        if (message.role === "user") return `学习者：${filter?.(message) === false ? unavailableSourceText : promptWithQuotes(message, filter)}`;
        const content = filter?.(message) === false ? unavailableSourceText
          : message.metadata?.memory_context_used === true ? scopedMemoryReply
          : message.metadata?.learning_continuation_used === true ? scopedLearningReply : message.content;
        return `助教：${content}`;
      }).join("\n\n"),
    };
  }));
  return results.filter((row) => row !== undefined);
}

function choiceAnswer(answer: string, options: readonly PendingOption[]): string {
  const bodies = Object.fromEntries(options.map(({ label, body }) => [label.toUpperCase(), body]));
  const label = resolveAnswer(answer, bodies);
  return Object.hasOwn(bodies, label) && bodies[label]?.trim()
    ? `${label} · ${bodies[label]}`
    : `${answer}（选项正文未保留）`;
}

function quizContent({ question, answer, result, feedback, choiceOnly }: {
  question: string; answer: string; result: string; feedback: string; choiceOnly: boolean;
}): string {
  const details = choiceOnly ? "作答过程：未提交，只记录所选选项。" : `反馈：${feedback}`;
  return `题目：${question}\n作答：${answer}\n结果：${result}\n${details}`;
}

async function quizSource(store: AppStore, knowledge: KnowledgeService | undefined, includeContent: boolean): Promise<Source[]> {
  const [paths, sessions, interactions] = await Promise.all([
    store.listIds().then((ids) => Promise.all(ids.map((id) => store.get(id)))),
    chatSessions(store),
    store.listGradedInteractions(),
  ]);
  const questions = new Map(interactions.flatMap((interaction) =>
    questionLeaves(interaction.question).map((question) => [evidenceKey(interaction, question), {
      prompt: question.prompt,
      questionType: question.question_type,
      options: question.options,
      voided: interaction.grade?.questions[question.question_id]?.voided,
    }] as const)));
  const mastery = paths.flatMap((path): Source[] => {
    if (!path) return [];
    return effectiveAssessments(path).flatMap((evidence): Source[] => {
      const original = questions.get(evidence.evidence_id);
      if (original?.voided) return [];
      const objectiveId = evidence.knowledge_point_id;
      const label = findKnowledgePoint(path, objectiveId).kp?.name || path.name;
      const choiceEvidence = original ? original.questionType === "choice" : /^[A-D]$/i.test(evidence.learner_answer.trim());
      return [{
        surface: "quiz",
        id: `mastery:${path.book_id}:${evidence.evidence_id}`,
        label,
        timestamp: evidence.timestamp,
        origin: { kind: "mastery", pathId: path.book_id, objectiveId, evidenceId: evidence.evidence_id },
        choiceEvidence,
        contents: (forMemory = false) => quizContent({
          question: original?.prompt || label,
          answer: choiceEvidence ? choiceAnswer(evidence.learner_answer, original?.options ?? []) : evidence.learner_answer,
          result: evidence.result,
          feedback: evidence.feedback,
          choiceOnly: forMemory && choiceEvidence,
        }),
      }];
    });
  });
  const quickChecks = await Promise.all(sessions.map(async ({ session_id, title }) => {
    const messages = await store.listMessages(session_id);
    const byId = new Map(messages.map((message) => [message.message_id, message]));
    const filter = await createProvenanceFilter(store, knowledge, messages);
    return messages.flatMap((message): Source[] => {
      const check = publicQuickCheck(message);
      if (check?.status !== "graded") return [];
      const source = byId.get(check.source_message_id ?? "");
      const sourceUser = source && byId.get(String(source.metadata?.source_user_message_id ?? ""));
      if (source?.metadata?.memory_context_used === true || [source, sourceUser].some((item) => item && !canUseMessage(item, filter))) return [];
      if (check.source_message_id && !source) return [];
      const questions = check.questions.filter(({ question_id }) => {
        const grade = check.grades[question_id];
        return grade?.final && !grade.voided && grade.result !== "ungraded";
      });
      if (!questions.length) return [];
      return [{
        surface: "quiz", id: `qc:${session_id}:${message.message_id}`,
        label: title ? `${title} · 自测` : "问答自测",
        timestamp: message.created_at,
        origin: { kind: "chat", sessionId: session_id, messageId: message.message_id },
        choiceEvidence: questions.some(({ question_type }) => question_type === "choice"),
        contents: (forMemory = false) => questions.map(({ question_id, prompt, question_type, options }) => {
          const grade = check.grades[question_id];
          const answer = check.answers[question_id] ?? "";
          return quizContent({
            question: prompt, answer: question_type === "choice" ? choiceAnswer(answer, options) : answer,
            result: grade?.result ?? "", feedback: grade?.feedback ?? "",
            choiceOnly: forMemory && question_type === "choice",
          });
        }).join("\n\n"),
      }];
    });
  }));
  return [...mastery, ...quickChecks.flat()];
}

async function notebookSource(store: AppStore, knowledge: KnowledgeService | undefined, includeContent: boolean): Promise<Source[]> {
  const cards = await store.listKnowledgeCards();
  const sourceIds = new Set(cards.flatMap(({ source_message_id }) => source_message_id ? [source_message_id] : []));
  const sources = new Map(includeContent ? await Promise.all([...sourceIds].map(async (id) => [id, await store.getMessage(id)] as const)) : []);
  const messages = [...sources.values()].filter((message) => message !== null);
  const users = new Map(await Promise.all(messages.flatMap((message) => {
    const id = message.metadata?.source_user_message_id;
    return typeof id === "string" ? [store.getMessage(id).then((user) => [message.message_id, user] as const)] : [];
  })));
  const filter = includeContent ? await createProvenanceFilter(store, knowledge, [
    ...messages, ...[...users.values()].filter((message) => message !== null),
  ]) : undefined;
  return cards.map((card) => {
    const source = card.source_message_id ? sources.get(card.source_message_id) : undefined;
    const user = source && users.get(source.message_id);
    const restricted = filter && Boolean(card.source_message_id &&
      (!source || source.metadata?.memory_context_used === true || !canUseMessage(source, filter) || (user && !canUseMessage(user, filter))));
    return {
      surface: "notebook", id: card.card_id, label: card.title, timestamp: card.updated_at,
      origin: { kind: "notebook", cardId: card.card_id },
      restricted,
      contents: () => [card.title, card.content, card.note].filter(Boolean).join("\n\n"),
      seed: card.updated_at,
    };
  });
}

async function kbSource(knowledge: KnowledgeService | undefined): Promise<Source[]> {
  const bindings = await knowledge?.listAvailableBindings() ?? [];
  return bindings.map((row) => ({
    surface: "kb", id: row.binding_id, label: row.name, timestamp: row.updated_at,
    origin: { kind: "kb" },
    contents: () => [row.name, row.description].filter(Boolean).join("\n\n"),
    seed: JSON.stringify([row.remote_kb_id, row.enabled]),
  }));
}

export class MemoryL1Adapters {
  constructor(private readonly store: AppStore, private readonly knowledge?: KnowledgeService) {}

  private async sources(surface: MemorySurface, includeContent: boolean): Promise<Source[]> {
    const source = surface === "chat" ? await chatSource(this.store, this.knowledge, includeContent)
      : surface === "quiz" ? await quizSource(this.store, this.knowledge, includeContent)
      : surface === "notebook" ? await notebookSource(this.store, this.knowledge, includeContent)
      : await kbSource(this.knowledge);
    return source.sort((a, b) => b.timestamp - a.timestamp || a.id.localeCompare(b.id));
  }

  async activity(surface: MemorySurface, authorizedOnly = false): Promise<MemoryActivity[]> {
    return (await this.sources(surface, authorizedOnly)).filter(source => !authorizedOnly || !source.restricted).map(({ contents, seed, restricted, choiceEvidence, ...metadata }) => metadata);
  }

  async snapshot(surface: MemorySurface): Promise<MemoryEntity[]> {
    return (await this.sources(surface, true)).map(({ contents, seed, ...metadata }) => {
      const content = contents();
      const memoryContent = metadata.choiceEvidence ? contents(true) : undefined;
      const fingerprint = memoryFingerprint(memoryContent === undefined
        ? [metadata.label, seed, content] : [metadata.label, seed, content, memoryContent]);
      return { ...metadata, content, memoryContent, fingerprint };
    });
  }
}

type Baseline = Map<string, { label: string; fingerprint: string }>;

function readBaseline(raw: string | undefined): Baseline {
  const baseline: Baseline = new Map();
  if (!raw) return baseline;
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) return baseline;
    for (const [id, row] of Object.entries(data)) {
      if (row && typeof row === "object" && "label" in row && "fingerprint" in row &&
          typeof row.label === "string" && typeof row.fingerprint === "string") {
        baseline.set(id, { label: row.label, fingerprint: row.fingerprint });
      }
    }
  } catch { /* 无有效基线时重新生成。 */ }
  return baseline;
}

export type MemoryPendingChange = Omit<StoredMemoryChange, "change_id" | "created_at">;

function differences(surface: MemorySurface, rows: MemoryEntity[], baseline: Baseline): MemoryPendingChange[] {
  const current = new Set(rows.map(({ id }) => id));
  const changes = rows.flatMap(({ id, label, fingerprint }): MemoryPendingChange[] => {
    const previous = baseline.get(id);
    if (previous?.fingerprint === fingerprint) return [];
    return [{
      surface, kind: previous ? "modified" : "added", entity_id: id, label,
      prev_fingerprint: previous?.fingerprint ?? null, new_fingerprint: fingerprint,
    }];
  });
  for (const [id, { label, fingerprint }] of baseline) {
    if (!current.has(id)) {
      changes.push({ surface, kind: "removed", entity_id: id, label, prev_fingerprint: fingerprint, new_fingerprint: null });
    }
  }
  return changes;
}

export class MemoryWorkspace {
  constructor(
    private readonly store: AppStore,
    readonly adapters: MemoryL1Adapters,
    private readonly write: <T>(work: (tx: AppStore) => Promise<T>) => Promise<T>,
    private readonly now: () => number,
    private readonly newId: () => string,
  ) {}

  snapshot(surface: MemorySurface) { return this.adapters.snapshot(surface); }

  async inspect(surface: MemorySurface) {
    const [entities, row] = await Promise.all([this.snapshot(surface), this.store.getMemorySnapshot(surface)]);
    return { entities, pending: differences(surface, entities, readBaseline(row?.state_json)), updatedAt: row?.updated_at };
  }

  async pendingChanges(surface: MemorySurface) { return (await this.inspect(surface)).pending; }

  async refreshSnapshot(surface: MemorySurface) {
    return this.write(async (tx) => {
      const entities = await this.snapshot(surface);
      const previous = await tx.getMemorySnapshot(surface);
      const pending = differences(surface, entities, readBaseline(previous?.state_json));
      const now = this.now();
      for (const change of pending) await tx.appendMemoryChange({ ...change, change_id: this.newId(), created_at: now });
      await tx.saveMemorySnapshot({
        surface, updated_at: now,
        state_json: JSON.stringify(Object.fromEntries(entities.map(({ id, label, fingerprint }) => [id, { label, fingerprint }]))),
      });
      return { entities, pending: [], updatedAt: now };
    });
  }

  changes(surface: MemorySurface) { return this.store.listMemoryChanges(surface); }
  traces(surface: MemorySurface) { return this.store.listMemoryTraces(surface); }
  clearChanges(surface: MemorySurface) { return this.write((tx) => tx.clearMemoryChanges(surface)); }
  clearTraces(surface: MemorySurface) { return this.write((tx) => tx.clearMemoryTraces(surface)); }
}
