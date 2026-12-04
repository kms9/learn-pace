const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const ulidPattern = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;
const entityRefPattern = /^[a-z][a-z0-9_-]*:[A-Za-z0-9_.:-]+$/;

export const memorySurfaces = ["chat", "quiz", "notebook", "kb"] as const;
export const memoryL3Slots = ["recent", "profile", "scope", "preferences"] as const;
const reservedSurfaces = ["book", "partner", "cowriter"] as const;

export type MemorySurface = (typeof memorySurfaces)[number];
export type MemoryL3Slot = (typeof memoryL3Slots)[number];
export type MemorySurfaceRef = MemorySurface | (typeof reservedSurfaces)[number];
export type MemoryLayer = "L2" | "L3";
export type MemoryDocKey =
  | { layer: "L2"; docKey: MemorySurface }
  | { layer: "L3"; docKey: MemoryL3Slot };

export type MemoryUlid = string & { readonly __brand: "MemoryUlid" };
export type MemoryEntryId = string & { readonly __brand: "MemoryEntryId" };
export type MemoryEntityRef = string & { readonly __brand: "MemoryEntityRef" };

export function isMemoryUlid(value: string): value is MemoryUlid {
  return value.length === 26 && ulidPattern.test(value);
}

export function isMemoryEntryId(value: string): value is MemoryEntryId {
  return value.startsWith("m_") && isMemoryUlid(value.slice(2));
}

export function isMemoryEntityRef(value: string): value is MemoryEntityRef {
  return entityRefPattern.test(value) && !/\s/.test(value);
}

export function isMemorySurface(value: unknown): value is MemorySurface {
  return memorySurfaces.some((surface) => surface === value);
}

export function isMemorySurfaceRef(value: unknown): value is MemorySurfaceRef {
  return isMemorySurface(value) || reservedSurfaces.some((surface) => surface === value);
}

export function isMemoryL3Slot(value: unknown): value is MemoryL3Slot {
  return memoryL3Slots.some((slot) => slot === value);
}

export function parseMemoryDocKey(layer: unknown, docKey: unknown): MemoryDocKey | undefined {
  if (layer === "L2" && isMemorySurface(docKey)) return { layer, docKey };
  if (layer === "L3" && isMemoryL3Slot(docKey)) return { layer, docKey };
}

export function splitMemoryRef(ref: string): { surface: string; entityId: string } {
  const separator = ref.indexOf(":");
  return separator < 0
    ? { surface: ref, entityId: "" }
    : { surface: ref.slice(0, separator), entityId: ref.slice(separator + 1) };
}

export function isPreferenceTraceRef(ref: string): boolean {
  return ref.startsWith("chat:") && isMemoryUlid(ref.slice(5));
}

export function newMemoryUlid({
  timestamp,
  randomBytes,
}: {
  timestamp: number;
  randomBytes: (length: number) => Uint8Array;
}): MemoryUlid {
  if (!Number.isSafeInteger(timestamp) || timestamp < 0 || timestamp >= 2 ** 48) {
    throw new RangeError("记忆 ID 的时间戳超出 ULID 范围");
  }
  const bytes = randomBytes(10);
  if (bytes.length !== 10) throw new RangeError("记忆 ID 需要十个随机字节");

  let head = "";
  for (let place = 9; place >= 0; place -= 1) {
    head += alphabet.charAt(Math.floor(timestamp / 32 ** place) % 32);
  }
  let tail = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      tail += alphabet.charAt((buffer >> bits) & 31);
    }
  }
  const id = head + tail;
  if (!isMemoryUlid(id)) throw new Error("生成的记忆 ID 无效");
  return id;
}

export function newMemoryEntryId(source: Parameters<typeof newMemoryUlid>[0]): MemoryEntryId {
  const id = `m_${newMemoryUlid(source)}`;
  if (!isMemoryEntryId(id)) throw new Error("生成的记忆条目 ID 无效");
  return id;
}
