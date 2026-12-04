import { MemoryError, type MemoryRunEvent, type MemoryRunMode, type MemoryModelSelection } from "@learn-pace/app-host";
import type { MemoryDocKey } from "@learn-pace/domain";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useApp } from "../../context/AppContext";
import { colors, radius, spacing } from "../../theme";
import { SectionTabs } from "../FeaturePage";
import { Card, styles } from "../Shell";
import { ChatAction, ChatSheet } from "../chat-controls";

const modes = [{ key: "update", label: "更新" }, { key: "audit", label: "检查" }, { key: "dedup", label: "去重" }] as const;
const labels = { update: "更新", audit: "检查", dedup: "去重", merge: "归并" };
type RunRound = { number: number; modelId?: string; instructions: string; prompt: string; output: string; stage: MemoryRunMode };

export function MemoryRunSheet({ docKey, open, close, onChange }: {
  docKey: MemoryDocKey; open: boolean; close: () => void; onChange: () => void;
}) {
  const { memory, memoryRuns, snapshot, service } = useApp();
  const router = useRouter();
  const [models, setModels] = useState<MemoryModelSelection[]>([]);
  const [chosen, choose] = useState<string>();
  const [picking, setPicking] = useState(false);
  const selection = models.find(item => item.modelId === chosen) ?? models[0];
  useEffect(() => {
    if (!open) return;
    let active = true;
    void service.listAvailableMemoryModels().then(items => { if (active) setModels(items); }).catch(() => { if (active) setModels([]); });
    return () => { active = false; choose(undefined); setPicking(false); };
  }, [open, service, snapshot.model.settings?.model]);
  const preferences = docKey.layer === "L3" && docKey.docKey === "preferences";
  const [mode, setMode] = useState<Exclude<MemoryRunMode, "merge">>(preferences ? "dedup" : "update");
  const [amount, setAmount] = useState("");
  const [custom, setCustom] = useState(false);
  const [isRunning, setRunning] = useState(() => memoryRuns.running(docKey));
  const [status, setStatus] = useState("");
  const [undo, setUndo] = useState(() => memoryRuns.undoCount(docKey));
  const [logs, setLogs] = useState<RunRound[]>([]);
  const [filtered, setFiltered] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const key = useMemo(() => docKey, [docKey]);

  useEffect(() => {
    function observe(event: MemoryRunEvent) {
      switch (event.type) {
        case "started":
          setRunning(true);
          setLogs([]);
          setFiltered([]);
          setExpanded(new Set());
          setStatus(`正在${labels[event.mode]}…`);
          break;
        case "stage":
          setStatus(`${labels[event.stage]} ${event.done} / ${event.total}`);
          break;
        case "input":
          setLogs((previous) => [...previous, { number: event.round, modelId: event.modelId, instructions: event.instructions,
            prompt: event.prompt, stage: event.stage, output: "" }]);
          break;
        case "delta":
          setLogs((previous) => previous.map((round) => round.number === event.round
            ? { ...round, output: round.output + event.delta } : round));
          break;
        case "filtered":
          setFiltered((previous) => [...previous, event.reason]);
          break;
        case "saved":
          setUndo(memoryRuns.undoCount(key));
          onChange();
          break;
        case "finished":
          setRunning(false);
          setStatus(event.status === "cancelled" ? "已取消，已保存的步骤仍可撤销。" : "整理已完成。");
          onChange();
          break;
        case "failed":
          setRunning(false);
          setStatus(event.message);
          onChange();
          break;
      }
    }
    return memoryRuns.subscribe(key, observe);
  }, [key, memoryRuns, onChange]);

  useEffect(() => {
    if (!open) { setCustom(false); return; }
    if (custom) return;
    let current = true;
    void memory.readSettings().then((settings) => {
      if (!current) return;
      setAmount(String(mode === "dedup" ? settings.dedup.iterations
        : key.layer === "L2" ? settings[mode].l2_budget : settings[mode].l3_budget));
    }).catch(() => { if (current) setStatus("无法读取整理设置。"); });
    return () => { current = false; };
  }, [custom, key.layer, memory, mode, open]);

  function run() {
    const value = amount.trim() ? Number(amount) : undefined;
    void memoryRuns.run(key, mode, { modelOverride: selection, ...(mode === "dedup" ? { iterations: value } : { budget: value }) }).catch((error: unknown) => {
      if (error instanceof MemoryError) setStatus(error.message);
    });
  }

  async function change(action: "undo" | "reset") {
    setBusy(true);
    try {
      if (action === "undo") {
        const changed = await memoryRuns.undo(key);
        setStatus(changed ? "已撤销上一步。" : "没有可撤销的步骤。");
      } else {
        await memoryRuns.reset(key);
        setLogs([]);
        setExpanded(new Set());
        setFiltered([]);
        setStatus("记忆文档和增量游标已清空。");
      }
      onChange();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "操作未完成，请重试。");
    } finally {
      setUndo(memoryRuns.undoCount(key));
      setBusy(false);
    }
  }

  if (!open) return null;
  return <ChatSheet title="记忆整理" close={close} keyboard>
    <ScrollView contentContainerStyle={local.content} keyboardShouldPersistTaps="handled">
      <View style={local.row}>
        <Text style={local.title}>{selection?.label ?? selection?.modelId ?? "未配置模型"}</Text>
        {models.length > 1 && <ChatAction label="选择本次模型" disabled={isRunning} onPress={() => setPicking(!picking)} />}
        <ChatAction label="模型服务" onPress={() => { close(); router.push("/settings/model"); }} />
      </View>
      {picking && models.map(item => <ChatAction key={item.modelId} label={item.label ?? item.modelId} disabled={isRunning}
        onPress={() => { choose(item.modelId); setPicking(false); }} />)}
      <SectionTabs label="整理方式" tabs={preferences ? modes.slice(2) : modes} value={mode}
        onChange={(item) => { if (!isRunning) { setMode(item); setCustom(false); } }} />
      <View style={local.row}>
        <Text style={local.title}>{mode === "dedup" ? "本次去重轮次" : "本次分块预算"}</Text>
        <TextInput accessibilityLabel={mode === "dedup" ? "本次去重轮次" : "本次分块预算"} inputMode="numeric"
          value={amount} style={local.amount} editable={!isRunning} selectTextOnFocus
          onChangeText={(text) => { setAmount(text); setCustom(true); }} />
      </View>
      {!snapshot.model.configured && <Text style={styles.body}>启动整理前，请在「我的」中配置 DeepSeek Flash。</Text>}
      {!!status && <Text accessibilityLiveRegion="polite" style={styles.body}>{status}</Text>}
      <View style={local.row}>
        {isRunning ? <ChatAction label="取消运行" danger onPress={() => memoryRuns.cancel(key)} />
          : <ChatAction label={`开始${labels[mode]}`} primary disabled={busy || !snapshot.model.configured} onPress={run} />}
        <ChatAction label={`撤销（${undo}）`} disabled={isRunning || busy || !undo} onPress={() => void change("undo")} />
        <ChatAction label="重置" danger disabled={isRunning || busy} onPress={() => Alert.alert(
          "重置这份记忆？", preferences ? "此文档中的显式偏好将被清空。"
            : "文档和增量游标将被清空。下一次更新会重新读取全部来源。", [
            { text: "取消", style: "cancel" }, { text: "确认重置", style: "destructive", onPress: () => void change("reset") },
          ],
        )} />
      </View>
      {logs.map((round) => <Card key={round.number}>
        <ChatAction label={`第 ${round.number} 轮 · ${labels[round.stage]} · ${round.modelId ?? ""} · ${expanded.has(round.number) ? "收起" : "查看输入与输出"}`}
          onPress={() => setExpanded((previous) => {
            const next = new Set(previous);
            if (next.has(round.number)) next.delete(round.number);
            else next.add(round.number);
            return next;
          })} />
        {expanded.has(round.number) && <>
          <Text style={local.title}>模型输入</Text>
          <Text selectable style={styles.body}>{round.instructions}{"\n\n"}{round.prompt}</Text>
          <Text style={local.title}>模型输出</Text>
          <Text selectable style={styles.body}>{round.output || "等待输出…"}</Text>
        </>}
      </Card>)}
      {!!filtered.length && <Card title={`已过滤 ${filtered.length} 项`}>
        {filtered.map((reason, index) => <Text key={index} style={styles.body}>{reason}</Text>)}
      </Card>}
    </ScrollView>
  </ChatSheet>;
}

const local = StyleSheet.create({
  content: { gap: spacing.sm, paddingBottom: spacing.md },
  row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.sm },
  title: { color: colors.text, fontSize: 14, fontWeight: "700" },
  amount: { minHeight: 44, minWidth: 64, borderRadius: radius.sm, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, color: colors.text, textAlign: "center" },
});
