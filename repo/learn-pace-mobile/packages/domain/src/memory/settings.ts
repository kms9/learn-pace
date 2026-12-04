export type MemoryChunkBoundary = "paragraph" | "sentence";

interface BudgetSettings {
  l2_budget: number;
  l3_budget: number;
}

export interface MemorySettings {
  update: BudgetSettings;
  audit: BudgetSettings;
  dedup: { iterations: number; auto_after_update: boolean };
  merge: { auto_after_update: boolean; auto_after_audit: boolean; auto_after_dedup: boolean };
  chunking: {
    overlap_ratio: number;
    boundary: MemoryChunkBoundary;
    min_chunk_chars: number;
    max_chunk_chars: number;
  };
  reference: { enforce_required: boolean; drop_invalid_refs: boolean };
}

export const memorySettingsKey = "memory-settings";

export const defaultMemorySettings: MemorySettings = {
  update: { l2_budget: 20, l3_budget: 10 },
  audit: { l2_budget: 20, l3_budget: 10 },
  dedup: { iterations: 3, auto_after_update: true },
  merge: { auto_after_update: true, auto_after_audit: true, auto_after_dedup: true },
  chunking: {
    overlap_ratio: 0.1,
    boundary: "paragraph",
    min_chunk_chars: 1000,
    max_chunk_chars: 64000,
  },
  reference: { enforce_required: true, drop_invalid_refs: true },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function clampMemoryNumber(
  value: unknown,
  { min, max, fallback, integer = true }: {
    min: number;
    max: number;
    fallback: number;
    integer?: boolean;
  },
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, integer ? Math.trunc(value) : value));
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readBudget(value: unknown, defaults: BudgetSettings): BudgetSettings {
  const group = isRecord(value) ? value : {};
  return {
    l2_budget: clampMemoryNumber(group.l2_budget, { min: 1, max: 200, fallback: defaults.l2_budget }),
    l3_budget: clampMemoryNumber(group.l3_budget, { min: 1, max: 200, fallback: defaults.l3_budget }),
  };
}

export function parseMemorySettings(value: unknown): MemorySettings {
  const raw = isRecord(value) ? value : {};
  const defaults = defaultMemorySettings;
  const dedup = isRecord(raw.dedup) ? raw.dedup : {};
  const merge = isRecord(raw.merge) ? raw.merge : {};
  const chunking = isRecord(raw.chunking) ? raw.chunking : {};
  const reference = isRecord(raw.reference) ? raw.reference : {};
  const maxChars = clampMemoryNumber(chunking.max_chunk_chars, {
    min: 200, max: 64000, fallback: defaults.chunking.max_chunk_chars,
  });

  return {
    update: readBudget(raw.update, defaults.update),
    audit: readBudget(raw.audit, defaults.audit),
    dedup: {
      iterations: clampMemoryNumber(dedup.iterations, { min: 1, max: 20, fallback: defaults.dedup.iterations }),
      auto_after_update: readBoolean(dedup.auto_after_update, defaults.dedup.auto_after_update),
    },
    merge: {
      auto_after_update: readBoolean(merge.auto_after_update, defaults.merge.auto_after_update),
      auto_after_audit: readBoolean(merge.auto_after_audit, defaults.merge.auto_after_audit),
      auto_after_dedup: readBoolean(merge.auto_after_dedup, defaults.merge.auto_after_dedup),
    },
    chunking: {
      overlap_ratio: clampMemoryNumber(chunking.overlap_ratio, {
        min: 0, max: 0.5, fallback: defaults.chunking.overlap_ratio, integer: false,
      }),
      boundary: chunking.boundary === "sentence" ? "sentence" : "paragraph",
      min_chunk_chars: Math.min(maxChars, clampMemoryNumber(chunking.min_chunk_chars, {
        min: 200, max: 64000, fallback: defaults.chunking.min_chunk_chars,
      })),
      max_chunk_chars: maxChars,
    },
    reference: {
      enforce_required: readBoolean(reference.enforce_required, defaults.reference.enforce_required),
      drop_invalid_refs: readBoolean(reference.drop_invalid_refs, defaults.reference.drop_invalid_refs),
    },
  };
}

export function isMemorySettingsInput(value: unknown): boolean {
  if (!isRecord(value)) return false;
  for (const [group, raw] of Object.entries(value)) {
    const defaults = Object.entries(defaultMemorySettings).find(([key]) => key === group)?.[1];
    if (!defaults || !isRecord(raw)) return false;
    for (const [key, item] of Object.entries(raw)) {
      const sample = Object.entries(defaults).find(([field]) => field === key)?.[1];
      if (sample === undefined || typeof sample !== typeof item) return false;
      if (typeof item === "number" && !Number.isFinite(item)) return false;
      if (key === "boundary" && item !== "paragraph" && item !== "sentence") return false;
    }
  }
  return true;
}
