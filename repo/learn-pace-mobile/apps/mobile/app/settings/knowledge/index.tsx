import { imaSkillFile, imaSkillName, type PublicKnowledgeConnection } from "@learn-pace/app-host";
import type { StoredSourceBinding } from "@learn-pace/infra";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";
import { EmptyPanel, FeatureRow, PageIntro, SectionTabs, SectionTitle } from "../../../src/components/FeaturePage";
import { ChatAction, ChatSearch, ChatSheet } from "../../../src/components/chat-controls";
import { Action, Card, LoadingCard, Page, RetryCard, StatusBadge, styles } from "../../../src/components/Shell";
import { useApp } from "../../../src/context/AppContext";
import { colors, radius } from "../../../src/theme";

const statusLabels = { ready: "已连接", disconnected: "未连接", auth_denied: "授权失败", error: "连接异常" };
const tabs = [{ key: "libraries", label: "知识库" }, { key: "connections", label: "连接与技能" }] as const;

export default function KnowledgeSettings() {
  const { knowledge, skills } = useApp();
  const router = useRouter();
  const [connections, setConnections] = useState<PublicKnowledgeConnection[]>();
  const [bindings, setBindings] = useState<StoredSourceBinding[]>([]);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<string>();
  const [readError, setReadError] = useState(false);
  const [section, setSection] = useState<(typeof tabs)[number]["key"]>("libraries");
  const [query, setQuery] = useState("");
  const [managedId, setManagedId] = useState<string>();
  const newestRead = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++newestRead.current;
    setReadError(false);
    try {
      const [connections, bindings] = await Promise.all([knowledge.listConnections(), knowledge.listBindings()]);
      if (request !== newestRead.current) return;
      setConnections(connections);
      setBindings(bindings);
    } catch {
      if (request === newestRead.current) setReadError(true);
    }
  }, [knowledge]);

  useFocusEffect(useCallback(() => { void refresh(); return () => { newestRead.current++; }; }, [refresh]));

  async function change(work: () => Promise<unknown>, success?: string) {
    if (working) return;
    setWorking(true);
    setMessage(undefined);
    try {
      await work();
      await refresh();
      setMessage(success);
    } catch {
      setMessage("无法完成操作，请重试。");
    } finally {
      setWorking(false);
    }
  }

  function openConnection(connectionId?: string) {
    router.push({ pathname: "/settings/knowledge/ima", params: connectionId ? { connectionId } : {} });
  }

  const managed = connections?.find((item) => item.connection_id === managedId);
  const discover = connections?.find(({ status }) => status === "ready");
  const visible = bindings.filter(({ name }) => name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));

  return <Page title="知识库中心" secondary hidePageTitle keyboard>
    <PageIntro title="知识库中心" description="浏览已授权的资料，管理用于本地问答的 ima 连接。"
      action={<Action label="＋ 连接 ima" onPress={() => openConnection()} />} />
    <SectionTabs tabs={tabs} value={section} onChange={setSection} label="知识库中心分区" />
    {message && <Text accessibilityRole="alert" style={styles.body}>{message}</Text>}
    {readError && <RetryCard message="无法读取本地知识库" retry={() => void refresh()} />}
    {!connections && !readError && <LoadingCard label="正在读取知识库…" />}
    {connections && section === "libraries" && <>
      <SectionTitle title="已授权的知识库" count={bindings.length} />
      <ChatSearch label="搜索知识库" value={query} change={setQuery} />
      {!bindings.length ? <EmptyPanel title="暂无已授权的知识库" description="连接 ima 后可选择知识库，浏览资料并在问答中引用。">
        <Action label={discover ? "发现知识库" : connections.length ? "查看连接" : "连接 ima"} secondary
          onPress={() => {
            if (discover) openConnection(discover.connection_id);
            else if (connections.length) setSection("connections");
            else openConnection();
          }} />
      </EmptyPanel> : !visible.length && <EmptyPanel title="未找到匹配的知识库" />}
      {visible.length > 0 && <View style={local.list}>
        {visible.map((binding) => {
          const connection = connections.find((item) => item.connection_id === binding.connection_id);
          const ready = binding.enabled && connection?.status === "ready";
          return <FeatureRow key={binding.binding_id} title={binding.name} description={connection?.display_name ?? "ima"}
            onPress={() => router.push({ pathname: "/settings/knowledge/[bindingId]", params: { bindingId: binding.binding_id } })}>
            <StatusBadge label={ready ? "只读" : "待授权"} tone={ready ? "primary" : "warning"} />
          </FeatureRow>;
        })}
      </View>}
    </>}
    {section === "connections" && <>
      <SectionTitle title="ima 连接" count={connections?.length} />
      {connections?.length === 0 && <EmptyPanel title="暂无 ima 连接" />}
      {connections?.map(connection => <Card key={connection.connection_id} title={connection.display_name}>
        <StatusBadge label={statusLabels[connection.status]} tone={connection.status === "ready" ? "primary" : "warning"} />
        {connection.last_error && <Text style={styles.body}>{connection.last_error}</Text>}
        <Action label={connection.status === "ready" ? "发现知识库" : "重新连接"} secondary disabled={working}
          onPress={() => openConnection(connection.connection_id)} />
        <ChatAction label={`管理连接 · ${connection.display_name}`} disabled={working} onPress={() => setManagedId(connection.connection_id)} />
      </Card>)}
      <Card title="ima 知识库技能">
      <Text style={styles.body}>启用后可在问答或助教追问里手动选择此技能。</Text>
      <Action label="安装并启用 ima-knowledge" secondary disabled={working} onPress={() => void change(async () => {
        if (!await skills.detail(imaSkillName)) {
          await skills.confirm(await skills.previewLocal(new TextEncoder().encode(imaSkillFile), "local_file"));
        }
        await skills.setEnabled(imaSkillName, true);
        await skills.setScope(imaSkillName, "lf01", true);
        await skills.setScope(imaSkillName, "little_tutor", true);
      }, "已启用 ima-knowledge。")} />
      </Card>
    </>}
    {managed && <ChatSheet title={managed.display_name} close={() => setManagedId(undefined)}>
      {managed.status === "ready" && <ChatAction label="断开连接" disabled={working} onPress={() => {
        setManagedId(undefined);
        void change(() => knowledge.disconnect(managed.connection_id), "已断开连接。");
      }} />}
      <ChatAction label="删除本地连接" danger disabled={working} onPress={() => {
        setManagedId(undefined);
        Alert.alert("删除本地连接？", "本机保存的绑定也将被移除。ima 库和历史引用仍可查看。", [
          { text: "取消", style: "cancel" },
          { text: "删除", style: "destructive", onPress: () => void change(() => knowledge.deleteConnection(managed.connection_id)) },
        ]);
      }} />
    </ChatSheet>}
  </Page>;
}

const local = StyleSheet.create({
  list: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.card, overflow: "hidden", backgroundColor: colors.surface },
});
