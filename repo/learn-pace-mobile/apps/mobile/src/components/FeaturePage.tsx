import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radius, spacing, typography } from "../theme";
import { styles as shell } from "./Shell";

export function PageIntro({ title, description, action }: { title?: string; description: string; action?: ReactNode }) {
  return <View style={styles.intro}>
    {title && <Text style={shell.title} accessibilityRole="header">{title}</Text>}
    <Text style={shell.body}>{description}</Text>
    {action && <View style={styles.action}>{action}</View>}
  </View>;
}

export function SectionTitle({ title, count }: { title: string; count?: number }) {
  return <View style={styles.sectionTitle}>
    <Text style={shell.heading} accessibilityRole="header">{title}</Text>
    {count !== undefined && <Text style={styles.count}>{count}</Text>}
  </View>;
}

export function SectionTabs<T extends string>({ tabs, value, onChange, label }: {
  tabs: readonly { key: T; label: string }[]; value: T; onChange: (value: T) => void; label: string;
}) {
  return <View accessibilityRole="tablist" accessibilityLabel={label} style={styles.tabs}>
    {tabs.map((tab) => <Pressable key={tab.key} accessibilityRole="tab" accessibilityState={{ selected: tab.key === value }}
      onPress={() => onChange(tab.key)} style={[styles.tab, tab.key === value && styles.selected]}>
      <Text style={[styles.tabText, tab.key === value && styles.selectedText]}>{tab.label}</Text>
    </Pressable>)}
  </View>;
}

export function FeatureRow({ title, description, onPress, children }: {
  title: string; description?: string; onPress?: () => void; children?: ReactNode;
}) {
  const content = <>
    <View style={styles.rowContent}>
      <Text style={styles.rowTitle}>{title}</Text>
      {!!description && <Text style={shell.body}>{description}</Text>}
    </View>
    {children}
    {onPress && <Text style={styles.chevron} accessible={false}>›</Text>}
  </>;
  return onPress
    ? <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={description}
        onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>{content}</Pressable>
    : <View style={styles.row}>{content}</View>;
}

export function EmptyPanel({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <View style={styles.empty}>
    <Text accessibilityRole="header" style={styles.rowTitle}>{title}</Text>
    {description && <Text style={[shell.body, styles.center]}>{description}</Text>}
    {children}
  </View>;
}

const styles = StyleSheet.create({
  intro: { gap: spacing.xs, paddingTop: spacing.xs }, action: { alignSelf: "flex-start", marginTop: spacing.xs },
  sectionTitle: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  count: { backgroundColor: colors.soft, color: colors.muted, paddingHorizontal: spacing.sm, paddingVertical: 3,
    borderRadius: radius.pill, overflow: "hidden", fontSize: typography.caption },
  tabs: { flexDirection: "row", flexWrap: "wrap", borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
  tab: { flexGrow: 1, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.sm,
    borderBottomWidth: 2, borderBottomColor: "transparent" },
  selected: { borderBottomColor: colors.primary }, tabText: { color: colors.muted, fontSize: 14, fontWeight: "600" },
  selectedText: { color: colors.primary },
  row: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
  rowContent: { flex: 1, minWidth: 0, gap: 2 }, rowTitle: { color: colors.text, fontSize: 15, fontWeight: "600" },
  chevron: { color: colors.muted, fontSize: 21 }, pressed: { backgroundColor: colors.soft },
  empty: { alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.lg,
    borderColor: colors.border, borderWidth: 1, borderStyle: "dashed", borderRadius: radius.card },
  center: { textAlign: "center" },
});
