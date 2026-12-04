import { createKnowledgePoint, createLearningEvidence, createLearningModule, createLearningProgress, createPendingQuestion } from "@learn-pace/domain";
import { MemoryAppStore, MemorySecretStore, type StoredMessage, type StoredSession } from "@learn-pace/infra";
import { expect, it } from "vitest";
import { KnowledgeService } from "../extensions/knowledge/knowledge-service";
import { unavailableSourceText } from "../extensions/knowledge/provenance";
import { MemoryRunController } from "../memory/consolidator";
import { MemoryService } from "../memory/service";
import { evidenceKey } from "../mastery/study";

const now = 1_800_000_000;
const clock = { nowSeconds: () => now };
const session = { session_id: "session.1", kind: "lf01", title: "学习分数", path_id: null, mode: null,
  model_id: null, persona_id: null, compressed_summary: null, summary_up_to_msg_id: null, created_at: now - 8, updated_at: now - 3 } satisfies StoredSession;
const reply = { message_id: "a", session_id: session.session_id, role: "assistant", status: "committed",
  turn_id: "t", content: "本地完整回答", metadata: null, created_at: now - 4 } satisfies StoredMessage;

it("读取四个本地来源、计算待更新差异、提交和清空日志，并排除小老师、撤权回复和删除卡", async () => {
  const store = new MemoryAppStore();
  const secrets = new MemorySecretStore();
  const knowledge = new KnowledgeService(store, secrets, clock, () => "fixture");
  const memory = new MemoryService(store, clock, knowledge);
  const binding = "library";
  const connection = "connection";
  const credential = "ima-credentials.fixture";
  await secrets.setItem(credential, '{"clientId":"fixture","apiKey":"fixture"}');
  const conn = { connection_id: connection, display_name: "知识库", provider: "ima", status: "ready",
    credential_ref: credential, last_error: null, created_at: now, updated_at: now } as const;
  await store.saveProviderConnection(conn);
  await store.saveSourceBinding({ binding_id: binding, connection_id: connection, provider: "ima", remote_kb_id: "remote",
    name: "分数资料", description: "外部资料", base_type: "", role_type: "", enabled: 1, writable: 0,
    created_at: now, updated_at: now });
  await store.saveSession(session);
  await store.saveSession({ ...session, kind: "little_tutor", session_id: "child" });
  await store.saveMessage({ ...reply, message_id: "child-reply", session_id: "child", content: "小老师秘密" });
  await store.saveMessage({ ...reply, metadata: { knowledge_provenance: {
    bindingId: binding, connectionId: connection, provider: "ima", remoteKbId: "remote",
  } } });
  const card = { card_id: "card", title: "约分", content: "公因数", note: "下次复习", source_kind: "chat",
    path_id: null, source_session_id: session.session_id, source_message_id: "a", source_interaction_id: null,
    deleted_at: null, created_at: now, updated_at: now } as const;
  await store.saveKnowledgeCard(card);
  await store.saveKnowledgeCard({ ...card, card_id: "deleted", deleted_at: now });
  const question = createPendingQuestion({ question_id: "qc.1", knowledge_point_id: "ratio", prompt: "约分成最简？", expected_answer: "1/2" });
  await store.saveMessage({ ...reply, message_id: "qc.1", metadata: { quick_check: {
    check_id: "q", status: "graded", questions: [question], answers: { "qc.1": "2/4" }, submission_id: "s",
    grades: { "qc.1": { result: "partial", feedback: "再约分", final: true, confidence: 1 } },
  } } });
  expect(await memory.workspace.snapshot("quiz")).toMatchObject([{ id: "qc:session.1:qc.1", content: expect.stringContaining("再约分") }]);
  expect(await memory.workspace.snapshot("notebook")).toMatchObject([{ id: "card", label: "约分" }]);
  expect(await memory.workspace.snapshot("kb")).toMatchObject([{ id: binding, label: "分数资料" }]);
  const before = await memory.workspace.inspect("chat");
  expect(before.entities).toMatchObject([{ id: session.session_id, content: "助教：本地完整回答" }]);
  expect(before.pending).toMatchObject([{ kind: "added" }]);
  expect(await memory.workspace.changes("chat")).toEqual([]);
  await Promise.all([memory.workspace.refreshSnapshot("chat"), memory.workspace.refreshSnapshot("chat")]);
  expect(await memory.workspace.pendingChanges("chat")).toEqual([]);
  expect(await memory.workspace.changes("chat")).toHaveLength(1);
  const l2 = { layer: "L2", docKey: "chat" } as const;
  const l3 = { layer: "L3", docKey: "scope" } as const;
  await memory.saveSettings({ dedup: { auto_after_update: false } });
  const prompts: string[] = [];
  const outputs = [
    { facts: [{ section: "话题", text: reply.content, refs: [`chat:${session.session_id}`] }] },
    { facts: [{ section: "练习中", text: reply.content, refs: ["chat"] }] },
  ];
  const runs = new MemoryRunController(memory, async ({ prompt }) => {
    prompts.push(prompt);
    return JSON.stringify(outputs.shift() ?? { facts: [], edits: [] });
  });
  await runs.run(l2, "update");
  await runs.run(l3, "update");
  expect((await memory.readL3(["scope"]))[0]?.content).toContain(reply.content);
  await store.saveProviderConnection({ ...conn, status: "disconnected", credential_ref: null });
  const after = await memory.workspace.inspect("chat");
  expect(after.entities).toMatchObject([{ content: `助教：${unavailableSourceText}` }]);
  expect(after.pending).toMatchObject([{ kind: "modified" }]);
  await memory.workspace.clearChanges("chat");
  expect(await memory.workspace.changes("chat")).toEqual([]);
  expect(await memory.workspace.pendingChanges("chat")).toHaveLength(1);
  expect(await memory.workspace.snapshot("kb")).toEqual([]);
  expect(await memory.recall.recent()).toHaveLength(3);
  await store.saveSession({ ...session, session_id: "local" });
  await store.saveMessage({ ...reply, session_id: "local", message_id: "local-reply", content: "本地独立学习记录" });
  outputs.push(
    { facts: [{ section: "话题", text: "本地独立学习记录", refs: ["chat:local"] }] },
    { facts: [{ section: "练习中", text: "本地学习范围", refs: ["chat"] }] },
  );
  const firstAfterDisconnect = prompts.length;
  await runs.run(l2, "update");
  expect(prompts[firstAfterDisconnect]).toContain("本地独立学习记录");
  await runs.run(l3, "update");
  await runs.run(l2, "audit");
  await runs.run(l3, "dedup");
  expect(prompts.slice(firstAfterDisconnect).join("\n")).not.toContain(reply.content);
  const [scope] = await memory.readL3(["scope"]);
  expect(scope?.count).toBe(1);
  expect(scope?.content).toContain("本地学习范围");
  expect(scope?.content).not.toContain(reply.content);
  expect((await memory.readDocument(l3)).content).toContain(reply.content);
});

