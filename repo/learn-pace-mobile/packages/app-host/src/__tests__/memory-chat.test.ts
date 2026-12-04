import { MemoryAppStore, MemorySecretStore } from "@learn-pace/infra";
import { expect, it, vi } from "vitest";
import { completion, text, toolCall } from "../../../runtime/src/__tests__/deepseek-fixture.js";
import { AppBootstrapService, LearnerPreferencesService } from "../index";

import { seedMemorySources, chatsKey, profileKey } from "../../scripts/memory-fixture.js";
import { MemoryRunController } from "../memory/consolidator.js";

const clock = { nowSeconds: () => 1_800_000_000 };
const scope = { layer: "L3", docKey: "scope" } as const;
const article = "# 学习范围\n\n## 练习中\n- 单轮附件测试内容 [^1] <!--m_00000000000000000000000001-->\n\n---\n\n[^1]: notebook\n";

async function harness() {
  const store = new MemoryAppStore();
  const secrets = new MemorySecretStore();
  const fetch = vi.fn<typeof globalThis.fetch>();
  let id = 0;
  const host = new AppBootstrapService(store, secrets, { fetch, makeId: () => `id-${++id}` });
  await host.saveModelSettings({ baseUrl: "https://example.test/v1", apiKey: "fixture" });
  const chat = host.createLf01ChatService(clock);
  const { service: memory, runs } = host.createMemoryServices(clock);
  async function saveScope() {
    await store.saveKnowledgeCard({ card_id: "c1", title: "学习卡片", content: "练习比例", note: "",
      source_kind: "chat", path_id: null, source_session_id: null, source_message_id: null, source_interaction_id: null,
      deleted_at: null, created_at: clock.nowSeconds(), updated_at: clock.nowSeconds() });
    await memory.saveRaw({ layer: "L2", docKey: "notebook" },
      "# 笔记\n\n## 主题\n- 练习比例 [^1] <!--m_00000000000000000000000001-->\n\n[^1]: notebook:c1");
    await memory.saveRaw(scope, article);
  }
  function request(index: number) {
    const body = fetch.mock.calls[index]?.[1]?.body;
    if (typeof body !== "string") throw new Error("缺少请求正文");
    return body;
  }
  return { store, fetch, chat, memory, request, runs, saveScope, secrets, knowledge: host.createKnowledgeService(clock) };
}

it("按 L3 内容挂载 read_memory，显式偏好幂等写入并提示已锁定本机教学偏好", async () => {
  const { store, chat, memory, fetch, request } = await harness();
  const prefs = new LearnerPreferencesService(store, clock);
  await prefs.save({ language: "zh" });
  const preference = { op: "add", text: "以后优先用英文举例" };
  const write = (args = preference) => completion([toolCall("write_memory", args)], "tool_calls");
  fetch.mockResolvedValueOnce(write()).mockResolvedValueOnce(completion([text("已记住。")]))
    .mockResolvedValueOnce(write({ ...preference, text: "以后  优先用英文举例" })).mockResolvedValueOnce(completion([text("已经保存。")]))
    .mockResolvedValueOnce(completion([toolCall("read_memory", {})], "tool_calls")).mockResolvedValueOnce(completion([text("好的。")]));
  const first = await chat.sendNew("以后优先用英文举例");
  expect(first.status).toBe("committed");
  expect(request(0)).toContain('"name":"write_memory"');
  expect(request(0)).not.toContain('"name":"read_memory"');
  expect(request(1)).toContain("讲解语言=中文");
  await chat.send(first.session_id, "以后优先用英文举例，记住这条长期偏好");
  expect(request(2)).toContain('"name":"read_memory"');
  await chat.send(first.session_id, "我保存过什么偏好？");
  expect(request(5)).toContain("以后优先用英文举例");
  expect((await memory.workspace.traces("chat")).filter(({ kind }) => kind === "preference_stated")).toHaveLength(1);
  expect((await memory.workspace.traces("chat")).filter(({ kind }) => kind === "query")).toHaveLength(3);
  expect(await prefs.read()).toEqual({ language: "zh" });
  expect((await memory.readL3(["preferences"]))[0]?.count).toBe(1);
});

