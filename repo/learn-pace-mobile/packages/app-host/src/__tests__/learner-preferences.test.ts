import { createHash } from "node:crypto";
import { createLearningProgress } from "@learn-pace/domain";
import { MemoryAppStore, MemorySecretStore, VersionConflictError } from "@learn-pace/infra";
import { expect, it, vi } from "vitest";
import { completion, modelConfig, text, toolCall } from "../../../runtime/src/__tests__/deepseek-fixture.js";
import { AppBootstrapService, LearnerAccountProfileService, LearnerPreferencesService } from "../index.js";
import { canonicalJson } from "../backup-format.js";

const clock = { nowSeconds: () => 100 };
const answer = (content = "教学回复") => completion([text(content)]);
const profileTool = (args: Record<string, unknown>) => completion([toolCall("mastery_profile", args)], "tool_calls");
const sha256 = async (value: string) => createHash("sha256").update(value).digest("hex");

function setup() {
  const store = new MemoryAppStore();
  const fetch = vi.fn<typeof globalThis.fetch>(async () => answer());
  let id = 0;
  const host = new AppBootstrapService(store, new MemorySecretStore(), { fetch, makeId: () => String(++id) });
  const prefs = new LearnerPreferencesService(store, clock);
  const chat = host.createLf01ChatService(clock);
  const mastery = host.createMasterySessionService(clock);
  const request = (index: number) => JSON.parse(String(fetch.mock.calls[index]?.[1]?.body));
  return { store, fetch, host, prefs, chat, mastery, request };
}

it("snapshots saved device preferences per request and reads new values on regeneration and side chat", async () => {
  const { prefs, chat, fetch, host, store, request } = setup();
  await host.saveModelSettings(modelConfig);
  await prefs.save({ language: "zh", detail: "concise", prefer_examples: true });
  const next = { language: "bilingual", detail: "detailed", prefer_examples: false } as const;
  fetch.mockImplementationOnce(async () => {
    await prefs.save(next);
    return answer("一段可选的解释。");
  });
  const result = await chat.sendNew("这次用英文");
  expect(request(0).messages[0].content).toContain("本轮学习者的明确要求");
  expect(request(0).messages[0].content).toContain('"本机讲解详略":"简洁"');
  expect(request(0).messages.at(-1).content).toBe("这次用英文");
  await chat.regenerate(result.session_id, result.message_id);
  expect(request(1).messages[0].content).toContain('"本机讲解详略":"详细"');
  expect(await new LearnerPreferencesService(store).read()).toEqual(next);
  const refreshed = await store.getMessage(result.message_id);
  if (!refreshed) throw new Error("Missing assistant message");
  const thread = await chat.createThread(result.session_id, result.message_id,
    { text: refreshed.content, start: 0, end: refreshed.content.length });
  await chat.send(thread.thread_id, "展开说说。");
  expect(request(2).messages[0].content).toContain('"本机示例偏好":"按需举例"');
  await prefs.save({});
  await chat.send(result.session_id, "现在默认怎么讲？");
  expect(request(3).messages[0].content).not.toContain("讲解表达背景");
});

it("reads topic preferences only in mastery and rejects overwriting revisions during offline profile editing", async () => {
  const { prefs, mastery, host, store, request, chat } = setup();
  await store.save(createLearningProgress({ book_id: "path" }));
  const changed = await mastery.updateLearnerProfile("path", { preferences: "先讲公式", notes: "待清除" }, 0);
  await expect(mastery.updateLearnerProfile("path", { notes: "旧草稿" }, 0)).rejects.toBeInstanceOf(VersionConflictError);
  expect((await mastery.readTopic("path")).learnerProfile?.notes).toBe("待清除");
  await mastery.updateLearnerProfile("path", { notes: "", teaching_strategy: "probe_first" }, changed.revision);
  await prefs.save({ prefer_examples: true });
  await host.saveModelSettings(modelConfig);
  const session = await mastery.createSession("path", "outline");
  await mastery.send("path", session.session_id, "规划课程");
  expect(request(0).messages[0].content).toContain('"精通主题偏好":"先讲公式"');
  expect(request(0).messages[0].content).toContain('"本机示例偏好":"优先举例"');
  const reply = await chat.sendNew("聊聊学习方法");
  const side = await chat.createThread(reply.session_id, reply.message_id, { text: reply.content, start: 0, end: reply.content.length });
  await chat.send(side.thread_id, "为什么？");
  expect(request(1).messages[0].content).not.toContain("先讲公式");
  expect(request(2).messages[0].content).not.toContain("先讲公式");
  expect((await mastery.readTopic("path")).learnerProfile?.notes).toBe("");
});

