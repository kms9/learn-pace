export function pendingTreeReveal(requested: number | undefined, positioned: number | undefined, consumed: number) {
  return requested !== undefined && requested === positioned && requested !== consumed;
}
