import { buildMemoryGraph, buildMemoryTree, memoryL3Slots, memorySurfaces, type MemoryGraphLayer, type MemoryLayerVisibility } from "@learn-pace/domain";
import { useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LoadingCard, RetryCard, styles } from "../../src/components/Shell";
import { graphL1PerSurface, layerColor, MemoryGraphCanvas } from "../../src/components/memory/MemoryGraphCanvas";
import { MemoryHierarchyTree } from "../../src/components/memory/MemoryHierarchyTree";
import { memoryTargetRoute, noMemoryObserver } from "../../src/components/memory/navigation";
import { useApp } from "../../src/context/AppContext";
import { useMasteryProjection } from "../../src/context/useMasteryProjection";
import { colors, radius, spacing } from "../../src/theme";

export default function MemoryGraphScreen() {
  const { memory } = useApp();
  const router = useRouter();
  const [layerOn, setLayers] = useState<MemoryLayerVisibility>({ L1: true, L2: true, L3: true });
  const [selected, setSelected] = useState<string>();
  const [focus, setFocus] = useState<{ id: string; revision: number }>();
  const [reveal, setReveal] = useState<{ id: string; revision: number }>();
  const read = useCallback(async () => {
    const [l1, l2, l3] = await Promise.all([
      Promise.all(memorySurfaces.map(async (key) => [key, await memory.workspace.snapshot(key)] as const)),
      Promise.all(memorySurfaces.map(async (key) => [key, (await memory.readDocument({ layer: "L2", docKey: key })).doc] as const)),
      Promise.all(memoryL3Slots.map(async (slot) => [slot, (await memory.readDocument({ layer: "L3", docKey: slot })).doc] as const)),
    ]);
    return buildMemoryGraph({ l1: Object.fromEntries(l1), l2: Object.fromEntries(l2), l3: Object.fromEntries(l3) });
  }, [memory]);
  const { data: graph, error, retry } = useMasteryProjection(read, noMemoryObserver);
  const rows = useMemo(() => graph ? buildMemoryTree(graph, layerOn) : [], [graph, layerOn]);
  const current = graph?.nodes.find((node) => node.id === selected && layerOn[node.layer]);
  const limited = graph?.clusters.some(({ layer, count }) => layer === "L1" && count > graphL1PerSurface);

  function toggle(layer: MemoryGraphLayer) {
    setLayers((visible) => ({ ...visible, [layer]: !visible[layer] }));
  }

  return <SafeAreaView style={styles.screen} edges={["left", "right", "bottom"]}>
    <View style={local.filters} accessibilityLabel="图层">
      {(["L3", "L2", "L1"] as const).map((layer) => <Pressable key={layer} accessibilityRole="checkbox"
        accessibilityState={{ checked: layerOn[layer] }} accessibilityLabel={`${layer} 图层`} onPress={() => toggle(layer)}
        style={[local.toggle, { borderColor: layerOn[layer] ? layerColor[layer] : colors.border }]}>
        <View style={[local.dot, { backgroundColor: layerOn[layer] ? layerColor[layer] : colors.border }]} />
        <Text style={local.text}>{layer}</Text>
      </Pressable>)}
    </View>
    {error !== undefined && <RetryCard message="无法构建记忆图谱" retry={retry} />}
    {!graph && error === undefined && <LoadingCard label="正在读取图谱…" />}
    {graph && <>
      <View style={local.canvas}>
        <MemoryGraphCanvas graph={graph} layerOn={layerOn} selected={current?.id} focus={focus} onSelect={(id) => {
          setSelected(id);
          setFocus(undefined);
          setReveal((last) => ({ id, revision: (last?.revision ?? 0) + 1 }));
        }} />
        {layerOn.L1 && limited && <Text style={local.notice}>图中每个模块最多展示最近 {graphL1PerSurface} 条 L1 活动，完整列表见下方。</Text>}
      </View>
      <View style={local.tree}>
        <MemoryHierarchyTree rows={rows} selected={current?.id} reveal={reveal} onSelect={(id) => {
          setSelected(id);
          setFocus((last) => ({ id, revision: (last?.revision ?? 0) + 1 }));
        }} onVisit={(target) => router.push(memoryTargetRoute(target))} />
      </View>
    </>}
  </SafeAreaView>;
}

const local = StyleSheet.create({
  filters: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  toggle: { minHeight: 38, borderWidth: 1, borderRadius: radius.pill, flexDirection: "row", gap: spacing.xs,
    paddingHorizontal: spacing.sm, alignItems: "center", backgroundColor: colors.surface },
  dot: { width: 8, height: 8, borderRadius: 4 },
  text: { color: colors.text, fontWeight: "700" },
  canvas: { flex: 0.46, minHeight: 0 },
  tree: { flex: 0.54, minHeight: 0 },
  notice: { color: colors.muted, paddingHorizontal: spacing.sm, fontSize: 11 },
});
