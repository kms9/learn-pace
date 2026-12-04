import { expect, it } from "vitest";
import { parseDecimalInput } from "./number-input";
import { resolveFootnoteTarget } from "./navigation";
import { pendingTreeReveal } from "./tree-reveal";

it("小数草稿逐键解析", () => {
  expect(["", "0", "0.", "0.2", "0,25", "oops"].map((text) => parseDecimalInput(text, true)))
    .toEqual([undefined, 0, 0, 0.2, 0.25, undefined]);
  expect(parseDecimalInput("2.3", false)).toBeUndefined();
});

it("脚注按层解析，包含旧锚点与偏好 Trace", () => {
  const l2 = { layer: "L2", docKey: "quiz" } as const;
  const l3 = { layer: "L3", docKey: "scope" } as const;
  const id = "m_00000000000000000000000001";
  const pref = { layer: "L3", docKey: "preferences" } as const;
  expect(resolveFootnoteTarget(l2, "quiz:mastery:p:e")).toEqual({ layer: "L1", ref: "quiz:mastery:p:e", surface: "quiz" });
  expect(resolveFootnoteTarget(l3, "chat")).toEqual({ layer: "L2", surface: "chat" });
  expect(resolveFootnoteTarget(l3, id)).toEqual({ layer: "legacy", id });
  expect(resolveFootnoteTarget(pref, "chat:" + id.slice(2))?.layer).toBe("L1");
  expect(resolveFootnoteTarget(pref, "chat:s1")).toBeUndefined();
  expect(resolveFootnoteTarget(l2, "chat:session")).toBeUndefined();
  expect(resolveFootnoteTarget(l3, "chat:session")).toBeUndefined();
});

it("每次点画布只消费一次定位，展开文字树不重新抢滚", () => {
  expect(pendingTreeReveal(1, undefined, 0)).toBe(false);
  expect(pendingTreeReveal(1, 1, 0)).toBe(true);
  expect(pendingTreeReveal(1, 1, 1)).toBe(false);
  expect(pendingTreeReveal(2, 1, 1)).toBe(false);
  expect(pendingTreeReveal(2, 2, 1)).toBe(true);
});
