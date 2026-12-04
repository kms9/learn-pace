import { createKnowledgePoint, createLearningEvidence, createLearningModule, createLearningProgress, serializeMemoryDoc } from "@learn-pace/domain";
import type { AppStore, Clock, SecretStore } from "@learn-pace/infra";
import type { MemoryService } from "../src/memory/service.js";

export const fractions = "异分母加法";
export const astronomy = "行星公转";
export const chatsKey = { layer: "L2", docKey: "chat" } as const;
export const quizKey = { layer: "L2", docKey: "quiz" } as const;
export const profileKey = { layer: "L3", docKey: "profile" } as const;

export async function seedMemorySources(store: AppStore, secrets: SecretStore, clock: Clock, memory: MemoryService) {
  const now = Math.floor(clock.nowSeconds());
  const terms = [
    { id: "a", topic: fractions, text: "我把 1/2 + 1/3 算成 2/5，直接把分母相加了。" },
    { id: "b", topic: astronomy, text: "我查阅了火星的公转周期与轨道。" },
  ];
  const credential = "ima-credentials.fixture";
  await secrets.setItem(credential, JSON.stringify({ clientId: "fixture", apiKey: "fixture" }));
  await store.saveProviderConnection({ connection_id: "test", display_name: "验收资料", provider: "ima", status: "ready",
    credential_ref: credential, last_error: null, created_at: now, updated_at: now });
  for (const { id, topic, text } of terms) {
    const time = id === "b" ? now - 30 * 86400 : now;
    await store.saveSourceBinding({ binding_id: id, connection_id: "test", provider: "ima", remote_kb_id: id, name: topic,
      description: "", base_type: "", role_type: "", enabled: 1, writable: 0, created_at: time, updated_at: time });
    await store.saveSession({ session_id: id, kind: "lf01", title: topic, path_id: null, mode: null, persona_id: null,
      model_id: null, created_at: time, updated_at: time });
    await store.saveMessage({ message_id: id + "-q", role: "user", session_id: id, turn_id: id, content: text,
      metadata: null, created_at: time - 1, status: "committed" });
    await store.saveMessage({ message_id: id + "-r", role: "assistant", session_id: id, turn_id: id, content: topic + "练习反馈",
      metadata: { knowledge_provenance: { bindingId: id, connectionId: "test", remoteKbId: id, provider: "ima" } },
      created_at: time, status: "committed" });
  }
  await store.save(createLearningProgress({ book_id: "fractions", name: fractions, modules: [
    createLearningModule({ id: "m", name: fractions, order: 0, knowledge_points: [
      createKnowledgePoint({ id: "add", module_id: "m", name: fractions, type: "procedure" }),
    ] }),
  ], learning_evidence: [createLearningEvidence({ evidence_id: "attempt", knowledge_point_id: "add",
    assessment_type: "qualitative", result: "incorrect", learner_answer: "1/2 加 1/3 等于 2/5", feedback: "需要先通分", timestamp: now })] }));
  const facts = terms.map(({ id, topic, text }) => ({ section: "话题", id: memory.newEntryId(), refs: ["chat:" + id], text: topic + "：" + text }));
  await memory.saveRaw(chatsKey, serializeMemoryDoc({ title: "问答", sections: [{ name: "话题", entries: facts }] }));
  await memory.saveRaw(quizKey, serializeMemoryDoc({ title: "测验", sections: [{ name: "错误模式", entries: [
    { id: memory.newEntryId(), section: "错误模式", text: fractions + "测验中把两个分母直接相加，结果错误。", refs: ["quiz:mastery:fractions:attempt"] },
  ] }] }));
}
