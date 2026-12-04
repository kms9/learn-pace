import { chatTitleFromPrompt, messageHandoffs, type Lf01ChatService } from "@learn-pace/app-host";
import type { StoredSession, StoredThread } from "@learn-pace/infra";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Keyboard, KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ChatConversation } from "../../src/components/ChatConversation";
import { ChatAction, ChatSheet } from "../../src/components/chat-controls";
import { HeaderIcon, WorkspaceHeader } from "../../src/components/WorkspaceHeader";
import { HandoffCard } from "../../src/components/mastery/HandoffCard";
import { useApp } from "../../src/context/AppContext";
import { useWorkspaceDrawer } from "../../src/context/WorkspaceDrawer";
import { colors, radius, spacing } from "../../src/theme";

type Conversation = Awaited<ReturnType<Lf01ChatService["readConversation"]>>;
type Sheet = { kind: "threads"; messageId?: string };

export default function Chat() {
  const { chat, reload } = useApp();
  const { setActiveSession, memoryReturn, setMemoryReturn } = useWorkspaceDrawer();
  const router = useRouter();
  const { openSessionId, sessionId: deepLinkSession, drawerRequest, returnToMemory } = useLocalSearchParams<{
    openSessionId?: string; sessionId?: string; drawerRequest?: string; returnToMemory?: string;
  }>();
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [version, setVersion] = useState(0);
  const requestVersion = useRef(0);
  const [threads, setThreads] = useState<StoredThread[]>([]);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [error, setError] = useState<string>();
  const [navigating, setNavigating] = useState(false);
  const sessionId = conversation?.session.session_id;
  const currentSessionId = useRef(sessionId);
  currentSessionId.current = sessionId;

  const openSession = useCallback(async (id?: string) => {
    const request = ++requestVersion.current;
    Keyboard.dismiss();
    setNavigating(true);
    setError(undefined);
    try {
      if (id && id === currentSessionId.current) return;
      const [next, records]: [Conversation, StoredThread[]] = id
        ? await Promise.all([chat.readConversation(id), chat.listThreads(id)])
        : [{ session: await chat.createSession(), messages: [] }, []];
      if (request !== requestVersion.current) return;
      setConversation(next);
      setThreads(records);
      setVersion((value) => value + 1);
      setSheet(null);
      if (!id) void reload().catch(() => {});
    } catch {
      if (request === requestVersion.current) setError("无法打开对话，请重试");
    } finally {
      if (request === requestVersion.current) setNavigating(false);
    }
  }, [chat, reload]);

  useEffect(() => {
    const target = deepLinkSession || openSessionId;
    if (!target && !drawerRequest) return;
    setMemoryReturn(returnToMemory === "1" ? "chat:" + target : returnToMemory);
    let current = true;
    void openSession(target || undefined).then(() => {
      if (current) router.setParams({ sessionId: undefined, openSessionId: undefined, returnToMemory: undefined, drawerRequest: undefined });
    });
    return () => { current = false; };
  }, [deepLinkSession, drawerRequest, openSession, openSessionId, returnToMemory, router, setMemoryReturn]);

  useEffect(() => { setActiveSession(sessionId); }, [sessionId, setActiveSession]);

  useFocusEffect(useCallback(() => {
    if (!sessionId) return;
    let focused = true;
    void chat.listThreads(sessionId).then((result) => { if (focused) setThreads(result); }).catch(() => {});
    return () => { focused = false; };
  }, [chat, sessionId]));

  async function refreshThreads() {
    if (!sessionId) return;
    try {
      setThreads(await chat.listThreads(sessionId));
    } catch {
      setError("无法读取助教追问记录，请重试");
    }
  }

  function sessionStarted(session: StoredSession) {
    setConversation({ session, messages: [] });
    setThreads([]);
    void reload().catch(() => {});
  }

  function visitThread(id: string) {
    setSheet(null);
    router.push({ pathname: "/chat/thread/[threadId]", params: { threadId: id } });
  }

  function threadMarker(messageId: string) {
    const attached = threads.filter((thread) => thread.source_message_id === messageId && thread.detached_at === null);
    if (!attached.length) return null;
    return (
      <View style={styles.marker}>
        <ChatAction label={`助教追问 ×${attached.length}`} onPress={() => {
          if (attached.length === 1) visitThread(attached[0]!.thread_id);
          else { setError(undefined); setSheet({ kind: "threads", messageId }); }
        }} />
      </View>
    );
  }

  function removeThread(thread: StoredThread) {
    Alert.alert("删除这条助教追问？", undefined, [
      { text: "取消", style: "cancel" },
      { text: "删除", style: "destructive", onPress: () => {
        void chat.deleteThread(thread.thread_id).then(refreshThreads).catch(() => setError("无法删除这条助教追问"));
      } },
    ]);
  }

  const matching = sheet?.kind === "threads" && sheet.messageId
    ? threads.filter((thread) => thread.source_message_id === sheet.messageId && thread.detached_at === null)
    : threads;
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      <SafeAreaView edges={["top", "left", "right", "bottom"]} style={styles.screen}>
        <WorkspaceHeader title={conversation?.session.title ?? "问答"}
          back={memoryReturn ? () => {
            setMemoryReturn(undefined);
            router.push({ pathname: "/memory/l1", params: { surface: "chat", ref: memoryReturn } });
          } : undefined}>
          {sessionId && <HeaderIcon kind="more" label="助教追问记录" onPress={() => { setError(undefined); setSheet({ kind: "threads" }); }} />}
          <HeaderIcon kind="compose" label="新对话" onPress={() => { setMemoryReturn(undefined); void openSession(); }} disabled={navigating} />
        </WorkspaceHeader>
        {!sheet && error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <ChatConversation
          key={version}
          sessionId={sessionId}
          initialMessages={conversation?.messages ?? []}
          scope="lf01"
          onSessionStarted={sessionStarted}
          onFirstMessage={(id, content) => setConversation((current) =>
            current?.session.session_id === id && current.session.model_id === null && current.session.title === "新对话"
              ? { ...current, session: { ...current.session, title: chatTitleFromPrompt(content) } } : current)}
          onThreadsChanged={() => void refreshThreads()}
          renderThreadMarker={threadMarker}
          renderReplyExtra={(message) => messageHandoffs(message).map((handoff) => <HandoffCard handoff={handoff}
            key={`${message.turn_id}:${handoff.kind}:${handoff.path_id}:${handoff.kind === "open" ? handoff.session_id : handoff.module_id}`} />)}
        />
        {sheet?.kind === "threads" && (
          <ChatSheet title={sheet.messageId ? "这条消息下的助教追问" : "助教追问记录"} close={() => setSheet(null)}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}>
              {matching.length === 0 && <Text style={styles.caption}>暂无助教追问</Text>}
              {matching.map((thread) => (
                <View key={thread.thread_id} style={styles.item}>
                  <Text style={styles.itemTitle} numberOfLines={2}>{thread.title}</Text>
                  {thread.detached_at !== null && <Text style={styles.caption}>已解除关联</Text>}
                  <View style={styles.actions}>
                    <ChatAction label="打开" onPress={() => visitThread(thread.thread_id)} />
                    {thread.detached_at === null && (
                      <ChatAction label="解除关联" onPress={() => {
                        void chat.detachThread(thread.thread_id).then(refreshThreads).catch(() => setError("无法解除关联，请重试"));
                      }} />
                    )}
                    <ChatAction label="删除" danger onPress={() => removeThread(thread)} />
                  </View>
                </View>
              ))}
            </ScrollView>
            {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          </ChatSheet>
        )}
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  caption: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  list: { paddingVertical: spacing.xs, gap: spacing.xs },
  item: { padding: spacing.md, borderRadius: radius.card, gap: spacing.xs, backgroundColor: colors.soft },
  itemTitle: { fontSize: 15, fontWeight: "600", color: colors.text },
  actions: { flexDirection: "row", flexWrap: "wrap" },
  marker: { alignSelf: "flex-start", borderColor: colors.border, borderWidth: 1, borderRadius: 12 },
  error: { color: colors.danger, paddingHorizontal: spacing.sm, fontSize: 14 },
});
