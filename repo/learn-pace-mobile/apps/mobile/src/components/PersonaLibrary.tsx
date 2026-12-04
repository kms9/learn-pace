import { PersonaError, type PersonaFields, type ResponsePersona } from "@learn-pace/app-host";
import { useEffect, useRef, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useApp } from "../context/AppContext";
import { colors, radius, spacing, typography } from "../theme";
import { ChatAction, ChatSheet } from "./chat-controls";
import { Action, Card, styles } from "./Shell";

type Editor = { selected?: ResponsePersona; draft: PersonaFields };
const blank: PersonaFields = { name: "", summary: "", instructions: "" };
const labels = { name: "名称", summary: "简述", instructions: "讲解正文" };

export function PersonaLibrary() {
  const { personas } = useApp();
  const [entries, setEntries] = useState<ResponsePersona[]>([]);
  const [editor, setEditor] = useState<Editor>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  useEffect(() => {
    let active = true;
    void personas.list().then((items) => { if (active) setEntries(items); })
      .catch(() => { if (active) setError("无法读取回答风格库。"); });
    return () => { active = false; };
  }, [personas]);

  function edit(selected?: ResponsePersona) {
    setError(undefined);
    setEditor({ selected, draft: selected ?? blank });
  }

  async function perform(work: () => Promise<unknown>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await work();
      setEntries(await personas.list());
      setEditor(undefined);
    } catch (cause) {
      setError(cause instanceof PersonaError ? cause.message : "无法更新回答风格。");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function confirmDelete(selected: ResponsePersona) {
    Alert.alert(`删除「${selected.name}」？`, "使用此风格的会话将回到默认风格。", [
      { text: "取消", style: "cancel" },
      { text: "删除", style: "destructive", onPress: () => { void perform(() => personas.delete(selected.persona_id)); } },
    ]);
  }

  return <Card title="回答风格库">
    {entries.map((item) => <View key={item.persona_id} style={local.row}>
      <View style={local.label}>
        <Text style={styles.heading}>{item.name}</Text>
        {!!item.summary && <Text style={styles.body}>{item.summary}</Text>}
      </View>
      <ChatAction label={item.builtin ? "查看" : "编辑"} onPress={() => edit(item)} />
    </View>)}
    <Action label="新建回答风格" secondary onPress={() => edit()} />
    {error && !editor && <Text accessibilityRole="alert" style={styles.body}>{error}</Text>}
    {editor && <ChatSheet title={editor.selected?.builtin ? "内置回答风格" : "自定义回答风格"}
      keyboard close={() => { if (!running.current) setEditor(undefined); }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.sm }}>
        {(["name", "summary", "instructions"] as const).map((field) => <View key={field} style={{ gap: spacing.xs }}>
          <Text style={styles.heading}>{labels[field]}</Text>
          {editor.selected?.builtin ? <Text style={styles.body}>{editor.draft[field]}</Text>
            : <TextInput accessibilityLabel={labels[field]} value={editor.draft[field]} editable={!busy}
              multiline={field === "instructions"} style={[local.input, field === "instructions" && local.instructions]}
              onChangeText={(value) => setEditor({ ...editor, draft: { ...editor.draft, [field]: value } })} />}
        </View>)}
        {error && <Text accessibilityRole="alert" style={styles.body}>{error}</Text>}
        {!editor.selected?.builtin && <>
          <ChatAction label="保存风格" primary disabled={busy || !editor.draft.name.trim() || !editor.draft.instructions.trim()}
            onPress={() => { void perform(() => personas.save(editor.draft, editor.selected?.persona_id)); }} />
          {editor.selected && <ChatAction label="删除风格" danger disabled={busy}
            onPress={() => { if (editor.selected) confirmDelete(editor.selected); }} />}
        </>}
      </ScrollView>
    </ChatSheet>}
  </Card>;
}

const local = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  label: { flex: 1, gap: spacing.xs },
  input: { minHeight: 45, color: colors.text, borderColor: colors.border, borderWidth: 1,
    padding: spacing.sm, borderRadius: radius.md, fontSize: typography.body },
  instructions: { minHeight: 100, textAlignVertical: "top" },
});
