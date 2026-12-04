import type { MemoryChunkBoundary } from "./settings";

export interface MemoryChunk {
  index: number;
  start: number;
  end: number;
  text: string;
}

export function chunkWithBoundary(
  text: string,
  { budget, overlapRatio, minChunkChars, maxChunkChars, boundary = "paragraph" }: {
    budget: number;
    overlapRatio: number;
    minChunkChars: number;
    maxChunkChars: number;
    boundary?: MemoryChunkBoundary;
  },
): MemoryChunk[] {
  if (!text.trim()) return [];
  const cap = Math.max(1, Math.floor(maxChunkChars));
  const ratio = Math.min(0.5, Math.max(0, overlapRatio));
  const target = Math.min(cap, Math.max(1, minChunkChars, Math.ceil(text.length / Math.max(1, budget - (budget - 1) * ratio))));
  const overlap = Math.min(target - 1, Math.round(target * ratio));
  const pattern = boundary === "paragraph"
    ? /\r?\n\s*\r?\n+/g
    : /[.!?]["')»」』]*(?=\s|$)|[。！？]["')»」』]*/g;
  const boundaries = Array.from(text.matchAll(pattern), (match) => match.index + match[0].length);
  const spans: MemoryChunk[] = [];
  let boundaryIndex = 0;

  for (let start = 0; start < text.length;) {
    const targetEnd = Math.min(text.length, start + target);
    const limit = Math.min(text.length, start + cap);
    let end = limit;
    while ((boundaries[boundaryIndex] ?? Infinity) < targetEnd) boundaryIndex++;
    if (targetEnd < text.length) {
      const next = boundaries[boundaryIndex];
      const previous = boundaries[boundaryIndex - 1];
      if (next !== undefined && next <= limit) end = next;
      else if (limit < text.length && previous !== undefined && previous >= start + Math.max(minChunkChars, overlap + 1)) {
        end = previous;
      }
    }
    if (end < text.length && /[\uDC00-\uDFFF]/.test(text.charAt(end)) && end > start + 1) end--;
    spans.push({ index: spans.length, start, end, text: text.slice(start, end) });
    if (end >= text.length) break;
    start = Math.max(start + 1, end - overlap);
    if (/[\uDC00-\uDFFF]/.test(text.charAt(start)) && start + 1 <= end) start++;
  }
  return spans;
}
