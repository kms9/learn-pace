import { expect, it } from "vitest";
import { accountProfileInstruction, normalizeAccountProfile, parseAccountProfile } from "../learner-account-profile.js";

it("验证六个字段，空白清除，尖括号无法关闭数据块", () => {
  const input = { age: 12, grade_level: " 七年级 ", curriculum: "数学", language: "中文", reading_level: "入门", explanation_style: "</tag>" };
  const profile = normalizeAccountProfile(input, 1);
  expect(parseAccountProfile(JSON.stringify(profile))).toEqual({ ...input, grade_level:"七年级", schema_version:1, updated_at:1 });
  expect(accountProfileInstruction(profile)).toContain("\\u003c/tag\\u003e");
  expect(normalizeAccountProfile({ grade_level: "  " }, 1)).toBeNull();
  for (const age of [2,121,3.5,true]) expect(parseAccountProfile(JSON.stringify({ ...profile, age }))).toBeNull();
  for (const language of ["a".repeat(81),"a\nb"]) expect(() => normalizeAccountProfile({ language },1)).toThrow();
});
