import { BackupError, RestoreGateError, backupHasTeachingPreferences, type BackupPreview } from "@learn-pace/app-host";
import { useRef, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text } from "react-native";
import { pickBackup, shareBackup } from "../backup-io";
import { useApp } from "../context/AppContext";
import { colors, radius, spacing } from "../theme";
import { Action, Card, styles } from "./Shell";
import { ChatAction, ChatSheet } from "./chat-controls";

export function BackupCard() {
  const { backup, restart } = useApp();
  const [preview, setPreview] = useState<{ raw: string; summary: BackupPreview }>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed?: boolean }>();
  const running = useRef(false);

  async function perform(action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage(undefined);
    try {
      await action();
    } catch (error) {
      setMessage({ failed: true, text: error instanceof BackupError || error instanceof RestoreGateError
        ? error.message : "备份操作失败，请重试。" });
    } finally {
      setBusy(false);
      running.current = false;
    }
  }

  const confirm = (raw: string) => perform(async () => {
    await backup.restoreBackup(raw);
    setPreview(undefined);
    restart();
    Alert.alert("备份已恢复", "已刷新本地学习记录。");
  });
  const feedback = message && <Text accessibilityLiveRegion="polite"
    style={message.failed ? local.error : local.success}>{message.text}</Text>;
  const summary = preview?.summary;

  return <Card title="数据备份与恢复">
    <Text style={styles.body}>备份包含本地学习记录、记忆、学习偏好、技能、知识库绑定与模型设置。凭据保存在本机安全存储。</Text>
    <Action label="导出本地备份" disabled={busy} onPress={() => void perform(async () => {
      const data = await backup.exportBackup();
      await shareBackup(data);
      setMessage({ text: backupHasTeachingPreferences(data.payload.settings) ? "备份文件已生成，包含已保存的学习偏好。"
        : "备份文件已生成，使用默认讲解偏好。" });
    })} secondary />
    <Action label="从备份恢复" disabled={busy} onPress={() => void perform(async () => {
      const raw = await pickBackup();
      if (raw !== null) setPreview({ raw, summary: await backup.inspectBackup(raw) });
    })} secondary />
    {!preview && feedback}
    {preview && summary && <ChatSheet title="备份恢复预览" close={() => { if (!running.current) setPreview(undefined); }}>
      <ScrollView contentContainerStyle={local.preview} keyboardShouldPersistTaps="handled">
        <Text style={styles.body}>导出时间 {new Date(summary.exportedAt * 1000).toLocaleString()}</Text>
        <Text style={styles.body}>路径 {summary.counts.paths} · 会话 {summary.counts.sessions} · 消息 {summary.counts.messages}</Text>
        <Text style={styles.body}>助教追问 {summary.counts.threads} · 题卡 {summary.counts.interactions} · 证据 {summary.counts.evidence}</Text>
        <Text style={styles.body}>知识卡 {summary.counts.knowledge_cards} · 技能 {summary.counts.skills}</Text>
        <Text style={styles.body}>知识库连接 {summary.counts.provider_connections} · 绑定 {summary.counts.source_bindings}。恢复后外部知识库需重新连接和授权。</Text>
        <Text style={styles.body}>{summary.formatVersion === 2
          ? `技能版本 ${summary.counts.skill_revisions} · 场景绑定 ${summary.counts.skill_bindings}。恢复后技能默认停用。`
          : "此旧版备份不包含技能，恢复后技能库将为空。"}</Text>
        <Text style={styles.body}>备份不包含 API Key。</Text>
        <Text style={styles.body}>{summary.hasLearnerProfile ? "包含学习者基础档案。" : "备份中没有学习者基础档案。"}</Text>
        <Text style={styles.body}>{summary.hasTeachingPreferences ? "备份包含已保存的学习偏好。" : "恢复后将使用默认讲解偏好。"}</Text>
        <Text style={styles.body}>{summary.hasCustomPersonas ? `自定义回答风格 ${summary.counts.personas} 个。` : "备份无自定义回答风格。"}
          {` 已选回答风格的会话 ${summary.sessionPersonaCount} 个。`}</Text>
        <Text style={styles.body}>记忆文档 {summary.counts.memory_docs} · 事件记录 {summary.counts.memory_traces}。
          {summary.hasMemorySettings ? "包含已保存的整理设置。" : "恢复后使用默认整理设置。"}</Text>
        <Text style={local.warning}>恢复会覆盖设备上的学习记录、记忆、技能、知识库绑定和模型设置。</Text>
        {feedback}
        <ChatAction label={busy ? "正在恢复…" : "确认覆盖并恢复"} disabled={busy} danger
          onPress={() => void confirm(preview.raw)} />
      </ScrollView>
    </ChatSheet>}
  </Card>;
}

const local = StyleSheet.create({
  preview: { gap: spacing.sm },
  warning: { color: colors.warning, backgroundColor: colors.warningSoft, padding: spacing.sm, borderRadius: radius.sm },
  error: { color: colors.danger },
  success: { color: colors.success },
});
