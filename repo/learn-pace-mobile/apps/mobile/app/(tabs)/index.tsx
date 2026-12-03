import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { MasteryProgress } from "../../src/components/MasteryOutline";
import { EmptyPanel, FeatureRow, PageIntro, SectionTabs, SectionTitle } from "../../src/components/FeaturePage";
import { ChatSearch } from "../../src/components/chat-controls";
import { Action, LoadingCard, ModelSetup, Page, RetryCard, StatusBadge, styles } from "../../src/components/Shell";
import { useApp } from "../../src/context/AppContext";
import { useMasteryProjection } from "../../src/context/useMasteryProjection";
import { colors, radius, spacing } from "../../src/theme";

const filters = [{ key: "all", label: "全部" }, { key: "active", label: "进行中" }, { key: "completed", label: "已完成" }] as const;

export default function Home() {
  const { learningHome, mastery, mistakes } = useApp();
  const router = useRouter();
  const { reminder, noticeId } = useLocalSearchParams<{ reminder?: string; noticeId?: string }>();
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof filters)[number]["key"]>("all");
  const [notice, setNotice] = useState<string>();
  const read = useCallback(async () => {
    const [home, list] = await Promise.all([learningHome.read(), mistakes.listMistakes().catch(() => undefined)]);
    return { ...home, mistakeCount: list?.length };
  }, [learningHome, mistakes]);
  const observe = useCallback((refresh: () => void) => mastery.observeChanges(refresh), [mastery]);
  const { data, error, retry } = useMasteryProjection(read, observe);

  useEffect(() => {
    if (reminder !== "none" && reminder !== "failed") return;
    setNotice(reminder === "none" ? "当前暂无到期复习" : "无法打开复习会话，请从学习首页重试。");
    const timer = setTimeout(() => setNotice(undefined), 4200);
    return () => clearTimeout(timer);
  }, [noticeId, reminder]);

  const search = query.trim().toLocaleLowerCase();
  const records = data?.records.filter((path) => path.name.toLocaleLowerCase().includes(search) &&
    (filter === "all" || (filter === "completed" ? path.status === "completed" : path.status !== "completed")));

  return <Page title="学习" keyboard>
    <PageIntro title="学习记录" description="继续已有的学习目标，或处理待作答、待评分和到期复习。" />
    {notice && <Text accessibilityLiveRegion="polite" style={styles.body}>{notice}</Text>}
    {error !== undefined && <RetryCard message="无法读取学习记录" retry={retry} />}
    {!data && error === undefined && <LoadingCard label="正在读取学习记录…" />}
    {!!data?.attention.length && <View style={local.section}>
      <SectionTitle title="待办" count={data.attention.length} />
      {data.attention.map((item) => <Pressable key={item.kind === "question" ? `question-${item.sessionId}` : `review-${item.path.id}`}
        accessibilityRole="button" style={styles.card} onPress={() => router.push({
          pathname: "/mastery/[pathId]/session/[sessionId]",
          params: item.kind === "question" ? { pathId: item.path.id, sessionId: item.sessionId }
            : { pathId: item.path.id, sessionId: "new", mode: "review" },
        })}>
        <Text style={local.name}>{item.path.emoji} {item.path.name}</Text>
        {item.kind === "review" ? <StatusBadge tone="warning" label={`${item.path.dueCount} 项复习已到期`} /> : <>
          <StatusBadge label={item.answered ? "待评分" : "待作答"} />
          <Text style={styles.body} numberOfLines={2}>{item.prompt}</Text>
        </>}
      </Pressable>)}
    </View>}
    <View style={local.section}>
      <SectionTitle title="学习工具" />
      <View style={local.tools}>
        <FeatureRow title="错题回看" description={data?.mistakeCount === undefined ? undefined : `${data.mistakeCount} 条错题记录`}
          onPress={() => router.push("/learning/mistakes")} />
        <FeatureRow title="知识卡" onPress={() => router.push("/learning/cards")} />
      </View>
    </View>
    {!!data && <View style={local.section}>
      <SectionTitle title="精通目标" count={records?.length} />
      <SectionTabs tabs={filters} value={filter} label="学习记录筛选" onChange={(value) => { setFilter(value); setExpanded(false); }} />
      <ChatSearch label="搜索学习记录" value={query} change={(value) => { setQuery(value); setExpanded(false); }} />
      {data.records.length === 0 ? <EmptyPanel title="暂无学习记录" description="新建目标后，可以在这里继续学习和复习。">
        <Action label="新建精通目标" onPress={() => router.push("/mastery/new")} />
      </EmptyPanel> : records?.length === 0 && <EmptyPanel title="没有匹配的学习记录" />}
      {(expanded ? records : records?.slice(0, 6))?.map((path) => <Pressable key={path.id}
        accessibilityRole="button" style={styles.card}
        onPress={() => router.push({ pathname: "/mastery/[pathId]", params: { pathId: path.id } })}>
        <Text style={local.name}>{path.emoji} {path.name}</Text>
        {path.status === "draft" && <Text style={styles.body}>去定大纲</Text>}
        <MasteryProgress {...path} />
      </Pressable>)}
      {!expanded && (records?.length ?? 0) > 6 && <Action label="显示更多记录" onPress={() => setExpanded(true)} secondary />}
    </View>}
    <ModelSetup />
  </Page>;
}

const local = StyleSheet.create({
  section: { gap: spacing.sm },
  name: { color: colors.text, fontSize: 16, fontWeight: "600" },
  tools: { backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
});
