import { memoryL3Slots, memorySlotLabels, memorySurfaces, memorySurfaceLabels } from "@learn-pace/domain";
import { useRouter } from "expo-router";
import { useCallback } from "react";
import { StyleSheet, Text, View } from "react-native";
import { FeatureRow } from "../../src/components/FeaturePage";
import { Card, LoadingCard, Page, RetryCard, StatusBadge, styles } from "../../src/components/Shell";
import { ChatAction } from "../../src/components/chat-controls";
import { memoryDocRoute, noMemoryObserver } from "../../src/components/memory/navigation";
import { useApp } from "../../src/context/AppContext";
import { useMasteryProjection } from "../../src/context/useMasteryProjection";
import { colors, spacing } from "../../src/theme";

export default function MemoryHome() {
  const { memory } = useApp();
  const router = useRouter();
  const read = useCallback(() => memory.overview(), [memory]);
  const { data, error, retry } = useMasteryProjection(read, noMemoryObserver);

  return <Page title="记忆" secondary hidePageTitle>
    <View style={local.hero}>
      <View style={local.intro}>
        <Text accessibilityRole="header" style={styles.title}>学习记忆</Text>
        <Text style={styles.body}>查看原始活动、分模块摘要和长期记忆。</Text>
      </View>
      <ChatAction label="刷新" onPress={retry} />
    </View>
    {error !== undefined && <RetryCard message="无法读取记忆概览" retry={retry} />}
    {!data && error === undefined && <LoadingCard label="正在读取记忆…" />}
    {data && <>
      <View style={local.layers}>
        <Card title={`L1 · 工作区镜像（${data.layers.L1}）`}>
          <Text style={styles.body}>{data.layers.L1 ? "问答、测验、知识卡和知识库" : "完成问答、测验或收藏知识卡后，活动将在这里显示。"}</Text>
          {data.pending > 0 && <StatusBadge tone="warning" label={`${data.pending} 条待刷新`} />}
          <FeatureRow title="查看工作区镜像" onPress={() => router.push("/memory/l1")} />
        </Card>
        <Card title={`L2 · 分模块摘要（${data.layers.L2}）`}>
          {data.layers.L2 === 0 && <Text style={styles.body}>选择模块，在工作台点击「更新」提取事实。</Text>}
          <View style={local.links}>
            {memorySurfaces.map((surface) => <ChatAction key={surface} label={memorySurfaceLabels[surface]}
              onPress={() => router.push(memoryDocRoute({ layer: "L2", docKey: surface }))} />)}
          </View>
        </Card>
        <Card title={`L3 · 长期记忆（${data.layers.L3}）`}>
          {data.layers.L3 === 0 && <Text style={styles.body}>整理跨模块观察，或在问答中明确表达想保留的偏好。</Text>}
          <View style={local.links}>
            {memoryL3Slots.map((slot) => <ChatAction key={slot} label={memorySlotLabels[slot]}
              onPress={() => router.push(memoryDocRoute({ layer: "L3", docKey: slot }))} />)}
          </View>
        </Card>
      </View>
    </>}
    <Card>
      <FeatureRow title="记忆图谱" description="按三层关系查看记忆和证据" onPress={() => router.push("/memory/graph")} />
      <FeatureRow title="记忆设置" description="整理预算、分块与引用规则" onPress={() => router.push("/settings/memory")} />
    </Card>
  </Page>;
}

const local = StyleSheet.create({
  hero: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: spacing.sm },
  intro: { minWidth: 0, flex: 1 },
  layers: { gap: spacing.md },
  links: { flexDirection: "row", flexWrap: "wrap", borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
});
