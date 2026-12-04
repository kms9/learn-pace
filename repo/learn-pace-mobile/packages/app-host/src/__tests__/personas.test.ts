import { createHash } from "node:crypto";
import { createKnowledgePoint, createLearningModule, createLearningProgress } from "@learn-pace/domain";
import { MemoryAppStore, MemorySecretStore } from "@learn-pace/infra";
import { expect, it, vi } from "vitest";
import { completion, modelConfig, text, toolCall } from "../../../runtime/src/__tests__/deepseek-fixture.js";
import { AppBootstrapService, LearnerPreferencesService, PersonaService } from "../index.js";

const teacher = "builtin:teacher";
const peer = "builtin:peer";
const research = "builtin:research-assistant";
const reply = (content = "这题可以逐步理解。") => completion([text(content)]);
const clock = { nowSeconds: () => 100 };
const template = { name: "先总结", summary: "串联概念", instructions: "先说一句结论，再串联概念。" };
const sha256 = async (value: string) => createHash("sha256").update(value).digest("hex");

async function setup() {
  const store = new MemoryAppStore();
  const fetch = vi.fn<typeof globalThis.fetch>(async () => reply());
  let serial = 0;
  const id = () => `test-${++serial}`;
  const app = new AppBootstrapService(store, new MemorySecretStore(), { makeId: id, fetch });
  await app.saveModelSettings(modelConfig);
  const personas = new PersonaService(store, id, clock);
  const chat = app.createLf01ChatService(clock);
  const mastery = app.createMasterySessionService(clock);
  const point = createKnowledgePoint({ id: "ratio", name: "约分", type: "procedure", module_id: "module" });
  await store.save(createLearningProgress({ book_id: "path", modules: [createLearningModule({
    id: "module", name: "分数", order: 0, knowledge_points: [point],
  })] }));
  const request = (index: number) => JSON.parse(String(fetch.mock.calls[index]?.[1]?.body));
  return { app, store, fetch, personas, chat, mastery, request };
}

it("keeps the per-turn snapshot through a live selection change and regenerates with the original style", async () => {
  const { store, personas, chat, fetch, request } = await setup();
  fetch.mockImplementationOnce(async () => {
    const session = (await chat.listSessions())[0]!;
    await personas.select(session.session_id, peer);
    return completion([toolCall("mastery_topics", {})], "tool_calls");
  });
  const first = await chat.sendNew("查一下我的精通主题。", [], { personaId: teacher });
  expect(request(0).messages[0].content).toContain("有针对性的问题");
  expect(request(1).messages[0].content).toContain("有针对性的问题");
  expect(request(1).messages[0].content).not.toContain("并肩思考");
  const { session_id } = first;
  expect((await store.getSession(session_id))?.persona_id).toBe(peer);
  await chat.regenerate(session_id, first.message_id);
  expect(request(2).messages[0].content).toContain("有针对性的问题");
  await chat.send(session_id, "再讲讲分数。");
  expect(request(3).messages[0].content).toContain("并肩思考");
  expect(request(3).messages[0].content).not.toContain("有针对性的问题");
  expect((await store.listMessages(session_id)).filter(({ role }) => role === "user").map(({ metadata }) => metadata?.persona_id))
    .toEqual([teacher, peer]);
});

it("shares and edits a custom style, falls back when retrying a deleted style, and keeps built-ins read-only", async () => {
  const { store, personas, chat, fetch, mastery, request } = await setup();
  expect((await personas.list()).map(({ persona_id }) => persona_id)).toEqual([teacher, peer, research]);
  await expect(personas.save(template, teacher)).rejects.toThrow();
  await expect(personas.delete(peer)).rejects.toThrow();
  await expect(personas.save({ ...template, instructions: "" })).rejects.toThrow();
  const custom = await personas.save(template);
  const study = await mastery.createSession("path", "study", custom.persona_id);
  const ordinary = await chat.createSession(custom.persona_id);
  await personas.save({ ...template, name: "新名字", instructions: "先画出概念之间的关系。" }, custom.persona_id);
  expect(await personas.sessionStyle(study.session_id)).toMatchObject({ persona: { name: "新名字" } });
  expect(await personas.sessionStyle(ordinary.session_id)).toMatchObject({ persona: { name: "新名字" } });
  fetch.mockResolvedValueOnce(new Response("fixture", { status: 500 }));
  const failed = await chat.send(ordinary.session_id, "什么叫约分？");
  expect(request(0).messages[0].content).toContain("先画出概念之间的关系");
  expect(failed.status).toBe("failed");
  await personas.delete(custom.persona_id);
  expect(await personas.sessionStyle(study.session_id)).toEqual({ persona: null, missingOriginal: true });
  const retried = await chat.retry(ordinary.session_id, failed.message_id);
  expect(request(1).messages[0].content).not.toContain("回答风格（");
  expect(retried.metadata?.persona_fallback).toBe(true);
  expect((await store.listMessages(ordinary.session_id))[0]?.metadata?.persona_id).toBe(custom.persona_id);
  await personas.select(study.session_id, null);
  await mastery.switchMode("path", study.session_id, "review");
  expect((await store.getSession(study.session_id))?.persona_id).toBeNull();
});

