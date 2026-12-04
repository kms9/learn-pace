import { parseMemorySettings, type MemorySettings } from "@learn-pace/domain";
import { Fragment, useEffect, useState } from "react";
import { Alert, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { parseDecimalInput } from "../../src/components/memory/number-input";
import { SectionTabs } from "../../src/components/FeaturePage";
import { Action, Card, LoadingCard, Page, RetryCard, styles } from "../../src/components/Shell";
import { useApp } from "../../src/context/AppContext";
import { colors, radius, spacing } from "../../src/theme";

function NumberField({ label, value, onChange, decimal = false }: {
  label: string; value: number; onChange: (value: number) => void; decimal?: boolean;
}) {
  const [draft, setDraft] = useState<string>();
  return <View style={local.row}>
    <Text style={local.label}>{label}</Text>
    <TextInput accessibilityLabel={label} inputMode={decimal ? "decimal" : "numeric"}
      style={local.number} value={draft ?? String(value)} selectTextOnFocus onBlur={() => setDraft(undefined)}
      onChangeText={(input) => {
        setDraft(input);
        const number = parseDecimalInput(input, decimal);
        if (number !== undefined) onChange(number);
      }} />
  </View>;
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  return <View style={local.row}>
    <Text style={local.label}>{label}</Text>
    <Switch accessibilityLabel={label} value={value} onValueChange={onChange} trackColor={{ true: colors.primary }} />
  </View>;
}

export default function MemorySettingsScreen() {
  const { memory } = useApp();
  const [settings, setSettings] = useState<MemorySettings>();
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [saveVersion, setSaveVersion] = useState(0);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    void memory.readSettings().then((result) => { if (current) { setSettings(result); setError(false); } })
      .catch(() => { if (current) setError(true); });
    return () => { current = false; };
  }, [memory, revision]);

  function update<Group extends keyof MemorySettings>(group: Group, change: Partial<MemorySettings[Group]>) {
    setSettings((current) => current ? { ...current, [group]: { ...current[group], ...change } } : current);
    setStatus("");
  }

  async function save(input: MemorySettings) {
    setBusy(true);
    setStatus("");
    try { setSettings(await memory.saveSettings(input)); setSaveVersion((n) => n + 1); setStatus("已保存记忆设置。"); }
    catch { setStatus("未能保存，请重试。"); }
    finally { setBusy(false); }
  }
  return <Page title="记忆设置" secondary hidePageTitle keyboard>
    {error && <RetryCard message="无法读取设置" retry={() => setRevision((value) => value + 1)} />}
    {!settings && !error && <LoadingCard label="正在读取记忆设置…" />}
    {settings && <Fragment key={saveVersion}>
      <Card title="整理预算">
        {(["update", "audit"] as const).map((group) => <View key={group}>
          <NumberField label={`L2 ${group === "update" ? "更新" : "检查"}预算（1–200）`} value={settings[group].l2_budget}
            onChange={(l2_budget) => update(group, { l2_budget })} />
          <NumberField label={`L3 ${group === "update" ? "更新" : "检查"}预算（1–200）`} value={settings[group].l3_budget}
            onChange={(l3_budget) => update(group, { l3_budget })} />
        </View>)}
      </Card>
      <Card title="去重与归并">
        <NumberField label="去重轮次（1–20）" value={settings.dedup.iterations} onChange={(iterations) => update("dedup", { iterations })} />
        <Toggle label="更新后自动去重" value={settings.dedup.auto_after_update} onChange={(auto_after_update) => update("dedup", { auto_after_update })} />
        <Toggle label="更新后自动归并" value={settings.merge.auto_after_update} onChange={(auto_after_update) => update("merge", { auto_after_update })} />
        <Toggle label="检查后自动归并" value={settings.merge.auto_after_audit} onChange={(auto_after_audit) => update("merge", { auto_after_audit })} />
        <Toggle label="去重后自动归并" value={settings.merge.auto_after_dedup} onChange={(auto_after_dedup) => update("merge", { auto_after_dedup })} />
      </Card>
      <Card title="分块">
        <SectionTabs label="分块边界" value={settings.chunking.boundary}
          tabs={[{ key: "paragraph", label: "段落边界" }, { key: "sentence", label: "句末边界" }]}
          onChange={(boundary) => update("chunking", { boundary })} />
        <NumberField label="相邻分块重叠比例（0–0.5）" decimal value={settings.chunking.overlap_ratio} onChange={(overlap_ratio) => update("chunking", { overlap_ratio })} />
        <NumberField label="最小分块字符数" value={settings.chunking.min_chunk_chars} onChange={(min_chunk_chars) => update("chunking", { min_chunk_chars })} />
        <NumberField label="最大分块字符数" value={settings.chunking.max_chunk_chars} onChange={(max_chunk_chars) => update("chunking", { max_chunk_chars })} />
      </Card>
      <Card title="引用校验">
        <Toggle label="要求模型提供来源引用" value={settings.reference.enforce_required} onChange={(enforce_required) => update("reference", { enforce_required })} />
        <Toggle label="丢弃单条无效引用" value={settings.reference.drop_invalid_refs} onChange={(drop_invalid_refs) => update("reference", { drop_invalid_refs })} />
      </Card>
      <Action label={busy ? "正在保存…" : "保存设置"} disabled={busy} onPress={() => void save(settings)} />
      <Action label="恢复默认设置" disabled={busy} secondary onPress={() => Alert.alert("恢复默认记忆设置？", undefined, [
        { text: "取消", style: "cancel" }, { text: "恢复默认", onPress: () => void save(parseMemorySettings(undefined)) },
      ])} />
      {!!status && <Text accessibilityLiveRegion="polite" style={styles.body}>{status}</Text>}
    </Fragment>}
  </Page>;
}

const local = StyleSheet.create({
  row: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: spacing.sm },
  label: { flex: 1, color: colors.text, fontSize: 14 },
  number: { minWidth: 78, paddingHorizontal: spacing.sm, backgroundColor: colors.soft, color: colors.text,
    textAlign: "right", borderRadius: radius.sm, fontSize: 15 },
});
