import {
  isMemorySurface,
  memoryEntries,
  splitMemoryRef,
  type MemoryDocument,
  type MemoryEntry,
  type MemorySurface,
} from "@learn-pace/domain";
import type { StoredMemoryMeta } from "@learn-pace/infra";
import { memoryFingerprint, type MemoryEntity } from "./l1-adapters";

export type EvidencePins = Record<string, string>;
export type L2Evidence = {
  surface: MemorySurface;
  doc: MemoryDocument;
  fingerprints: EvidencePins;
  complete: boolean;
  entities: ReadonlyMap<string, MemoryEntity>;
};

export function evidenceRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value)) : {};
}

export function memoryMeta(meta: StoredMemoryMeta | null): Record<string, unknown> {
  if (!meta) return {};
  try { return evidenceRecord(JSON.parse(meta.meta_json)); }
  catch { return {}; }
}

export function stringEntries(value: unknown): [string, string][] {
  return Object.entries(evidenceRecord(value)).filter((entry): entry is [string, string] => typeof entry[1] === "string");
}

export function filterMemory(doc: MemoryDocument, visible: (entry: MemoryEntry) => boolean): MemoryDocument {
  return { ...doc, sections: doc.sections.map((section) => ({ ...section, entries: section.entries.filter(visible) })) };
}

export function l2Evidence(surface: MemorySurface, doc: MemoryDocument, entities: readonly MemoryEntity[], meta: Record<string, unknown>): L2Evidence {
  const available = new Map(entities.filter(({ restricted }) => !restricted).map((entity) => [`${surface}:${entity.id}`, entity]));
  const verifiedChoices = evidenceRecord(meta.choice_evidence);
  const visible = filterMemory(doc, ({ id, refs }) => refs.length > 0 && refs.every((ref) => {
    const entity = available.get(ref);
    return entity && (!entity.choiceEvidence || evidenceRecord(verifiedChoices[id])[ref] === entity.fingerprint);
  }));
  const entries = memoryEntries(visible);
  return {
    surface,
    entities: available,
    doc: visible,
    fingerprints: Object.fromEntries(entries.map((entry) => [
      `${surface}:${entry.id}`, memoryFingerprint([entry.text, [...entry.refs].sort()]),
    ])),
    complete: entries.length === memoryEntries(doc).length,
  };
}

export function hasProfileSources(refs: readonly string[]): boolean {
  return new Set(refs.filter(isMemorySurface)).size >= 2;
}

// Markdown keeps bare surface names. Pins identify the actual L2 evidence behind each L3 entry.
export function l3Pins(refs: readonly string[], sources: readonly L2Evidence[]): EvidencePins | undefined {
  const pins: EvidencePins = {};
  for (const ref of refs) {
    const { surface, entityId } = splitMemoryRef(ref);
    const matches = isMemorySurface(ref) ? Object.entries(sources.find((item) => item.surface === ref)?.fingerprints ?? {})
      : sources.flatMap(({ surface: source, fingerprints }) => entityId && surface !== source ? []
        : Object.entries(fingerprints).filter(([id]) => id === `${source}:${entityId || ref}`));
    if (isMemorySurface(ref) ? !matches.length : matches.length !== 1) return;
    Object.assign(pins, Object.fromEntries(matches));
  }
  return Object.keys(pins).length ? pins : undefined;
}

export type SourceEntities = Record<string, string[]>;
export type EvidenceCandidate = { ref: string; cursorKey: string; entities: string[] };

export function selectEvidence(refs: readonly string[], ids: unknown, candidates: readonly EvidenceCandidate[]): EvidenceCandidate[] | undefined {
  if (ids !== undefined && (!Array.isArray(ids) || !ids.every((id) => typeof id === "string"))) return;
  const labels = new Map(candidates.map((candidate, index) => [`E${index + 1}`, candidate]));
  const selected = new Set<EvidenceCandidate>();
  for (const id of ids ?? []) {
    const candidate = labels.get(id);
    if (!candidate || !refs.includes(candidate.ref)) return;
    selected.add(candidate);
  }
  for (const ref of refs) {
    if ([...selected].some((candidate) => candidate.ref === ref)) continue;
    const choices = candidates.filter((candidate) => candidate.ref === ref);
    const uniqueSources = new Set(choices.flatMap(({ entities }) => entities));
    if (choices.length !== 1 && uniqueSources.size !== 1) return;
    for (const candidate of choices) selected.add(candidate);
  }
  return [...selected];
}

