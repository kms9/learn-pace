import {
  derivePathStatus, dueReviews, effectiveAssessments, isMastered, nextObjective, objectiveStatus, pathDisplayName,
  type LearningProgress,
} from "@learn-pace/domain";
import type { AppStore, Clock, StoredInteraction, StoredSession } from "@learn-pace/infra";
import { limitText } from "./chat-turns.js";
import { pendingObjectiveIds, projectLatestLearningContinuation } from "./learning-continuation.js";
import { restoreGateFor } from "./restore-gate.js";

export function summarizePath(progress: LearningProgress, now: number, open?: StoredInteraction | null) {
  const points = progress.modules.flatMap(({ knowledge_points }) => knowledge_points);
  const total = points.length;
  const counts = { mastered: 0, learning: 0, new: 0, total };
  for (const point of points) counts[objectiveStatus(progress, point)]++;
  const { mastered } = counts;
  return {
    counts, mastered, total, percentage: total ? Math.round(mastered / total * 100) : 0,
    dueCount: dueReviews(progress, now).length,
    status: derivePathStatus(progress),
    next: nextObjective(open ? { ...progress, pending_question: open.question } : progress,
      { now, pending_session_id: open?.session_id }),
  };
}

export async function latestSessionQuestion(store: AppStore, session: StoredSession) {
  const cards = await store.listInteractionsBySession(session.session_id);
  return cards.filter((card) => card.path_id === session.path_id &&
    (card.status === "awaiting_input" || card.status === "answered")).at(-1);
}

export function projectLearningRecord(progress: LearningProgress, now: number, open?: StoredInteraction | null) {
  return {
    id: progress.book_id, name: pathDisplayName(progress), emoji: progress.emoji ?? "🧭",
    ...summarizePath(progress, now, open),
  };
}

export type LearningRecord = ReturnType<typeof projectLearningRecord>;
export type LearningAttention =
  | { kind: "question"; path: LearningRecord; sessionId: string; interactionId: string;
      objectiveIds: string[]; prompt: string; answered: boolean }
  | { kind: "review"; path: LearningRecord };

async function readPaths(store: AppStore, now: number) {
  const paths = await store.listPathSummaries();
  const records = await Promise.all(paths.map(async ({ path_id }) => {
    const [progress, open] = await Promise.all([store.get(path_id), store.getOpenInteraction(path_id)]);
    return progress && { progress, record: projectLearningRecord(progress, now, open) };
  }));
  return records.filter((entry) => entry !== null);
}

export async function readLearningRecords(store: AppStore, now: number): Promise<LearningRecord[]> {
  return (await readPaths(store, now)).map(({ record }) => record);
}

export type LearningRemediation = {
  pathId: string;
  pathName: string;
  objectiveId: string;
  objectiveName: string;
  evidenceId: string;
  occurredAt: number;
  result: "incorrect" | "partial";
};

function remediationCandidates(progress: LearningProgress): LearningRemediation[] {
  const objectives = new Map(progress.modules.flatMap(({ knowledge_points }) =>
    knowledge_points.map((point) => [point.id, point] as const)));
  const seen = new Set<string>();
  const output: LearningRemediation[] = [];
  const pathName = pathDisplayName(progress);
  for (const entry of effectiveAssessments(progress)) {
    const objectiveId = entry.knowledge_point_id;
    if (!entry.independent || seen.has(objectiveId)) continue;
    seen.add(objectiveId);
    const point = objectives.get(objectiveId);
    if (!point || entry.result === "correct" || isMastered(progress, point)) continue;
    output.push({ pathId: progress.book_id, pathName, objectiveId, objectiveName: point.name,
      evidenceId: entry.evidence_id, occurredAt: entry.timestamp, result: entry.result });
  }
  return output;
}

export class LearningHomeService {
  constructor(private readonly store: AppStore, private readonly clock: Clock) {}

  read() {
    return restoreGateFor(this.store).writeAfterRestore(() => this.store.runInTransaction(async (tx) => {
      const now = this.clock.nowSeconds();
      const [paths, sessions, cards] = await Promise.all([readPaths(tx, now), tx.listSessions(), tx.listOpenInteractions()]);
      const records = paths.map(({ record }) => record);
      const byId = new Map(records.map((record) => [record.id, record]));
      const continuation = projectLatestLearningContinuation(paths.map(({ progress }) => progress), sessions, cards, now);
      const questions = (await Promise.all(sessions.flatMap((session) => {
        const path = session.kind === "mastery" && session.mode && session.path_id ? byId.get(session.path_id) : undefined;
        if (!path) return [];
        return [latestSessionQuestion(tx, session).then((card): LearningAttention | null => card ? {
          kind: "question", path, sessionId: session.session_id, interactionId: card.interaction_id,
          objectiveIds: pendingObjectiveIds(card), prompt: limitText(card.question.prompt.trim().replace(/\s+/g, " "), 120),
          answered: card.status === "answered",
        } : null)];
      }))).filter((item) => item !== null).filter((item) => !continuation || continuation.kind === "assessment" ||
        item.kind !== "question" || item.interactionId !== continuation.source.recordId);
      const reviews = records.filter(({ dueCount }) => dueCount > 0).map((path): LearningAttention => ({ kind: "review", path }));
      const attention = [...questions, ...reviews].slice(0, 5);
      const displayed = new Map<string, Set<string>>();
      if (continuation) displayed.set(continuation.source.pathId, new Set(continuation.objectiveIds));
      for (const item of attention) {
        if (item.kind !== "question") continue;
        const objectives = displayed.get(item.path.id) ?? new Set<string>();
        for (const id of item.objectiveIds) objectives.add(id);
        displayed.set(item.path.id, objectives);
      }
      const remediation = paths.flatMap(({ progress }) => remediationCandidates(progress))
        .filter(({ pathId, objectiveId }) => !displayed.get(pathId)?.has(objectiveId))
        .sort((a, b) => b.occurredAt - a.occurredAt || a.pathId.localeCompare(b.pathId) ||
          a.objectiveId.localeCompare(b.objectiveId)).slice(0, 3);
      return { attention, records, remediation, continuation };
    }));
  }

  async recheckRemediation(pathId: string, objectiveId: string, expectedEvidenceId: string) {
    return restoreGateFor(this.store).writeAfterRestore(async () => {
      const progress = await this.store.get(pathId);
      const item = progress && remediationCandidates(progress).find((entry) => entry.objectiveId === objectiveId);
      if (!item) return { kind: "unavailable" } as const;
      return { kind: item.evidenceId === expectedEvidenceId ? "current" : "updated", item } as const;
    });
  }
}
