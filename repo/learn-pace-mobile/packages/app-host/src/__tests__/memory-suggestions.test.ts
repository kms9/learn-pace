import { memorySuggestionsKey } from "@learn-pace/domain";
import { MemoryAppStore, MemorySecretStore, type StoredSourceBinding } from "@learn-pace/infra";
import { expect, it, vi } from "vitest";
import { completion, modelConfig, text } from "../../../runtime/src/__tests__/deepseek-fixture";
import { AppBootstrapService } from "../app-bootstrap";
import { provenanceOf } from "../extensions/knowledge/provenance";

const online = { online: true }, offline = { online: false };
const item = { title:"分数通分", prompt:"如何验证公分母？", source_hint:"分数练习" };
const result = () => completion([text(JSON.stringify({items:[item]}))]);
async function setup() {
  const store = new MemoryAppStore(), secrets = new MemorySecretStore();
  let stamp = 1_800_000_000, id = 0;
  const clock = { nowSeconds: () => stamp };
  const fetch = vi.fn<typeof globalThis.fetch>(async () => result());
  const app = new AppBootstrapService(store, secrets, { makeId: () => String(++id), fetch });
  const { service: memory, suggestions } = app.createMemoryServices(clock);
  const prefer = (s: string) => memory.writePreference({op:"add", text:s, sessionId:"chat", turnId:"t"});
  return { store, secrets, fetch, app, memory, suggestions, clock, prefer, advance: (seconds: number) => { stamp += seconds; } };
}

it("无模型、无素材和离线时返回空，在线按指纹与 TTL 复用，再次失败受持久节流约束", async () => {
  const h = await setup();
  expect(await h.suggestions.refresh(online)).toEqual([]);
  await h.app.saveModelSettings(modelConfig);
  expect(await h.suggestions.refresh(online)).toEqual([]);
  await h.prefer("长期偏好用图形解释分数");
  expect(await h.suggestions.refresh(online)).toEqual([item]);
  expect(await h.suggestions.read(offline)).toEqual([]);
  expect(await h.suggestions.refresh(offline)).toEqual([]);
  expect(await h.suggestions.refresh(online)).toEqual([item]);
  expect(h.fetch).toHaveBeenCalledTimes(1);
  await h.prefer("举例时展示具体分母");
  expect(await h.suggestions.read(online)).toEqual([]);
  expect(await h.suggestions.refresh(online)).toEqual([]);
  h.advance(60);
  await Promise.all([h.suggestions.refresh(online),h.suggestions.refresh(online)]);
  expect(h.fetch).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(h.fetch.mock.calls[1]![1]?.body)).messages[1].content).toContain("具体分母");
  await h.suggestions.refresh({...online,force:true});
  h.advance(21600);
  h.fetch.mockResolvedValueOnce(completion([text("坏 JSON")]));
  expect(await h.suggestions.read(online)).toEqual([]);
  expect(await h.suggestions.refresh(online)).toEqual([]);
  expect(await h.suggestions.refresh(online)).toEqual([]);
  expect(h.fetch).toHaveBeenCalledTimes(4);
  expect(await h.suggestions.refresh({...online, force:true})).toEqual([item]);
  h.fetch.mockResolvedValueOnce(completion([text("坏 JSON")]));
  expect(await h.suggestions.refresh({...online, force:true})).toEqual([item]);
  expect((await h.store.readSetting(memorySuggestionsKey))!.length).toBeLessThanOrEqual(4096);
});

it("新旧查询均验证库授权，混合回合撤权时中止生成，迟到结果不进入缓存与下轮请求", async () => {
  const h = await setup();
  await h.app.saveModelSettings(modelConfig);
  await h.prefer("长期使用通分图解");
  await h.secrets.setItem("ima-credentials.fixture",JSON.stringify({clientId:"qa",apiKey:"qa"}));
  await h.store.saveProviderConnection({ connection_id:"c", provider:"ima", display_name:"合成库", status:"ready",
    credential_ref:"ima-credentials.fixture", last_error:null, created_at:1, updated_at:1 });
  const binding: StoredSourceBinding = { binding_id:"a",connection_id:"c",provider:"ima",remote_kb_id:"alpha",
    name:"合成资料甲",description:"",base_type:"个人",role_type:"创建者",enabled:1,writable:0,created_at:1,updated_at:1 };
  const other = {...binding,binding_id:"b",remote_kb_id:"beta"};
  await h.store.saveSourceBinding(binding); await h.store.saveSourceBinding(other);
  const session = await h.app.createLf01ChatService(h.clock).createSession();
  const query = {sessionId:session.session_id, turnId:"mixed", surface:"kb"} as const;
  await h.memory.recordQuery({...query,query:"仅甲库查询标记",bindingId:"a",connectionId:"c"});
  await h.memory.recordQuery({...query,query:"仍授权乙库查询",bindingId:"b",connectionId:"c"});
  await h.memory.recordQuery({...query,query:"旧版混合查询标记"});
  await h.memory.recordQuery({...query,turnId:"unknown",query:"无凭据旧版查询"});
  await h.store.saveMessage({message_id:"mix",session_id:session.session_id,turn_id:"mixed",role:"assistant",
    content:"学习结果",created_at:h.clock.nowSeconds(),status:"committed",metadata:{knowledge_provenances:[provenanceOf(binding),provenanceOf(other)]}});
  let finish!: () => void;
  const started = new Promise<void>(resolve => {
    h.fetch.mockImplementationOnce(async () => {
      resolve();
      await new Promise<void>(done => { finish = done; });
      return result();
    });
  });
  const generation = h.suggestions.refresh(online);
  await started;
  const wire = (index: number) => JSON.parse(String(h.fetch.mock.calls[index]![1]?.body)).messages[1].content;
  expect(wire(0)).toMatch(/仅甲库查询标记/);
  expect(wire(0)).toContain("旧版混合查询标记");
  expect(wire(0)).not.toContain("无凭据旧版查询");
  await h.app.createKnowledgeService(h.clock).unbind("a");
  finish();
  expect(await generation).toEqual([]);
  expect(await h.store.readSetting(memorySuggestionsKey)).toBeNull();
  expect(await h.suggestions.refresh(online)).toEqual([item]);
  expect(wire(1)).not.toMatch(/仅甲库查询标记|旧版混合查询标记/);
  expect(wire(1)).toContain("仍授权乙库查询");
  await h.app.createMemoryServices().runs.reset({layer:"L3",docKey:"preferences"});
  expect(await h.store.readSetting(memorySuggestionsKey)).toBeNull();
});

it("恢复备份会取消旧生成，即使迟到返回也不能向恢复后的库写回",async () => {
  const h = await setup();
  await h.app.saveModelSettings(modelConfig);
  await h.prefer("按具体例题讲解");
  const { createHash } = await import("node:crypto");
  const backup = h.app.createBackupRestoreService("1",async v => createHash("sha256").update(v).digest("hex"),h.clock);
  const raw = JSON.stringify(await backup.exportBackup());
  let finish!: () => void;
  const started = new Promise<void>(resolve => h.fetch.mockImplementationOnce(async () => {
    resolve();
    await new Promise<void>(done => { finish = done; });
    return result();
  }));
  const pending = h.suggestions.refresh(online);
  await started;
  await backup.restoreBackup(raw);
  finish();
  expect(await pending).toEqual([]);
  expect(await h.store.readSetting(memorySuggestionsKey)).toBeNull();
  expect(await h.app.createMemoryServices(h.clock).suggestions.refresh(online)).toEqual([item]);
});
