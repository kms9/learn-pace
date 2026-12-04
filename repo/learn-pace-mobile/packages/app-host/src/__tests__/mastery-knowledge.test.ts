import { createKnowledgePoint, createLearningModule } from "@learn-pace/domain";
import { MemoryAppStore, MemorySecretStore } from "@learn-pace/infra";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { completion, modelConfig, text, toolCall } from "../../../runtime/src/__tests__/deepseek-fixture.js";
import { AppBootstrapService, messageKnowledgeProvenances } from "../index.js";
import { MasteryBoundedContextService } from "../mastery/bounded-memory.js";

it("精通三模式从双库取证，撤销 A 后四条模型输入路径都隔离混合回复且 B 可用", async () => {
  const store = new MemoryAppStore(), secrets = new MemorySecretStore();
  const clock = { nowSeconds: () => 100 };
  let id = 0;
  const rounds: Response[] = [];
  const wires: { messages: {role:string;content:string}[]; tools?: {function:{name:string}}[] }[] = [];
  const secretA = "紫晶样本", secretB = "青色样本", mixed = "两库共同的结论";
  const fetch: typeof globalThis.fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body));
    if (String(url).startsWith("https://ima.qq.com/")) {
      expect(String(url)).toContain("search_knowledge");
      return Response.json({code:0, data:{info_list:[{media_id:"same", title:"资料", media_type:11,
        highlight_content:body.knowledge_base_id === "remoteA" ? secretA : secretB}],is_end:true}});
    }
    wires.push(body);
    if (body.response_format) {
      const added = JSON.parse(body.messages[1].content).exchanges[0];
      return completion([text(JSON.stringify({learner_state:[{note:added.transcript,archive_ids:[added.id]}],
        preferences:[],open_items:[],teaching_history:[],source_anchors:[]}))]);
    }
    return rounds.shift() ?? completion([text("继续教学")]);
  };
  const app = new AppBootstrapService(store,secrets,{makeId:()=>String(++id),fetch});
  const knowledge = app.createKnowledgeService(clock), mastery = app.createMasterySessionService(clock);
  await secrets.setItem("ima-credentials.fixture",'{"clientId":"test","apiKey":"fixture"}');
  await store.saveProviderConnection({connection_id:"c",provider:"ima",display_name:"测试",status:"ready",
    credential_ref:"ima-credentials.fixture",last_error:null,created_at:1,updated_at:1});
  for (const key of ["A","B"]) await store.saveSourceBinding({binding_id:key,remote_kb_id:"remote"+key,connection_id:"c",
    provider:"ima",name:"库"+key,description:"合成资料",base_type:"personal",role_type:"owner",enabled:1,writable:0,created_at:1,updated_at:1});
  const {session,pathId,opening} = await mastery.createTopic({goal:"分数测试", materials:[
    {kind:"knowledge_base",bindingId:"A"}, {kind:"knowledge_base",bindingId:"B"}]}); await opening;
  const path = (await store.get(pathId))!;
  await store.save({...path,modules:[createLearningModule({id:"m",order:0,name:"分数",knowledge_points:[createKnowledgePoint({id:"k",module_id:"m",name:"约分",type:"procedure"})]})]});
  const original = await store.get(pathId);
  await app.saveModelSettings(modelConfig);
  const ask = async (keys:string[], answer:string) => {
    for (const bindingId of keys) rounds.push(completion([toolCall("knowledge_search",{bindingId,query:"资料"})],"tool_calls"));
    rounds.push(completion([text(answer)]));
    return mastery.send(pathId,session.session_id,"查阅资料并解释"+(++id));
  };
  const a = await ask(["A"],secretA+" [S1]");
  expect(a.metadata?.knowledge_provenance).toBeDefined();
  expect(messageKnowledgeProvenances({...a,metadata:{knowledge_provenance:a.metadata?.knowledge_provenance}})).toHaveLength(1);
  await mastery.switchMode(pathId,session.session_id,"study");
  const ab = await ask(["A","B"],mixed+" [S1] [S2]");
  expect(messageKnowledgeProvenances(ab).map(p=>p.bindingId)).toEqual(["A","B"]);
  expect(ab.metadata?.citations).toHaveLength(2);
  await mastery.switchMode(pathId,session.session_id,"review");
  await ask(["B"],secretB+" [S1]");
  expect(await store.get(pathId)).toEqual(original);
  const memory = app.createMemoryServices(clock).service;
  const ref = "chat:mastery:"+session.session_id;
  await memory.saveRaw({layer:"L2",docKey:"chat"}, "# 摘要\n\n## 话题\n- "+mixed+" [^1] <!--m_00000000000000000000000001-->\n\n[^1]: "+ref);
  await memory.saveRaw({layer:"L3",docKey:"scope"}, "# 范围\n\n## 练习中\n- "+mixed+" [^1] <!--m_00000000000000000000000002-->\n\n[^1]: chat");
  expect(JSON.stringify(await memory.readL3(["scope"]))).toContain(mixed);
  const boundary = "current";
  await store.saveMessage({message_id:boundary,role:"user",content:"尚未回答",status:"committed",metadata:null,
    turn_id:"current",session_id:session.session_id,created_at:1000});
  const bounded = new MasteryBoundedContextService(store,clock,knowledge,fetch,16);
  const build = ()=>bounded.build(session.session_id,boundary,modelConfig,new AbortController().signal,()=>{});
  const before = await build(); expect(before.summary).toBeDefined();
  expect((await before.readArchive("hs-tutor-"+ab.message_id))?.excerpt).toContain(mixed);
  const backup = app.createBackupRestoreService("1", async data => createHash("sha256").update(data).digest("hex"), clock);
  const exported = await backup.exportBackup();
  const other = new MemoryAppStore();
  const restored = new AppBootstrapService(other, new MemorySecretStore(), { makeId: () => String(++id) });
  await restored.createBackupRestoreService("1", async data => createHash("sha256").update(data).digest("hex")).restoreBackup(JSON.stringify(exported));
  expect(await other.get(pathId)).toEqual(original);
  expect((await restored.createMasterySessionService().readTopic(pathId)).libraries.every(library => !library.available)).toBe(true);
  await knowledge.unbind("A");
  expect((await before.readArchive("hs-tutor-"+ab.message_id))?.excerpt).not.toContain(mixed);
  const start = wires.length;
  expect((await build()).summary?.covered_digest).not.toBe(before.summary?.covered_digest);
  const after = await ask(["B"],secretB+" [S1]");
  expect(messageKnowledgeProvenances(after).map(p=>p.bindingId)).toEqual(["B"]);
  const clean = JSON.stringify(wires.slice(start));
  expect(clean).not.toContain(secretA); expect(clean).not.toContain(mixed); expect(clean).toContain(secretB);
  expect(JSON.stringify(await memory.workspace.snapshot("chat"))).not.toContain(mixed);
  expect(JSON.stringify((await memory.readL2Evidence("chat")).doc)).not.toContain(mixed);
  expect(JSON.stringify(await memory.readL3(["scope"]))).not.toContain(mixed);
  await knowledge.unbind("B");
  await mastery.send(pathId,session.session_id,"继续");
  expect(wires.at(-1)?.tools?.some(t=>t.function.name.startsWith("knowledge_"))).toBe(false);
  expect(await store.get(pathId)).toEqual(original);
});
