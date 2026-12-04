import type { StoredSession } from "@learn-pace/infra";
import { usePathname, useRouter, type Href } from "expo-router";
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from "react";
import { ActivityIndicator, Animated, Easing, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable,
  SectionList, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import appConfig from "../../app.json";
import { ChatSearch } from "../components/chat-controls";
import { WorkspaceIcon } from "../components/WorkspaceIcon";
import { colors, radius, spacing } from "../theme";
import { useApp } from "./AppContext";

const Context = createContext<{ open: () => void; setActiveSession: (id?: string) => void; memoryReturn?: string; setMemoryReturn: (ref?: string) => void } | null>(null);

const primaryPaths = new Set<string>(["/", "/chat", "/paths", "/me"]);
const destinations = [
  { label: "问答", icon: "chat", href: "/chat", match: (path: string) => path === "/chat" || path.startsWith("/chat/") },
  { label: "学习记录", icon: "records", href: "/", match: (path: string) => path === "/" || path.startsWith("/learning/") || path === "/review-reminder" },
  { label: "精通之路", icon: "compass", href: "/paths", match: (path: string) => path === "/paths" || path.startsWith("/mastery/") },
  { label: "记忆", icon: "memory", href: "/memory", match: (path: string) => /^\/memory(?:\/|$)/.test(path) },
  { label: "知识库管理", icon: "books", href: "/settings/knowledge", match: (path: string) => /^\/settings\/knowledge(?:\/|$)/.test(path) },
  { label: "我的", icon: "user", href: "/me", match: (path: string) => path === "/me" || path.startsWith("/settings/") || path.startsWith("/dev/") },
] as const;
type Destination = (typeof destinations)[number]["href"];

export function useWorkspaceDrawer() {
  const navigation = useContext(Context);
  if (!navigation) throw new Error("WorkspaceDrawerProvider is missing");
  return navigation;
}

export function WorkspaceDrawerProvider({ children }: PropsWithChildren) {
  const router = useRouter();
  const pathname = usePathname();
  const request = useRef(0);
  const [memoryReturn, setMemoryReturn] = useState<string>();
  const [visible, setVisible] = useState(false);
  const [activeSessionId, setActiveSession] = useState<string>();

  function navigate(href: Href) {
    setMemoryReturn(undefined);
    const destination = typeof href === "string" ? href : href.pathname;
    if (primaryPaths.has(destination) && !primaryPaths.has(pathname)) {
      // Return to the existing workspace navigator so its screens keep their state.
      router.dismissTo(href);
    } else {
      router.navigate(href);
    }
  }

  function openConversation(id?: string) {
    navigate({ pathname: "/chat", params: { openSessionId: id ?? "", drawerRequest: String(++request.current) } });
  }

  return <Context.Provider value={{ open: () => { Keyboard.dismiss(); setVisible(true); }, setActiveSession, memoryReturn, setMemoryReturn }}>
    {children}
    {visible && <WorkspaceDrawer activeSessionId={activeSessionId} close={() => setVisible(false)}
      activeDestination={destinations.find(({ match }) => match(pathname))?.href}
      openConversation={openConversation} navigate={navigate} />}
  </Context.Provider>;
}

function groupSessions(sessions: StoredSession[], query: string) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const groups = ["今天", "昨天", "更早"].map((title) => ({ title, data: [] as StoredSession[] }));
  const search = query.trim().toLocaleLowerCase();
  for (const session of [...sessions].sort((a, b) => b.updated_at - a.updated_at)) {
    if (!session.title.toLocaleLowerCase().includes(search)) continue;
    const time = session.updated_at * 1000;
    const group = time >= today.getTime() ? groups[0] : time >= yesterday.getTime() ? groups[1] : groups[2];
    group!.data.push(session);
  }
  return groups.filter(({ data }) => data.length > 0);
}

