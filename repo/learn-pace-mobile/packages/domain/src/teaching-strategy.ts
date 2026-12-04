import { effectiveAssessments } from "./evidence.js";
import type { LearningProgress } from "./models.js";
import { findKnowledgePoint, isMastered, nextObjective, type NextStep } from "./policy.js";

type SuggestionTarget = { target_objective_id: string; target_name: string; reason: string };

export type TeachingSuggestion = SuggestionTarget & (
  | { kind: "prerequisite_check" | "teach_then_check_prerequisite"; prerequisite_id: string; prerequisite_name: string }
  | { kind: "contrast_clarify" | "worked_step" | "targeted_recall" | "independent_variant"; evidence_id: string }
);

const remediationKind = {
  concept: "contrast_clarify", design: "contrast_clarify", procedure: "worked_step", memory: "targeted_recall",
} as const;

export function deriveTeachingSuggestion(progress: LearningProgress,
  { now, next = nextObjective(progress, { now }), focusObjectiveId }:
  { now: number; next?: NextStep; focusObjectiveId?: string }): TeachingSuggestion | null {
  const focus = focusObjectiveId === undefined ? null : findKnowledgePoint(progress, focusObjectiveId).kp;
  const activeFocus = focus && !isMastered(progress, focus) ? focus : null;
  if (next.action === "answer_pending" || next.action === "complete" || (next.action === "review" && !activeFocus)) return null;
  const point = activeFocus ?? findKnowledgePoint(progress, next.knowledge_point_id).kp;
  if (!point || isMastered(progress, point)) return null;

  const target = { target_objective_id: point.id, target_name: point.name };
  const allEvidence = effectiveAssessments(progress);
  const latest = allEvidence.find(({ knowledge_point_id }) => knowledge_point_id === point.id);
  if (latest?.result === "correct") return {
    ...target, kind: "independent_variant", evidence_id: latest.evidence_id,
    reason: latest.independent ? "最近一次独立作答正确，仍需一道新题确认掌握。" : "最近一次在帮助下答对，建议独立完成一道新题。",
  };
  if (latest) {
    const firstLine = latest.feedback.trim().split(/[。！？\n]/u, 1)[0]?.trim() ?? "";
    const concise = [...firstLine];
    const reason = concise.length > 100 ? concise.slice(0, 100).join("") + "…" : firstLine;
    return { ...target, kind: remediationKind[point.type], evidence_id: latest.evidence_id,
      reason: reason || (latest.result === "partial" ? "最近一次作答部分正确，建议针对遗漏补练。" : "最近一次作答有误，建议先补练。") };
  }

  const prerequisites = new Set(point.prerequisite_ids);
  const independentlyAssessed = new Set(allEvidence.filter(({ independent }) => independent).map(({ knowledge_point_id }) => knowledge_point_id));
  const prerequisite = [...progress.modules].sort((a, b) => a.order - b.order)
    .flatMap(({ knowledge_points }) => knowledge_points)
    .find((candidate) => prerequisites.has(candidate.id) && !isMastered(progress, candidate) && !independentlyAssessed.has(candidate.id));
  if (!prerequisite) return null;
  const teachFirst = progress.learner_profile?.teaching_strategy === "teach_first" && !progress.explained_objectives[prerequisite.id];
  return { ...target, kind: teachFirst ? "teach_then_check_prerequisite" : "prerequisite_check",
    prerequisite_id: prerequisite.id, prerequisite_name: prerequisite.name,
    reason: `还没有「${prerequisite.name}」的独立评估，可以先确认基础。` };
}
