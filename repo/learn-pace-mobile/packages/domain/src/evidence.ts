import type { LearningEvidence, LearningProgress, QuizAttempt } from "./models.js";

export type EffectiveAssessment = LearningEvidence & { independent: boolean };

const questionKey = (item: Pick<LearningEvidence, "knowledge_point_id" | "question_id">) =>
  JSON.stringify([item.knowledge_point_id, item.question_id]);

export function effectiveAssessments(progress: LearningProgress, objectiveId?: string): EffectiveAssessment[] {
  const objectives = new Set(progress.modules.flatMap(({ knowledge_points }) => knowledge_points.map(({ id }) => id)));
  const byEvidence = new Map<string, QuizAttempt>();
  const legacy = new Map<string, QuizAttempt[]>();
  for (const attempt of progress.quiz_attempts) {
    if (attempt.evidence_id) {
      byEvidence.set(attempt.evidence_id, attempt);
    } else {
      const key = questionKey(attempt);
      const attempts = legacy.get(key) ?? [];
      attempts.push(attempt);
      legacy.set(key, attempts);
    }
  }

  const assessments: EffectiveAssessment[] = [];
  for (const evidence of progress.learning_evidence) {
    if (!objectives.has(evidence.knowledge_point_id) ||
        (objectiveId !== undefined && evidence.knowledge_point_id !== objectiveId)) continue;
    const exact = byEvidence.get(evidence.evidence_id);
    const older = evidence.assessment_type !== "qualitative" && evidence.question_id
      ? legacy.get(questionKey(evidence)) ?? [] : [];
    const attempts = exact ? [exact] : older;
    if (attempts.some(({ voided }) => voided)) continue;
    const sameTime = attempts.filter(({ timestamp }) => timestamp === evidence.timestamp);
    const matched = sameTime.length ? sameTime : attempts;
    assessments.push({ ...evidence, independent: evidence.hints_used === 0 &&
      matched.every(({ independent }) => independent) });
  }
  return assessments.sort((a, b) => b.timestamp - a.timestamp ||
    (a.evidence_id < b.evidence_id ? -1 : a.evidence_id > b.evidence_id ? 1 : 0));
}

export function latestIndependentAssessment(progress: LearningProgress, objectiveId: string) {
  return effectiveAssessments(progress, objectiveId).find(({ independent }) => independent);
}
