import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MemoryAppStore, MemorySecretStore } from "@learn-pace/infra";
import { loadModelConfigFromEnv, requestModelId } from "@learn-pace/runtime";
import { AppBootstrapService, LearnerAccountProfileService, hasKnowledgeValue, messageKnowledgeProvenances } from "../src/index.js";

const config = loadModelConfigFromEnv(process.env);
const title = process.env.IMA_TEST_LIBRARY ?? "Learn Pace 14a PoC 261126";
const clientId = process.env.IMA_Client_ID ?? process.env.IMA_CLIENT_ID;
const apiKey = process.env.IMA_API_Key ?? process.env.IMA_API_KEY;
assert(clientId && apiKey, "缺少 IMA 测试库凭据");
assert.match(requestModelId(config), /deepseek.*flash/i);
const store = new MemoryAppStore();
const outgoing: { instructions: string; tools: string[]; containsMarker: boolean }[] = [];
const app = new AppBootstrapService(store, new MemorySecretStore(), { makeId: randomUUID, fetch: async (url, init) => {
  if (String(url).startsWith(config.baseUrl)) {
    const body = JSON.parse(String(init?.body));
    outgoing.push({ instructions: body.messages[0]?.content, tools: (body.tools ?? []).map((t: {function:{name:string}}) => t.function.name),
      containsMarker: /蓝砂回声舟|CobaltEchoKestrel/.test(JSON.stringify(body.messages)) });
  }
  return fetch(url, init);
} });
const account = new LearnerAccountProfileService(store);
await account.apply({ age:"12",grade_level:"七年级",curriculum:"初中数学",language:"中文",reading_level:"入门",explanation_style:"每次用一个短例子" });
const knowledge = app.createKnowledgeService();
const connected = await knowledge.connect({ displayName:"验收只读连接", clientId, apiKey });
assert(hasKnowledgeValue(connected), "测试连接未就绪：" + connected.status);
const connection = connected.value.connection_id;
const found = await knowledge.discover(connection,title);
assert(hasKnowledgeValue(found), "测试库搜索失败：" + found.status);
const library = found.value.items.find(item => item.name === title);
assert(library, "没有找到指定的合成测试知识库");
const bound = await knowledge.bind(connection,library.id);
assert(hasKnowledgeValue(bound), "绑定失败：" + bound.status);
const mastery = app.createMasterySessionService();
const topic = await mastery.createTopic({ goal:"从合成笔记练习资料核对",materials:[{kind:"knowledge_base",bindingId:bound.value.binding_id}] });
await topic.opening;
await app.saveModelSettings({ baseUrl:config.baseUrl, model:config.model, apiKey:config.apiKey });
const first = await mastery.send(topic.pathId,topic.session.session_id,
  "先搜索 LP14a-261126-NOTE，再读取原文并引用来源。根据这份资料调用 mastery_build 建立一个知识点的大纲，保持在大纲模式。");
assert.equal(first.status,"committed");
assert(messageKnowledgeProvenances(first).some(p=>p.bindingId===bound.value.binding_id), "大纲回合未取得本库证据");
await mastery.switchMode(topic.pathId,topic.session.session_id,"study");
const answer = await mastery.send(topic.pathId,topic.session.session_id,
  "请重新读取 LP14a-261126-NOTE 原文，用适合我学段的一句中文说出原文的校验词并带来源编号。");
assert.equal(answer.status,"committed");
assert(messageKnowledgeProvenances(answer).length && /蓝砂回声舟|CobaltEchoKestrel/.test(answer.content), "学习回合缺少真实笔记依据");
assert(outgoing.some(row=>row.instructions.includes("七年级") && row.tools.includes("knowledge_read")));
assert.equal((await store.get(topic.pathId))?.learning_evidence.length,0);
await knowledge.unbind(bound.value.binding_id);
const start = outgoing.length;
const local = await mastery.send(topic.pathId,topic.session.session_id,"现在只讲什么是资料核对，请用一个短例子。");
assert.equal(local.status,"committed");
assert(outgoing.slice(start).every(row=>!row.containsMarker && !row.tools.some(t=>t.startsWith("knowledge_"))), "撤权后的实际请求仍含资料");
console.info("通过 · 六字段档案、真实 IMA 测试库定大纲和学习、撤权后的实际模型请求");
