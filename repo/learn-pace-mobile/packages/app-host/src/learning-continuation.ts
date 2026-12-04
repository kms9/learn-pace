import { bytesToHex } from "@noble/hashes/utils";
import { sha256 } from "@noble/hashes/sha256";
import {
  effectiveAssessments, findKnowledgePoint, nextObjective, pathDisplayName,
  type EffectiveAssessment, type LearningProgress,
} from "@learn-pace/domain";
import type { AppStore, StoredInteraction, StoredSession } from "@learn-pace/infra";
import { masteryNextLabels } from "./mastery/copy.js";
import { evidenceKey, questionLeaves } from "./mastery/study.js";

type LearningSource = {
  pathId: string;
  sessionId: string;
  objectiveId: string;
  kind: "interaction" | "assessment";
  recordId: string;
};

type LearningPreview = {
  pathName: string;
  objectiveName: string;
  statusLabel: string;
  nextActionSummary: string;
};

export type ContinuationReference = { source: LearningSource; preview: LearningPreview; fingerprint: string };
export type LearningContinuation = ContinuationReference & {
  kind: "awaiting_input" | "answered" | "assessment";
  occurredAt: number;
  objectiveIds: string[];
};

export type ContinuationCheck =
  | { status: "invalid"; reason: string }
  | { status: "changed"; updated: LearningContinuation }
  | { status: "valid"; current: LearningContinuation };

export class ContinuationStaleError extends Error {
  constructor(readonly check: Exclude<ContinuationCheck, { status: "valid" }>) {
    super(check.status === "invalid" ? check.reason : "学习记录已变化，请核对更新后的引用。");
    this.name = "ContinuationStaleError";
  }
}

function reference(source: LearningSource, preview: LearningPreview): ContinuationReference {
  const value = JSON.stringify([source.pathId, source.sessionId, source.objectiveId, source.kind, source.recordId,
    preview.pathName, preview.objectiveName, preview.statusLabel, preview.nextActionSummary]);
  return { source, preview, fingerprint: bytesToHex(sha256(value)) };
}

function row(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : undefined;
}

export function continuationReference(value: unknown): ContinuationReference | undefined {
  const data = row(value);
  const source = row(data?.source);
  const preview = row(data?.preview);
  if (!source || !preview || typeof data?.fingerprint !== "string") return undefined;
  const { pathId, sessionId, objectiveId, kind, recordId } = source;
  const { pathName, objectiveName, statusLabel, nextActionSummary } = preview;
  if (typeof pathId !== "string" || typeof sessionId !== "string" || typeof objectiveId !== "string" ||
      (kind !== "interaction" && kind !== "assessment") || typeof recordId !== "string" ||
      typeof pathName !== "string" || typeof objectiveName !== "string" || typeof statusLabel !== "string" ||
      typeof nextActionSummary !== "string") return undefined;
  return { source: { pathId, sessionId, objectiveId, kind, recordId },
    preview: { pathName, objectiveName, statusLabel, nextActionSummary }, fingerprint: data.fingerprint };
}

export function pendingObjectiveIds(card: StoredInteraction): string[] {
  return [...new Set(questionLeaves(card.question).flatMap(({ question_id, knowledge_point_id }) => {
    const grade = card.grade?.questions[question_id];
    return grade?.final || grade?.voided ? [] : [knowledge_point_id];
  }))];
}

function fromPending(progress: LearningProgress, card: StoredInteraction, objectiveId?: string): LearningContinuation | undefined {
  const { status } = card;
  if (status !== "awaiting_input" && status !== "answered") return undefined;
  const objectiveIds = pendingObjectiveIds(card).filter((id) => findKnowledgePoint(progress, id).kp);
  const id = objectiveId ?? objectiveIds[0];
  if (id === undefined || !objectiveIds.includes(id)) return undefined;
  const point = findKnowledgePoint(progress, id).kp;
  if (!point) return undefined;
  return { ...reference({ pathId: progress.book_id, sessionId: card.session_id, objectiveId: id, kind: "interaction",
    recordId: card.interaction_id }, { pathName: pathDisplayName(progress), objectiveName: point.name,
    statusLabel: status === "answered" ? "待评分" : "待作答",
    nextActionSummary: status === "answered" ? "回到原会话继续评分" : "回到原会话完成题卡",
  }), kind: status, occurredAt: card.updated_at, objectiveIds };
}

const resultLabels = { correct: "正确", partial: "部分正确", incorrect: "错误" };

