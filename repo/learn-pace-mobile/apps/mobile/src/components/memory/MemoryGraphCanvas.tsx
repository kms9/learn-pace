import { memoryGraphNeighbors, memoryGraphSize, type MemoryGraph, type MemoryGraphLayer, type MemoryLayerVisibility } from "@learn-pace/domain";
import { useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, StyleSheet, Text, View } from "react-native";
import { colors, radius, spacing } from "../../theme";
import { ChatAction } from "../chat-controls";

export const graphL1PerSurface = 80;
export const layerColor: Record<MemoryGraphLayer, string> = { L1: "#357b85", L2: "#7960a2", L3: colors.primary };
const nodeSizes: Record<MemoryGraphLayer, number> = { L1: 6, L2: 9, L3: 12 };
const ringRadius: Record<MemoryGraphLayer, number> = { L1: 485, L2: 300, L3: 130 };
const graphCenter = memoryGraphSize / 2;
type Position = { x: number; y: number };
type Viewport = Position & { zoom: number };

export function MemoryGraphCanvas({ graph, layerOn, selected, focus, onSelect }: {
  graph: MemoryGraph; layerOn: MemoryLayerVisibility; selected?: string;
  focus?: { id: string; revision: number }; onSelect: (id: string) => void;
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, zoom: 1 });
  const fit = Math.min(size.width, size.height) * 0.9 / memoryGraphSize;
  const scale = viewport.zoom * fit;
  const toScreen = (x: number, y: number) => ({
    x: size.width / 2 + viewport.x + (x - graphCenter) * scale,
    y: size.height / 2 + viewport.y + (y - graphCenter) * scale,
  });
  const highlighted = useMemo(() => selected ? memoryGraphNeighbors(graph, selected, layerOn) : undefined, [graph, layerOn, selected]);
  const visibleNodes = useMemo(() => {
    const counts = new Map<string, number>();
    return graph.nodes.filter((node) => {
      if (!layerOn[node.layer]) return false;
      if (node.layer !== "L1") return true;
      const count = counts.get(node.cluster) ?? 0;
      counts.set(node.cluster, count + 1);
      return count < graphL1PerSurface || node.id === selected;
    });
  }, [graph.nodes, layerOn, selected]);
  const points = useMemo(() => new Map(visibleNodes.map((node) => [
    node.id, {
      x: size.width / 2 + viewport.x + (node.x - graphCenter) * scale,
      y: size.height / 2 + viewport.y + (node.y - graphCenter) * scale,
    },
  ])), [scale, size, viewport.x, viewport.y, visibleNodes]);

  useEffect(() => {
    const target = focus && graph.nodes.find((node) => node.id === focus.id);
    if (!target) return;
    setViewport((current) => ({ ...current,
      x: (graphCenter - target.x) * fit * current.zoom,
      y: (graphCenter - target.y) * fit * current.zoom,
    }));
  }, [focus, fit, graph.nodes]);

  const start = useRef<Viewport>(viewport);
  const current = useRef({ points, onSelect, viewport, visibleNodes });
  current.current = { points, onSelect, viewport, visibleNodes };
  const gestures = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { start.current = current.current.viewport; },
    onPanResponderMove: (_, { dx, dy }) => {
      if (Math.abs(dx) + Math.abs(dy) < 5) return;
      const { x, y, zoom } = start.current;
      setViewport({ x: x + dx, y: y + dy, zoom });
    },
    onPanResponderRelease: ({ nativeEvent }, { dx, dy }) => {
      if (Math.abs(dx) + Math.abs(dy) >= 8) return;
      let target: string | undefined;
      let distance = 28;
      for (const node of current.current.visibleNodes) {
        const point = current.current.points.get(node.id);
        if (!point || !node.target) continue;
        const candidate = Math.hypot(point.x - nativeEvent.locationX, point.y - nativeEvent.locationY);
        if (candidate > distance) continue;
        target = node.id;
        distance = candidate;
      }
      if (target) current.current.onSelect(target);
    },
  }), []);

  function zoomBy(multiplier: number) {
    setViewport((previous) => {
      const zoom = Math.max(0.65, Math.min(5, previous.zoom * multiplier));
      return { zoom, x: previous.x * zoom / previous.zoom, y: previous.y * zoom / previous.zoom };
    });
  }

  const edges = graph.edges.filter((edge) => points.has(edge.source) && points.has(edge.target) &&
    (highlighted ? highlighted.has(edge.source) && highlighted.has(edge.target) : edge.kind === "soft"));
  const center = toScreen(graphCenter, graphCenter);
  return <View style={local.canvas} onLayout={({ nativeEvent }) => {
    const { width, height } = nativeEvent.layout;
    setSize((prev) => width === prev.width && height === prev.height ? prev : { width, height });
  }}>
    <View style={StyleSheet.absoluteFill} {...gestures.panHandlers} accessibilityLabel="同心三环记忆图谱">
      <View pointerEvents="none" style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants">
        {(["L1", "L2", "L3"] as const).filter((layer) => layerOn[layer]).map((layer) => {
          const r = scale * ringRadius[layer];
          return <View key={layer} style={[local.ring, { left: center.x - r, top: center.y - r, width: 2 * r, height: 2 * r,
            borderRadius: r, borderColor: layerColor[layer] }]} />;
        })}
        {edges.slice(0, highlighted ? 420 : 80).map(({ source, target, kind }) => {
          const a = points.get(source);
          const b = points.get(target);
          return a && b ? <GraphLine key={`${source}:${target}`} a={a} b={b} strong={kind === "strong"} active={!!highlighted} /> : null;
        })}
        {graph.clusters.filter((cluster) => layerOn[cluster.layer] && cluster.count > 0).map((cluster) => {
          const point = toScreen(cluster.x, cluster.y);
          return <Text key={cluster.id} numberOfLines={1} style={[local.clusterLabel, {
            left: point.x - 37, top: point.y - 19, color: layerColor[cluster.layer],
          }]}>{cluster.label}</Text>;
        })}
        {visibleNodes.map((node) => {
          const point = points.get(node.id);
          if (!point) return null;
          const active = node.id === selected;
          const diameter = node.target ? nodeSizes[node.layer] + (active ? 6 : 0) : 4;
          return <View key={node.id} style={[local.dot, {
            left: point.x - diameter / 2, top: point.y - diameter / 2,
            width: diameter, height: diameter, borderRadius: diameter / 2, backgroundColor: layerColor[node.layer],
            opacity: highlighted ? highlighted.has(node.id) ? 1 : 0.18 : node.target ? 0.85 : 0.25,
          }, active && local.current]} />;
        })}
      </View>
    </View>
    <View style={local.controls}>
      <ChatAction label="缩小" onPress={() => zoomBy(1 / 1.3)} subtle />
      <ChatAction label="放大" onPress={() => zoomBy(1.3)} subtle />
      <ChatAction label="居中适配" onPress={() => setViewport({ x: 0, y: 0, zoom: 1 })} subtle />
    </View>
  </View>;
}

function GraphLine({ a, b, strong, active }: { a: Position; b: Position; strong: boolean; active: boolean }) {
  const width = Math.hypot(b.x - a.x, b.y - a.y);
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  return <View style={[local.edge, {
    width, left: (a.x + b.x - width) / 2, top: (a.y + b.y) / 2,
    height: strong ? 1.5 : 1, opacity: active ? strong ? 0.72 : 0.5 : 0.22,
    transform: [{ rotate: `${angle}rad` }],
  }]} />;
}

const local = StyleSheet.create({
  canvas: { flex: 1, overflow: "hidden", backgroundColor: colors.surface },
  ring: { position: "absolute", borderWidth: StyleSheet.hairlineWidth, opacity: 0.45 },
  edge: { position: "absolute", backgroundColor: layerColor.L2 },
  dot: { position: "absolute" },
  current: { borderWidth: 2, borderColor: colors.surface, elevation: 2 },
  clusterLabel: { position: "absolute", width: 74, textAlign: "center", fontSize: 11, fontWeight: "700",
    textShadowColor: colors.surface, textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
  controls: { position: "absolute", bottom: spacing.xs, right: spacing.xs, flexDirection: "row",
    borderRadius: radius.md, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border },
});
