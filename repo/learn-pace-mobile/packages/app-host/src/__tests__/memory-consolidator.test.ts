import { MemoryAppStore, type StoredSession } from "@learn-pace/infra";
import { expect, it, vi } from "vitest";
import { MemoryRunController, type MemoryRunEvent, type MemoryTextCompletion } from "../memory/consolidator";
import { MemoryService } from "../memory/service";

const clock = { nowSeconds: () => 1_800_000_000 };
const chat = { layer: "L2", docKey: "chat" } as const;
const notebook = { layer: "L2", docKey: "notebook" } as const;
const profile = { layer: "L3", docKey: "profile" } as const;
const prefs = { layer: "L3", docKey: "preferences" } as const;
const fact = (text: string, section = "话题", refs = ["chat:s1"]) => JSON.stringify({ facts: [{ text, section, refs }] });

async function harness() {
  const store = new MemoryAppStore();
  const memory = new MemoryService(store, clock);
  await memory.saveSettings({ dedup: { auto_after_update: false } });
  const model = vi.fn<MemoryTextCompletion>();
  const runs = new MemoryRunController(memory, model);
  async function turn(id: string, content: string, offset = 0) {
    const session: StoredSession = { session_id: id, kind: "lf01", title: "比例", path_id: null, mode: null,
      model_id: null, persona_id: null, compressed_summary: null, summary_up_to_msg_id: null, created_at: clock.nowSeconds(), updated_at: clock.nowSeconds() + offset };
    await store.saveSession(session);
    await store.saveMessage({ message_id: `${id}-${offset}`, session_id: id, role: "assistant", status: "committed",
      turn_id: `t${offset}`, content, metadata: null, created_at: session.updated_at });
  }
  async function addNotebookEvidence() {
    await store.saveKnowledgeCard({ card_id: "c1", title: "分数练习复盘", content: "分数练习错题", note: "",
      source_kind: "chat", path_id: null, source_session_id: null, source_message_id: null, source_interaction_id: null,
      deleted_at: null, created_at: clock.nowSeconds(), updated_at: clock.nowSeconds() });
    await memory.saveRaw(notebook, "# 笔记\n\n## 主题\n- 复盘分数练习 [^1] <!--m_00000000000000000000000001-->\n\n[^1]: notebook:c1");
  }
  return { store, memory, model, runs, turn, addNotebookEvidence };
}

it("推进明确的空事实游标，保留异常游标，续聊和编辑后重新抽取", async () => {
  const { store, memory, model, runs, turn, addNotebookEvidence } = await harness();
  await turn("s1", "试做约分");
  model.mockResolvedValueOnce('{"facts":[]}');
  await runs.run(chat, "update");
  const empty = await store.getMemoryMeta(chat);
  expect(empty?.meta_json).toContain("chat:s1");
  expect((await memory.readDocument(chat)).count).toBe(0);
  await runs.run(chat, "update");
  expect(model).toHaveBeenCalledTimes(1);

  await turn("s1", "接着练习通分", 1);
  model.mockResolvedValueOnce("截断输出").mockResolvedValueOnce(fact("练习通分"));
  await expect(runs.run(chat, "update")).rejects.toThrow("JSON");
  expect(await store.getMemoryMeta(chat)).toEqual(empty);
  await runs.run(chat, "update");
  expect(model.mock.calls[2]?.[0].prompt).toContain("接着练习通分");
  expect(await store.getMemoryMeta(chat)).not.toEqual(empty);

  await addNotebookEvidence();
  model.mockResolvedValueOnce(fact("问答和笔记显示学习者练习通分", "知识水平", ["chat", "notebook"]));
  await runs.run(profile, "update");
  const before = await memory.readDocument(chat);
  await memory.saveRaw(chat, before.content.replace("练习通分", "开始练习带分数"));
  model.mockResolvedValueOnce(fact("问答和笔记显示学习者练习带分数", "知识水平", ["chat", "notebook"]));
  await runs.run(profile, "update");
  expect(model.mock.calls.at(-1)?.[0].prompt).toContain("开始练习带分数");
  expect(model.mock.calls.at(-1)?.[0].prompt).toContain("补充来源");
  expect(model.mock.calls.at(-1)?.[0].prompt).toContain("复盘分数练习");
  expect((await memory.readDocument(profile)).count).toBe(2);
  await expect(runs.run(prefs, "update")).rejects.toThrow("显式偏好");
  await expect(runs.run(prefs, "audit")).rejects.toThrow("显式偏好");
});