function fromAssessment(progress: LearningProgress, evidence: EffectiveAssessment, now: number,
  open: StoredInteraction | null | undefined, card?: StoredInteraction): LearningContinuation | undefined {
  const point = findKnowledgePoint(progress, evidence.knowledge_point_id).kp;
  if (!point) return undefined;
  const next = nextObjective(open ? { ...progress, pending_question: open.question } : progress, { now });
  return { ...reference({ pathId: progress.book_id, sessionId: evidence.session_id, objectiveId: point.id,
    kind: card ? "interaction" : "assessment", recordId: card?.interaction_id ?? evidence.evidence_id },
  { pathName: pathDisplayName(progress), objectiveName: point.name, statusLabel: resultLabels[evidence.result],
    nextActionSummary: masteryNextLabels[next.action] }), kind: "assessment", occurredAt: evidence.timestamp, objectiveIds: [point.id] };
}

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

function newest(a: LearningContinuation, b: LearningContinuation) {
  return b.occurredAt - a.occurredAt || Number(a.kind === "assessment") - Number(b.kind === "assessment") ||
    compare(a.source.pathId, b.source.pathId) || compare(a.source.sessionId, b.source.sessionId) ||
    compare(a.source.recordId, b.source.recordId);
}

export function projectLatestLearningContinuation(paths: readonly LearningProgress[], sessions: readonly StoredSession[],
  cards: readonly StoredInteraction[], now: number) {
  const bySession = new Map(sessions.filter(({ kind, mode }) => kind === "mastery" && mode)
    .map(({ session_id, path_id }) => [session_id, path_id]));
  const cardsByPath = new Map<string, StoredInteraction[]>();
  for (const card of cards) {
    const pathCards = cardsByPath.get(card.path_id) ?? [];
    pathCards.push(card);
    cardsByPath.set(card.path_id, pathCards);
  }
  let latest: LearningContinuation | undefined;
  const consider = (candidate: LearningContinuation | undefined) => {
    if (candidate && (!latest || newest(candidate, latest) < 0)) latest = candidate;
  };
  for (const path of paths) {
    const pathCards = cardsByPath.get(path.book_id) ?? [];
    for (const card of pathCards) {
      if (bySession.get(card.session_id) === path.book_id) consider(fromPending(path, card));
    }
    for (const evidence of effectiveAssessments(path)) {
      if (latest && latest.occurredAt > evidence.timestamp) break;
      if (bySession.get(evidence.session_id) === path.book_id) consider(fromAssessment(path, evidence, now, pathCards[0]));
    }
  }
  return latest;
}

export async function latestLearningContinuation(store: AppStore, now: number) {
  const [ids, sessions, cards] = await Promise.all([store.listIds(), store.listSessions(), store.listOpenInteractions()]);
  const paths = (await Promise.all(ids.map((id) => store.get(id)))).filter((path) => path !== null);
  return projectLatestLearningContinuation(paths, sessions, cards, now);
}

export async function validateContinuation(store: AppStore, now: number, ref: ContinuationReference): Promise<ContinuationCheck> {
  const { source } = ref;
  const [path, session, open, card] = await Promise.all([
    store.get(source.pathId), store.getSession(source.sessionId),
    store.getOpenInteraction(source.pathId),
    source.kind === "interaction" ? store.getInteraction(source.recordId) : null,
  ]);
  const invalid = { status: "invalid", reason: "原学习记录已不可用。你可以移除引用后继续。" } as const;
  if (!path || session?.kind !== "mastery" || !session.mode || session.path_id !== path.book_id) return invalid;
  let current: LearningContinuation | undefined;
  const evidence = effectiveAssessments(path, source.objectiveId);
  if (source.kind === "interaction") {
    if (!card || card.status === "abandoned" || card.path_id !== source.pathId || card.session_id !== source.sessionId) return invalid;
    current = fromPending(path, card, source.objectiveId);
    if (!current) {
      const ids = new Set(questionLeaves(card.question)
        .filter((question) => question.knowledge_point_id === source.objectiveId)
        .map((question) => evidenceKey(card, question)));
      const assessed = evidence.find((item) => ids.has(item.evidence_id) && item.session_id === source.sessionId);
      if (assessed) current = fromAssessment(path, assessed, now, open, card);
    }
  } else {
    const assessed = evidence.find((item) => item.evidence_id === source.recordId && item.session_id === source.sessionId);
    if (assessed) current = fromAssessment(path, assessed, now, open);
  }
  if (!current) return invalid;
  return ref.fingerprint === current.fingerprint ? { status: "valid", current } : { status: "changed", updated: current };
}
