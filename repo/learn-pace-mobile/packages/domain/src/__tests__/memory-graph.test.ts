import { describe, expect, it } from "vitest";
import {
  buildMemoryGraph,
  buildMemoryTree,
  memoryGraphNeighbors,
  newMemoryEntryId,
  parseMemoryDoc,
  type MemoryGraphSnapshot,
} from "../index";

const id = (timestamp: number) => newMemoryEntryId({ timestamp, randomBytes: (length) => new Uint8Array(length) });
const doc = (text: string, ref: string, timestamp: number) =>
  parseMemoryDoc(`# 记录\n\n## 练习\n- ${text} [^1] <!--${id(timestamp)}-->\n\n---\n\n[^1]: ${ref}\n`);
const snapshot: MemoryGraphSnapshot = {
  l1: { quiz: [
    { id: "path.1:q_2", label: "第二题", content: "作答全文" },
    { id: "path.2:q_3", label: "第三题", content: "作答全文" },
  ] },
  l2: { quiz: doc("尝试第二题", "quiz:path.1:q_2", 2) },
  l3: {
    profile: doc("开始学习", "quiz", 3),
    scope: doc("第二题", id(2), 4),
  },
};

describe("记忆图谱", () => {
  it("在确定的三环布局连接裸 surface 和遗留无冒号锚点，支持可见节点两跳查询", () => {
    const graph = buildMemoryGraph(snapshot);
    expect(graph.nodes).toEqual(buildMemoryGraph(snapshot).nodes);
    expect(graph.clusters.find(({ id }) => id === "L3:profile")).toMatchObject({ x: 600, y: 470 });
    expect(graph.edges).toEqual(expect.arrayContaining([
      { kind: "strong", source: `L2:quiz:${id(2)}`, target: "L1:quiz:path.1:q_2" },
      { kind: "soft", source: `L3:profile:${id(3)}`, target: "L2:quiz:anchor" },
      { kind: "strong", source: `L3:scope:${id(4)}`, target: `L2:quiz:${id(2)}` },
    ]));
    expect(memoryGraphNeighbors(graph, `L3:profile:${id(3)}`)).toContain("L1:quiz:path.1:q_2");
    expect(memoryGraphNeighbors(graph, `L3:profile:${id(3)}`)).not.toContain("L1:quiz:path.2:q_3");
    expect(memoryGraphNeighbors(graph, `L3:profile:${id(3)}`, { L1: false, L2: true, L3: true }))
      .not.toContain("L1:quiz:path.1:q_2");
  });

  it("派生模块分组、原文跳转、空 L3 兜底及过滤图层", () => {
    const all = { L1: true, L2: true, L3: true };
    const graph = buildMemoryGraph(snapshot);
    const tree = buildMemoryTree(graph, all);
    expect(tree[0]?.children[0]?.children[0]).toMatchObject({
      label: "[L2 模块分组] 测验（1）",
      children: [{
        target: { layer: "L2", surface: "quiz", focus: id(2) },
        children: [{ target: { layer: "L1", surface: "quiz", ref: "quiz:path.1:q_2" } }],
      }],
    });
    expect(tree.at(-1)?.children.map(({ label }) => label)).toEqual(["第三题"]);
    expect(buildMemoryTree(buildMemoryGraph({ ...snapshot, l3: {} }), all).map(({ label }) => label))
      .toEqual(["未归纳 L2", "未归纳 L1"]);
    expect(buildMemoryTree(graph, { L1: false, L2: true, L3: false })).toEqual([
      expect.objectContaining({ label: "未归纳 L2", children: [expect.objectContaining({
        children: [expect.objectContaining({ children: [] })],
      })] }),
    ]);
  });
});