it("自测记忆使用实际选项正文，批改反馈保留在独立字段", async () => {
  const store = new MemoryAppStore();
  const memory = new MemoryService(store, clock);
  await store.saveSession(session);
  const question = createPendingQuestion({ question_id: "choice", knowledge_point_id: "ratio", prompt: "哪个分数更大？",
    question_type: "choice", expected_answer: "A", options: [{ label: "A", body: "2/5" }, { label: "B", body: "1/6" }] });
  await store.saveMessage({ ...reply, metadata: { quick_check: {
    check_id: "q", status: "graded", questions: [question], answers: { choice: "B" }, submission_id: "s",
    grades: { choice: { result: "wrong", feedback: "正确答案是 2/5", final: true, confidence: 1 } },
  } } });
  expect((await memory.workspace.snapshot("quiz"))[0]?.content)
    .toContain("作答：B · 1/6\n结果：wrong\n反馈：正确答案是 2/5");
});

it("精通题卡沿用已批改的真实选择，重新整理时排除旧版误归因的摘要", async () => {
  const store = new MemoryAppStore();
  const memory = new MemoryService(store, clock);
  await memory.saveSettings({ dedup: { auto_after_update: false } });
  const question = createPendingQuestion({ question_id: "q1", knowledge_point_id: "ratio", prompt: "哪个分数更大？",
    question_type: "choice", expected_answer: "A", options: [{ label: "A", body: "2/5" }, { label: "B", body: "1/6" }] });
  const interaction = { interaction_id: "exercise", path_id: "path", session_id: "study", turn_id: "turn", status: "graded",
    question, raw_answer: "B", submission_id: "submission", updated_at: now } as const;
  await store.insertInteraction(interaction);
  const evidenceId = evidenceKey(interaction, question);
  await store.save(createLearningProgress({ book_id: "path", name: "分数",
    modules: [createLearningModule({ id: "m1", name: "比较", order: 0,
      knowledge_points: [createKnowledgePoint({ id: "ratio", name: "比较分数", type: "procedure", module_id: "m1" })] })],
    learning_evidence: [createLearningEvidence({ evidence_id: evidenceId, question_id: "q1", knowledge_point_id: "ratio",
      learner_answer: "B", result: "incorrect", feedback: "正确答案是 2/5" })],
  }));
  const quiz = { layer: "L2", docKey: "quiz" } as const;
  const scope = { layer: "L3", docKey: "scope" } as const;
  const ref = `quiz:mastery:path:${evidenceId}`;
  const legacyText = "学习者选择了 2/5";
  const legacyId = "m_00000000000000000000000001";
  await memory.saveRaw(quiz, `# 测验\n\n## 错误模式\n- ${legacyText} [^1] <!--${legacyId}-->\n\n[^1]: ${ref}`);
  await store.saveMemoryDoc({ layer: "L3", doc_key: "scope", content: `# 学习范围\n\n## 练习中\n- ${legacyText} [^1] <!--${legacyId}-->\n\n[^1]: quiz`, updated_at: now });
  expect((await memory.readL3(["scope"]))[0]?.count).toBe(0);
  const prompts: string[] = [];
  const runs = new MemoryRunController(memory, async ({ prompt }) => {
    prompts.push(prompt);
    return prompts.length === 1
      ? JSON.stringify({ facts: [{ section: "错误模式", text: "学习者选择了 1/6", refs: [ref] }] })
      : JSON.stringify({ facts: [{ section: "练习中", text: "学习者练习比较分数并选择 1/6", refs: ["quiz"] }] });
  });
  await runs.run(quiz, "update");
  await runs.run(scope, "update");
  expect(prompts[0]).toContain("作答：B · 1/6");
  expect(prompts[0]).toContain("作答过程：未提交");
  expect(prompts[0]).not.toContain("正确答案是 2/5");
  expect((await memory.workspace.snapshot("quiz"))[0]?.content).toContain("反馈：正确答案是 2/5");
  expect(prompts.join("\n")).not.toContain(legacyText);
  expect((await memory.readL3(["scope"]))[0]?.content).toContain("选择 1/6");
  expect((await memory.readL3(["scope"]))[0]?.content).not.toContain(legacyText);
  expect((await memory.readDocument(quiz)).content).toContain(legacyText);
});

