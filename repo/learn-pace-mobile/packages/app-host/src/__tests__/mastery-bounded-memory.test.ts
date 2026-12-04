import { MemoryAppStore } from "@learn-pace/infra";
import { expect, it, vi } from "vitest";
import { completion, modelConfig, text } from "../../../runtime/src/__tests__/deepseek-fixture.js";
import { unavailableSourceText } from "../extensions/knowledge/provenance.js";
import { MasteryBoundedContextService } from "../mastery/bounded-memory.js";

async function classroom() {
  const store = new MemoryAppStore();
  let now = 100;
  const fetch = vi.fn<typeof globalThis.fetch>(async (_url, input) => {
    const wire = JSON.parse(String(input?.body));
    const prompt = JSON.parse(wire.messages[1].content);
    return completion([text(JSON.stringify({ learner_state: [{ note: prompt.exchanges[0].transcript.slice(0, 24),
      archive_ids: [prompt.exchanges[0].id] }], preferences: [], open_items: [], teaching_history: [], source_anchors: [] }))]);
  });
  const bounded = new MasteryBoundedContextService(store, { nowSeconds: () => now }, undefined, fetch, 110);
  await store.saveSession({ session_id: "s", kind: "mastery", path_id: "p", mode: "study", title: "课堂", model_id: null, created_at: 0, updated_at: 1 });
  for (let i = 0; i < 8; i++) {
    const base = { session_id: "s", status: "committed", turn_id: String(i) };
    await store.saveMessage({ ...base, message_id: "u"+i, role: "user", content: "关于比值的问题"+i, created_at: i*2, metadata: null });
    await store.saveMessage({ ...base, message_id: "a"+i, role: "assistant", content: "原始课堂记录"+i, created_at: i*2+1,
      metadata: { source_user_message_id: "u"+i } });
  }
  await store.saveMessage({ session_id: "s", role: "user", status: "committed", content: "当前提问", message_id: "now", metadata: null, turn_id: "now", created_at: 20 });
  const progress = vi.fn();
  const build = () => bounded.build("s", "now", modelConfig, new AbortController().signal, progress);
  return { store, fetch, build, progress, advance: () => { now += 901; } };
}

it("已覆盖的早期内容变化或撤权，水位线相同也必须重建；原文回查实时脱敏", async () => {
  const { store, fetch, build, progress } = await classroom();
  const first = await build();
  expect(first.summary?.covered_archive_ids.length).toBeGreaterThan(1);
  expect(progress.mock.calls).toEqual([[true],[false]]);
  expect((await first.readArchive("hs-tutor-a0"))?.excerpt).toContain("原始课堂记录0");
  expect(await first.readArchive("hs-tutor-other")).toBeUndefined();
  expect((await build()).summary).toEqual(first.summary);
  expect(fetch).toHaveBeenCalledTimes(1);
  const original = (await store.getMessage("a0"))!;
  const watermark = (await store.getSession("s"))?.summary_up_to_msg_id;
  await store.saveMessage({ ...original, content: "修改后的原话" });
  const edited = await build();
  expect(edited.summary?.covered_digest).not.toBe(first.summary?.covered_digest);
  expect((await store.getSession("s"))?.summary_up_to_msg_id).toBe(watermark);
  await store.saveMessage({ ...original, content: "修改后的原话", metadata: { ...original.metadata, knowledge_provenance:
    { bindingId: "revoked", connectionId: "c", remoteKbId: "r", provider: "ima" } } });
  expect((await edited.readArchive("hs-tutor-a0"))?.excerpt).toContain(unavailableSourceText);
  const revoked = await build();
  expect(revoked.summary?.covered_digest).not.toBe(edited.summary?.covered_digest);
  expect(JSON.stringify(fetch.mock.calls.at(-1))).not.toContain("修改后的原话");
});

it("非法摘要退避十五分钟，使用近期完整历史继续教学", async () => {
  const { build, fetch, advance } = await classroom();
  fetch.mockResolvedValueOnce(completion([text("oops")]));
  const failed = await build();
  expect(failed.summary).toBeUndefined();
  expect(failed.history.at(-1)?.content).toContain("原始课堂记录7");
  await build();
  expect(fetch).toHaveBeenCalledTimes(1);
  advance();
  expect((await build()).summary).toBeDefined();
});
