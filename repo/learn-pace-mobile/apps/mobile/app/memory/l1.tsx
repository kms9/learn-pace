import { traceQuery, type MemoryEntity } from "@learn-pace/app-host";
import { isMemorySurface, memorySurfaceLabels, memorySurfaces, splitMemoryRef, type MemorySurface } from "@learn-pace/domain";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FeatureRow, SectionTabs } from "../../src/components/FeaturePage";
import { Card, LoadingCard, RetryCard, styles } from "../../src/components/Shell";
import { ChatAction } from "../../src/components/chat-controls";
import { memoryOriginRoute, noMemoryObserver } from "../../src/components/memory/navigation";
import { useApp } from "../../src/context/AppContext";
import { useMasteryProjection } from "../../src/context/useMasteryProjection";
import { colors, radius, spacing } from "../../src/theme";

type Tab = "snapshot" | "changes" | "queries";
const tabOptions = [
  { key: "snapshot", label: "快照" }, { key: "changes", label: "变更日志" }, { key: "queries", label: "查询记录" },
] as const;
const changeLabels = { added: "新增", modified: "更新", removed: "移除" };
const date = (seconds: number) => new Date(seconds * 1000).toLocaleString();

export default function MemoryL1() {
  const { memory } = useApp();
  const router = useRouter();
  const params = useLocalSearchParams<{ surface?: string; ref?: string }>();
  const targetRef = typeof params.ref === "string" ? params.ref : "";
  const refSurface = splitMemoryRef(targetRef).surface;
  const desired = isMemorySurface(params.surface) ? params.surface : isMemorySurface(refSurface) ? refSurface : "chat";
  const [surface, setSurface] = useState<MemorySurface>(desired);
  const [tab, setTab] = useState<Tab>("snapshot");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [flash, setFlash] = useState("");
  const list = useRef<FlatList<MemoryEntity>>(null);
  const scrollRetry = useRef<ReturnType<typeof setTimeout>>(undefined);
  const read = useCallback(async () => {
    const [snapshots, changes, traces] = await Promise.all([
      Promise.all(memorySurfaces.map(async (key) => ({ surface: key, ...await memory.workspace.inspect(key) }))),
      memory.workspace.changes(surface),
      memory.workspace.traces(surface),
    ]);
    return { snapshots, changes, traces, surface };
  }, [memory, surface]);
  const { data, error, retry } = useMasteryProjection(read, noMemoryObserver);
  const relevant = data?.surface === surface ? data : undefined;
  const entities = relevant?.snapshots.find((row) => row.surface === surface)?.entities ?? [];
  const index = entities.findIndex(({ id }) => `${surface}:${id}` === targetRef);

  useEffect(() => {
    setSurface(desired);
    setTab("snapshot");
  }, [desired, targetRef]);

  useEffect(() => {
    if (index < 0 || tab !== "snapshot") return;
    setFlash(targetRef);
    const timer = setTimeout(() => list.current?.scrollToIndex({ index, animated: true, viewPosition: 0.35 }), 140);
    const fade = setTimeout(() => setFlash(""), 2800);
    return () => { clearTimeout(timer); clearTimeout(fade); clearTimeout(scrollRetry.current); };
  }, [index, tab, targetRef]);

  async function submit(work: () => Promise<unknown>, success: string) {
    setBusy(true);
    setFeedback("");
    try { await work(); setFeedback(success); retry(); }
    catch { setFeedback("操作未完成，请重试。"); }
    finally { setBusy(false); }
  }

  function clear() {
    const changes = tab === "changes";
    const label = changes ? "变更日志" : "查询记录";
    Alert.alert(`清空${label}？`, undefined, [
      { text: "取消", style: "cancel" },
      { text: "清空", style: "destructive", onPress: () => void submit(() =>
        changes ? memory.workspace.clearChanges(surface) : memory.workspace.clearTraces(surface), `已清空${label}。`) },
    ]);
  }

  const trace = index < 0 ? relevant?.traces.find((item) => item.trace_id === targetRef) : undefined;
  function open(origin: MemoryEntity["origin"], ref: string) {
    const route = memoryOriginRoute(origin, ref);
    if (origin.kind === "chat") router.dismissTo(route);
    else router.push(route);
  }
  const tabs = surface === "kb" ? tabOptions : tabOptions.slice(0, 2);
  return <SafeAreaView style={styles.screen} edges={["left", "right", "bottom"]}>
    <View style={local.top}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={local.pills} accessibilityLabel="学习模块">
        {memorySurfaces.map((key) => {
          const snap = data?.snapshots.find((item) => item.surface === key);
          return <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: surface === key }}
            onPress={() => { setSurface(key); setTab("snapshot"); setFeedback(""); }} style={[local.pill, surface === key && local.selected]}>
            <Text style={local.pillText}>{memorySurfaceLabels[key]} {snap?.entities.length ?? 0}</Text>
            {!!snap?.pending.length && <Text style={local.pending}>{snap.pending.length} pending</Text>}
          </Pressable>;
        })}
      </ScrollView>
      <SectionTabs<Tab> tabs={tabs} value={tab} label="镜像视图" onChange={setTab} />
      <View style={local.actions}>
        <ChatAction label={busy ? "处理中…" : "刷新"} disabled={busy} primary
          onPress={() => void submit(() => memory.workspace.refreshSnapshot(surface), "已保存当前快照。")} />
        {tab !== "snapshot" && <ChatAction label={tab === "changes" ? "清空变更日志" : "清空查询记录"} danger disabled={busy} onPress={clear} />}
        {!!feedback && <Text accessibilityLiveRegion="polite" style={[styles.body, local.feedback]}>{feedback}</Text>}
      </View>
    </View>
    {error !== undefined && <RetryCard message="无法读取镜像资料" retry={retry} />}
    {!relevant && error === undefined && <LoadingCard label="正在读取镜像…" />}
    {relevant && tab === "snapshot" && <FlatList ref={list} data={entities} extraData={flash}
      contentContainerStyle={local.list} keyExtractor={(item) => item.id}
      ListHeaderComponent={targetRef && surface === refSurface && index < 0 ? <Card title={trace ? "显式偏好来源" : "找不到此来源"}>
        {trace ? <>
          <Text style={styles.body}>{traceText(trace.payload_json)}</Text>
          {trace.session_id && <FeatureRow title="打开原问答" onPress={() => {
            if (trace.session_id) open({ kind: "chat", sessionId: trace.session_id }, targetRef);
          }} />}
        </> : <Text style={styles.body}>来源可能已删除或不再可用。</Text>}
      </Card> : undefined}
      ListEmptyComponent={<Text style={styles.body}>这个模块还没有可查看的活动。</Text>}
      onScrollToIndexFailed={({ index: failed, averageItemLength }) => {
        list.current?.scrollToOffset({ offset: failed * averageItemLength, animated: false });
        clearTimeout(scrollRetry.current);
        scrollRetry.current = setTimeout(() => list.current?.scrollToIndex({ index: failed, viewPosition: 0.35 }), 240);
      }}
      renderItem={({ item }) => <Pressable accessibilityRole="button"
        accessibilityLabel={`打开原活动，${item.label}`} accessibilityState={{ selected: flash === surface + ":" + item.id }} onPress={() => open(item.origin, surface + ":" + item.id)}
        style={[local.entity, flash === `${surface}:${item.id}` && local.highlight]}>
        <Text style={styles.heading}>{item.label || item.id}</Text>
        <Text numberOfLines={4} style={styles.body}>{item.content}</Text>
        <Text style={local.timestamp}>{item.origin.kind === "chat" ? "问答 · " : ""}{date(item.timestamp)} · 查看原活动 ›</Text>
      </Pressable>} />}
    {relevant && tab === "changes" && <ScrollView contentContainerStyle={local.list}>
      {!relevant.changes.length && <Text style={styles.body}>还没有已提交的变更。</Text>}
      {relevant.changes.map((item) => <Card key={item.change_id} title={`${changeLabels[item.kind]} · ${item.label || item.entity_id}`}>
        <Text style={styles.body}>{date(item.created_at)}</Text>
      </Card>)}
    </ScrollView>}
    {relevant && tab === "queries" && <ScrollView contentContainerStyle={local.list}>
      {!relevant.traces.length && <Text style={styles.body}>还没有知识库查询记录。</Text>}
      {relevant.traces.map((item) => <Card key={item.trace_id} title={traceQuery(item.payload_json) || "查询记录"}>
        <Text style={styles.body}>{date(item.created_at)}</Text>
      </Card>)}
    </ScrollView>}
  </SafeAreaView>;
}

function traceText(raw: string) {
  try {
    const item: unknown = JSON.parse(raw);
    if (item && typeof item === "object" && "text" in item && typeof item.text === "string") return item.text;
  } catch { /* 记录损坏时保留来源入口。 */ }
  return "该记录没有可显示的正文。";
}

const local = StyleSheet.create({
  top: { paddingTop: spacing.sm, gap: spacing.xs },
  actions: { flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingHorizontal: spacing.md },
  feedback: { flexShrink: 1 },
  pills: { gap: spacing.xs, paddingHorizontal: spacing.md },
  pill: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.pill,
    paddingHorizontal: spacing.md, minHeight: 44, alignItems: "center", justifyContent: "center" },
  selected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  pillText: { color: colors.text, fontWeight: "700" },
  pending: { color: colors.warning, fontSize: 11 },
  list: { padding: spacing.md, gap: spacing.sm },
  entity: { padding: spacing.md, gap: spacing.xs, borderRadius: radius.card, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border },
  highlight: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  timestamp: { color: colors.muted, fontSize: 12 },
});
