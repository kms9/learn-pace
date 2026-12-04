import {
  applyGrade, correctAnswerKey, createKnowledgePoint, createLearningModule, createLearningProgress, createPendingQuestion,
  schedulerForProgress, setLearnerMasteryOverride, voidAttempt, type FinalGrade,
} from "@learn-pace/domain";
import { MemoryAppStore, type Clock } from "@learn-pace/infra";
import { expect, it } from "vitest";
import { LearningHomeService, MasterySessionService } from "../index.js";

class FakeClock implements Clock {
  time = 1_700_000_000;
  nowSeconds() { return this.time; }
}

function path(id: string, updatedAt: number) {
  return createLearningProgress({ book_id: id, name: `路径 ${id}`, updated_at: updatedAt,
    modules: [createLearningModule({ id: "module", name: "分数", order: 0, knowledge_points: [
      createKnowledgePoint({ id: "reduce", module_id: "module", name: "约分", type: "procedure" }),
      createKnowledgePoint({ id: "compare", module_id: "module", name: "比较", type: "procedure" }),
    ] })],
  });
}

function mastered(id: string, now: number) {
  let progress = path(id, now);
  const scheduler = schedulerForProgress(progress);
  for (let i = 0; i < 3; i++) progress = applyGrade(progress, {
    evidence_id: `e${i}`, question_id: `q${i}`, knowledge_point_id: "reduce", learner_answer: "1/2",
    session_id: "study", turn_id: `t${i}`, verdict: { result: "correct", confidence: 1, feedback: "正确" },
  }, scheduler, now);
  return setLearnerMasteryOverride(progress, "compare", true, "已会", now);
}

it("keeps all records in update order and limits attention with waiting sessions before due paths", async () => {
  const store = new MemoryAppStore();
  const clock = new FakeClock();
  const home = new LearningHomeService(store, clock);
  const due = mastered("due", clock.time);
  await store.save(due);
  await store.save({ ...due, book_id: "older-due", updated_at: clock.time - 1 });
  clock.time = due.repetition_states.reduce!.next_review_at + 1;
  for (let i = 0; i < 6; i++) {
    const id = String(i);
    await store.save(path(id, clock.time + i));
    await store.saveSession({ session_id: id, path_id: id, kind: "mastery", mode: "study", title: id,
      model_id: null, created_at: i, updated_at: i });
    await store.insertInteraction({ interaction_id: id, path_id: id, session_id: id, turn_id: id,
      status: i === 0 ? "graded" : i === 5 ? "answered" : "awaiting_input", raw_answer: null, submission_id: null,
      updated_at: i, question: createPendingQuestion({ question_id: id, prompt: `约分 ${id}\n是多少？`, knowledge_point_id: "reduce" }) });
  }
  const full = await home.read();
  expect(full.records.map(({ id }) => id)).toEqual(["5", "4", "3", "2", "1", "0", "due", "older-due"]);
  expect(full.attention.map((item) => item.path.id)).toEqual(["4", "3", "2", "1", "due"]);
  expect(full.continuation).toMatchObject({ kind: "answered", source: { pathId: "5", sessionId: "5", recordId: "5" } });
  expect(full.attention[0]).toMatchObject({ kind: "question", sessionId: "4", prompt: "约分 4 是多少？", answered: false,
    path: { next: { action: "answer_pending", session_id: "4" } } });
  await store.markGraded("4", clock.time);
  expect((await home.read()).attention.at(-1)).toMatchObject({ kind: "review", path: { id: "older-due", dueCount: 1 } });
});

it("selects assessed activity over a later topic rename and fills the available remediation slots", async () => {
  const store = new MemoryAppStore();
  const clock = new FakeClock();
  const home = new LearningHomeService(store, clock);
  for (const [index, id] of ["newest", "second", "third", "fourth"].entries()) {
    await store.save(grade(path(id, clock.time), id, clock.time - index));
    await store.saveSession({ session_id: id, path_id: id, title: id, kind: "mastery", mode: "study",
      model_id: null, created_at: 0, updated_at: 0 });
  }
  await store.save({ ...path("renamed-only", clock.time + 10), name: "新名称" });
  const result = await home.read();
  expect(result.continuation).toMatchObject({ kind: "assessment",
    source: { pathId: "newest", sessionId: "newest", objectiveId: "reduce" }, preview: { statusLabel: "错误" } });
  expect(result.remediation.map(({ pathId }) => pathId)).toEqual(["second", "third", "fourth"]);
});

