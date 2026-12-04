import { isMemoryEntryId, memoryEntries, memoryL3Slots, memorySlotLabels, memorySurfaces,
  memorySurfaceLabels, type MemoryDocKey, type MemoryEntryId } from "@learn-pace/domain";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Animated, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useApp } from "../../context/AppContext";
import { useMasteryProjection } from "../../context/useMasteryProjection";
import { colors, radius, spacing } from "../../theme";
import { SectionTabs } from "../FeaturePage";
import { Card, LoadingCard, Page, RetryCard, styles } from "../Shell";
import { ChatAction } from "../chat-controls";
import { MemoryRunSheet } from "./MemoryRunSheet";
import { memoryDocRoute, noMemoryObserver, resolveFootnoteTarget } from "./navigation";

const views = [{ key: "rendered", label: "渲染视图" }, { key: "lines", label: "行号视图" }, { key: "raw", label: "原文编辑" }] as const;
type DocView = (typeof views)[number]["key"];

export function MemoryDocWorkbench({ layer, keyName, focus }: { layer: "L2"; keyName: Extract<MemoryDocKey, { layer: "L2" }>["docKey"]; focus?: string }
  | { layer: "L3"; keyName: Extract<MemoryDocKey, { layer: "L3" }>["docKey"]; focus?: string }) {
  const { memory } = useApp();
  const router = useRouter();
  const key = useMemo((): MemoryDocKey => layer === "L2" ? { layer, docKey: keyName } : { layer, docKey: keyName }, [layer, keyName]);
  const [view, setView] = useState<DocView>("rendered");
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [showRun, setShowRun] = useState(false);
  const [revision, setRevision] = useState(0);
  const [highlight, setHighlight] = useState<string>();
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const consumedFocus = useRef<string>(undefined);
  const documentTop = useRef(0);
  const offsets = useRef(new Map<string, number>());
  const pulse = useRef(new Animated.Value(0)).current;
  const read = useCallback(async () => {
    const [doc, counts] = await Promise.all([memory.readDocument(key), memory.documentCounts()]);
    return { ...doc, counts, revision };
  }, [key, memory, revision]);
  const { data, error, retry } = useMasteryProjection(read, noMemoryObserver);
  const refresh = useCallback(() => setRevision((count) => count + 1), []);

  useEffect(() => {
    if (focus && isMemoryEntryId(focus)) setView("rendered");
  }, [focus, key]);

  const showFocus = useCallback((id: MemoryEntryId) => {
    if (id !== focus || consumedFocus.current === id || view !== "rendered") return;
    const y = offsets.current.get(id);
    if (y === undefined) return;
    consumedFocus.current = id;
    list.current?.scrollTo({ y: Math.max(0, documentTop.current + y - spacing.md), animated: true });
    setHighlight(id);
    pulse.setValue(0.85);
    Animated.sequence([
      Animated.timing(pulse, { toValue: 0.16, duration: 220, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0.85, duration: 230, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 1350, useNativeDriver: true }),
    ]).start(({ finished }) => { if (finished) setHighlight(undefined); });
  }, [focus, pulse, view]);

  useEffect(() => {
    if (focus !== consumedFocus.current) consumedFocus.current = undefined;
    if (focus && isMemoryEntryId(focus)) showFocus(focus);
  }, [focus, showFocus]);

  function select(next: DocView) {
    if (next === "raw") setDraft(data?.content || (data?.doc.title ? `# ${data.doc.title}\n` : ""));
    setNotice("");
    setView(next);
  }

  async function save() {
    setSaving(true);
    setNotice("");
    try {
      await memory.saveRaw(key, draft);
      setView("rendered");
      refresh();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "无法保存记忆文档。");
    } finally {
      setSaving(false);
    }
  }

  async function visit(target: NonNullable<ReturnType<typeof resolveFootnoteTarget>>) {
    if (target.layer === "L1") {
      router.push({ pathname: "/memory/l1", params: { surface: target.surface, ref: target.ref } });
    } else if (target.layer === "L2") {
      router.push(memoryDocRoute({ layer: "L2", docKey: target.surface }));
    } else {
      const id = target.id;
      const candidates = target.surface ? [target.surface] : memorySurfaces;
      const docs = await Promise.all(candidates.map((docKey) => memory.readDocument({ layer: "L2", docKey })));
      const match = docs.find(({ doc }) => memoryEntries(doc).some((entry) => entry.id === id));
      if (match) router.push(memoryDocRoute(match.key, id));
      else setNotice("该来源已不存在。");
    }
  }

  useEffect(() => {
    if (view === "raw" && data?.revision === revision) setDraft(data.content);
  }, [view, data?.revision, revision, data?.content]);

  const entries = data ? memoryEntries(data.doc) : [];
  const labels = new Map<string, number>();
  for (const { refs } of entries) for (const ref of refs) if (!labels.has(ref)) labels.set(ref, labels.size + 1);
  const keys = layer === "L2" ? memorySurfaces.map((docKey) => ({ target: { layer: "L2", docKey } as const, label: memorySurfaceLabels[docKey] }))
    : memoryL3Slots.map((docKey) => ({ target: { layer: "L3", docKey } as const, label: memorySlotLabels[docKey] }));
  const footer = <View style={local.footer}>
    <ChatAction label="记忆整理" primary onPress={() => setShowRun(true)} />
  </View>;
  return <Page title={data?.doc.title ?? "记忆文档"} secondary hidePageTitle keyboard scrollRef={list} footer={footer}>
    <View style={local.layers}>
      <ChatAction label="L1 镜像" onPress={() => router.push("/memory/l1")} />
      <ChatAction label="L2 摘要" primary={layer === "L2"} onPress={() => {
        if (layer !== "L2") router.replace(memoryDocRoute({ layer: "L2", docKey: "chat" }));
      }} />
      <ChatAction label="L3 记忆" primary={layer === "L3"} onPress={() => {
        if (layer !== "L3") router.replace(memoryDocRoute({ layer: "L3", docKey: "profile" }));
      }} />
    </View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={local.pills}>
      {keys.map(({ target, label }) => {
        const selected = target.docKey === keyName;
        const count = data?.counts.find((row) => row.key.layer === target.layer && row.key.docKey === target.docKey)?.count ?? 0;
        return <Pressable key={target.docKey} accessibilityRole="button" accessibilityState={{ selected }}
          onPress={() => { if (!selected) router.replace(memoryDocRoute(target)); }}
          style={[local.pill, selected && local.selected]}>
          <Text style={local.pillText}>{label} {count}</Text>
        </Pressable>;
      })}
    </ScrollView>
    {error !== undefined && <RetryCard message="无法读取文档" retry={retry} />}
    {!data && error === undefined && <LoadingCard label="正在读取文档…" />}
    {data && <>
      <SectionTabs<DocView> tabs={views} value={view} onChange={select} label="文档视图" />
      {!!notice && <Text accessibilityRole="alert" style={styles.body}>{notice}</Text>}
      {!entries.length && view !== "raw" && <Card><Text style={styles.body}>
        {key.docKey === "preferences" ? "问答中明确提出要记住的长期偏好会出现在这里。" : "还没有条目。打开「记忆整理」并运行更新。"}
      </Text></Card>}
      {view === "rendered" && <View style={local.document}
        onLayout={({ nativeEvent }) => { documentTop.current = nativeEvent.layout.y; }}>
        {data.doc.sections.flatMap(({ name, entries: sectionEntries }, sectionIndex) => [
          <Text key={`section-${sectionIndex}`} accessibilityRole="header" style={styles.heading}>{name}</Text>,
          ...sectionEntries.map((entry) => <View key={entry.id} style={local.entry}
            onLayout={({ nativeEvent }) => {
              offsets.current.set(entry.id, nativeEvent.layout.y);
              if (focus === entry.id) requestAnimationFrame(() => showFocus(entry.id));
            }}>
            {highlight === entry.id && <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,
              local.flash, { opacity: pulse }]} />}
            <Text selectable style={local.article}>{entry.text}</Text>
            <View style={local.citations}>
              {entry.refs.map((ref) => {
                const target = resolveFootnoteTarget(key, ref);
                return <Pressable key={ref} accessibilityRole="button" accessibilityState={{ disabled: !target }}
                  onPress={() => target && void visit(target).catch(() => setNotice("无法打开来源。"))} disabled={!target} style={local.footnote}>
                  <Text style={local.footnoteText}>[^{labels.get(ref)}] {ref}</Text>
                </Pressable>;
              })}
            </View>
          </View>),
        ])}
      </View>}
      {view === "lines" && <Card>
        {data.lines.map((line) => <View key={line.number} style={local.line}>
          <Text style={local.number}>{line.number}</Text>
          <Text selectable style={local.code}>{line.text || " "}</Text>
        </View>)}
      </Card>}
      {view === "raw" && <>
        <TextInput multiline accessibilityLabel="记忆 Markdown 原文" value={draft}
          editable={!saving} autoCapitalize="none" autoCorrect={false} style={local.editor} onChangeText={setDraft} />
        <View style={local.layers}>
          <ChatAction label="保存原文" primary disabled={saving} onPress={() => void save()} />
          <ChatAction label="取消编辑" disabled={saving} onPress={() => select("rendered")} />
        </View>
      </>}
    </>}
    <MemoryRunSheet docKey={key} open={showRun} close={() => setShowRun(false)} onChange={refresh} />
  </Page>;
}