export function mergeSources(...groups: SourceEntities[]): SourceEntities {
  const result: SourceEntities = {};
  for (const group of groups) for (const [ref, ids] of Object.entries(group)) {
    result[ref] = [...new Set([...(result[ref] ?? []), ...ids])];
  }
  return result;
}

export function candidateSources(candidates: readonly EvidenceCandidate[]): SourceEntities {
  return mergeSources(...candidates.map(({ ref, entities }) => ({ [ref]: entities })));
}

export function moduleFor(ref: string, sources: readonly L2Evidence[]): string | undefined {
  if (isMemorySurface(ref)) return ref;
  const { surface, entityId } = splitMemoryRef(ref);
  const matches = sources.filter((source) => (!entityId || source.surface === surface) &&
    Object.hasOwn(source.fingerprints, source.surface + ":" + (entityId || ref)));
  return matches.length === 1 ? matches[0]?.surface : undefined;
}

export function sourcesForRefs(refs: readonly string[], sources: readonly L2Evidence[]): SourceEntities {
  return mergeSources(...refs.map((ref) => {
    const surface = moduleFor(ref, sources);
    const source = sources.find((item) => item.surface === surface);
    if (!source) return {};
    const entries = memoryEntries(source.doc).filter(({ id }) =>
      ref === surface || ref === id || ref === surface + ":" + id);
    return { [source.surface]: entries.flatMap((entry) => entry.refs) };
  }));
}

export function recordedSources(meta: Record<string, unknown>, entry: MemoryEntry, sources: readonly L2Evidence[]): SourceEntities {
  const recorded = evidenceRecord(meta.source_entities);
  if (Object.hasOwn(recorded, entry.id)) {
    return Object.fromEntries(Object.entries(evidenceRecord(recorded[entry.id])).map(([surface, ids]) =>
      [surface, Array.isArray(ids) && ids.every((id) => typeof id === "string") ? ids : []]));
  }
  if (!legacyVisible(entry, sources, meta)) return {};
  const pins = stringEntries(evidenceRecord(meta.l2_evidence)[entry.id]);
  return sourcesForRefs(pins.length ? pins.map(([id]) => id) : entry.refs, sources);
}

export function l3Evidence(doc: MemoryDocument, sources: readonly L2Evidence[], meta: Record<string, unknown>, profile: boolean): MemoryDocument {
  return filterMemory(doc, (entry) => {
    const modules = new Set(entry.refs.map((ref) => moduleFor(ref, sources)));
    if (!modules.size || modules.has(undefined) || (profile && modules.size < 2)) return false;
    const dependencies = recordedSources(meta, entry, sources);
    return [...modules].every((surface) => {
      const source = sources.find((item) => item.surface === surface);
      const ids = surface && dependencies[surface];
      return source && ids && ids.length > 0 && ids.every((id) => source.entities.has(id) &&
        (!source.entities.get(id)?.choiceEvidence || memoryEntries(source.doc).some((fact) => fact.refs.includes(id))));
    });
  });
}

function legacyVisible(entry: MemoryEntry, sources: readonly L2Evidence[], meta: Record<string, unknown>): boolean {
  const current: EvidencePins = Object.assign({}, ...sources.map(({ fingerprints }) => fingerprints));
  const saved = evidenceRecord(meta.l2_evidence);
  const seen = evidenceRecord(meta.seen_l2_entry_fingerprints);
  const { id, refs } = entry;
  const resolved = l3Pins(refs, sources);
  if (!resolved) return false;
  const surfaces = new Set(Object.keys(resolved).map((ref) => splitMemoryRef(ref).surface));
  if (Object.hasOwn(saved, id)) {
    const pins = stringEntries(saved[id]);
    const pinnedSurfaces = new Set(pins.map(([ref]) => splitMemoryRef(ref).surface));
    return [...surfaces].every((surface) => pinnedSurfaces.has(surface)) &&
      pins.every(([ref, fingerprint]) => current[ref] === fingerprint);
  }
  // Legacy bare references may cover any entry from a module when the summary was generated.
  return refs.filter(isMemorySurface).every((surface) => {
    const module = sources.find((source) => source.surface === surface);
    const witnesses = stringEntries(seen[surface]);
    if (!module?.complete || !witnesses.length) return false;
    const textById = new Map<string, string>(memoryEntries(module.doc).map((entry) => [entry.id, entry.text]));
    return witnesses.every(([entryId, fingerprint]) =>
      textById.has(entryId) && fingerprint === memoryFingerprint(textById.get(entryId)));
  });
}
