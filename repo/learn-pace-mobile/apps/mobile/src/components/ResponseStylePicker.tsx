import { PersonaError, type ResponsePersona } from "@learn-pace/app-host";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useApp } from "../context/AppContext";
import { spacing } from "../theme";
import { ChatAction, ChatSheet } from "./chat-controls";
import { styles } from "./Shell";

export function ResponseStylePicker({ sessionId, draftPersonaId, selectDraft }: {
  sessionId?: string;
  draftPersonaId?: string | null;
  selectDraft?: (id: string | null) => void;
}) {
  const { personas } = useApp();
  const [catalog, setCatalog] = useState<ResponsePersona[]>([]);
  const [existing, setExisting] = useState<{ persona: ResponsePersona | null; missingOriginal: boolean }>();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const selected = sessionId ? existing?.persona : catalog.find(({ persona_id }) => persona_id === draftPersonaId);
  const unavailable = sessionId ? existing?.missingOriginal : !!draftPersonaId && catalog.length > 0 && !selected;

  const read = useCallback(async () => Promise.all([
    personas.list(), sessionId ? personas.sessionStyle(sessionId) : undefined,
  ]), [personas, sessionId]);

  useFocusEffect(useCallback(() => {
    let active = true;
    void read().then(([items, selection]) => {
      if (!active) return;
      setCatalog(items);
      setExisting(selection);
    }).catch(() => { if (active) setError("无法读取回答风格。"); });
    return () => { active = false; };
  }, [read]));

  function show() {
    setOpen(true);
    setError(undefined);
    void read().then(([items, selection]) => {
      setCatalog(items);
      setExisting(selection);
    }).catch(() => setError("无法读取回答风格。"));
  }

  async function choose(value: ResponsePersona | null) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const id = value?.persona_id ?? null;
      if (sessionId) {
        await personas.select(sessionId, id);
        setExisting({ persona: value, missingOriginal: false });
      } else {
        selectDraft?.(id);
      }
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof PersonaError ? cause.message : "无法保存回答风格。");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <>
    <ChatAction label={selected ? `偏好 · ${selected.name}` : unavailable ? "偏好 · 默认（原风格已不可用）" : "偏好"}
      subtle onPress={show} />
    {open && <ChatSheet title="回答风格" close={() => { if (!saving.current) setOpen(false); }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.sm }}>
        {unavailable && <Text accessibilityRole="alert" style={styles.body}>原回答风格已不可用，当前使用默认风格。</Text>}
        <ChatAction label={selected ? "默认" : "默认 · 已选"} disabled={busy} onPress={() => { void choose(null); }} />
        {catalog.map((persona) => <View key={persona.persona_id} style={{ gap: spacing.xs }}>
          <ChatAction label={persona.name + (selected?.persona_id === persona.persona_id ? " · 已选" : "")}
            disabled={busy} onPress={() => { void choose(persona); }} />
          {!!persona.summary && <Text style={styles.body}>{persona.summary}</Text>}
        </View>)}
        {error && <Text accessibilityRole="alert" style={styles.body}>{error}</Text>}
      </ScrollView>
    </ChatSheet>}
  </>;
}
