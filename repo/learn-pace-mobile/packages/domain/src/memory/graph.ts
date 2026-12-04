import { memoryEntries, type MemoryDocument } from "./document";
import {
  isMemoryEntryId,
  isMemorySurface,
  memorySurfaces,
  splitMemoryRef,
  type MemoryL3Slot,
  type MemorySurface,
} from "./ids";

export const memorySurfaceLabels: Record<MemorySurface, string> = {
  chat: "问答", quiz: "测验", notebook: "知识卡", kb: "知识库",
};

export const memorySlotLabels: Record<MemoryL3Slot, string> = {
  profile: "用户画像", recent: "近期学习", scope: "学习范围", preferences: "显式偏好",
};

export const memoryGraphSize = 1200;
const center = memoryGraphSize / 2;
const graphSlots: MemoryL3Slot[] = ["profile", "recent", "scope", "preferences"];
const rings = { L3: [70, 190], L2: [240, 360], L1: [400, 570] } as const;

export interface MemoryGraphEntity {
  id: string;
  label: string;
  content: string;
}

export interface MemoryGraphSnapshot {
  l1: Partial<Record<MemorySurface, readonly MemoryGraphEntity[]>>;
  l2: Partial<Record<MemorySurface, MemoryDocument>>;
  l3: Partial<Record<MemoryL3Slot, MemoryDocument>>;
}

export type MemoryGraphLayer = "L1" | "L2" | "L3";
export type MemoryLayerVisibility = Record<MemoryGraphLayer, boolean>;

export interface MemoryGraphCluster {
  id: string;
  layer: MemoryGraphLayer;
  key: MemorySurface | MemoryL3Slot;
  label: string;
  x: number;
  y: number;
  startAngle: number;
  endAngle: number;
  count: number;
}

export type MemoryGraphTarget =
  | { layer: "L1"; surface: MemorySurface; ref: string }
  | { layer: "L2"; surface: MemorySurface; focus: string }
  | { layer: "L3"; slot: MemoryL3Slot; focus: string };

export interface MemoryGraphNode {
  id: string;
  layer: MemoryGraphLayer;
  cluster: string;
  label: string;
  preview: string;
  target?: MemoryGraphTarget;
  x: number;
  y: number;
}

export interface MemoryGraphEdge {
  kind: "strong" | "soft";
  source: string;
  target: string;
}

export interface MemoryGraph {
  nodes: MemoryGraphNode[];
  clusters: MemoryGraphCluster[];
  edges: MemoryGraphEdge[];
  adjacency: ReadonlyMap<string, ReadonlySet<string>>;
}