it("依模块名附完整 L2 并在 L2 检查中附完整未截断的原文，拒绝违规行", async () => {
  const { memory, model, runs, turn, addNotebookEvidence } = await harness();
  const long = "原题与反馈。".repeat(2000) + "原文结尾";
  await turn("s1", long);
  model.mockResolvedValueOnce(fact("正在尝试约分"));
  await runs.run(chat, "update");
  await addNotebookEvidence();
  model.mockResolvedValueOnce(fact("问答和笔记显示正在练习", "知识水平", ["chat", "notebook"]));
  await runs.run(profile, "update");
  const audit = JSON.stringify({ edits: [
    { op: "replace", line: 4, new_text: "问答和笔记显示已开始练习", refs: ["chat", "notebook"] },
    { op: "replace", line: 2, new_text: "不应编辑此行", refs: ["chat", "notebook"] },
  ] });
  model.mockResolvedValueOnce(audit);
  const events: MemoryRunEvent[] = [];
  await runs.run(profile, "audit", {}, (event) => events.push(event));
  expect(model.mock.calls.at(-1)?.[0].prompt).toContain((await memory.readDocument(chat)).content);
  expect(model.mock.calls.at(-1)?.[0].prompt).toContain("来源 chat");
  expect((await memory.readDocument(profile)).content).toContain("问答和笔记显示已开始练习");
  expect(events).toContainEqual(expect.objectContaining({ type: "filtered" }));

  model.mockResolvedValueOnce(JSON.stringify({ edits: [{ op: "replace", line: 4, new_text: "学习者完全理解", refs: ["chat:s1"] }] }));
  await runs.run(chat, "audit", {}, (event) => events.push(event));
  expect(model.mock.calls.at(-1)?.[0].prompt).toContain(long);
  expect((await memory.readDocument(chat)).content).toContain("正在尝试约分");
  expect(events).toContainEqual(expect.objectContaining({ type: "filtered", reason: expect.stringContaining("完全理解") }));
});

it("画像写入只接受两个当前来源，检查不能将合法画像改成单来源", async () => {
  const { memory, model, runs, turn, addNotebookEvidence } = await harness();
  await turn("s1", "练习分数");
  await addNotebookEvidence();
  model.mockResolvedValueOnce(fact("练习分数"));
  await runs.run(chat, "update");
  model.mockResolvedValueOnce(JSON.stringify({ facts: [
    { text: "仅问答来源的画像", section: "知识水平", refs: ["chat"] },
    { text: "问答和笔记显示正在练习分数", section: "知识水平", refs: ["chat", "notebook"] },
  ] }));
  await runs.run(profile, "update", { budget: 1 });
  expect((await memory.readL3(["profile"]))[0]?.content).toContain("问答和笔记显示正在练习分数");
  expect((await memory.readDocument(profile)).content).not.toContain("仅问答来源的画像");
  model.mockResolvedValueOnce(JSON.stringify({ edits: [
    { op: "replace", line: 4, new_text: "修改为单来源", refs: ["chat"] },
  ] }));
  await runs.run(profile, "audit");
  expect((await memory.readL3(["profile"]))[0]?.content).toContain("问答和笔记显示正在练习分数");
  model.mockResolvedValueOnce(JSON.stringify({ edits: [
    { op: "replace", line: 4, new_text: "去重时修改为单来源", refs: ["chat"] },
  ] }));
  await runs.run(profile, "dedup", { iterations: 1 });
  expect((await memory.readL3(["profile"]))[0]?.content).toContain("问答和笔记显示正在练习分数");
  expect((await memory.readDocument(profile)).content).not.toContain("去重时修改为单来源");
});

