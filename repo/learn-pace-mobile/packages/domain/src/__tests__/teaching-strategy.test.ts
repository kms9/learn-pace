import { expect, it } from "vitest";
import {
  applyGrade, createKnowledgePoint, createLearningEvidence, createLearningModule, createLearningProgress,
  createPendingQuestion, deriveTeachingSuggestion, nextObjective, schedulerForProgress, setLearnerMasteryOverride,
  voidAttempt, type AssessmentResultKind, type KnowledgeType, type LearnerProfile,
} from "../index.js";

const now = 100;
const point = (id: string, type: KnowledgeType = "procedure", prerequisite_ids: string[] = []) =>
  createKnowledgePoint({ id, name: id, module_id: "module", type, prerequisite_ids });
const state = (type: KnowledgeType = "procedure", learner_profile?: LearnerProfile) =>
  createLearningProgress({ book_id: "path", learner_profile, modules: [createLearningModule({
    id: "module", name: "分数", order: 0,
    knowledge_points: [point("目標", type, ["先修乙", "先修甲"]), point("先修甲"), point("先修乙")],
  })] });
const assessed = (id: string, result: AssessmentResultKind, hints_used = 0) =>
  createLearningEvidence({ knowledge_point_id: id, evidence_id: id, question_id: "question", timestamp: now,
    result, hints_used });
const teachFirst: LearnerProfile = { prior_knowledge: "", target_level: "", time_budget: "", preferences: "",
  notes: "", teaching_strategy: "teach_first", updated_at: now };

it("probes the first unknown direct prerequisite and retains the chosen objective", () => {
  const progress = state("procedure", teachFirst);
  expect(deriveTeachingSuggestion(progress, { now })).toMatchObject({
    kind: "teach_then_check_prerequisite", target_objective_id: "目標", prerequisite_id: "先修甲",
  });
  const taught = { ...progress, explained_objectives: { 先修甲: { summary: "已讲" } } };
  expect(deriveTeachingSuggestion(taught, { now })).toMatchObject({
    kind: "prerequisite_check", prerequisite_id: "先修甲",
  });
  expect(deriveTeachingSuggestion(setLearnerMasteryOverride(progress, "先修甲", true, "", now), { now }))
    .toMatchObject({ prerequisite_id: "先修乙" });
  expect(nextObjective(progress, { now }).knowledge_point_id).toBe("目標");
});

it.each([
  ["concept", "contrast_clarify"], ["design", "contrast_clarify"], ["procedure", "worked_step"], ["memory", "targeted_recall"],
] as const)("uses the latest partial or wrong evidence for a %s objective", (type, kind) => {
  const data = { ...state(type), learning_evidence: [
    { ...assessed("目標", "partial"), feedback: "遗漏了约束。再试一次。" },
  ] };
  expect(deriveTeachingSuggestion(data, { now })).toMatchObject({ kind, reason: "遗漏了约束", evidence_id: "目標" });
});

it("suggests a fresh independent task after assisted or insufficient independent success", () => {
  for (const hints of [0, 1]) {
    const data = { ...state(), learning_evidence: [assessed("目標", "correct", hints)] };
    expect(deriveTeachingSuggestion(data, { now })).toMatchObject({ kind: "independent_variant", evidence_id: "目標" });
  }
});

it("keeps a mixed open group's pending action and uses only the graded leaf once the card is resolved", () => {
  const data = { ...state(), learning_evidence: [assessed("先修甲", "incorrect")] };
  const pending = createPendingQuestion({ question_id: "group", knowledge_point_id: "先修乙", questions: [
    createPendingQuestion({ question_id: "graded", knowledge_point_id: "先修甲" }),
    createPendingQuestion({ question_id: "waiting", knowledge_point_id: "先修乙" }),
  ] });
  expect(deriveTeachingSuggestion({ ...data, pending_question: pending }, { now, focusObjectiveId: "先修甲" })).toBeNull();
  expect(deriveTeachingSuggestion(data, { now, focusObjectiveId: "先修乙" })).toBeNull();
  expect(deriveTeachingSuggestion(data, { now, focusObjectiveId: "先修甲" }))
    .toMatchObject({ kind: "worked_step", target_objective_id: "先修甲" });
});

it("keeps due review first and recommends study after a failed review removes mastery", () => {
  let progress = state();
  const scheduler = schedulerForProgress(progress);
  const score = (id: string, result: AssessmentResultKind, timestamp: number) => applyGrade(progress, {
    evidence_id: id, question_id: id, knowledge_point_id: "目標", session_id: "s", turn_id: id,
    learner_answer: "ans", verdict: { result, confidence: 1, feedback: "" },
  }, scheduler, timestamp);
  for (let i = 0; i < 3; i++) progress = score(`correct-${i}`, "correct", now + i);
  const due = progress.repetition_states.目標!.next_review_at + 1;
  expect(nextObjective(progress, { now: due }).action).toBe("review");
  expect(deriveTeachingSuggestion(progress, { now: due })).toBeNull();
  progress = score("lapse", "incorrect", due);
  expect(deriveTeachingSuggestion(progress, { now: due })).toMatchObject({ kind: "worked_step", evidence_id: "lapse" });
  const afterVoid = voidAttempt(progress, { question_id: "lapse", knowledge_point_id: "目標" }, "题目有误", scheduler, due);
  expect(deriveTeachingSuggestion(afterVoid, { now: due })?.reason ?? "").not.toContain("有误");
});