it("当轮注入、重新生成时复原附件，槽位清空后提示并继续，后续回合和小老师隔离", async () => {
  const { chat, memory, store, runs, fetch, request, saveScope } = await harness();
  await saveScope();
  fetch.mockResolvedValue(completion([text("初次回答")]));
  fetch.mockImplementation(async () => completion([text("一条可以选中的回答")]));
  const reply = await chat.sendNew("用资料解释比例", [], { memoryRefs: ["scope", "scope"] });
  const user = (await chat.readConversation(reply.session_id)).messages.find(({ role }) => role === "user");
  expect(user?.metadata?.memory_refs).toEqual(["scope"]);
  expect(request(0)).toContain("单轮附件测试内容");
  await chat.regenerate(reply.session_id, reply.message_id);
  expect(request(1)).toContain("单轮附件测试内容");
  const thread = await chat.createThread(reply.session_id, reply.message_id, {
    text: "一条", start: 0, end: 2,
  });
  await chat.send(thread.thread_id, "解释这段");
  expect(request(2)).not.toMatch(/单轮附件测试内容|read_memory|write_memory/);
  await runs.reset(scope);
  const regenerated = await chat.regenerate(reply.session_id, reply.message_id);
  expect(regenerated.status).toBe("committed");
  expect(request(3)).not.toContain("单轮附件测试内容");
  expect((await store.getMessage(user?.message_id ?? ""))?.metadata?.memory_refs_missing).toEqual(["scope"]);
  await saveScope();
  await chat.send(reply.session_id, "再问一个问题");
  expect(request(4)).not.toContain("单轮附件测试内容");
  expect((await memory.workspace.traces("chat")).filter(({ kind }) => kind === "query")).toHaveLength(2);
});

it("失败、重试和空提问都不写普通问答 Trace", async () => {
  const { chat, memory, fetch, request, saveScope } = await harness();
  await saveScope();
  fetch.mockResolvedValueOnce(new Response("", { status: 502 }));
  const first = await chat.sendNew("尝试问题", [], { memoryRefs: ["scope"] });
  expect(first.status).toBe("failed");
  fetch.mockImplementation(async () => completion([text("重试成功")]));
  const repeated = await chat.retry(first.session_id, first.message_id);
  expect(repeated.status).toBe("committed");
  expect(request(1)).toContain("单轮附件测试内容");
  await expect(chat.send(first.session_id, " ")).rejects.toThrow();
  expect(await memory.workspace.traces("chat")).toEqual([]);
});

it("解绑来源后，模型请求的当轮附件和 read_memory 结果都会过滤派生记忆", async () => {
  const { chat, memory, store, secrets, knowledge, fetch, request } = await harness();
  const credential = "ima-credentials.fixture";
  await secrets.setItem(credential, '{"clientId":"fixture","apiKey":"fixture"}');
  await store.saveProviderConnection({ connection_id: "conn", display_name: "知识库", provider: "ima", status: "ready",
    credential_ref: credential, last_error: null, created_at: 1, updated_at: 1 });
  await store.saveSourceBinding({ binding_id: "library", connection_id: "conn", provider: "ima", remote_kb_id: "remote",
    name: "资料", description: "", base_type: "", role_type: "", enabled: 1, writable: 0, created_at: 1, updated_at: 1 });
  await memory.saveRaw({ layer: "L2", docKey: "kb" },
    "# 知识库\n\n## 兴趣\n- 待撤权资料 [^1] <!--m_00000000000000000000000001-->\n\n[^1]: kb:library");
  await memory.saveRaw(scope, article.replace("notebook", "kb"));
  await memory.writePreference({ op: "add", text: "以后用中文讲解", sessionId: "s", turnId: "t" });
  fetch.mockResolvedValueOnce(completion([text("已参考资料。")]));
  const before = await chat.sendNew("查看附带资料", [], { memoryRefs: ["scope"] });
  expect(before.status).toBe("committed");
  expect(request(0)).toContain("单轮附件测试内容");
  await knowledge.unbind("library");
  fetch.mockResolvedValueOnce(completion([toolCall("read_memory", {})], "tool_calls"))
    .mockResolvedValueOnce(completion([text("已读取偏好。")]));
  const after = await chat.sendNew("读取记忆", [], { memoryRefs: ["scope"] });
  expect(after.status).toBe("committed");
  expect(request(1)).not.toContain("单轮附件测试内容");
  expect(request(2)).not.toContain("单轮附件测试内容");
  expect(request(2)).toContain("以后用中文讲解");
});