it("counts self-reported mastery and reflects a failed review against the same clock", async () => {
  const store = new MemoryAppStore();
  const clock = new FakeClock();
  const home = new LearningHomeService(store, clock);
  const progress = mastered("fractions", clock.time);
  await store.save(progress);
  expect((await home.read()).records[0]).toMatchObject({ mastered: 2, total: 2, percentage: 100, dueCount: 0, status: "completed" });
  clock.time = progress.repetition_states.reduce!.next_review_at + 1;
  expect((await home.read()).records[0]).toMatchObject({ dueCount: 1, next: { action: "review" } });
  const failed = applyGrade(progress, { evidence_id: "lapse", question_id: "review", knowledge_point_id: "reduce",
    learner_answer: "1/3", session_id: "review", turn_id: "review", verdict: { result: "incorrect", confidence: 1, feedback: "再试" },
  }, schedulerForProgress(progress), clock.time);
  await store.save(failed);
  expect(await home.read()).toMatchObject({ attention: [], records: [
    { mastered: 1, total: 2, percentage: 50, dueCount: 0, status: "active", next: { knowledge_point_id: "reduce" } },
  ] });
});

it("projects an empty home when there are no paths", async () => {
  expect(await new LearningHomeService(new MemoryAppStore(), new FakeClock()).read())
    .toEqual({ attention: [], records: [], remediation: [] });
});

const wrong = { result: "incorrect", confidence: 1, feedback: "请再试" } as const;
const right = { result: "correct", confidence: 1, feedback: "正确" } as const;

function grade(progress: ReturnType<typeof path>, id: string, now: number, verdict: FinalGrade = wrong) {
  return applyGrade(progress, { evidence_id: id, question_id: id, knowledge_point_id: "reduce",
    session_id: progress.book_id, turn_id: id, learner_answer: "2", verdict }, schedulerForProgress(progress), now);
}

it("deduplicates only the unfinished leaves of displayed pending cards before applying the three-item limit", async () => {
  const store = new MemoryAppStore();
  const clock = new FakeClock();
  const home = new LearningHomeService(store, clock);
  for (const [index, name] of ["a", "b", "c", "d", "e"].entries()) {
    await store.save(grade(path(name, clock.time), name, clock.time - index));
  }
  expect((await home.read()).remediation.map(({ pathId }) => pathId)).toEqual(["a", "b", "c"]);
  for (const name of ["a", "b"]) {
    const sessionId = `session-${name}`;
    await store.saveSession({ session_id: sessionId, path_id: name, title: name, mode: "study", kind: "mastery",
      model_id: null, created_at: clock.time, updated_at: clock.time });
    await store.insertInteraction({ interaction_id: `card-${name}`, path_id: name, session_id: sessionId, turn_id: "card",
      status: "answered", raw_answer: null, submission_id: null, updated_at: clock.time, question: createPendingQuestion({
        question_id: "group", knowledge_point_id: "compare", questions: [
          createPendingQuestion({ question_id: "reduce", knowledge_point_id: "reduce" }),
          createPendingQuestion({ question_id: "compare", knowledge_point_id: "compare" }),
        ],
      }), ...name === "b" && { grade: { questions: { reduce: { ...wrong, final: true } } } } });
  }
  expect((await home.read()).remediation.map(({ pathId }) => pathId)).toEqual(["b", "c", "d"]);
  const mastery = new MasterySessionService(store, clock, () => "new", async () => null);
  const { session, opening } = await mastery.startObjectivePractice("b", "reduce");
  expect(session.session_id).toBe("session-b");
  expect(await opening).toBeNull();
  expect((await store.listSessions()).map(({ session_id }) => session_id)).not.toContain("new");
  expect((await store.getOpenInteraction("b"))?.interaction_id).toBe("card-b");
});

it("rechecks evidence after a newer grade, correction, void, reset, restore and topic deletion", async () => {
  const store = new MemoryAppStore();
  const clock = new FakeClock();
  const home = new LearningHomeService(store, clock);
  const mastery = new MasterySessionService(store, clock, () => "new", async () => null);
  const original = grade(path("target", clock.time), "old", clock.time - 2);
  await store.save(original);
  const snapshot = await store.exportSnapshot();
  expect((await home.read()).remediation[0]).toMatchObject({ evidenceId: "old" });
  const newer = grade(original, "new", clock.time - 1);
  await store.save(newer);
  expect(await home.recheckRemediation("target", "reduce", "old"))
    .toMatchObject({ kind: "updated", item: { evidenceId: "new" } });
  const question = createPendingQuestion({ question_id: "new", knowledge_point_id: "reduce" });
  const scheduler = schedulerForProgress(newer);
  const corrected = correctAnswerKey(newer, question, [right], scheduler, clock.time);
  await store.save(corrected);
  expect(await home.recheckRemediation("target", "reduce", "new")).toEqual({ kind: "unavailable" });
  expect((await home.read()).remediation).toEqual([]);
  await store.save(voidAttempt(corrected, question, "错误选项", scheduler, clock.time));
  expect((await home.read()).remediation[0]?.evidenceId).toBe("old");
  await mastery.resetTopic("target");
  expect((await home.read()).remediation).toEqual([]);
  await store.replaceSnapshot(snapshot);
  expect((await home.read()).remediation[0]?.evidenceId).toBe("old");
  await mastery.deleteTopic("target");
  expect(await home.recheckRemediation("target", "reduce", "old")).toEqual({ kind: "unavailable" });
});
