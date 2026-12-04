import { StyleSheet, View } from "react-native";

export function WorkspaceIcon({ kind, color }: {
  kind: "menu" | "compose" | "back" | "records" | "books" | "more" | "chat" | "compass" | "user" | "memory";
  color: string;
}) {
  const ink = { backgroundColor: color };
  const stroke = { borderColor: color };
  return <View style={styles.icon} accessible={false}>
    {kind === "menu" && [5, 11, 17].map((top) => <View key={top} style={[styles.menu, ink, { top }]} />)}
    {kind === "compose" && <>
      <View style={[styles.box, stroke]} />
      <View style={[styles.pencil, ink]} />
    </>}
    {kind === "back" && <>
      <View style={[styles.backLine, ink]} />
      <View style={[styles.backCorner, stroke]} />
    </>}
    {kind === "records" && <>
      <View style={[styles.record, stroke]} />
      <View style={[styles.recordLine, ink]} />
    </>}
    {kind === "books" && [3, 8, 14].map((left) => <View key={left} style={[styles.book, stroke, { left }, left === 14 && styles.lastBook]} />)}
    {kind === "more" && [4, 10, 16].map((left) => <View key={left} style={[styles.dot, ink, { left }]} />)}
    {kind === "chat" && <>
      <View style={[styles.bubble, stroke]} />
      <View style={[styles.tail, stroke]} />
    </>}
    {kind === "compass" && <>
      <View style={[styles.compass, stroke]} />
      <View style={[styles.needle, stroke]} />
    </>}
    {kind === "memory" && <>
      <View style={[styles.memoryOuter, stroke]} />
      <View style={[styles.memoryMiddle, stroke]} />
      <View style={[styles.memoryCenter, ink]} />
    </>}
    {kind === "user" && <>
      <View style={[styles.head, stroke]} />
      <View style={[styles.shoulders, stroke]} />
    </>}
  </View>;
}

const styles = StyleSheet.create({
  icon: { width: 24, height: 24 },
  menu: { position: "absolute", left: 3, width: 18, height: 2, borderRadius: 1 },
  box: { position: "absolute", left: 3, top: 6, width: 15, height: 15, borderWidth: 2, borderRadius: 3, borderTopRightRadius: 7 },
  pencil: { position: "absolute", width: 13, height: 3, borderRadius: 1.5, left: 10, top: 7, transform: [{ rotate: "-45deg" }] },
  backLine: { position: "absolute", left: 5, top: 11, width: 15, height: 2, borderRadius: 1 },
  backCorner: { position: "absolute", left: 4, top: 7, width: 10, height: 10, borderLeftWidth: 2, borderBottomWidth: 2, transform: [{ rotate: "45deg" }] },
  record: { position: "absolute", left: 5, top: 3, width: 15, height: 18, borderWidth: 2, borderRadius: 2 },
  recordLine: { position: "absolute", left: 10, top: 8, width: 6, height: 2 },
  book: { position: "absolute", top: 4, width: 5, height: 16, borderWidth: 1.6, borderRadius: 1 },
  lastBook: { transform: [{ rotate: "-15deg" }] },
  dot: { position: "absolute", width: 3, height: 3, top: 10, borderRadius: 1.5 },
  bubble: { position: "absolute", top: 4, left: 3, width: 18, height: 15, borderWidth: 1.7, borderRadius: 5 },
  tail: { position: "absolute", top: 16, left: 7, width: 5, height: 5, borderLeftWidth: 1.7, borderBottomWidth: 1.7,
    transform: [{ rotate: "-40deg" }] },
  compass: { position: "absolute", top: 3, left: 3, width: 18, height: 18, borderWidth: 1.7, borderRadius: 10 },
  needle: { position: "absolute", top: 7, left: 10, width: 4, height: 10, borderWidth: 1.5, borderRadius: 2,
    transform: [{ rotate: "36deg" }] },
  memoryOuter: { position: "absolute", top: 3, left: 3, width: 18, height: 18, borderWidth: 1.5, borderRadius: 9 },
  memoryMiddle: { position: "absolute", top: 7, left: 7, width: 10, height: 10, borderWidth: 1.5, borderRadius: 5 },
  memoryCenter: { position: "absolute", top: 11, left: 11, width: 2, height: 2, borderRadius: 1 },
  head: { position: "absolute", top: 3, left: 8, width: 8, height: 8, borderWidth: 1.7, borderRadius: 4 },
  shoulders: { position: "absolute", top: 12, left: 4, width: 16, height: 9, borderWidth: 1.7,
    borderTopLeftRadius: 8, borderTopRightRadius: 8, borderBottomLeftRadius: 3, borderBottomRightRadius: 3 },
});