it("保存偏好和查询 Trace，去重时不重复写入偏好或其 Trace", async () => {
  const store = new MemoryAppStore();
  const memory = new MemoryService(store, clock);
  const input = { op: "add", text: "以后优先使用 TypeScript 示例", sessionId: "chat", turnId: "t" } as const;
  const result = await memory.writePreference(input);
  expect(await memory.writePreference({ ...input, text: "以后优先使用  typescript示例" }))
    .toEqual({ entryId: result.entryId, alreadySaved: true });
  const refs = (await memory.readDocument({ layer: "L3", docKey: "preferences" })).doc.sections[0]?.entries[0]?.refs;
  expect(await memory.workspace.traces("chat")).toMatchObject([
    { trace_id: refs?.[0], kind: "preference_stated", session_id: "chat" },
  ]);
  const query = { surface: "chat", sessionId: "chat", turnId: "t", query: "怎么约分？" } as const;
  await memory.recordQuery(query);
  await memory.recordQuery(query);
  await memory.recordQuery({ ...query, surface: "kb" });
  await memory.recordQuery({ ...query, query: "  " });
  expect((await memory.recall.recentQueries()).map(({ surface }) => surface).sort()).toEqual(["chat"]);
  await memory.workspace.clearTraces("chat");
  expect((await memory.recall.recentQueries()).map(({ surface }) => surface)).toEqual([]);
});