function uniqueById<T extends { id: string }>(records: readonly T[]): T[] {
  const seen = new Set<string>();
  return records.filter(({ id }) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function docEntries(doc?: MemoryDocument) {
  return doc ? uniqueById(memoryEntries(doc)) : [];
}

function clusterGeometry(
  layer: MemoryGraphLayer,
  key: MemoryGraphCluster["key"],
  label: string,
  count: number,
  startAngle: number,
  endAngle: number,
): MemoryGraphCluster {
  const [inner, outer] = rings[layer];
  const angle = (startAngle + endAngle) / 2;
  const radius = (inner + outer) / 2;
  return {
    id: `${layer}:${key}`, layer, key, label, count, startAngle, endAngle,
    x: center + radius * Math.cos(angle), y: center + radius * Math.sin(angle),
  };
}

function angularSpans(weights: number[], minimum: number): number[] {
  const sum = weights.reduce((total, weight) => total + weight, 0);
  return weights.map((weight) =>
    2 * Math.PI * (sum ? minimum + (1 - minimum * weights.length) * weight / sum : 1 / weights.length),
  );
}

function jitter(seed: number): number {
  const mixed = Math.imul(seed + 1, 2654435761);
  return (Math.imul(mixed ^ (mixed >>> 13), 1597334677) >>> 0) / 2 ** 32 - 0.5;
}

function placeNodes(
  cluster: MemoryGraphCluster,
  nodes: Omit<MemoryGraphNode, "x" | "y">[],
): MemoryGraphNode[] {
  if (!nodes.length) return [];
  const [inner, outer] = rings[cluster.layer];
  const span = cluster.endAngle - cluster.startAngle;
  const width = outer - inner - 16;
  const cell = Math.sqrt((outer + inner) * width * span / (2 * nodes.length));
  const rows = Math.min(nodes.length, Math.max(1, Math.round(width / cell)));
  const radii = Array.from({ length: rows }, (_, row) => inner + 8 + width * (row + 0.5) / rows);
  const radiusSum = radii.reduce((sum, radius) => sum + radius, 0);
  const positioned: MemoryGraphNode[] = [];
  let remainingWeight = radiusSum;
  for (const [row, radius] of radii.entries()) {
    const remaining = nodes.length - positioned.length;
    const count = Math.max(1, Math.min(remaining - (rows - row - 1), Math.round(remaining * radius / remainingWeight)));
    remainingWeight -= radius;
    for (let col = 0; col < count; col++) {
      const index = positioned.length;
      const node = nodes[index];
      if (!node) break;
      const offset = row % 2 === 0 ? -0.22 : 0.22;
      const angle = cluster.startAngle + span * (col + 0.5 + offset + jitter(index) * 0.38) / count;
      const r = radius + jitter(index + 9311) * Math.min(cell, width / rows) * 0.85;
      positioned.push({ ...node, x: center + Math.cos(angle) * r, y: center + Math.sin(angle) * r });
    }
  }
  return positioned;
}

export function buildMemoryGraph(snapshot: MemoryGraphSnapshot): MemoryGraph {
  const nodes: MemoryGraphNode[] = [];
  const clusters: MemoryGraphCluster[] = [];
  const edges: MemoryGraphEdge[] = [];
  const adjacency = new Map<string, Set<string>>();
  const L2EntriesById = new Map<string, string[]>();
  const knownNodes = new Map<string, MemoryGraphNode>();
  const L2NodesBySurface = new Map<MemorySurface, string[]>();

  function addNodes(cluster: MemoryGraphCluster, members: Omit<MemoryGraphNode, "x" | "y">[]) {
    clusters.push(cluster);
    for (const node of placeNodes(cluster, members)) {
      nodes.push(node);
      knownNodes.set(node.id, node);
    }
  }

  function connect(source: string, target: string) {
    for (const [from, to] of [[source, target], [target, source]] as const) {
      const neighbors = adjacency.get(from) ?? new Set<string>();
      neighbors.add(to);
      adjacency.set(from, neighbors);
    }
  }

  const surfaces = memorySurfaces.map((surface) => ({
    surface,
    entities: uniqueById(snapshot.l1[surface] ?? []),
    entries: docEntries(snapshot.l2[surface]),
  }));
  const surfaceSpans = angularSpans(surfaces.map(({ entities, entries }) => entities.length + entries.length), 0.025);
  let surfaceAngle = -Math.PI / 2;
  for (const [index, { surface, entities, entries }] of surfaces.entries()) {
    const span = surfaceSpans[index] ?? 0;
    const start = surfaceAngle + 0.025;
    const end = surfaceAngle + span - 0.025;
    surfaceAngle += span;
    const label = memorySurfaceLabels[surface];
    const L1Cluster = clusterGeometry("L1", surface, label, entities.length, start, end);
    const L2Cluster = clusterGeometry("L2", surface, label, entries.length, start, end);

    addNodes(L1Cluster, entities.map((entity) => ({
      id: `L1:${surface}:${entity.id}`, layer: "L1", cluster: L1Cluster.id,
      label: entity.label || entity.id, preview: entity.content.slice(0, 280),
      target: { layer: "L1", surface, ref: `${surface}:${entity.id}` },
    })));
    const L2Members = entries.map((entry): Omit<MemoryGraphNode, "x" | "y"> => {
      const id = `L2:${surface}:${entry.id}`;
      const matches = L2EntriesById.get(entry.id) ?? [];
      matches.push(id);
      L2EntriesById.set(entry.id, matches);
      return {
        id, layer: "L2", cluster: L2Cluster.id, label: entry.text, preview: entry.section,
        target: { layer: "L2", surface, focus: entry.id },
      };
    });
    addNodes(L2Cluster, L2Members);
    L2NodesBySurface.set(surface, L2Members.map((node) => node.id));
    const anchor = {
      id: `L2:${surface}:anchor`, layer: "L2" as const, cluster: L2Cluster.id, label, preview: "",
      x: L2Cluster.x, y: L2Cluster.y,
    };
    nodes.push(anchor);
    knownNodes.set(anchor.id, anchor);
  }

  for (const { surface, entries } of surfaces) {
    for (const entry of entries) {
      const source = `L2:${surface}:${entry.id}`;
      for (const ref of entry.refs) {
        const target = `L1:${ref}`;
        if (!knownNodes.has(target)) continue;
        edges.push({ source, target, kind: "strong" });
        connect(source, target);
      }
    }
  }

  const slots = graphSlots.map((slot) => ({ slot, entries: docEntries(snapshot.l3[slot]) }));
  const slotSpans = angularSpans(slots.map(({ entries }) => entries.length), 0.12);
  let slotAngle = -Math.PI / 2 - (slotSpans[0] ?? 0) / 2;
  for (const [index, { slot, entries }] of slots.entries()) {
    const span = slotSpans[index] ?? 0;
    const cluster = clusterGeometry("L3", slot, memorySlotLabels[slot], entries.length, slotAngle + 0.11, slotAngle + span - 0.11);
    slotAngle += span;
    addNodes(cluster, entries.map((entry) => ({
      id: `L3:${slot}:${entry.id}`, layer: "L3", cluster: cluster.id, label: entry.text, preview: entry.section,
      target: { layer: "L3", slot, focus: entry.id },
    })));

    for (const entry of entries) {
      const source = `L3:${slot}:${entry.id}`;
      const strongTargets = new Set<string>();
      const softSurfaces = new Set<MemorySurface>();
      for (const ref of entry.refs) {
        const { surface, entityId } = splitMemoryRef(ref);
        if (isMemoryEntryId(ref)) {
          for (const target of L2EntriesById.get(ref) ?? []) strongTargets.add(target);
        } else if (isMemorySurface(surface) && isMemoryEntryId(entityId)) {
          const target = `L2:${surface}:${entityId}`;
          if (knownNodes.has(target)) strongTargets.add(target);
        } else if (isMemorySurface(ref)) {
          softSurfaces.add(ref);
        }
      }
      for (const target of strongTargets) {
        edges.push({ source, target, kind: "strong" });
        connect(source, target);
      }
      for (const surface of softSurfaces) {
        const target = `L2:${surface}:anchor`;
        edges.push({ source, target, kind: "soft" });
        connect(source, target);
        for (const member of L2NodesBySurface.get(surface) ?? []) connect(source, member);
      }
    }
  }
  return { nodes, clusters, edges, adjacency };
}

export function memoryGraphNeighbors(
  graph: MemoryGraph,
  selected: string,
  layerOn: MemoryLayerVisibility = { L1: true, L2: true, L3: true },
): Set<string> {
  const visible = new Set(graph.nodes.filter((node) => layerOn[node.layer]).map((node) => node.id));
  if (!visible.has(selected)) return new Set();
  const visited = new Set([selected]);
  let frontier = [selected];
  for (let depth = 0; depth < 2; depth++) {
    const next: string[] = [];
    for (const node of frontier) {
      for (const neighbor of graph.adjacency.get(node) ?? []) {
        if (visited.has(neighbor) || !visible.has(neighbor)) continue;
        visited.add(neighbor);
        next.push(neighbor);
      }
    }
    frontier = next;
  }
  return visited;
}

export interface MemoryTreeRow {
  id: string;
  label: string;
  target?: MemoryGraphTarget;
  nodeId?: string;
  children: MemoryTreeRow[];
}

export function buildMemoryTree(graph: MemoryGraph, layerOn: MemoryLayerVisibility): MemoryTreeRow[] {
  const nodes = new Map(graph.nodes.filter((node) => node.target && layerOn[node.layer]).map((node) => [node.id, node]));
  const branches: MemoryTreeRow[] = [];
  const linkedL2 = new Set<string>();
  const linkedL1 = new Set<string>();
  const neighbors = (id: string, layer: MemoryGraphLayer) =>
    [...(graph.adjacency.get(id) ?? [])].flatMap((neighbor) => {
      const node = nodes.get(neighbor);
      return node?.layer === layer ? [node] : [];
    });

  function row(node: MemoryGraphNode, parent: string, children: MemoryTreeRow[] = []): MemoryTreeRow {
    return { id: `${parent}/${node.id}`, nodeId: node.id, label: node.label, target: node.target, children };
  }

  function L2Row(node: MemoryGraphNode, parent: string): MemoryTreeRow {
    linkedL2.add(node.id);
    return row(node, parent, neighbors(node.id, "L1").map((source) => {
      linkedL1.add(source.id);
      return row(source, `${parent}/${node.id}`);
    }));
  }

  function L2Modules(members: MemoryGraphNode[], parent: string): MemoryTreeRow[] {
    return memorySurfaces.flatMap((surface) => {
      const group = members.filter((node) => node.target?.layer === "L2" && node.target.surface === surface);
      if (!group.length) return [];
      const id = `${parent}/${surface}`;
      return [{
        id, label: `[L2 模块分组] ${memorySurfaceLabels[surface]}（${group.length}）`,
        children: group.map((node) => L2Row(node, id)),
      }];
    });
  }

  for (const slot of graphSlots) {
    const members = [...nodes.values()].filter((node) => node.target?.layer === "L3" && node.target.slot === slot);
    if (!members.length) continue;
    const id = `slot:${slot}`;
    branches.push({
      id, label: memorySlotLabels[slot],
      children: members.map((node) => row(node, id, L2Modules(neighbors(node.id, "L2"), `${id}/${node.id}`))),
    });
  }
  const uncategorizedL2 = [...nodes.values()].filter((node) => node.layer === "L2" && !linkedL2.has(node.id));
  if (uncategorizedL2.length) {
    branches.push({ id: "uncategorized-l2", label: "未归纳 L2", children: L2Modules(uncategorizedL2, "uncategorized-l2") });
  }
  const uncategorizedL1 = [...nodes.values()].filter((node) => node.layer === "L1" && !linkedL1.has(node.id));
  if (uncategorizedL1.length) {
    branches.push({ id: "uncategorized-l1", label: "未归纳 L1", children: uncategorizedL1.map((node) => row(node, "uncategorized-l1")) });
  }
  return branches;
}