it("去重禁止插入并保留并集证据，零改动时提前结束且只执行一次归并", async () => {
  const { memory, model, runs, turn } = await harness();
  await turn("s1", "学习分数");
  await turn("s2", "继续学习分数");
  await memory.saveSettings({ dedup: { auto_after_update: true } });
  model.mockResolvedValueOnce(JSON.stringify({ facts: [
    { text: "练习分数", section: "话题", refs: ["chat:s1"] },
    { text: "学习分数", section: "话题", refs: ["chat:s2"] },
  ] })).mockResolvedValueOnce(JSON.stringify({ edits: [
    { op: "replace", line: 4, new_text: "练习分数", refs: ["chat:s1"] },
    { op: "delete", line_start: 5, line_end: 5, reason: "合并到 L4" },
    { op: "insert", after_line: 4, text: "不得插入", refs: ["chat:s1"] },
  ] })).mockResolvedValueOnce('{"edits":[]}');
  const events: MemoryRunEvent[] = [];
  await runs.run(chat, "update", { budget: 1 }, (event) => events.push(event));
  const doc = await memory.readDocument(chat);
  expect(doc.doc.sections[0]?.entries).toMatchObject([{ text: "练习分数", refs: ["chat:s1", "chat:s2"] }]);
  expect(events.filter((event) => event.type === "stage" && event.stage === "merge" && event.done === 0)).toHaveLength(1);
  expect(model).toHaveBeenCalledTimes(3);
});

it("取消后保留已写结果，在后续运行中逐步撤销正文和游标，重置后全量重建", async () => {
  const { store, memory, model, runs, turn } = await harness();
  await turn("s1", "第一段".repeat(150));
  await turn("s2", "第二段".repeat(150));
  await memory.saveSettings({ chunking: { min_chunk_chars: 200, max_chunk_chars: 320, overlap_ratio: 0 },
    dedup: { auto_after_update: false } });
  let count = 0;
  model.mockImplementation(async ({ prompt }) => {
    const id = JSON.parse(prompt).可引用来源[0];
    return fact(`练习 ${++count}`, "话题", [id]);
  });
  const result = await runs.run(chat, "update", {}, (event) => { if (event.type === "saved") runs.cancel(chat); });
  expect(result).toBe("cancelled");
  expect(model).toHaveBeenCalledOnce();
  expect((await memory.readDocument(chat)).count).toBe(1);
  const first = await store.getMemoryMeta(chat);
  await memory.saveSettings({ dedup: { auto_after_update: false } });
  model.mockResolvedValueOnce('{"facts":[]}');
  await runs.run(chat, "update", { budget: 1 });
  expect(runs.undoCount(chat)).toBe(2);
  await runs.undo(chat);
  expect(await store.getMemoryMeta(chat)).toEqual(first);
  await runs.undo(chat);
  expect(await store.getMemoryDoc(chat)).toBeNull();
  expect(await store.getMemoryMeta(chat)).toBeNull();
  model.mockResolvedValueOnce(fact("重新整理"));
  await runs.run(chat, "update", { budget: 1 });
  await runs.reset(chat);
  expect(await store.getMemoryMeta(chat)).toBeNull();
  expect((await memory.readDocument(chat)).count).toBe(0);
  expect(runs.undoCount(chat)).toBe(0);
});

