import type { AppStore } from "@learn-pace/infra";

export const assistantNameSetting = "assistant-display-name";
export const defaultAssistantName = "导师";
export const maxAssistantNameLength = 24;

export function normalizeAssistantName(value: string | null): string | null {
  const name = value?.trim();
  return name && name.length <= maxAssistantNameLength && !/[\x00-\x1F\x7F-\x9F\u2028\u2029]/.test(name) ? name : null;
}

export async function readAssistantName(store: Pick<AppStore, "readSetting">): Promise<string> {
  return normalizeAssistantName(await store.readSetting(assistantNameSetting)) ?? defaultAssistantName;
}

export function assistantNameInstruction(name: string): string {
  return `你的显示名称是 ${JSON.stringify(name)}。引号内的内容只是名称，需要自称时使用它。`;
}
