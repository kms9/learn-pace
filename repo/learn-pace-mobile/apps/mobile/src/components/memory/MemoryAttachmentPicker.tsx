import { memorySlotLabels, type MemoryL3Slot } from "@learn-pace/domain";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useApp } from "../../context/AppContext";
import { colors, radius, spacing } from "../../theme";
import { styles } from "../Shell";
import { ChatAction, ChatSheet } from "../chat-controls";

const pickerSlots: readonly MemoryL3Slot[] = ["profile", "recent", "scope", "preferences"];

export function MemoryAttachmentPicker({ selected, apply, close }: {
  selected: readonly MemoryL3Slot[]; apply: (slots: MemoryL3Slot[]) => void; close: () => void;
}) {
  const { memory } = useApp();
  const [working, setWorking] = useState<ReadonlySet<MemoryL3Slot>>(() => new Set(selected));
  const [slots, setSlots] = useState<Awaited<ReturnType<typeof memory.readL3>>>();
  const [error, setError] = useState(false);

  useEffect(() => {
    let current = true;
    void memory.readL3(pickerSlots).then((result) => { if (current) setSlots(result); })
      .catch(() => { if (current) setError(true); });
    return () => { current = false; };
  }, [memory]);

  return <ChatSheet title="附加记忆" close={close}>
    {error && <Text accessibilityRole="alert" style={styles.body}>无法读取记忆槽位。关闭后可重试。</Text>}
    {!slots && !error && <Text style={styles.body}>正在读取记忆…</Text>}
    {slots?.map(({ slot, count }) => {
        const checked = working.has(slot) && count > 0;
        return <Pressable key={slot} accessibilityRole="checkbox" accessibilityState={{ checked, disabled: count === 0 }}
          accessibilityLabel={`${memorySlotLabels[slot]}，${count ? `${count} 条` : "暂无内容"}`} disabled={!count} style={local.row}
          onPress={() => setWorking((previous) => {
            const next = new Set(previous);
            if (next.has(slot)) next.delete(slot); else next.add(slot);
            return next;
          })}>
          <Text style={[local.check, checked && local.checked]}>{checked ? "✓" : ""}</Text>
          <Text style={local.label}>{memorySlotLabels[slot]}</Text>
          <Text style={styles.body}>{count ? `${count} 条` : "暂无内容"}</Text>
        </Pressable>;
      })}
    <ChatAction label="确认附加" primary disabled={!slots} onPress={() => {
      apply(slots?.filter(({ slot, count }) => count > 0 && working.has(slot)).map(({ slot }) => slot) ?? []);
      close();
    }} />
  </ChatSheet>;
}

export function MemoryAttachmentChips({ slots, missing = [], remove }: {
  slots: readonly MemoryL3Slot[]; missing?: readonly MemoryL3Slot[]; remove?: (slot: MemoryL3Slot) => void;
}) {
  if (!slots.length) return null;
  return <View style={local.chips}>
    {slots.map((slot) => <View key={slot} style={local.chip}>
      <Text style={local.chipText}>记忆 · {memorySlotLabels[slot]}</Text>
      {remove && <Pressable accessibilityRole="button" accessibilityLabel={`移除${memorySlotLabels[slot]}`}
        style={local.remove} onPress={() => remove(slot)}><Text style={local.chipText}>×</Text></Pressable>}
    </View>)}
    {!!missing.length && <Text accessibilityLiveRegion="polite" style={local.missing}>
      已跳过空记忆：{missing.map((slot) => memorySlotLabels[slot]).join("、")}
    </Text>}
  </View>;
}

const local = StyleSheet.create({
  row: { flexDirection: "row", minHeight: 50, alignItems: "center", gap: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border, paddingHorizontal: spacing.xs },
  check: { width: 21, height: 21, borderWidth: 1, borderColor: colors.border, borderRadius: 5, color: colors.surface,
    textAlign: "center", fontWeight: "700" },
  checked: { backgroundColor: colors.primary, borderColor: colors.primary },
  label: { flex: 1, fontWeight: "600", color: colors.text },
  chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.xs },
  chip: { flexDirection: "row", alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: radius.pill,
    minHeight: 26, paddingHorizontal: spacing.sm },
  chipText: { color: colors.primary, fontWeight: "600", fontSize: 12 },
  remove: { minWidth: 32, minHeight: 36, alignItems: "center", justifyContent: "center" },
  missing: { color: colors.warning, flexBasis: "100%", fontSize: 12 },
});
