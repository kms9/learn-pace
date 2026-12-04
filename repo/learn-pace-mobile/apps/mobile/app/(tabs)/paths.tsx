import { useRouter } from "expo-router";
import { useCallback } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Action, Card, LoadingCard, ModelSetup, Page, RetryCard, StatusBadge, styles } from "../../src/components/Shell";
import { MasteryProgress } from "../../src/components/MasteryOutline";
import { EmptyPanel, PageIntro, SectionTitle } from "../../src/components/FeaturePage";
import { useApp } from "../../src/context/AppContext";
import { useMasteryProjection } from "../../src/context/useMasteryProjection";
import { colors, radius, spacing, typography } from "../../src/theme";

export default function Paths() {
  const { mastery } = useApp();
  const router = useRouter();
  const read = useCallback(() => mastery.listTopics(), [mastery]);
  const observe = useCallback((refresh: () => void) => mastery.observeChanges(refresh), [mastery]);
  const { data: topics, error, retry } = useMasteryProjection(read, observe);
  const due = topics?.filter(({ dueCount }) => dueCount > 0) ?? [];
  const firstDue = due[0];
  const newTopic = () => router.push("/mastery/new");
  function review(id: string) {
    router.push({ pathname: "/mastery/[pathId]/session/[sessionId]", params: { pathId: id, sessionId: "new", mode: "review" } });
  }
  return <Page title="精通之路">
    <PageIntro description="按知识点推进学习，从上次的学习会话继续。"
      action={<Action label="＋ 新建目标" onPress={newTopic} />} />
    {error !== undefined && <RetryCard message="无法读取精通目标" retry={retry} />}
    {!topics && error === undefined && <LoadingCard label="正在读取精通目标…" />}
    {firstDue && <Card title="待复习">
      <Text style={styles.body}>{due.length} 个目标有 {due.reduce((total, topic) => total + topic.dueCount, 0)} 项复习已到期。</Text>
      <Action label={`开始复习 · ${firstDue.name}`} onPress={() => review(firstDue.id)} />
    </Card>}
    {!!topics?.length && <SectionTitle title="学习目标" count={topics.length} />}
    {topics?.length === 0 && <EmptyPanel title="还没有精通目标" description="新建目标，和导师一起定下大纲。" />}
    {topics?.map((topic) => (
      <View key={topic.id} style={local.card}>
        <Pressable accessibilityRole="button" android_ripple={{ color: colors.soft }} style={local.path}
          onPress={() => router.push({ pathname: "/mastery/[pathId]", params: { pathId: topic.id } })}>
          <View style={local.titleRow}>
            <Text style={[styles.heading, local.title]}>{topic.emoji} {topic.name}</Text>
            <Text style={local.link} accessible={false}>›</Text>
          </View>
          <MasteryProgress {...topic} />
        </Pressable>
        <View style={local.footer}>
          <StatusBadge label={topic.status === "draft" ? "待定大纲" : topic.status === "completed" ? "已完成" : "学习中"} />
          {topic.dueCount > 0 && <Pressable accessibilityRole="button" accessibilityLabel={`复习「${topic.name}」 · ${topic.dueCount} 项`}
            style={local.review} onPress={() => review(topic.id)}><Text style={local.link}>开始复习 ›</Text></Pressable>}
        </View>
      </View>
    ))}
    <ModelSetup />
  </Page>;
}

const local = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.card, overflow: "hidden" },
  path: { padding: spacing.md, gap: spacing.sm },
  titleRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  title: { flex: 1 },
  link: { color: colors.primary, fontSize: typography.caption, fontWeight: "600" },
  footer: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap",
    paddingHorizontal: spacing.md, borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth },
  review: { minHeight: 44, justifyContent: "center" },
});
