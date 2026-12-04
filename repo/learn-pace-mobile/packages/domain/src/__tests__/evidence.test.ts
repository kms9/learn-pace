import { expect, it } from "vitest";
import {
  applyGrade, correctAnswerKey, createKnowledgePoint, createLearningEvidence, createLearningModule,
  createLearningProgress, createPendingQuestion, createQuizAttempt, effectiveAssessments,
  latestIndependentAssessment, schedulerForProgress, voidAttempt, type AssessmentResultKind,
} from "../index.js";

const objective = "objective";
const progress = createLearningProgress({ book_id: "path", modules: [createLearningModule({
  id: "module", name: "分数", order: 0,
  knowledge_points: [createKnowledgePoint({ id: objective, name: "约分", type: "procedure", module_id: "module" })],
})] });
const evidence = (id: string, timestamp: number, extra: Partial<ReturnType<typeof createLearningEvidence>> = {}) =>
  createLearningEvidence({ knowledge_point_id: objective, question_id: id, evidence_id: id, timestamp, ...extra });

it("ranks committed evidence by occurrence and stable ID, with independent results distinct from assisted ones", () => {
  const state = { ...progress, learning_evidence: [evidence("b", 2), evidence("a", 2, { assessment_type: "qualitative" }),
    evidence("old", 1), evidence("assisted", 4, { hints_used: 1 }),
    evidence("removed", 5, { knowledge_point_id: "removed" })] };
  expect(effectiveAssessments(state).map(({ evidence_id }) => evidence_id)).toEqual(["assisted", "a", "b", "old"]);
  expect(latestIndependentAssessment(state, objective)?.evidence_id).toBe("a");
  const next = { ...state, learning_evidence: [...state.learning_evidence, evidence("correct", 3, { result: "correct" })] };
  expect(latestIndependentAssessment(next, objective)?.result).toBe("correct");
  expect(latestIndependentAssessment(progress, objective)).toBeUndefined();
});

it("uses linked attempts and recognizes legacy assisted and voided attempts without an evidence ID", () => {
  const state = { ...progress, learning_evidence: [evidence("legacy", 1), evidence("removed", 2), evidence("current", 3)],
    quiz_attempts: [
      createQuizAttempt({ knowledge_point_id: objective, question_id: "legacy", timestamp: 1, is_correct: false, independent: false }),
      createQuizAttempt({ knowledge_point_id: objective, question_id: "removed", timestamp: 2, is_correct: false, voided: true }),
      createQuizAttempt({ knowledge_point_id: objective, question_id: "current", evidence_id: "current", timestamp: 3, is_correct: true }),
    ] };
  expect(effectiveAssessments(state).map(({ evidence_id, independent }) => [evidence_id, independent]))
    .toEqual([["current", true], ["legacy", false]]);
});

it("observes a correction and subsequent void without replacing the original occurrence time", () => {
  const scheduler = schedulerForProgress(progress);
  const question = createPendingQuestion({ question_id: "q", knowledge_point_id: objective });
  const verdict = (result: AssessmentResultKind) => ({ result, confidence: 1, feedback: result });
  const graded = applyGrade(progress, { ...question, evidence_id: "e", session_id: "s", turn_id: "t",
    learner_answer: "2", verdict: verdict("incorrect") }, scheduler, 10);
  const corrected = correctAnswerKey(graded, question, [verdict("correct")], scheduler, 11);
  expect(latestIndependentAssessment(corrected, objective)).toMatchObject({ result: "correct", timestamp: 10 });
  expect(effectiveAssessments(voidAttempt(corrected, question, "有误", scheduler, 12))).toEqual([]);
});
