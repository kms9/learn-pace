import {
  isMemoryEntityRef,
  isMemoryEntryId,
  isMemorySurfaceRef,
  isPreferenceTraceRef,
  type MemoryDocKey,
} from "./ids";

const lineBreak = /[\r\n\v\f\x85\u2028\u2029]/;
const chineseAbsolutes = /深刻|彻底|完美掌握|完美理解|完全理解|完全掌握|专家|热爱|总是|从来不/;
const englishAbsolutes = /\b(?:deeply|truly|mastered|expert|passionate|loves|hates|always|never|fully understands)\b/i;

export function isMemoryLine(text: string, maxChars: number): boolean {
  return text.trim().length > 0 && !lineBreak.test(text) && Array.from(text).length <= maxChars;
}

export function memoryTextError(text: string, key?: MemoryDocKey): string | undefined {
  if (!isMemoryLine(text, 240)) return "条目须为单行，长度为 1–240 字符";
  if (key?.docKey === "preferences") return;
  const prose = text.replace(/“[^”]*”|「[^」]*」|"[^"]*"/g, " ");
  const phrase = chineseAbsolutes.exec(prose)?.[0] ?? englishAbsolutes.exec(prose)?.[0];
  if (phrase) return `条目含未引用的绝对化用语：${phrase}`;
}

export function isValidMemoryReference(ref: string, key?: MemoryDocKey): boolean {
  if (!key) return isMemoryEntityRef(ref) || isMemorySurfaceRef(ref) || isMemoryEntryId(ref);
  if (key.layer === "L2") return isMemoryEntityRef(ref) && ref.startsWith(key.docKey + ":");
  return key.docKey === "preferences" ? isPreferenceTraceRef(ref) : isMemorySurfaceRef(ref);
}