it("同一份文档运行时拒绝重复启动和重置，取消后拒绝保存后到的响应", async () => {
  const { store, model, runs, turn } = await harness();
  await turn("s1", "问答");
  let begin = () => {};
  let finish = (_value: string) => {};
  const started = new Promise<void>((resolve) => { begin = resolve; });
  const answer = new Promise<string>((resolve) => { finish = resolve; });
  model.mockImplementation(async () => { begin(); return answer; });
  const run = runs.run(chat, "update");
  await started;
  await expect(runs.run(chat, "audit")).rejects.toThrow("正在整理");
  await expect(runs.reset(chat)).rejects.toThrow("正在整理");
  runs.cancel(chat);
  finish(fact("取消后的数据"));
  expect(await run).toBe("cancelled");
  expect(await store.getMemoryDoc(chat)).toBeNull();
});

it("去重只返回删除重复行时，仍汇总保留行与删除行的证据", async () => {
  const { memory, model, runs, turn } = await harness();
  await turn("s1", "练习约分");
  await turn("s2", "订正约分");
  const raw = "# 问答\n\n## 话题\n- 分数约分 [^1] <!--m_00000000000000000000000001-->\n" +
    "- 分数约分 [^2] <!--m_00000000000000000000000002-->\n\n---\n\n[^1]: chat:s1\n[^2]: chat:s2\n";
  await memory.saveRaw(chat, raw);
  model.mockResolvedValueOnce(JSON.stringify({ edits: [{ op: "delete", line_start: 5, line_end: 5, reason: "合并到第 4 行" }] }));
  await runs.run(chat, "dedup", { iterations: 1 });
  const entries = (await memory.readDocument(chat)).doc.sections[0]?.entries;
  expect(entries).toMatchObject([{ text: "分数约分", refs: ["chat:s1", "chat:s2"] }]);
});

function rawFacts(entries: { text: string; ref: string }[]) {
  return "# 文档\n\n## 话题\n" + entries.map(({ text }, i) =>
    `- ${text} [^${i + 1}] <!--m_${String(i + 1).padStart(26, "0")}-->`).join("\n") +
    "\n\n" + entries.map(({ ref }, i) => `[^${i + 1}]: ${ref}`).join("\n");
}

it("默认预算以一次请求核验五条同源事实，去掉列表符且不重复增补", async () => {
  const { memory, runs, model, turn } = await harness();
  await turn("s1", "完整原文");
  await memory.saveRaw(chat, rawFacts(Array.from({ length: 5 }, (_, i) => ({ text: "活动" + i, ref: "chat:s1" }))));
  model.mockResolvedValue(JSON.stringify({ edits: [
    { op: "replace", line: 4, new_text: "- 活动零", refs: ["chat:s1"] },
    { op: "insert", after_line: 4, text: "- 活动1", refs: ["chat:s1"] },
  ] }));
  await runs.run(chat, "audit");
  expect(model).toHaveBeenCalledTimes(1);
  expect(model.mock.calls[0]?.[0].prompt.match(/完整原文/g)).toHaveLength(1);
  const doc = await memory.readDocument(chat);
  expect(doc.count).toBe(5);
  expect(doc.content).toContain("- 活动零");
  expect(doc.content).not.toContain("- - ");
});