it("preserves blank omissions and clears only the field requested in the current revision", async () => {
  const { store, fetch, host, mastery, request } = setup();
  await store.save(createLearningProgress({ book_id: "path" }));
  await mastery.updateLearnerProfile("path", { target_level: "会做题", time_budget: "每周一小时", notes: "继续保留" }, 0);
  await host.saveModelSettings(modelConfig);
  const session = await mastery.createSession("path", "outline");
  const send = (value: string) => mastery.send("path", session.session_id, value);
  fetch.mockResolvedValueOnce(profileTool({ time_budget: "每周两小时", target_level: "  " }));
  await send("现在每周两小时");
  expect((await mastery.readTopic("path")).learnerProfile).toMatchObject({ target_level: "会做题", time_budget: "每周两小时" });
  for (const [user, args] of [
    ["不要删除时间预算", { clear_fields: ["time_budget"], clear_request_quote: "删除时间预算", expected_revision: 2 }],
    ["请删除时间预算", { clear_fields: ["notes"], clear_request_quote: "请删除时间预算", expected_revision: 2 }],
    ["请删除时间预算", { clear_fields: ["time_budget"], clear_request_quote: "请删除时间预算", expected_revision: 1 }],
  ] as const) {
    fetch.mockResolvedValueOnce(profileTool(args));
    await send(user);
    expect((await mastery.readTopic("path")).learnerProfile).toMatchObject({ notes: "继续保留", time_budget: "每周两小时" });
  }
  fetch.mockResolvedValueOnce(profileTool({
    clear_fields: ["time_budget"], clear_request_quote: "请删除时间预算", expected_revision: 2,
  }));
  await send("请删除时间预算");
  expect(JSON.parse(request(fetch.mock.calls.length - 1).messages.at(-1).content)).toMatchObject({
    ok: true, changed_fields: ["time_budget"], path_revision: 3, learner_profile: { time_budget: "", notes: "继续保留" },
  });
});

it("previews, restores and validates explicit preferences using the existing backup format", async () => {
  const { host, prefs } = setup();
  const backup = host.createBackupRestoreService("1", sha256, clock);
  const old = JSON.stringify(await backup.exportBackup());
  await prefs.save({ detail: "detailed" });
  const data = await backup.exportBackup();
  expect(data.manifest.format_version).toBe(2);
  expect((await backup.inspectBackup(JSON.stringify(data))).hasTeachingPreferences).toBe(true);
  expect((await backup.inspectBackup(old)).hasTeachingPreferences).toBe(false);
  expect(await prefs.read()).toEqual({ detail: "detailed" });
  await backup.restoreBackup(old);
  expect(await prefs.read()).toEqual({});
  await backup.restoreBackup(JSON.stringify(data));
  expect(await prefs.read()).toEqual({ detail: "detailed" });
  const malformed = { ...data.payload, settings: [
    { name: "learner_teaching_preferences", value: JSON.stringify({ detail: "undefined-enum", updated_at: 100 }) },
  ] };
  const integrity = { ...data.integrity, digest: await sha256(canonicalJson({ manifest: data.manifest, payload: malformed })) };
  await expect(backup.inspectBackup(JSON.stringify({ ...data, payload: malformed, integrity }))).rejects.toThrow();
});

it("草稿跨实例恢复且不出站，应用后问答、小老师和精通按表达优先级读取", async () => {
  const { store, host, chat, mastery, request, prefs } = setup();
  const service = new LearnerAccountProfileService(store, clock);
  const draft = { age: "12", grade_level: "七年级", language: "中文", curriculum: "基础数学", reading_level: "入门", explanation_style: "<举例>" };
  await service.saveDraft(draft);
  expect(await new LearnerAccountProfileService(store).form()).toEqual(draft);
  await host.saveModelSettings(modelConfig);
  const first = await chat.sendNew("请讲约分");
  expect(JSON.stringify(request(0))).not.toContain("七年级");
  expect(JSON.stringify(await host.createBackupRestoreService("1", sha256, clock).exportBackup())).not.toContain("learner_account_profile_draft");
  await service.apply(draft);
  await prefs.save({ detail:"concise" });
  const reply = (await store.listMessages(first.session_id)).find(row => row.role === "assistant")!;
  const thread = await chat.createThread(reply.session_id, reply.message_id,{ text:reply.content,start:0,end:reply.content.length });
  await chat.send(thread.thread_id,"请解释");
  const side = request(1).messages[0].content;
  expect(side).toContain("本机偏好 > 六字段基础档案 > 所选回答风格");
  expect(side).toContain("\\u003c举例\\u003e");
  const topic = await mastery.createTopic({ goal:"精通分数" }); await topic.opening;
  expect(request(2).messages[0].content).toContain("七年级");
  await chat.send(reply.session_id,"再试一次"); expect(request(3).messages[0].content).toContain("七年级");
  await service.apply({});
  expect(await service.read()).toBeNull(); expect(await service.form()).toEqual({});
});
