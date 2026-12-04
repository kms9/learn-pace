import type { MemoryGraphTarget, MemoryTreeRow } from "@learn-pace/domain";
import { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radius, spacing } from "../../theme";
import { styles } from "../Shell";
import { ChatAction } from "../chat-controls";
import { pendingTreeReveal } from "./tree-reveal";
import { layerColor } from "./MemoryGraphCanvas";

function pathTo(rows: readonly MemoryTreeRow[], nodeId: string): string[] {
  for (const row of rows) {
    if (row.nodeId === nodeId) return [row.id];
    const path = pathTo(row.children, nodeId);
    if (path.length) return [row.id, ...path];
  }
  return [];
}

function flatten(rows: readonly MemoryTreeRow[], expanded: ReadonlySet<string>, depth = 0): { row: MemoryTreeRow; depth: number }[] {
  return rows.flatMap((row) => [
    { row, depth }, ...(expanded.has(row.id) ? flatten(row.children, expanded, depth + 1) : []),
  ]);
}

function branchIds(rows: readonly MemoryTreeRow[]): string[] {
  return rows.flatMap((row) => row.children.length ? [row.id, ...branchIds(row.children)] : []);
}

export function MemoryHierarchyTree({ rows, selected, reveal, onSelect, onVisit }: {
  rows: readonly MemoryTreeRow[]; selected?: string; reveal?: { id: string; revision: number };
  onSelect: (id: string) => void; onVisit: (target: MemoryGraphTarget) => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const visible = useMemo(() => flatten(rows, expanded), [expanded, rows]);
  const list = useRef<FlatList<(typeof visible)[number]>>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [focus, setFocus] = useState<{ row: string; tick: number }>();
  const consumed = useRef(0);

  useEffect(() => {
    if (!reveal || consumed.current === reveal.revision) return;
    const path = pathTo(rows, reveal.id);
    if (!path.length) return;
    setExpanded((current) => new Set([...current, ...path.slice(0, -1)]));
    setFocus({ row: path.at(-1) ?? "", tick: reveal.revision });
  }, [reveal, rows]);

  const position = visible.findIndex(({ row }) => row.id === focus?.row);
  useEffect(() => {
    if (position < 0 || !focus || !pendingTreeReveal(reveal?.revision, focus.tick, consumed.current)) return;
    const handle = setTimeout(() => {
      consumed.current = focus.tick;
      list.current?.scrollToIndex({ index: position, animated: true, viewPosition: 0.3 });
    }, 80);
    return () => { clearTimeout(handle); clearTimeout(timer.current); };
  }, [position, reveal, focus]);

  function choose(row: MemoryTreeRow) {
    if (reveal) consumed.current = reveal.revision;
    setFocus(undefined);
    if (row.nodeId) onSelect(row.nodeId);
    if (!row.children.length) return;
    setExpanded((current) => {
      const next = new Set(current);
      if (row.nodeId || !current.has(row.id)) next.add(row.id);
      else next.delete(row.id);
      return next;
    });
  }

  return <View style={local.tree}>
    <View style={local.toolbar}>
      <Text accessibilityRole="header" style={[styles.heading, local.heading]}>证据关系</Text>
      <ChatAction label="展开全部" subtle onPress={() => setExpanded(new Set(branchIds(rows)))} />
      <ChatAction label="收起" subtle onPress={() => setExpanded(new Set())} />
    </View>
    <FlatList ref={list} data={visible} extraData={selected} keyExtractor={({ row }) => row.id}
      ListEmptyComponent={<Text style={local.noRows}>当前图层没有记忆条目。</Text>}
      onScrollToIndexFailed={({ index, averageItemLength }) => {
        list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
        clearTimeout(timer.current);
        timer.current = setTimeout(() => list.current?.scrollToIndex({ index, viewPosition: 0.3 }), 210);
      }}
      renderItem={({ item: { row, depth } }) => {
        const canExpand = row.children.length > 0;
        const open = expanded.has(row.id);
        const active = !!row.nodeId && row.nodeId === selected;
        const target = row.target;
        return <View style={[local.row, { paddingLeft: spacing.sm + depth * 12 }, active && local.active]}>
          {canExpand && <Pressable accessibilityRole="button" accessibilityLabel={open ? "收起子级" : "展开子级"}
            accessibilityState={{ expanded: open }}
            onPress={() => setExpanded((current) => {
              const next = new Set(current);
              if (next.has(row.id)) next.delete(row.id); else next.add(row.id);
              return next;
            })} style={local.arrowButton}><Text style={local.arrow}>{open ? "⌄" : "›"}</Text></Pressable>}
          <Pressable accessibilityRole="button" accessibilityState={{ selected: active, ...(canExpand && { expanded: open }) }}
            onPress={() => choose(row)} style={local.content}>
            {target && <View style={[local.layer, { backgroundColor: layerColor[target.layer] }]} />}
            <Text style={[local.title, !target && local.group]}>{row.label}</Text>
          </Pressable>
          {target && <ChatAction label="查看" subtle onPress={() => onVisit(target)} />}
        </View>;
      }}
    />
  </View>;
}

const local = StyleSheet.create({
  tree: { flex: 1, minHeight: 0, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
  toolbar: { flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingHorizontal: spacing.md },
  heading: { flex: 1 },
  noRows: { color: colors.muted, padding: spacing.md },
  row: { flexDirection: "row", alignItems: "center", minHeight: 44, paddingRight: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  active: { backgroundColor: colors.primarySoft },
  arrowButton: { minHeight: 44, minWidth: 28, justifyContent: "center", alignItems: "center" },
  arrow: { color: colors.muted, fontSize: 18 },
  content: { flex: 1, flexDirection: "row", minWidth: 0, minHeight: 44, alignItems: "center", gap: spacing.xs,
    paddingVertical: spacing.xs },
  layer: { height: 6, width: 6, borderRadius: radius.pill },
  title: { color: colors.text, fontSize: 14, flexShrink: 1 },
  group: { fontWeight: "700" },
});