it("keeps mode and tools independent, and keeps a parent style out of Little Tutor requests", async () => {
  const { chat, fetch, store, mastery, personas, request } = await setup();
  await new LearnerPreferencesService(store, clock).save({ language: "zh" });
  await mastery.updateLearnerProfile("path", { preferences: "优先具体例子" }, 0);
  const study = await mastery.createSession("path", "study", teacher);
  await mastery.send("path", study.session_id, "这次用英文，先举例。");
  expect(request(0).messages[0].content).toContain("本轮学习者的明确要求 > 当前精通主题的明确偏好 > 本机偏好 > 所选回答风格");
  expect(request(0).messages[0].content).toContain('"精通主题偏好":"优先具体例子"');
  expect(request(0).messages.at(-1).content).toBe("这次用英文，先举例。");
  await mastery.switchMode("path", study.session_id, "review");
  expect(await personas.sessionStyle(study.session_id)).toMatchObject({ persona: { persona_id: teacher } });
  fetch.mockResolvedValueOnce(completion([toolCall("mastery_quiz", {
    knowledge_point_id: "ratio", question: "2/4 等于多少？", question_type: "short", expected_answer: "1/2",
  })], "tool_calls"));
  const guarded = await mastery.send("path", study.session_id, "考一考还没有掌握的约分。");
  expect(guarded.metadata?.runtime).toMatchObject({ tools: [{ name: "mastery_quiz", code: "rejected" }] });
  expect(await store.getOpenInteraction("path")).toBeNull();
  const parent = await chat.sendNew("缺少来源时怎么表述？", [], { personaId: research });
  const ordinaryRequest = request(fetch.mock.calls.length - 1);
  expect(ordinaryRequest.messages[0].content).toContain("切勿编造引用");
  expect(ordinaryRequest.tools.map(({ function: { name } }: { function: { name: string } }) => name))
    .toEqual(["write_memory", "mastery_topics", "mastery_sessions", "mastery_open_session", "mastery_new_session"]);
  const thread = await chat.createThread(parent.session_id, parent.message_id,
    { text: parent.content, start: 0, end: parent.content.length });
  await chat.send(thread.thread_id, "解释这句话。");
  expect(request(fetch.mock.calls.length - 1).messages[0].content).toContain('"本机讲解语言":"中文"');
  expect(request(fetch.mock.calls.length - 1).messages[0].content).not.toContain("回答风格（");
});

it("regenerates a plain tutor response with its original style and retains the next-turn choice", async () => {
  const { personas, mastery, request } = await setup();
  const session = await mastery.createSession("path", "study", teacher);
  const first = await mastery.send("path", session.session_id, "请讲解约分。");
  await personas.select(session.session_id, peer);
  await mastery.regenerate("path", session.session_id, first.message_id);
  expect(request(1).messages[0].content).toContain("有针对性的问题");
  await mastery.send("path", session.session_id, "再解释一遍。");
  expect(request(2).messages[0].content).toContain("并肩思考");
});

it("round-trips custom and bundled style selections and falls back when a referenced custom style is missing", async () => {
  const { app, personas, chat, mastery } = await setup();
  const custom = await personas.save(template);
  const ordinary = await chat.createSession(custom.persona_id);
  const study = await mastery.createSession("path", "study", peer);
  const missing = await personas.save({ ...template, name: "将删除" });
  const old = await chat.createSession(missing.persona_id);
  await personas.delete(missing.persona_id);
  const raw = JSON.stringify(await app.createBackupRestoreService("1", sha256, clock).exportBackup());
  const restored = await setup();
  const backup = restored.app.createBackupRestoreService("1", sha256, clock);
  expect(await backup.inspectBackup(raw)).toMatchObject({ hasCustomPersonas: true, sessionPersonaCount: 3, counts: { personas: 1 } });
  await backup.restoreBackup(raw);
  expect(await restored.personas.sessionStyle(ordinary.session_id)).toMatchObject({ persona: { persona_id: custom.persona_id } });
  expect(await restored.personas.sessionStyle(study.session_id)).toMatchObject({ persona: { persona_id: peer } });
  expect(await restored.personas.sessionStyle(old.session_id)).toEqual({ persona: null, missingOriginal: true });
});
