import { describe, expect, it } from "vitest";
import {
  applyLineEdits,
  applyMemoryOps,
  chunkWithBoundary,
  isMemoryEntityRef,
  isValidMemoryReference,
  isMemoryEntryId,
  isMemorySurfaceRef,
  isMemoryUlid,
  memoryEntries,
  memoryTextError,
  newMemoryEntryId,
  newMemoryUlid,
  parseMemoryDoc,
  parseMemorySettings,
  renderLineView,
  serializeMemoryDoc,
} from "../index";

const id = (timestamp: number) => newMemoryEntryId({ timestamp, randomBytes: (length) => new Uint8Array(length) });

describe("记忆文档", () => {
  it("按首次出现顺序归并两种脚注并保留锚点、分区和复合引用", () => {
    const legacy = `# 学习记录

## 学习内容
- 试做第一题 [^${id(1)}]
- 复查第二题 [^${id(2)}]

---

[^${id(1)}]: quiz:path.1:q_1
[^${id(2)}]: quiz:path.1:q_1, quiz:path.1:q_2
`;
    const doc = parseMemoryDoc(legacy);
    const canonical = serializeMemoryDoc(doc);
    expect(canonical).toContain(`- 复查第二题 [^1], [^2] <!--${id(2)}-->`);
    expect(canonical.match(/\[\^1\]:/g)).toHaveLength(1);
    expect(parseMemoryDoc(canonical)).toEqual(doc);
    expect(parseMemoryDoc(canonical.replace("[^1], [^2]", "[^1][^2]"))).toEqual(doc);
  });

  it("合并同名分区并读取紧贴中文的脚注", () => {
    const doc = parseMemoryDoc(`## 话题\n- 练习约分[^1] <!--${id(1)}-->\n## 话题\n- 继续练习[^1] <!--${id(2)}-->\n[^1]: chat:s1`);
    expect(doc.sections).toHaveLength(1);
    expect(memoryEntries(doc).map(({ text, refs }) => [text, refs])).toEqual([
      ["练习约分", ["chat:s1"]], ["继续练习", ["chat:s1"]],
    ]);
  });

  it("仅显式偏好与带引号的原话允许绝对化用语，编辑只保留一个列表符", () => {
    const trace = "chat:00000000000000000000000001";
    const doc = parseMemoryDoc(`# 偏好\n## 记录\n- 原条目[^1] <!--${id(1)}-->\n[^1]: ${trace}`);
    const result = applyLineEdits(doc, [
      { op: "replace", line: 4, new_text: "- - 总是用 TypeScript", refs: [trace] },
      { op: "insert", after_line: 4, text: "* • 默认用中文", refs: [trace] },
    ], { key: { layer: "L3", docKey: "preferences" }, newId: () => id(2) });
    expect(result.rejected).toEqual([]);
    expect(memoryEntries(result.doc).map(({ text }) => text)).toEqual(["总是用 TypeScript", "默认用中文"]);
    expect(memoryTextError("总是用 TypeScript", { layer: "L2", docKey: "chat" })).toBeDefined();
    expect(memoryTextError("学习者原话称“完全理解了”")).toBeUndefined();
    expect(isValidMemoryReference("quiz:mastery:p1:e1", { layer: "L2", docKey: "chat" })).toBe(false);
  });

  it("使用 48 位毫秒时间与 80 位随机字符，验证复合引用和裸 surface", () => {
    const max = newMemoryUlid({
      timestamp: 2 ** 48 - 1,
      randomBytes: (length) => new Uint8Array(length).fill(255),
    });
    expect(max).toBe(`7${"Z".repeat(25)}`);
    expect(isMemoryUlid(`8${"Z".repeat(25)}`)).toBe(false);
    expect(isMemoryEntryId(id(1))).toBe(true);
    expect(isMemoryEntityRef("quiz:mastery:path.3:q_1")).toBe(true);
    expect(isMemoryEntityRef("quiz:path,2")).toBe(false);
    expect(isMemorySurfaceRef("cowriter")).toBe(true);
    expect(isMemorySurfaceRef("chat:1")).toBe(false);
  });

  it("以字符数和单行护栏拦截绝对化用语，保留引号中的原话", () => {
    expect(memoryTextError("开始尝试分数运算")).toBeUndefined();
    expect(memoryTextError("学习者完全理解了分数")).toMatch("完全理解");
    expect(memoryTextError("The learner always does this")).toMatch("always");
    expect(memoryTextError('学习者说「完全理解」或 "always"')).toBeUndefined();
    expect(memoryTextError("字".repeat(241))).toBeDefined();
    expect(memoryTextError("第一行\n第二行")).toBeDefined();
  });

  it("锚定旧视图逆序删除和替换，跳过非法插入并保持输入不变", () => {
    const original = parseMemoryDoc(`# 记录\n\n## 第一组\n- 首项 [^1] <!--${id(1)}-->\n\n## 第二组\n- 次项 [^1] <!--${id(2)}-->\n\n[^1]: chat:session.1\n`);
    const view = renderLineView(original);
    expect(view.map(({ number, kind }) => [number, kind])).toEqual([
      [1, "title"], [2, "blank"], [3, "section"], [4, "bullet"],
      [5, "blank"], [6, "section"], [7, "bullet"],
    ]);
    const options = { newId: () => id(3), view, allowInsert: false };
    const shortened = applyLineEdits(original, [{ op: "delete", line_start: 4, line_end: 4 }], options).doc;
    const result = applyLineEdits(shortened, [
      { op: "replace", line: 7, new_text: "修正后的次项", refs: ["chat:session.2"] },
      { op: "insert", after_line: 7, text: "非法插入", refs: ["chat:session.2"] },
    ], options);
    expect(result.rejected).toHaveLength(1);
    expect(result.doc.sections.map(({ name }) => name)).toEqual(["第二组"]);
    expect(memoryEntries(result.doc)).toEqual([
      { id: id(2), text: "修正后的次项", section: "第二组", refs: ["chat:session.2"] },
    ]);
    expect(memoryEntries(original).map(({ text }) => text)).toEqual(["首项", "次项"]);
  });

  it("对整批文档操作原子拒绝无效引用或互相冲突的编辑", () => {
    const options = { newId: () => id(1), key: { layer: "L3", docKey: "profile" } } as const;
    const empty = parseMemoryDoc("# 画像");
    const added = applyMemoryOps(empty, [{ op: "add", section: "观察", text: "正在练习", refs: ["quiz"] }], options);
    expect(added.accepted).toBe(true);
    const rejected = applyMemoryOps(added.doc, [
      { op: "edit", target_id: id(1), new_text: "开始复习", new_refs: ["quiz"] },
      { op: "delete", target_id: id(1), reason: "stale" },
    ], options);
    expect(rejected).toMatchObject({ accepted: false, doc: added.doc });
    expect(applyMemoryOps(empty, [{ op: "add", section: "观察", text: "正在练习", refs: ["quiz:abc"] }], options).accepted).toBe(false);
  });

  it("按段落或中英文句末切分、保持相邻块重叠，并为长无边界原文保留全部内容", () => {
    const paragraph = "甲".repeat(30) + "\n\n";
    const options = { budget: 3, overlapRatio: 0.1, minChunkChars: 1, maxChunkChars: 70 };
    const paragraphs = chunkWithBoundary(paragraph.repeat(5), options);
    expect(paragraphs[0]?.text.endsWith("\n\n")).toBe(true);
    expect(paragraphs[1]?.start).toBeLessThan(paragraphs[0]?.end ?? 0);
    const sentence = chunkWithBoundary("第一题。第二题！Third one. Fourth?", {
      ...options, overlapRatio: 0, maxChunkChars: 15, boundary: "sentence",
    });
    expect(sentence[0]?.text).toBe("第一题。第二题！");
    const longText = "无边界原文🙂".repeat(40);
    const chunks = chunkWithBoundary(longText, { ...options, overlapRatio: 0, maxChunkChars: 47 });
    expect(chunks.every((chunk) => chunk.text.length <= 47)).toBe(true);
    expect(chunks.map(({ text }) => text).join("")).toBe(longText);
  });

  it("裁剪设置并保持最大块长不低于最小块长", () => {
    expect(parseMemorySettings({
      update: { l2_budget: -1, l3_budget: 999 },
      dedup: { iterations: 2.8, auto_after_update: false },
      chunking: { min_chunk_chars: 70000, max_chunk_chars: 400, overlap_ratio: 1, boundary: "sentence" },
    })).toMatchObject({
      update: { l2_budget: 1, l3_budget: 200 },
      audit: { l2_budget: 20, l3_budget: 10 },
      dedup: { iterations: 2, auto_after_update: false },
      chunking: { min_chunk_chars: 400, max_chunk_chars: 400, overlap_ratio: 0.5, boundary: "sentence" },
    });
  });
});
