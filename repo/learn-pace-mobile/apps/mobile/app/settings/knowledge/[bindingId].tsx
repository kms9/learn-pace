import { hasKnowledgeValue, type KnowledgeBrowsePage } from "@learn-pace/app-host";
import type { StoredSourceBinding } from "@learn-pace/infra";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";
import { EmptyPanel, FeatureRow, PageIntro, SectionTitle } from "../../../src/components/FeaturePage";
import { ChatAction, ChatSheet } from "../../../src/components/chat-controls";
import { Action, Card, LoadingCard, Page, StatusBadge, styles } from "../../../src/components/Shell";
import { useApp } from "../../../src/context/AppContext";
import { colors, radius, spacing } from "../../../src/theme";

export default function BoundLibrary() {
  const { bindingId } = useLocalSearchParams<{ bindingId: string }>();
  const router = useRouter();
  const { knowledge } = useApp();
  const [binding, setBinding] = useState<StoredSourceBinding | null>();
  const [folder, setFolder] = useState<string>();
  const [page, setPage] = useState<KnowledgeBrowsePage>();
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [manage, setManage] = useState(false);

  useEffect(() => {
    let live = true;
    void knowledge.listBindings().then(result => {
      if (live) setBinding(result.find(entry => entry.binding_id === bindingId) ?? null);
    }).catch(() => { if (live) setBinding(null); });
    return () => { live = false; };
  }, [bindingId, knowledge]);

  const read = useCallback(async (folderId?: string, cursor?: string, signal?: AbortSignal) => {
    setBusy(true);
    setNotice(undefined);
    try {
      const result = await knowledge.browse(bindingId, folderId, cursor, signal);
      if (signal?.aborted) return;
      if (!hasKnowledgeValue(result)) { setNotice(result.message); return; }
      setPage(previous => ({ ...result.value, items: cursor ? [...(previous?.items ?? []), ...result.value.items] : result.value.items }));
    } catch {
      if (!signal?.aborted) setNotice("无法读取目录，请重试。");
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, [bindingId, knowledge]);

  useEffect(() => {
    if (!binding?.enabled) return;
    const controller = new AbortController();
    setPage(undefined);
    void read(folder, undefined, controller.signal);
    return () => controller.abort();
  }, [binding, folder, read]);

  return <Page title={binding?.name ?? "知识库目录"} secondary hidePageTitle>
    {binding === undefined && <LoadingCard label="正在读取绑定…" />}
    {binding === null && <Card><Text style={styles.body}>找不到此知识库绑定。</Text></Card>}
    {binding && <>
      <PageIntro title={binding.name} description={binding.description || "浏览已授权的 ima 资料。"}
        action={<Action label="管理绑定" secondary onPress={() => setManage(true)} />} />
      <View style={local.breadcrumbs}>
        <StatusBadge label={binding.enabled ? "只读绑定" : "待重新授权"} tone={binding.enabled ? "primary" : "warning"} />
        {(!binding.enabled || notice) && <Action label="打开连接与授权" secondary onPress={() => router.push({
          pathname: "/settings/knowledge/ima", params: { connectionId: binding.connection_id },
        })} />}
      </View>
      {manage && <ChatSheet title="管理绑定" close={() => setManage(false)}>
        <ChatAction label="取消本地绑定" danger onPress={() => {
          setManage(false);
          Alert.alert("取消绑定？", "历史引用仍可离线查看。", [
          { text: "取消", style: "cancel" },
          { text: "取消绑定", style: "destructive", onPress: () => void knowledge.unbind(bindingId)
            .then(() => router.back()).catch(() => setNotice("无法取消绑定，请重试。")) },
          ]);
        }} />
      </ChatSheet>}
      {notice && <Text accessibilityRole="alert" style={styles.body}>{notice}</Text>}
      {busy && !page && <LoadingCard label="正在读取目录…" />}
      {folder && <View style={local.breadcrumbs}>
        <ChatAction label="返回根目录" disabled={busy} onPress={() => setFolder(undefined)} />
        {page?.path.filter(({ folderId }) => folderId !== folder && folderId !== binding.remote_kb_id).map((item) => (
          <ChatAction key={item.folderId} label={item.title} disabled={busy} onPress={() => setFolder(item.folderId)} />
        ))}
      </View>}
      {page && <>
        <SectionTitle title={page.path.find(({ folderId }) => folderId === folder)?.title ?? "目录"} />
        {!page.items.length ? <EmptyPanel title="目录为空" /> : <View style={local.rows}>
          {page.items.map((item, index) => item.kind === "folder"
            ? <FeatureRow key={item.folderId + index} title={item.title} description="文件夹"
                onPress={busy ? undefined : () => setFolder(item.folderId)} />
            : <FeatureRow key={item.mediaId + index} title={item.title} description={item.sourceType === "unavailable" ? "仅元数据" : "可尝试读取"} />)}
        </View>}
        {page.nextCursor && <Action label="加载更多" secondary disabled={busy} onPress={() => void read(folder, page.nextCursor)} />}
      </>}
    </>}
  </Page>;
}

const local = StyleSheet.create({
  breadcrumbs: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.xs },
  rows: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.card, overflow: "hidden", backgroundColor: colors.surface },
});
