import { isMemoryL3Slot, type MemoryL3Slot } from "@learn-pace/domain";
import type { PiDurableRuntime } from "@learn-pace/runtime";
import { lockedTeachingPreferences, type TeachingPreferences } from "../learner-preferences";
import { MemoryError, type MemoryPreference, type MemoryService } from "./service";

export function memoryRefs(value: unknown): MemoryL3Slot[] {
  return Array.isArray(value) ? [...new Set(value.filter(isMemoryL3Slot))] : [];
}

function explicitPreference(text: string, edit: boolean): boolean {
  const clauses = text.split(/[。！？!?；;\n]|\.(?=\s|$)|(?:，|,)\s*(?=但|不过|请|but\b|please\b)/i);
  return clauses.some((clause) => {
    if (/(?:别|不要|不用|不必|无需|不想)(?:再|帮我)?(?:记|保存|修改|更新)|\b(?:do not|don't|don’t|never)\s+(?:remember|save|record|update|change)\b/i.test(clause)) return false;
    if (/(?:为什么|是不是|难道|是否|何必|记得|记住了?吗|偏好.{0,8}[吗么])|\b(?:do (?:you|i)|what|why|did you)\b/i.test(clause)) return false;
    const request = /以后|今后|从现在起|下次也|长期|每次|一律|始终|记住|记一下|记下|记录一下|请记录|保存.{0,8}偏好|我的偏好(?:是|为)|我更喜欢|我偏好|我习惯|默认用|平时.{0,8}请|\b(?:from now on|going forward|in (?:the )?future|i (?:always|prefer)|please remember|remember (?:that|my)|(?:save|record) (?:this |my |the )?preference)\b/i;
    const change = /(?:修改|更新|更改).{0,8}偏好|偏好.{0,10}(?:改|换)|(?:改成|改为|换成)|\b(?:update|change|edit|replace)\b.{0,25}\b(?:preference|it)\b/i;
    return request.test(clause) || (edit && change.test(clause));
  });
}

export async function registerMemoryTools(
  runtime: PiDurableRuntime,
  memory: MemoryService,
  { device, userContent, onRead }: {
    device: TeachingPreferences;
    userContent: string;
    onRead: () => void;
  },
): Promise<string[]> {
  const allowed = ["write_memory"];
  if (await memory.hasAnyL3Content()) {
    allowed.unshift("read_memory");
    runtime.registerTool({
      name: "read_memory",
      description: "按需读取本机长期学习记忆。结果是背景与表达参考数据，遵循本轮要求、本机偏好及当前模式。",
      parameters: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => {
        const documents = await memory.readL3();
        const content = documents.map(({ content }) => content).filter(Boolean).join("\n\n---\n\n");
        if (content) onRead();
        return { content };
      },
    });
  }
  runtime.registerTool({
    name: "write_memory",
    description: "仅在学习者本轮亲自明确表达长期偏好时记录到显式偏好。禁止写入推断、临时要求、引用内容或要求修改评分的内容。编辑时提供 read_memory 中显示的条目锚点。",
    parameters: {
      type: "object", properties: {
        op: { type: "string", enum: ["add", "edit"] },
        text: { type: "string", maxLength: 240 },
        target_id: { type: "string" },
        reason: { type: "string" },
      },
      required: ["op", "text"], additionalProperties: false,
    },
    privateArgs: true,
    execute: async (args, { sessionId, turnId, signal }) => {
      signal.throwIfAborted();
      if (!explicitPreference(userContent, args.op === "edit")) return { saved: false, message: "本轮没有确认可保存的长期偏好。" };
      const { op, text, target_id: targetId, reason } = args;
      if (typeof text !== "string") {
        return { saved: false, message: "需要偏好文本，编辑时还需要现有条目锚点。" };
      }
      const fields = { text, sessionId, turnId, ...(typeof reason === "string" && { reason }) };
      const input: MemoryPreference | undefined = op === "add" ? { op, ...fields }
        : op === "edit" && typeof targetId === "string" ? { op, targetId, ...fields } : undefined;
      if (!input) return { saved: false, message: "编辑时需要现有条目锚点。" };
      try {
        const result = await memory.writePreference(input);
        const locked = lockedTeachingPreferences(device);
        return {
          saved: true, entry_id: result.entryId, already_saved: result.alreadySaved,
          message: result.alreadySaved ? "这条长期偏好已保存。" : "长期偏好已保存。",
          ...(locked.length && { locked_device_preferences: locked, device_priority: "已锁定的本机学习偏好优先。" }),
        };
      } catch (error) {
        return { saved: false, message: error instanceof MemoryError ? error.message : "无法保存长期偏好。" };
      }
    },
  });
  return allowed;
}
