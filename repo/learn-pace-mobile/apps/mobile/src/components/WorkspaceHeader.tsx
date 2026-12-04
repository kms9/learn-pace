import type { ComponentProps, ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useWorkspaceDrawer } from "../context/WorkspaceDrawer";
import { colors, radius, spacing } from "../theme";
import { WorkspaceIcon } from "./WorkspaceIcon";

export function HeaderIcon({ kind, label, onPress, disabled }: {
  kind: ComponentProps<typeof WorkspaceIcon>["kind"]; label: string; onPress: () => void; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
    onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.button, pressed && styles.pressed, disabled && styles.disabled]}>
    <WorkspaceIcon kind={kind} color={colors.text} />
  </Pressable>;
}

export function WorkspaceHeader({ title, back, children }: { title: string; back?: () => void; children?: ReactNode }) {
  const { open } = useWorkspaceDrawer();
  return <View style={styles.header}>
    {back ? <HeaderIcon kind="back" label="返回" onPress={back} /> : <HeaderIcon kind="menu" label="打开导航" onPress={open} />}
    <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>{title}</Text>
    {children}
    {back && <HeaderIcon kind="menu" label="打开导航" onPress={open} />}
  </View>;
}

const styles = StyleSheet.create({
  header: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingHorizontal: spacing.sm,
    backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  title: { color: colors.text, fontSize: 18, fontWeight: "700", flex: 1, minWidth: 0 },
  button: { minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.md, backgroundColor: colors.soft },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.45 },
});
