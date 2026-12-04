import { describe, expect, it } from "vitest";
import { parseMemorySuggestions, suggestionL3Text, suggestionTopics } from "../memory/suggestions";

const doc = (label: string, entries: number) => "# " + label + "\n## 素材\n" + Array.from({length: entries}, (_, i) =>
  "- " + label.repeat(40) + i + "[^1] <!--m_01ARZ3NDEKTSV4RRFFQ69G5FAV-->").join("\n") + "\n---\n[^1]: 原活动";
describe("探索建议素材", () => {
  it("按槽位优先级结转空位预算并移除锚点、脚注及空标题", () => {
    const text = suggestionL3Text([{slot:"recent",content:doc("近期",100)}, {slot:"preferences",content:"# 空白"},
      {slot:"scope",content:doc("范围",100)}, {slot:"profile",content:doc("画像",100)}]);
    expect(text.length).toBeLessThanOrEqual(6000);
    expect(text.indexOf("## 画像")).toBeGreaterThan(2850);
    expect(text.indexOf("## 近期")).toBeGreaterThan(text.indexOf("## 画像"));
    expect(text).not.toMatch(/空白|\[\^|原活动|<!--/);
  });
  it("排除默认标题并去重", () => expect(suggestionTopics(["新建对话","未命名"," New Chat ","xy","Fractions","fractions"])).toEqual(["Fractions"]));
  it("拒绝坏 JSON、过长文本和重复建议", () => {
    const item = {title:"练习通分",prompt:"怎样找到公分母？",source_hint:"学习范围"};
    expect(parseMemorySuggestions(JSON.stringify({ items:[item] }))).toEqual([item]);
    expect(parseMemorySuggestions(JSON.stringify({items:[item,item]}))).toEqual([item]);
    expect(parseMemorySuggestions(JSON.stringify({items:[item,{...item,prompt:"x".repeat(121)}]}))).toEqual([item]);
    for (const raw of ["oops", "null", '{"items":[]}', JSON.stringify({items:[{...item,prompt:"a".repeat(121)}]})])
      expect(parseMemorySuggestions(raw)).toEqual([]);
  });
});
