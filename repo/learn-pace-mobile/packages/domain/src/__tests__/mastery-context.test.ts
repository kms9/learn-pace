import { expect, it } from "vitest";
import { estimateMasteryTokens, masteryArchiveMessageId, masteryExchanges, masteryHistoryWindow, parseMasterySummary } from "../mastery-context.js";

it("按问答关联切完整轮次并保留能放入窗口的最新轮次", () => {
  const exchanges = masteryExchanges(["1", "2", "3"].flatMap(id => [
    { id, role: "user" as const, content: "abcd" }, { id: "a" + id, role: "assistant" as const, userId: id, content: "中文" },
  ]));
  expect(estimateMasteryTokens("abcd中文")).toBe(3);
  expect(estimateMasteryTokens("。，！？")).toBe(4);
  expect(masteryHistoryWindow(exchanges, 22).recent.map(e => e.user.id)).toEqual(["2", "3"]);
  expect(masteryHistoryWindow(exchanges, 22).archived.map(e => masteryArchiveMessageId(e.archiveId))).toEqual(["a1"]);
  expect(masteryHistoryWindow(exchanges, 10).recent).toEqual([]);
  expect(masteryArchiveMessageId("hs-tutor-")).toBeUndefined();
  expect(masteryExchanges([{ id: "a", role: "assistant", content: "无用户" }])).toEqual([]);
});

it("只接受可回查、在上限以内的结构化摘要", () => {
  const note = { note: "约分", archive_ids: ["hs-tutor-a"] };
  const valid = { version: 1, covered_digest: "0123456789abcdef", covered_archive_ids: note.archive_ids,
    learner_state: [note], preferences: [], open_items: [], teaching_history: [], source_anchors: [] };
  expect(parseMasterySummary(JSON.stringify(valid))).toEqual(valid);
  for (const patch of [{ version: 2 }, { covered_digest: "bad" }, { covered_archive_ids: [] }, { open_items: null },
    { learner_state: [{ ...note, archive_ids: ["hs-tutor-other"] }] }, { learner_state: [{ ...note, note: "字".repeat(6200) }] }]) {
    expect(parseMasterySummary(JSON.stringify({ ...valid, ...patch }))).toBeUndefined();
  }
});