function WorkspaceDrawer({ activeSessionId, activeDestination, close, openConversation, navigate }: {
  activeSessionId?: string; activeDestination?: Destination; close: () => void;
  openConversation: (id?: string) => void; navigate: (href: Destination) => void;
}) {
  const { chat } = useApp();
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(Math.round(width * 0.8), 360);
  const progress = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);
  const [sessions, setSessions] = useState<StoredSession[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, retry] = useState(0);

  useEffect(() => {
    Animated.timing(progress, { toValue: 1, duration: 210, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    return () => progress.stopAnimation();
  }, [progress]);

  useEffect(() => {
    let current = true;
    void chat.listSessions().then((result) => {
      if (!current) return;
      setSessions(result);
      setStatus("ready");
    }).catch(() => { if (current) setStatus("error"); });
    return () => { current = false; };
  }, [chat, attempt]);

  function dismiss(next?: () => void) {
    if (closing.current) return;
    closing.current = true;
    Keyboard.dismiss();
    Animated.timing(progress, { toValue: 0, duration: 160, useNativeDriver: true }).start(({ finished }) => {
      if (!finished) return;
      close();
      next?.();
    });
  }

  const searching = Boolean(query.trim());
  const sections = status === "ready" ? groupSessions(sessions, query) : [];
  return <Modal transparent animationType="none" onRequestClose={() => dismiss()}>
    <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, { opacity: progress }]} />
      <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="关闭导航" onPress={() => dismiss()} />
      <Animated.View style={[styles.panel, { width: drawerWidth,
        transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-drawerWidth, 0] }) }] }]}>
        <SafeAreaView style={styles.content} edges={["top", "left", "bottom"]} accessibilityViewIsModal>
          <View style={styles.brand}>
            <Text accessibilityRole="header" style={styles.brandName}>{appConfig.expo.name}</Text>
          </View>
          <View style={styles.search}>
            <ChatSearch label="搜索会话" value={query} change={setQuery} />
          </View>
          <SectionList style={styles.history} contentContainerStyle={styles.historyContent}
            sections={sections} stickySectionHeadersEnabled={false} keyboardShouldPersistTaps="handled"
            keyExtractor={(session) => session.session_id}
            ListHeaderComponent={searching ? undefined : <View style={styles.shortcuts}>
              {destinations.map(({ label, icon, href }) => {
                const selected = href === activeDestination;
                return <Pressable key={href} accessibilityRole="button" accessibilityState={{ selected }}
                  onPress={() => dismiss(() => navigate(href))}
                  style={({ pressed }) => [styles.shortcut, (selected || pressed) && styles.selected]}>
                  <WorkspaceIcon kind={icon} color={selected ? colors.primary : colors.text} />
                  <Text style={[styles.shortcutLabel, selected && styles.activeTitle]}>{label}</Text>
                </Pressable>;
              })}
            </View>}
            ListEmptyComponent={status === "loading"
              ? <ActivityIndicator accessibilityLabel="正在读取本地会话" style={styles.feedback} color={colors.primary} />
              : status === "error" ? <Pressable style={styles.feedback} accessibilityRole="button" onPress={() => {
                setStatus("loading"); retry((value) => value + 1);
              }}><Text style={styles.error}>无法读取历史会话，点此重试</Text></Pressable>
                : <Text style={styles.empty}>{searching ? "未找到匹配的会话" : "暂无历史会话"}</Text>}
            renderSectionHeader={({ section }) => <Text accessibilityRole="header" style={styles.group}>{section.title}</Text>}
            renderItem={({ item }) => {
              const selected = activeDestination === "/chat" && item.session_id === activeSessionId;
              return <Pressable accessibilityRole="button" accessibilityState={{ selected }}
                onPress={() => dismiss(() => openConversation(item.session_id))}
                style={({ pressed }) => [styles.session, (selected || pressed) && styles.selected]}>
                <Text numberOfLines={1} style={[styles.sessionTitle, selected && styles.activeTitle]}>{item.title || "新对话"}</Text>
              </Pressable>;
            }} />
          <View style={styles.footer}>
            <Pressable accessibilityRole="button" accessibilityLabel="新建对话" style={styles.newButton} onPress={() => dismiss(() => openConversation())}>
              <WorkspaceIcon kind="compose" color={colors.surface} /><Text style={styles.newLabel}>新建</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </Animated.View>
    </KeyboardAvoidingView>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1 }, scrim: { backgroundColor: colors.overlay },
  panel: { flex: 1, backgroundColor: colors.background, borderRightWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  content: { flex: 1 },
  brand: { minHeight: 58, justifyContent: "center", paddingHorizontal: spacing.md, backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  brandName: { color: colors.primary, fontSize: 23, fontWeight: "800" },
  search: { paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  shortcuts: { paddingBottom: spacing.sm, marginBottom: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  shortcut: { flexDirection: "row", alignItems: "center", minHeight: 44, gap: spacing.sm,
    paddingHorizontal: spacing.xs, borderRadius: radius.md },
  shortcutLabel: { fontSize: 16, fontWeight: "600", color: colors.text },
  history: { flex: 1 }, historyContent: { paddingHorizontal: spacing.md, paddingTop: spacing.xs, paddingBottom: spacing.md },
  group: { paddingHorizontal: spacing.xs, paddingTop: spacing.sm, paddingBottom: spacing.xs, color: colors.muted, fontWeight: "600", fontSize: 13 },
  session: { minHeight: 44, paddingHorizontal: spacing.xs, paddingVertical: spacing.xs, justifyContent: "center", borderRadius: radius.md },
  selected: { backgroundColor: colors.soft }, sessionTitle: { color: colors.text, fontWeight: "600", fontSize: 15 },
  activeTitle: { color: colors.primary }, empty: { color: colors.muted, paddingVertical: spacing.md, paddingHorizontal: spacing.xs },
  feedback: { padding: spacing.md, alignSelf: "flex-start" }, error: { color: colors.danger },
  footer: { marginTop: "auto", padding: spacing.md },
  newButton: { backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: spacing.md,
    minHeight: 48, flexDirection: "row", alignSelf: "flex-start", alignItems: "center", gap: spacing.sm },
  newLabel: { color: colors.surface, fontSize: 16, fontWeight: "700" },
});