it("多候选画像保留失败游标，润色与分次撤权同时作用于附件和工具出站请求", async () => {
  const { memory, store, secrets, knowledge, chat, fetch, request } = await harness();
  await seedMemorySources(store, secrets, clock, memory);
  await memory.saveSettings({ dedup: { auto_after_update: false } });
  const marker = "两处记录均出现分母相加";
  let evidenceIds: string[] | undefined;
  const runs = new MemoryRunController(memory, async ({ prompt }) => {
    expect(prompt).toContain("[E1]");
    expect(prompt).toContain("[E3]");
    return JSON.stringify({ facts: [{ section: "知识水平", text: marker, refs: ["chat", "quiz"], evidence_ids: evidenceIds }] });
  });
  for (const ids of [undefined, ["E99"], ["E3"]]) {
    evidenceIds = ids;
    await runs.run(profileKey, "update");
    expect(await store.getMemoryMeta(profileKey)).toBeNull();
    expect((await memory.readDocument(profileKey)).count).toBe(0);
  }
  evidenceIds = ["E1"];
  await runs.run(profileKey, "update");
  const profile = await memory.readDocument(profileKey);
  const id = profile.doc.sections[0]!.entries[0]!.id;
  expect(JSON.parse((await store.getMemoryMeta(profileKey))!.meta_json).source_entities[id]).toEqual({
    chat: ["chat:a"], quiz: ["quiz:mastery:fractions:attempt"],
  });
  await memory.writePreference({ op: "add", sessionId: "a", turnId: "t", text: "默认用中文" });
  const check = async (visible: boolean) => {
    const index = fetch.mock.calls.length;
    fetch.mockResolvedValueOnce(completion([toolCall("read_memory", {})], "tool_calls"))
      .mockResolvedValueOnce(completion([text("已读取。")]));
    expect((await chat.sendNew("读记忆", [], { memoryRefs: ["profile"] })).status).toBe("committed");
    expect(request(index).includes(marker)).toBe(visible);
    const messages = JSON.parse(request(index + 1)).messages as { role: string; content: unknown }[];
    expect(JSON.stringify(messages.filter((msg) => msg.role === "tool")).includes(marker)).toBe(visible);
  };
  const l2 = await memory.readDocument(chatsKey);
  await memory.saveRaw(chatsKey, l2.content.replace("我把", "学习者把"));
  await check(true);
  await knowledge.unbind("b");
  await check(true);
  await knowledge.unbind("a");
  await check(false);
});

it("自然中英文明确请求可添加和编辑，闲聊、反问、拒绝及无效目标不写入偏好", async () => {
  const { fetch, chat, memory } = await harness();
  const write = async (prompt: string, args: Record<string, unknown>, saved: boolean) => {
    const index = fetch.mock.calls.length;
    fetch.mockResolvedValueOnce(completion([toolCall("write_memory", args)], "tool_calls"))
      .mockResolvedValueOnce(completion([text("收到")]));
    await chat.sendNew(prompt);
    const messages = JSON.parse(String(fetch.mock.calls[index + 1]?.[1]?.body)).messages as { role: string; content: string }[];
    expect(JSON.parse(messages.find((m) => m.role === "tool")!.content)).toMatchObject({ saved });
  };
  const add = { op: "add", text: "代码示例用 TypeScript" };
  await write("请记录一下：代码示例用 TypeScript", add, true);
  await write("Please save this preference: use TypeScript", add, true);
  await write("Please explain why. Please remember for the long term: use TypeScript.", add, true);
  const id = (await memory.readDocument({ layer: "L3", docKey: "preferences" })).doc.sections[0]!.entries[0]!.id;
  await write("帮我把之前那条偏好改成优先用 Python", { op: "edit", target_id: id, text: "优先用 Python" }, true);
  await write("改成 Python", { op: "edit", target_id: "missing", text: "优先用 Python" }, false);
  for (const text of ["今天写代码", "我为什么要记住这个？", "这次别记住"]) await write(text, add, false);
  expect((await memory.workspace.traces("chat")).filter((row) => row.kind === "preference_stated")).toHaveLength(2);
});
