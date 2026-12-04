import { learnerProfileTextFields, type AccountProfileDraft } from "@learn-pace/domain";
import type { TeachingPreferences } from "@learn-pace/app-host";
import { useEffect, useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { colors, radius, spacing } from "../../src/theme";
import { SectionTabs } from "../../src/components/FeaturePage";
import { PersonaLibrary } from "../../src/components/PersonaLibrary";
import { Action, Card, LoadingCard, Page, RetryCard, styles } from "../../src/components/Shell";
import { useApp } from "../../src/context/AppContext";

const languages = [{ key: "default", label: "默认" }, { key: "zh", label: "中文" },
  { key: "en", label: "英文" }, { key: "bilingual", label: "中英双语" }] as const;
const levels = [{ key: "default", label: "默认" }, { key: "concise", label: "简洁" },
  { key: "balanced", label: "适中" }, { key: "detailed", label: "详细" }] as const;
const examples = [{ key: "default", label: "默认" }, { key: "prefer", label: "优先举例" },
  { key: "as-needed", label: "按需举例" }] as const;

export default function LearnerPreferences() {
  const { learnerPreferences } = useApp();
  const [saved, setSaved] = useState<TeachingPreferences>();
  const [draft, setDraft] = useState<TeachingPreferences>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string>();
  const [feedback, setFeedback] = useState<string>();
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  useEffect(() => {
    let active = true;
    void learnerPreferences.read().then((value) => {
      if (!active) return;
      setSaved(value);
      setDraft(value);
      setError(undefined);
    }).catch(() => { if (active) setError("无法读取学习偏好。"); });
    return () => { active = false; };
  }, [learnerPreferences, attempt]);

  async function save(value: TeachingPreferences) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setFeedback(undefined);
    try {
      await learnerPreferences.save(value);
      const next = await learnerPreferences.read();
      setSaved(next);
      setDraft(next);
      setFeedback("学习偏好已保存。");
    } catch {
      setFeedback("无法保存学习偏好，请重试。");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <Page title="学习偏好" secondary keyboard>
    <AccountProfileForm />
    <Card title="讲解方式">
      <Text style={styles.body}>适用于普通问答、助教追问和精通导师。已设置的偏好会随请求发送给你配置的模型服务。</Text>
      {draft ? <>
        <Text style={styles.heading}>讲解语言</Text>
        <SectionTabs label="讲解语言" tabs={languages} value={draft.language ?? "default"}
          onChange={(value) => { if (!busy) setDraft({ ...draft, language: value === "default" ? undefined : value }); }} />
        <Text style={styles.heading}>讲解详略</Text>
        <SectionTabs label="讲解详略" tabs={levels} value={draft.detail ?? "default"}
          onChange={(value) => { if (!busy) setDraft({ ...draft, detail: value === "default" ? undefined : value }); }} />
        <Text style={styles.heading}>示例</Text>
        <SectionTabs label="示例" tabs={examples}
          value={draft.prefer_examples === undefined ? "default" : draft.prefer_examples ? "prefer" : "as-needed"}
          onChange={(value) => { if (!busy) setDraft({ ...draft, prefer_examples: value === "default" ? undefined : value === "prefer" }); }} />
        <Action label="保存" disabled={busy} onPress={() => { void save(draft); }} />
        <Action label="取消修改" secondary disabled={busy} onPress={() => { setDraft(saved); setFeedback(undefined); }} />
        <Action label="恢复默认" secondary disabled={busy} onPress={() => { setDraft({}); setFeedback("保存后使用默认讲解偏好。"); }} />
      </> : error ? <RetryCard message={error} retry={() => setAttempt((value) => value + 1)} />
        : <LoadingCard label="正在读取学习偏好…" />}
      {feedback && <Text accessibilityLiveRegion="polite" style={styles.body}>{feedback}</Text>}
    </Card>
    <PersonaLibrary />
  </Page>;
}

const fieldLabels = { age: "年龄", grade_level: "年级 / 学段", curriculum: "课程体系", language: "偏好语言",
  reading_level: "阅读水平", explanation_style: "讲解风格" };
function AccountProfileForm() {
  const { accountProfile } = useApp();
  const [form,setForm] = useState<AccountProfileDraft>();
  const [feedback,setFeedback] = useState("");
  const [busy,setBusy] = useState(false);
  const [attempt,setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void accountProfile.form().then(value => { if (active) setForm(value); })
      .catch(() => { if (active) setFeedback("无法读取学习者基础档案。"); });
    return () => { active = false; };
  },[accountProfile,attempt]);
  async function perform(action: "draft" | "apply" | "cancel" | "clear") {
    if (!form || busy) return;
    setBusy(true);
    try {
      if (action === "draft") await accountProfile.saveDraft(form);
      else if (action === "cancel") await accountProfile.cancelDraft();
      else await accountProfile.apply(action === "clear" ? {} : form);
      setForm(await accountProfile.form());
      setFeedback({ draft:"已存草稿。",apply:"档案已应用。",cancel:"已取消草稿。",clear:"基础档案已清空。" }[action]);
    } catch (cause) { setFeedback(cause instanceof Error ? cause.message : "无法保存基础档案。"); }
    finally { setBusy(false); }
  }
  return <Card title="学习者基础档案">
    <Text style={styles.body}>各项均可选。应用后，导师会参考这些信息调整讲解。</Text>
    {form ? <>
      {(["age",...learnerProfileTextFields] as const).map(key => <View key={key}><Text style={styles.body}>{fieldLabels[key]}</Text><TextInput
        accessibilityLabel={fieldLabels[key]} placeholderTextColor={colors.muted}
        editable={!busy} keyboardType={key === "age" ? "numeric" : "default"} value={form[key] ?? ""}
        onChangeText={value => setForm(current => ({ ...current, [key]:value }))}
        style={{ color:colors.text, borderColor:colors.border, borderWidth:1, borderRadius:radius.sm, padding:spacing.sm }} /></View>)}
      <Action label="存草稿" secondary disabled={busy} onPress={() => void perform("draft")} />
      <Action label="应用更改" disabled={busy} onPress={() => void perform("apply")} />
      <Action label="取消" secondary disabled={busy} onPress={() => void perform("cancel")} />
      <Action label="清空档案" secondary disabled={busy} onPress={() => void perform("clear")} />
    </> : feedback ? <RetryCard message={feedback} retry={() => {setFeedback("");setAttempt(attempt+1);}} />
      : <LoadingCard label="正在读取基础档案…" />}
    {form && !!feedback && <Text accessibilityLiveRegion="polite" style={styles.body}>{feedback}</Text>}
  </Card>;
}
