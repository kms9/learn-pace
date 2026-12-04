import { defaultAssistantName, maxAssistantNameLength, RestoreGateError } from "@learn-pace/app-host";
import { useEffect, useState } from "react";
import { Keyboard, StyleSheet, Text, TextInput } from "react-native";
import { Action, Card, Page, styles } from "../../src/components/Shell";
import { useApp } from "../../src/context/AppContext";
import { colors, radius, spacing, typography } from "../../src/theme";

export default function AssistantNameSettings() {
  const { service, snapshot, reload } = useApp();
  const saved = snapshot.assistantName;
  const [name, setName] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error?: true }>();

  useEffect(() => setName(saved), [saved]);

  async function save(value: string) {
    if (busy) return;
    Keyboard.dismiss();
    setBusy(true);
    setFeedback(undefined);
    try {
      await service.saveAssistantName(value);
      await reload();
      setName(value.trim());
      setFeedback({ message: "助手名称已保存" });
    } catch (error) {
      setFeedback({ error: true, message: error instanceof RangeError || error instanceof RestoreGateError
        ? error.message : "无法保存助手名称，请重试。" });
    } finally {
      setBusy(false);
    }
  }

  return <Page title="助手名称" secondary hidePageTitle keyboard>
    <Card>
      <TextInput accessibilityLabel="助手名称" value={name} placeholder={defaultAssistantName}
        maxLength={maxAssistantNameLength} editable={!busy} autoCorrect={false} style={local.input}
        onChangeText={(value) => { setName(value); setFeedback(undefined); }} />
      <Action label={busy ? "正在保存…" : "保存名称"} disabled={busy || !name.trim() || name.trim() === saved}
        onPress={() => void save(name)} />
      {(saved !== defaultAssistantName || name !== defaultAssistantName) &&
        <Action label={`恢复为${defaultAssistantName}`} secondary disabled={busy} onPress={() => void save(defaultAssistantName)} />}
      {feedback && <Text accessibilityLiveRegion="polite" style={[styles.body, feedback.error && local.error]}>{feedback.message}</Text>}
    </Card>
  </Page>;
}

const local = StyleSheet.create({
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    paddingHorizontal: spacing.sm, color: colors.text, fontSize: typography.body },
  error: { color: colors.danger },
});
