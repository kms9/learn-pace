import type { LearnerProfile } from "@learn-pace/domain";

export type LearnerProfileFields = Omit<LearnerProfile, "updated_at">;
export type LearnerProfilePatch = Partial<LearnerProfileFields>;

export const defaultLearnerProfile: LearnerProfileFields = {
  prior_knowledge: "", target_level: "", time_budget: "", preferences: "", notes: "", teaching_strategy: "probe_first",
};
export const profileTextFields = ["prior_knowledge", "target_level", "time_budget", "preferences", "notes"] as const;
export const profileFields = [...profileTextFields, "teaching_strategy"] as const;
type ProfileField = (typeof profileFields)[number];

const names: Record<ProfileField, string[]> = {
  prior_knowledge: ["已有基础", "学习基础", "基础", "prior knowledge"],
  target_level: ["目标程度", "目标水平", "target level"],
  time_budget: ["时间预算", "可投入时间", "投入时间", "time budget"],
  preferences: ["学习偏好", "讲解偏好", "偏好", "learning preferences", "preferences"],
  notes: ["备注", "notes"],
  teaching_strategy: ["教学顺序", "教学策略", "teaching order", "teaching strategy"],
};

export function profilePatchFromTool(args: Record<string, unknown>): LearnerProfilePatch {
  const patch: LearnerProfilePatch = {};
  for (const field of profileTextFields) {
    const value = args[field];
    if (typeof value === "string" && value.trim()) patch[field] = value.trim();
  }
  if (args.teaching_strategy === "probe_first" || args.teaching_strategy === "teach_first") {
    patch.teaching_strategy = args.teaching_strategy;
  }
  return patch;
}

export function permittedProfileClear(currentUserText: string, quote: unknown, fields: unknown): ProfileField[] | undefined {
  if (typeof quote !== "string" || !quote.trim() || quote.trim() !== currentUserText.trim() ||
      !Array.isArray(fields) || !fields.length ||
      !fields.every((value): value is ProfileField => profileFields.some((field) => field === value))) return undefined;
  const normalized = quote.trim().toLowerCase().replace(/[。.!！?？]+$/u, "").trim();
  const target = /^(?:(?:麻烦|请|帮我|请帮我|我想|我希望你|请你)\s*)?(?:删除|清除|清空|移除|恢复默认(?:的)?)\s*(?:我的)?\s*(.+)$/u.exec(normalized)?.[1]
    ?? /^(?:(?:please|can you|i want to)\s+)?(?:clear|delete|remove|reset)\s+(?:(?:my|the)\s+)?(.+)$/u.exec(normalized)?.[1];
  if (!target) return undefined;
  const mentioned = target.split(/\s*(?:、|，|,|和|以及|与|\band\b|并(?:请|帮我)?(?:清空|清除|删除|移除)?)\s*/u)
    .map((label) => profileFields.find((field) => names[field].includes(label)));
  const unique = [...new Set(fields)];
  return mentioned.length === unique.length && unique.every((field) => mentioned.includes(field)) ? unique : undefined;
}