const local = StyleSheet.create({
  layers: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  pills: { gap: spacing.xs },
  pill: { paddingHorizontal: spacing.sm, minHeight: 44, borderRadius: radius.pill, borderColor: colors.border, borderWidth: 1,
    backgroundColor: colors.surface, justifyContent: "center" },
  selected: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  pillText: { color: colors.text, fontWeight: "600" },
  footer: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border, backgroundColor: colors.surface },
  document: { gap: spacing.sm, minWidth: 0 },
  entry: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.card,
    padding: spacing.md, gap: spacing.xs, overflow: "hidden" },
  article: { color: colors.text, fontSize: 16, lineHeight: 24 },
  flash: { backgroundColor: colors.primarySoft },
  citations: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  footnote: { backgroundColor: colors.soft, borderRadius: radius.sm, paddingHorizontal: spacing.sm,
    minHeight: 36, justifyContent: "center", maxWidth: "100%" },
  footnoteText: { color: colors.primary, fontSize: 12 },
  line: { flexDirection: "row", gap: spacing.sm },
  number: { width: 32, textAlign: "right", color: colors.muted, fontFamily: "monospace" },
  code: { flex: 1, color: colors.text, fontFamily: "monospace", fontSize: 13 },
  editor: { backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border,
    color: colors.text, minHeight: 280, padding: spacing.md, fontFamily: "monospace", textAlignVertical: "top" },
});