it("更新近期记忆按原活动日期区分当日和上月", async () => {
  const { memory, runs, model, turn } = await harness();
  await turn("now", "今日题");
  await turn("old", "上月题", -30 * 86400);
  await memory.saveRaw(chat, rawFacts([{ text: "当日约分", ref: "chat:now" }, { text: "上月代数", ref: "chat:old" }]));
  model.mockImplementation(async ({ prompt }) => {
    const material = JSON.parse(prompt).学习材料;
    const days = [0, 30].map((days) => new Date((clock.nowSeconds() - days * 86400) * 1000).toISOString().slice(0, 10));
    expect(material).toContain(days[0] + "] 当日约分");
    expect(material).toContain(days[1] + "] 上月代数");
    return JSON.stringify({ facts: ["本周", "更早"].map((section, i) => ({
      text: ["当日约分", "上月代数"][i], section, refs: ["chat"], evidence_ids: ["E" + (i + 1)],
    })) });
  });
  const key = { layer: "L3", docKey: "recent" } as const;
  await runs.run(key, "update");
  expect((await memory.readL3(["recent"]))[0]?.content).toMatch(/## 本周\s+- 当日约分[\s\S]*## 更早\s+- 上月代数/);
});

it("手工增删来源与同批无关删除只改变各自条目的依赖", async () => {
  const { store, memory, runs, model, turn, addNotebookEvidence } = await harness();
  await turn("s1", "约分");
  await memory.saveRaw(chat, rawFacts([{ text: "约分", ref: "chat:s1" }]));
  await addNotebookEvidence();
  const key = { layer: "L3", docKey: "scope" } as const;
  const source = rawFacts([{ text: "练习约分", ref: "chat" }, { text: "复盘分数", ref: "notebook" }]);
  await memory.saveRaw(key, source);
  await memory.saveRaw(key, source.replace("练习约分 [^1]", "练习约分 [^1], [^2]"));
  expect((await memory.readL3(["scope"]))[0]?.count).toBe(2);
  const document = await memory.readDocument(key);
  const id = document.doc.sections[0]!.entries[0]!.id;
  const pins = async () => JSON.parse((await store.getMemoryMeta(key))!.meta_json).source_entities[id];
  expect(await pins()).toEqual({ chat: ["chat:s1"], notebook: ["notebook:c1"] });
  await memory.saveRaw(key, source);
  model.mockResolvedValue(JSON.stringify({ edits: [
    { op: "replace", line: 4, new_text: "继续约分", refs: ["chat"] },
    { op: "delete", line_start: 5, line_end: 5, reason: "已过时" },
  ] }));
  await runs.run(key, "audit");
  expect(await pins()).toEqual({ chat: ["chat:s1"] });
  const card = await store.getKnowledgeCard("c1");
  await store.saveKnowledgeCard({ ...card!, deleted_at: clock.nowSeconds() });
  expect((await memory.readL3(["scope"]))[0]?.content).toContain("继续约分");
});

it("去重保留显式绝对偏好的全部来源，旧格式画像合并失败时保留两行", async () => {
  const { memory, runs, model, turn, addNotebookEvidence } = await harness();
  const refs = ["chat:00000000000000000000000001", "chat:00000000000000000000000002"];
  await memory.saveRaw(prefs, rawFacts(refs.map((ref) => ({ text: "总是用 TypeScript 写代码", ref }))));
  const remove = { op: "delete", line_start: 5, line_end: 5, reason: "合并到 L4" };
  model.mockResolvedValueOnce(JSON.stringify({ edits: [remove] }));
  await runs.run(prefs, "dedup", { iterations: 1 });
  expect((await memory.readDocument(prefs)).doc.sections[0]?.entries).toMatchObject([{ refs }]);
  await turn("s1", "练习");
  await memory.saveRaw(chat, rawFacts([{ text: "约分", ref: "chat:s1" }]));
  await addNotebookEvidence();
  const key = { layer: "L3", docKey: "scope" } as const;
  const original = await memory.readDocument(chat);
  await memory.saveRaw(chat, original.content.replace(original.doc.sections[0]!.entries[0]!.id, memory.newEntryId()));
  const old = (await memory.readDocument(chat)).doc.sections[0]!.entries[0]!.id;
  await memory.saveRaw(key, rawFacts([{ text: "问答练习", ref: old }, { text: "复盘练习", ref: "notebook" }]));
  model.mockResolvedValueOnce(JSON.stringify({ edits: [
    { op: "replace", line: 4, new_text: "完全理解了", refs: ["chat"] }, remove,
  ] }));
  await runs.run(key, "dedup", { iterations: 1 });
  expect((await memory.readDocument(key)).count).toBe(2);
  model.mockResolvedValueOnce(JSON.stringify({ edits: [remove] }));
  await runs.run(key, "dedup", { iterations: 1 });
  expect((await memory.readDocument(key)).doc.sections[0]?.entries).toMatchObject([{ refs: ["chat", "notebook"] }]);
});

it("只推进游标时使用当前时钟，重置后不重放旧日志", async () => {
  const { memory, store, runs, model, turn } = await harness();
  await turn("s1", "约分");
  model.mockResolvedValueOnce(fact("练习约分"));
  await runs.run(chat, "update");
  const start = clock.nowSeconds();
  const now = vi.spyOn(memory.clock, "nowSeconds").mockReturnValue(start + 500);
  try {
    await turn("s1", "继续", 1);
    model.mockResolvedValueOnce('{"facts":[]}');
    await runs.run(chat, "update");
    expect((await store.getMemoryMeta(chat))?.updated_at).toBe(start + 500);
    expect((await store.getMemoryDoc(chat))?.updated_at).toBe(start);
    await runs.reset(chat);
    const listener = vi.fn();
    runs.subscribe(chat, listener)();
    expect(listener).not.toHaveBeenCalled();
  } finally { now.mockRestore(); }
});

it("精通对话续聊重抽，画像须有第二个模块的有效证据", async () => {
  const { store, memory, model, runs, turn, addNotebookEvidence } = await harness();
  await turn("s1", "精通辅导讨论分数");
  const tutor = { ...(await store.getSession("s1"))!, kind: "mastery", path_id: "p" };
  await store.updateSession(tutor);
  const reference = ["chat:mastery:s1"];
  model.mockResolvedValueOnce(fact("练习通分", "话题", reference));
  await runs.run(chat, "update");
  expect((await memory.readDocument(chat)).content).toContain(reference[0]);
  model.mockResolvedValueOnce(fact("只靠聊天的画像", "知识水平", ["chat"]));
  await runs.run(profile, "update");
  expect((await memory.readDocument(profile)).count).toBe(0);
  model.mockReset();
  await store.saveMessage({ message_id: "next", session_id: "s1", role: "assistant", status: "committed",
    turn_id: "next", content: "又练了约分", metadata: null, created_at: clock.nowSeconds()+1 });
  model.mockResolvedValueOnce(fact("开始练约分", "话题", reference));
  await runs.run(chat, "update");
  expect(model.mock.calls[0]?.[0].prompt).toContain("又练了约分");
  await addNotebookEvidence();
  model.mockResolvedValueOnce(fact("问答和笔记显示正在练习分数", "知识水平", ["chat", "notebook"]));
  await runs.run(profile, "update");
  expect((await memory.readL3(["profile"]))[0]?.content).toContain("问答和笔记显示正在练习分数");
});

it("按次选择绑定实际模型，started 和每轮 input 与调用共用同一配置", async () => {
  const { memory, model, turn } = await harness();
  const { modelConfig } = await import("../../../runtime/src/__tests__/deepseek-fixture");
  const selected = { ...modelConfig, model: "openai/fixture-second" };
  const select = vi.fn(async (id?: string) => (id === selected.model ? selected : modelConfig));
  const runs = new MemoryRunController(memory, model, select);
  await turn("s1","分数通分");
  model.mockResolvedValue('{"facts":[]}');
  const events: MemoryRunEvent[] = [];
  await runs.run(chat,"update",{modelOverride:{modelId:selected.model}},event => events.push(event));
  expect(select).toHaveBeenCalledTimes(1);
  expect(events.filter(event => event.type === "started" || event.type === "input").map(event => event.modelId))
    .toEqual(["fixture-second","fixture-second"]);
  expect(model.mock.calls[0]![0].config).toBe(selected);
  await expect(runs.run(chat,"update",{modelOverride:{modelId:"unconfigured"}})).rejects.toThrow("不可用");
});
