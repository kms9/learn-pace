import { defaultLearnerProfile, profileTextFields, type LearnerProfileFields, type LearnerProfilePatch,
  type MasterySessionService } from "@learn-pace/app-host";
import type { LearnerProfile } from "@learn-pace/domain";
import { VersionConflictError } from "@learn-pace/infra";
import { useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { colors, spacing } from "../../theme";
import { ChatAction, ChatSheet } from "../chat-controls";
import { MessageContent } from "../MessageContent";
import { Action, Card, styles } from "../Shell";

export type Evidence = Awaited<ReturnType<MasterySessionService["objectiveEvidence"]>>;
const types = { memory: "记忆", concept: "概念", procedure: "程序", design: "设计" };
const states = { new: "未学", learning: "学习中", mastered: "已掌握" };
const grades = { correct: "正确", partial: "部分正确", incorrect: "错误" };
const errors = { structural: "结构", deviation: "偏差", application: "应用", metacognitive: "元认知" };
const errorStates = { active: "待纠正", retrying: "重试中", review: "复习中", graduated: "已结业" };
const percent = (value: number) => Math.round(value * 100) + "%";

export function ObjectiveEvidence({ evidence, selectedEvidenceId, loadingError, close, busy, setMastery }: {
  evidence?: Evidence;
  selectedEvidenceId?: string;
  loadingError?: string;
  close: () => void;
  busy: boolean;
  setMastery: (mastered: boolean, note?: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState("");
  const selfReported = evidence?.learnerOverride;
  const hasEvidence = evidence && (evidence.attempts.length || evidence.qualitative.length ||
    evidence.errors.length || evidence.explained || evidence.review);
  return <ChatSheet title={evidence?.name ?? "知识点证据"} close={close}>
    <ScrollView style={local.scroll} contentContainerStyle={local.body} keyboardShouldPersistTaps="handled">
      {!evidence && !loadingError && <Text style={styles.body}>正在读取证据…</Text>}
      {evidence && <>
        {evidence.selected ? <Card title="补练依据">
          <Text style={styles.heading}>{evidence.selected.assessment_type === "qualitative" ? "定性评估" : "题卡作答"} · {grades[evidence.selected.result]}</Text>
          <Text style={styles.body}>{new Date(evidence.selected.timestamp * 1_000).toLocaleString("zh-CN")}</Text>
          <Text selectable style={styles.body}>{evidence.selected.learner_answer || "空答"}</Text>
          {!!evidence.selected.feedback && <MessageContent content={evidence.selected.feedback} />}
        </Card> : selectedEvidenceId !== undefined &&
          <Text accessibilityRole="alert" style={local.error}>学习记录已变化，原评估已不可用。</Text>}
        <Text style={styles.body}>{types[evidence.type]} · {states[evidence.status]}
          {evidence.mastery_source === "system" ? " · 测评通过" : evidence.mastery_source === "learner" ? " · 由你确认" : ""}</Text>
        <Text style={styles.heading}>{`当前得分 ${percent(evidence.mastery)} · 门槛 ${percent(evidence.threshold)}`}</Text>
        {!hasEvidence && <Text style={styles.body}>还没有这个知识点的学习证据。</Text>}
        {evidence.attempts.length > 0 && <Card title="作答记录">
          {evidence.attempts.map((attempt, index) => <View key={attempt.questionId + "-" + index} style={local.entry}>
            <Text style={styles.body}>{attempt.voided ? "已作废" : grades[attempt.result]} · {attempt.independent ? "独立作答" : "辅助作答"}</Text>
            <Text selectable style={styles.body}>{attempt.answer || "空答"}</Text>
          </View>)}
        </Card>}
        {evidence.qualitative.length > 0 && <Card title="定性评估">
          {evidence.qualitative.map((item) => <View key={item.id} style={local.entry}>
            <Text style={styles.body}>{grades[item.result]} · {item.independent ? "独立作答" : "辅助作答"}
              {item.model ? " · " + item.model : ""}</Text>
            <Text selectable style={styles.body}>{item.answer}</Text>
            <MessageContent content={item.feedback} />
            {item.criteria.length > 0 && <Text style={styles.body}>满足的标准 · {item.criteria.join("、")}</Text>}
          </View>)}
        </Card>}
        {evidence.errors.length > 0 && <Card title="错因记录">
          {evidence.errors.map((item) => <View key={item.id} style={local.entry}>
            <Text style={styles.body}>{errors[item.error_type]} · {errorStates[item.status]}</Text>
            {!!item.self_attribution && <Text style={styles.body}>{item.self_attribution}</Text>}
          </View>)}
        </Card>}
        {evidence.explained && <Card title="讲解记录">
          {typeof evidence.explained.summary === "string" && <Text style={styles.body}>{evidence.explained.summary}</Text>}
          {typeof evidence.explained.explanation_quote === "string" &&
            <MessageContent content={evidence.explained.explanation_quote} />}
        </Card>}
        {evidence.review && <Card title="复习摘要">
          {evidence.review.due_at !== null &&
            <Text style={styles.body}>下次复习 · {new Date(evidence.review.due_at * 1000).toLocaleString("zh-CN")}</Text>}
          <Text style={styles.body}>预计回忆率 · {percent(evidence.review.retrievability)}</Text>
          <Text style={styles.body}>复习失误 · {evidence.review.lapse_count} 次</Text>
        </Card>}
        {selfReported ? <Card title="由你确认">
          <Text style={styles.body}>已由你标记为掌握；测评证据保持不变。</Text>
          {!!evidence.override_note && <Text style={styles.body}>{evidence.override_note}</Text>}
          <ChatAction label="回到正常测评" disabled={busy} onPress={() => { setEditing(false); setMastery(false); }} />
        </Card> : !evidence.assessed_mastered && (editing ? <Card>
          <TextInput accessibilityLabel="可选：为什么跳过这一项？" placeholder="可选：为什么跳过这一项？"
            placeholderTextColor={colors.muted} multiline value={note} style={local.input}
            onChangeText={(value) => setNote([...value].slice(0, 500).join(""))} />
          <ChatAction label="确认已掌握" primary disabled={busy} onPress={() => setMastery(true, note)} />
          <ChatAction label="取消" onPress={() => setEditing(false)} />
        </Card> : <ChatAction label="我已经掌握，直接放行" disabled={busy} onPress={() => setEditing(true)} />)}
      </>}
      {loadingError && <Text accessibilityRole="alert" style={local.error}>{loadingError}</Text>}
    </ScrollView>
  </ChatSheet>;
}

const profileLabels = { prior_knowledge: "已有基础", target_level: "目标程度", time_budget: "可投入时间",
  preferences: "学习偏好", notes: "备注" };
const orderLabel = (value: LearnerProfileFields["teaching_strategy"]) =>
  value === "teach_first" ? "先讲解，再检查理解" : "先探查，再安排讲解";

type ProfileEditor = { base: LearnerProfileFields; draft: LearnerProfileFields; revision: number };

function profileChanges({ base, draft }: ProfileEditor): LearnerProfilePatch {
  const patch: LearnerProfilePatch = {};
  for (const field of profileTextFields) {
    if (draft[field] !== base[field]) patch[field] = draft[field].trim();
  }
  if (draft.teaching_strategy !== base.teaching_strategy) patch.teaching_strategy = draft.teaching_strategy;
  return patch;
}

export function LearnerProfileCard({ profile, revision, save, readLatest }: {
  profile?: LearnerProfile | null;
  revision: number;
  save: (patch: LearnerProfilePatch, revision: number) => Promise<void>;
  readLatest: () => Promise<{ learnerProfile?: LearnerProfile | null; revision: number }>;
}) {
  const [editor, setEditor] = useState<ProfileEditor>();
  const [conflict, setConflict] = useState<LearnerProfileFields>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const saved = { ...defaultLearnerProfile, ...profile };
  const patch = editor ? profileChanges(editor) : {};

  async function commit(current: ProfileEditor) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(undefined);
    setConflict(undefined);
    try {
      await save(profileChanges(current), current.revision);
      setEditor(undefined);
    } catch (cause) {
      if (cause instanceof VersionConflictError) {
        try {
          const latest = await readLatest();
          const base = { ...defaultLearnerProfile, ...latest.learnerProfile };
          setConflict(base);
          setEditor({ base, revision: latest.revision, draft: { ...base, ...profileChanges(current) } });
        } catch {
          setError("档案已更新，无法读取新版本。草稿已保留。");
        }
      } else {
        setError("无法保存学习档案，请重试。");
      }
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <Card title="学习档案">
    {editor ? <>
      {profileTextFields.map((field) => <View key={field} style={local.entry}>
        <Text style={styles.heading}>{profileLabels[field]}</Text>
        <TextInput accessibilityLabel={profileLabels[field]} value={editor.draft[field]} editable={!busy} multiline
          style={local.input} onChangeText={(text) => setEditor({ ...editor, draft: { ...editor.draft, [field]: text } })} />
        {!!editor.draft[field] && <ChatAction label={`清除${profileLabels[field]}`} disabled={busy}
          onPress={() => setEditor({ ...editor, draft: { ...editor.draft, [field]: "" } })} />}
      </View>)}
      <Text style={styles.heading}>教学顺序 · {orderLabel(editor.draft.teaching_strategy)}</Text>
      <ChatAction label="先讲解，再检查理解" disabled={busy}
        onPress={() => setEditor({ ...editor, draft: { ...editor.draft, teaching_strategy: "teach_first" } })} />
      <ChatAction label="恢复默认教学顺序" disabled={busy}
        onPress={() => setEditor({ ...editor, draft: { ...editor.draft, teaching_strategy: "probe_first" } })} />
      {conflict && <View style={local.entry}>
        <Text accessibilityRole="alert" style={local.error}>档案已有新版本。草稿已保留，请核对已提交的内容再保存。</Text>
        {profileTextFields.map((field) => <Text key={field} style={styles.body}>{profileLabels[field]} · {conflict[field] || "未填写"}</Text>)}
        <Text style={styles.body}>教学顺序 · {orderLabel(conflict.teaching_strategy)}</Text>
      </View>}
      <Action label="保存档案" disabled={busy || !Object.keys(patch).length} onPress={() => { void commit(editor); }} />
      <Action label="取消" secondary disabled={busy} onPress={() => { setEditor(undefined); setConflict(undefined); setError(undefined); }} />
    </> : <>
      {profile && profileTextFields.filter((field) => saved[field]).map((field) =>
        <Text key={field} style={styles.body}>{profileLabels[field]} · {saved[field]}</Text>)}
      <Text style={styles.body}>{profile ? orderLabel(saved.teaching_strategy) : "还没有保存学习档案。"}</Text>
      <Action label={profile ? "编辑档案" : "填写档案"} secondary
        onPress={() => setEditor({ base: saved, draft: saved, revision })} />
    </>}
    {error && <Text accessibilityRole="alert" style={local.error}>{error}</Text>}
  </Card>;
}

const local = StyleSheet.create({
  scroll: { flexGrow: 0 },
  body: { paddingBottom: spacing.md, gap: spacing.sm },
  entry: { gap: spacing.xs, paddingBottom: spacing.xs },
  input: { color: colors.text, borderColor: colors.border, borderWidth: 1, padding: spacing.sm, borderRadius: 10,
    minHeight: 70, textAlignVertical: "top", fontSize: 16 },
  error: { color: colors.danger },
});
