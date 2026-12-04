import type { MemoryOrigin } from "@learn-pace/app-host";
import { isMemoryEntryId, isMemorySurface, isValidMemoryReference, splitMemoryRef, type MemoryDocKey, type MemoryGraphTarget, type MemoryEntryId, type MemorySurface } from "@learn-pace/domain";
import type { Href } from "expo-router";

type FootnoteTarget = { layer: "L1"; surface: MemorySurface; ref: string }
  | { layer: "L2"; surface: MemorySurface }
  | { layer: "legacy"; surface?: MemorySurface; id: MemoryEntryId };

export function resolveFootnoteTarget(key: MemoryDocKey, ref: string): FootnoteTarget | undefined {
  const { surface, entityId } = splitMemoryRef(ref);
  if (key.layer === "L2" || key.docKey === "preferences") {
    if (isValidMemoryReference(ref, key) && isMemorySurface(surface)) return { layer: "L1", surface, ref };
  } else {
    if (isMemorySurface(ref)) return { layer: "L2", surface: ref };
    if (isMemoryEntryId(ref)) return { layer: "legacy", id: ref };
    if (isMemorySurface(surface) && isMemoryEntryId(entityId)) return { layer: "legacy", surface, id: entityId };
  }
}

export function memoryDocRoute(key: MemoryDocKey, focus?: string): Href {
  return key.layer === "L2"
    ? { pathname: "/memory/l2/[surface]", params: { surface: key.docKey, ...(focus && { focus }) } }
    : { pathname: "/memory/l3/[slot]", params: { slot: key.docKey, ...(focus && { focus }) } };
}

export function memoryTargetRoute(target: MemoryGraphTarget): Href {
  if (target.layer === "L1") {
    return { pathname: "/memory/l1", params: { surface: target.surface, ref: target.ref } };
  }
  return memoryDocRoute(target.layer === "L2" ? { layer: "L2", docKey: target.surface } :
    { layer: "L3", docKey: target.slot }, target.focus);
}

export function memoryOriginRoute(origin: MemoryOrigin, returnRef?: string): Href {
  switch (origin.kind) {
    case "chat":
      return { pathname: "/chat", params: { sessionId: origin.sessionId, returnToMemory: returnRef ?? "chat:" + origin.sessionId } };
    case "mastery_session":
      return { pathname: "/mastery/[pathId]/session/[sessionId]", params: { pathId: origin.pathId, sessionId: origin.sessionId } };
    case "mastery":
      return { pathname: "/mastery/[pathId]", params: {
        pathId: origin.pathId, objectiveId: origin.objectiveId, evidenceId: origin.evidenceId,
      } };
    case "notebook":
      return { pathname: "/learning/cards", params: { cardId: origin.cardId } };
    case "kb":
      return "/settings/knowledge";
  }
}

export const noMemoryObserver = () => () => {};