it("定性评估有作废判分且无测验尝试时，快照与近期活动同步移除", async () => {
  const store = new MemoryAppStore();
  const memory = new MemoryService(store, clock);
  const question = createPendingQuestion({ question_id: "why", knowledge_point_id: "ratio", prompt: "解释约分" });
  const interaction = { interaction_id: "ex", path_id: "p", session_id: "s", turn_id: "t", status: "graded",
    question, raw_answer: "同时除", submission_id: "sub", updated_at: now } as const;
  await store.insertInteraction(interaction);
  await store.save(createLearningProgress({ book_id: "p", name: "分数",
    modules: [createLearningModule({ id: "m", name: "比较", order: 0,
      knowledge_points: [createKnowledgePoint({ id: "ratio", name: "约分", type: "procedure", module_id: "m" })] })],
    learning_evidence: [createLearningEvidence({ evidence_id: evidenceKey(interaction, question), assessment_type: "qualitative",
      question_id: "why", knowledge_point_id: "ratio", timestamp: now })],
  }));
  expect(await memory.recall.recent()).toHaveLength(1);
  await store.updateInteraction({ ...interaction, grade: { questions: { why: {
    result: "partial", final: true, confidence: 1, feedback: "", voided: true,
  } } } });
  expect(await memory.workspace.snapshot("quiz")).toEqual([]);
  expect(await memory.recall.recent()).toEqual([]);
});

it("精通镜像保留讲解并剔除内部题卡，撤权后无法取回原文", async () => {
  const store = new MemoryAppStore();
  const memory = new MemoryService(store, clock);
  await store.saveSession({ ...session, session_id: "tutor", path_id: "path", kind: "mastery", title: "分数" });
  const row = { session_id: "tutor", status: "committed", turn_id: "t", created_at: now, metadata: null };
  await store.saveMessage({ ...row, role: "user", message_id: "u", content: "我不懂通分" });
  await store.saveMessage({ ...row, role: "user", message_id: "submit", content: "答案占位", metadata: { mastery_answer: {} } });
  await store.saveMessage({ ...row, role: "assistant", message_id: "a", content: '先找公倍数。\n```json\n{"question_id":"hidden"}\n```' });
  await store.saveMessage({ ...row, role: "assistant", message_id: "private", content: "已撤权原文", metadata: {
    knowledge_provenance: { provider: "ima", bindingId: "b", connectionId: "c", remoteKbId: "r" } } });
  const [entity] = await memory.workspace.snapshot("chat");
  expect(entity).toMatchObject({ id: "mastery:tutor", label: "精通辅导 · 分数", origin: { kind: "mastery_session", pathId: "path", sessionId: "tutor" } });
  expect(entity?.content).toContain("先找公倍数");
  expect(entity?.content).not.toMatch(/答案占位|question_id|已撤权原文/);
});
