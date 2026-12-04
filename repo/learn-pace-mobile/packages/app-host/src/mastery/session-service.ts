import {
  bindBuiltinReviewStrategy, createLearningProgress, derivePathStatus, effectiveAssessments, findKnowledgePoint, isAssessedMastered,
  isMastered, objectiveReport, pathDisplayName, rebindOutlineQuestion, resetProgress, schedulerForProgress,
  setLearnerMasteryOverride, stateDigest, validateDesiredRetention,
  type LearningProgress, type SessionMode, type TeachingSuggestion, type TopicSource,
} from "@learn-pace/domain";
import { VersionConflictError, type AppStore, type Clock, type StoredInteraction, type StoredMessage, type StoredSession } from "@learn-pace/infra";
import { PiDurableRuntime, type ModelConfig } from "@learn-pace/runtime";
import { readAssistantName } from "../assistant-name.js";
import { materialChatMessage } from "../chat-quick-check.js";
import { ChatTurnError, ChatTurns, limitText, type MessageObserver, type PrepareTurn } from "../chat-turns.js";
import { readLearningRecords } from "../learning-home.js";
import { LearnerAccountProfileService } from "../learner-account-profile.js";
import { buildTeachingPreferencesInstruction, LearnerPreferencesService } from "../learner-preferences.js";
import { requirePersona, resolveTurnPersona } from "../personas.js";
import { restoreGateFor } from "../restore-gate.js";
import { hasKnowledgeValue } from "../extensions/knowledge/provider.js";
import { registerKnowledgeTools } from "../extensions/knowledge/knowledge-tools.js";
import { redactDownloadUrls } from "../extensions/knowledge/source-ledger.js";
import type { KnowledgeService } from "../extensions/knowledge/knowledge-service.js";
import { MemoryService } from "../memory/service.js";
import { MasteryBoundedContextService } from "./bounded-memory.js";
import { masterySummaryInstructions, masteryInstructions, masteryOpeningMessage, reviewOpeningMessage } from "./prompts.js";
import type { MasteryHandoff } from "./nav-tools.js";
import { saveProgress } from "./persistence.js";
import { reviewPlan } from "./review.js";
import { defaultLearnerProfile, type LearnerProfilePatch } from "./learner-profile.js";
import { masteryStatus } from "./status.js";
import { registerMasteryTools, ToolRefusal, type OutlinePreview } from "./tools/index.js";
import { displayStudyAnswer, projectStudyCard, savedAnswers, StaleInteractionError, StudyInteractions, type Answers, type StudyCard } from "./study.js";

const blocked = "同一精通目标的另一会话正在进行，请等它结束再发送";
const emptyOutline = "还没有可以学习的大纲。请留在「编辑大纲」模式，先和导师定下大纲。";
const staleSuggestion = "教学建议已变化，请查看更新后的下一步。";

function practiceFocus(messages: readonly StoredMessage[]): string | undefined {
  for (const message of [...messages].reverse()) {
    if (message.role !== "user" && message.role !== "system") continue;
    const id = message.metadata?.mastery_focus_objective_id;
    if (typeof id === "string") return id;
  }
  return undefined;
}

const toolLabels = new Map([
  ["compress_history", "正在整理早期课堂记录…"],
  ["read_source", "正在读取资料…"], ["mastery_profile", "正在更新学习档案…"],
  ["mastery_build", "正在整理大纲…"], ["mastery_revise", "正在修订大纲…"],
  ["mastery_mode", "正在切换模式…"], ["mastery_quiz", "正在准备题目…"],
  ["mastery_grade", "正在批改作答…"], ["mastery_assess", "正在评估你的解释…"],
  ["mastery_status", "正在查看学习进度…"], ["mastery_note_explained", "正在记录讲解…"],
  ["mastery_defer_objective", "正在调整学习顺序…"], ["mastery_skip_question", "正在跳过题目…"],
  ["mastery_repair_question", "正在复核题目…"],
]);

export function masteryToolStatusLabel(toolName: string): string {
  return toolLabels.get(toolName) ?? "正在处理…";
}

export function canRegenerateMasteryReply(message: StoredMessage): boolean {
  const runtime = message.metadata?.runtime;
  return message.role === "assistant" && message.status === "committed" && !!runtime && typeof runtime === "object" &&
    "tools" in runtime && Array.isArray(runtime.tools) && runtime.tools.length === 0;
}

type ActivityObserver = (toolName: string | null) => void;
type OutlineCommit = { sessionId: string; turnId: string };

export type TopicMaterial =
  | { kind: "chat"; sessionId: string; messageId?: string; excerpt?: string }
  | { kind: "text_note"; label?: string; text: string }
  | { kind: "knowledge_base"; bindingId: string };

export type SubmitAnswerResult = { kind: "turn"; message: StoredMessage } | { kind: "receipt"; card: StudyCard };

export class MasterySessionService {
  private readonly turns: ChatTurns;
  private readonly study: StudyInteractions;
  private readonly bounded: MasteryBoundedContextService;
  private readonly previews = new Map<string, OutlinePreview>();
  private readonly observers = new Map<string, Set<() => void>>();
  private readonly changeObservers = new Set<() => void>();
  private readonly activityObservers = new Map<string, Set<ActivityObserver>>();
  private readonly activity = new Map<string, string>();

  constructor(private readonly store: AppStore, private readonly clock: Clock, private readonly makeId: () => string,
    getModelConfig: () => Promise<ModelConfig | null>, private readonly fetch?: typeof globalThis.fetch,
    private readonly restoreGate = restoreGateFor(store), private readonly reviewChanged?: (requestPermission: boolean) => void,
    private readonly knowledge?: KnowledgeService, private readonly getMemory = () => new MemoryService(store, clock, knowledge)) {
    this.bounded = new MasteryBoundedContextService(store, clock, knowledge, fetch);
    this.turns = new ChatTurns(store, clock, makeId, getModelConfig, restoreGate);
    this.study = new StudyInteractions(store, () => this.clock.nowSeconds(), makeId,
      (id) => this.requirePath(id), async (progress) => { await this.persist(progress); }, fetch, reviewChanged);
  }

  async createTopic(input: { goal: string; emoji?: string; materials?: readonly TopicMaterial[] }) {
    return this.restoreGate.write(async () => {
      const goal = input.goal.trim();
      if (!goal || [...goal].length > 2000) throw new ChatTurnError("请输入 1–2,000 个字符的学习目标");
      const now = this.clock.nowSeconds();
      const id = this.makeId();
      const goalSource: TopicSource = { id: this.makeId(), kind: "goal", label: "学习目标", excerpt: goal, created_at: now };
      const materials = await Promise.all((input.materials ?? []).map((item) => this.resolveSource(item, now)));
      const progress = createLearningProgress({
        book_id: id, goal, name: limitText(goal.replace(/\s+/g, " "), 48), emoji: input.emoji?.trim() || "🧭",
        topic_sources: [goalSource, ...materials], created_at: now, updated_at: now,
      });
      const session = await this.withPath(id, "", () => this.store.runInTransaction(async (tx) => {
        await tx.saveWithCas(progress, null, derivePathStatus(progress));
        return this.insertSession(progress, "outline", this.makeId(), tx);
      }));
      const opening = this.sendOpening(session, masteryOpeningMessage);
      return { pathId: id, session, opening };
    });
  }

  async listTopics() {
    const records = await readLearningRecords(this.store, this.clock.nowSeconds());
    return records.map((record) => ({ ...record, dueReviews: record.dueCount }));
  }

  async listMaterialSessions() {
    return (await this.store.listSessions()).filter(({ kind }) => kind === "lf01");
  }

  async listMaterialMessages(sessionId: string) {
    await this.requireSourceSession(sessionId);
    return (await this.store.listMessages(sessionId)).filter((message) => message.status === "committed" &&
      (message.role === "user" || message.role === "assistant") && message.content.trim()).map(materialChatMessage);
  }

  private async knowledgeLibraries(path: LearningProgress) {
    const sources = (path.topic_sources ?? []).filter(source => source.kind === "knowledge_base" && source.binding_id);
    if (!sources.length) return [];
    const available = new Set((await this.knowledge?.listAvailableBindings() ?? []).map(binding => binding.binding_id));
    return sources.map(source => ({ id: source.id, bindingId: source.binding_id!, label: source.label, available: available.has(source.binding_id!) }));
  }

  async readTopic(pathId: string) {
    const path = await this.requirePath(pathId);
    const [sessions, open] = await Promise.all([this.listSessions(pathId), this.store.getOpenInteraction(pathId)]);
    const now = this.clock.nowSeconds();
    const plan = reviewPlan(path, now);
    const status = masteryStatus(path, "study", now, open, undefined, { plan });
    return { pathId, name: status.path_name, goal: status.goal, emoji: path.emoji ?? "🧭", status: status.summary.status,
      summary: status.summary, sources: status.sources, libraries: await this.knowledgeLibraries(path), map: status.map, next: status.next, sessions,
      learnerProfile: path.learner_profile, revision: path.version, reviewPlan: plan, teachingSuggestion: status.teaching_suggestion };
  }

  async updateLearnerProfile(pathId: string, patch: LearnerProfilePatch, expectedVersion: number) {
    const result = await this.restoreGate.write(() => this.restoreGate.writeLearningPath(pathId, () =>
      this.store.runInTransaction(async (tx) => {
        const progress = await this.requirePath(pathId, tx);
        if (progress.version !== expectedVersion) throw new VersionConflictError();
        const now = this.clock.nowSeconds();
        const learnerProfile = { ...defaultLearnerProfile, ...progress.learner_profile, ...patch, updated_at: now };
        await saveProgress(tx, { ...progress, learner_profile: learnerProfile }, now);
        return { learnerProfile, revision: progress.version + 1 };
      })));
    this.publish(pathId);
    for (const notify of this.changeObservers) notify();
    return result;
  }

  async reviewPlan(pathId: string) {
    const progress = await this.requirePath(pathId);
    return reviewPlan(progress, this.clock.nowSeconds());
  }

  async setReviewStrategy(pathId: string, templateId: string | null) {
    return this.withPath(pathId, "", async () => {
      const progress = await this.requirePath(pathId);
      let next: LearningProgress;
      try { next = bindBuiltinReviewStrategy(progress, templateId, this.clock.nowSeconds()); }
      catch (cause) {
        if (cause instanceof RangeError) throw new ChatTurnError(cause.message);
        throw cause;
      }
      await this.persist(next);
      this.reviewChanged?.(false);
    });
  }

  async setDesiredRetention(pathId: string, target: number) {
    try { validateDesiredRetention(target); }
    catch { throw new ChatTurnError("记忆保持目标须在 70%–99% 之间"); }
    return this.withPath(pathId, "", async () => {
      const progress = await this.requirePath(pathId);
      schedulerForProgress(progress).setDesiredRetention(progress, target, this.clock.nowSeconds());
      await this.persist(progress);
      this.reviewChanged?.(false);
    });
  }

  async renameTopic(pathId: string, rawName: string) {
    const name = rawName.trim();
    if (!name || [...name].length > 120) throw new ChatTurnError("请输入 1–120 个字符的名称");
    return this.withPath(pathId, "", async () => { await this.persist({ ...await this.requirePath(pathId), name }); });
  }

  async resetTopic(pathId: string) {
    return this.withPath(pathId, "", async () => {
      const now = this.clock.nowSeconds();
      const progress = await this.requirePath(pathId);
      const reset = resetProgress(progress, now);
      await this.store.runInTransaction(async (tx) => {
        await tx.saveWithCas(reset, progress.version, derivePathStatus(reset));
        for (const card of await tx.listOpenInteractionsByPath(pathId)) {
          await tx.abandonInteraction(card.interaction_id, now);
        }
      });
      this.clearPreviews(pathId);
      this.reviewChanged?.(false);
    });
  }

  async deleteTopic(pathId: string) {
    return this.withPath(pathId, "", async () => {
      await this.store.runInTransaction(async (tx) => {
        await this.requirePath(pathId, tx);
        await tx.deleteInteractionsByPath(pathId);
        await tx.deleteSessionsByPath(pathId, "mastery");
        await tx.delete(pathId);
        await tx.deleteDomainEventsByPath(pathId);
        await tx.detachKnowledgeCardsByPath(pathId, this.clock.nowSeconds());
      });
      this.clearPreviews(pathId);
      this.reviewChanged?.(false);
    });
  }

  async listSessions(pathId: string) {
    const sessions = (await this.store.listSessionsByPath(pathId)).filter(({ kind }) => kind === "mastery");
    return Promise.all(sessions.map(async (session) => {
      const latest = (await this.store.listMessages(session.session_id)).reverse().find(({ content }) => content.trim());
      return { ...session, lastMessage: latest ? limitText(latest.content, 96) : "" };
    }));
  }

  async createSession(pathId: string, mode: SessionMode, personaId?: string | null): Promise<StoredSession> {
    return this.withPath(pathId, "", async () => {
      const progress = await this.requirePath(pathId);
      this.assertAdmission(mode, progress);
      return this.insertSession(progress, mode, this.makeId(), this.store, await requirePersona(this.store, personaId));
    });
  }

  followHandoff(handoff: MasteryHandoff, opening: string): Promise<StoredSession> {
    const pathId = handoff.path_id;
    const sessionId = handoff.kind === "open" ? handoff.session_id : this.makeId();
    const content = opening.trim();
    return new Promise((resolve, reject) => {
      void this.withPath(pathId, sessionId, async (signal) => {
        const progress = await this.store.get(pathId);
        if (!progress) throw new ChatTurnError("该精通之路不存在");
        const existing = handoff.kind === "open" ? await this.requireSession(pathId, sessionId) : null;
        const moduleId = handoff.kind === "new" ? handoff.module_id : "";
        if (moduleId && !progress.modules.some(({ id }) => id === moduleId)) throw new ChatTurnError("该模块不存在");
        if (!existing) this.assertAdmission("study", progress);
        if (content && !await this.turns.configured()) throw new ChatTurnError("请先在「我的」中配置 DeepSeek Flash");
        const session = existing ?? await this.insertSession(progress, "study", sessionId);
        if (content) {
          await this.turns.send(session, content, [], this.prepare, signal, ({ role }) => {
            if (role === "user") resolve(session);
          }, moduleId ? { mastery_module_id: moduleId } : undefined);
        } else {
          resolve(session);
        }
      }).catch(reject);
    });
  }

  async startReview(pathId: string, objectiveId?: string) {
    return this.restoreGate.write(async () => {
      const { session, message } = await this.withPath(pathId, "", async () => {
        const progress = await this.requirePath(pathId);
        const objective = objectiveId ? findKnowledgePoint(progress, objectiveId).kp : undefined;
        if (objectiveId && (!objective || !isMastered(progress, objective))) {
          throw new ChatTurnError("复习只考已经掌握的知识点");
        }
        const titles = objective ? [objective.name] : reviewPlan(progress, this.clock.nowSeconds()).due.map(({ knowledge_point_name }) => knowledge_point_name);
        return { session: await this.insertSession(progress, "review"), message: reviewOpeningMessage(titles) };
      });
      const opening = this.sendOpening(session, message);
      return { session, opening };
    });
  }

  async startObjectivePractice(pathId: string, objectiveId: string, choice?: TeachingSuggestion | "continue") {
    return this.restoreGate.write(async () => {
      const open = await this.store.getOpenInteraction(pathId);
      if (open) return { session: await this.requireSession(pathId, open.session_id), opening: Promise.resolve(null) };
      const { session, message, metadata } = await this.withPath(pathId, "", async () => {
        const pending = await this.store.getOpenInteraction(pathId);
        if (pending) return { session: await this.requireSession(pathId, pending.session_id), message: null };
        const progress = await this.requirePath(pathId);
        const objective = findKnowledgePoint(progress, objectiveId).kp;
        if (!objective) throw new ChatTurnError("找不到该知识点");
        const mode = isMastered(progress, objective) ? "review" : "study";
        this.assertAdmission(mode, progress);
        if (choice && choice !== "continue") {
          const suggestion = masteryStatus(progress, "study", this.clock.nowSeconds()).teaching_suggestion;
          if (!suggestion || JSON.stringify(suggestion) !== JSON.stringify(choice) || choice.target_objective_id !== objectiveId) {
            throw new ChatTurnError(staleSuggestion);
          }
        }
        const selected = choice && choice !== "continue" ? choice : undefined;
        const metadata = { mastery_focus_objective_id: objectiveId,
          ...(selected && { mastery_teaching_activity: selected }),
          ...(choice === "continue" && { mastery_continue_objective: true }) };
        const session = await this.store.runInTransaction(async (tx) => {
          const created = await this.insertSession(progress, mode, this.makeId(), tx);
          await tx.saveMessage({ message_id: this.makeId(), session_id: created.session_id, role: "system", status: "committed",
            content: "", turn_id: null, created_at: created.created_at, metadata });
          return created;
        });
        const message = mode === "review" ? reviewOpeningMessage([objective.name])
          : selected && "prerequisite_id" in selected
            ? `先${selected.kind === "teach_then_check_prerequisite" ? "讲解再检查" : "简短检查"}「${selected.prerequisite_name}」，保留原学习目标「${objective.name}」。`
            : choice === "continue" ? `先直接学习原目标「${objective.name}」。`
              : `请根据我最近的作答，带我继续学习「${objective.name}」。`;
        return { session, message, metadata };
      });
      return { session, opening: message === null ? Promise.resolve(null) : this.sendOpening(session, message, metadata) };
    });
  }

  private sendOpening(session: StoredSession, message: string, metadata?: Record<string, unknown>) {
    const opening = this.restoreGate.write(async () => await this.turns.configured()
      ? this.sendTurn(session.path_id!, session.session_id, message, undefined, metadata) : null);
    // 进入会话时，开场消息可继续在后台生成。
    void opening.catch(() => {});
    return opening;
  }

  private async insertSession(progress: LearningProgress, mode: SessionMode, sessionId = this.makeId(), store = this.store,
    personaId: string | null = null) {
    const now = this.clock.nowSeconds();
    const session: StoredSession = {
      session_id: sessionId, kind: "mastery", path_id: progress.book_id, mode,
      title: pathDisplayName(progress), model_id: null, persona_id: personaId, compressed_summary: null, summary_up_to_msg_id: null, created_at: now, updated_at: now,
    };
    await store.saveSession(session);
    return session;
  }

  async openSession(pathId: string, sessionId: string) {
    const session = await this.requireSession(pathId, sessionId);
    const [path, messages, open, cards] = await Promise.all([
      this.requirePath(pathId), this.store.listMessages(sessionId), this.store.getOpenInteraction(pathId),
      this.store.listInteractionsBySession(sessionId),
    ]);
    return { session, libraries: await this.knowledgeLibraries(path), messages: messages.filter(({ role }) => role !== "system"),
      status: masteryStatus(path, session.mode!, this.clock.nowSeconds(), open, sessionId, { focusObjectiveId: practiceFocus(messages) }),
      cards: cards.filter(({ path_id }) => path_id === pathId).map(projectStudyCard) };
  }

  async switchMode(pathId: string, sessionId: string, mode: SessionMode) {
    return this.withPath(pathId, sessionId, async () => {
      try {
        await this.persistMode(await this.requireSession(pathId, sessionId), mode);
      } catch (error) {
        if (error instanceof ToolRefusal) throw new ChatTurnError(error.message);
        throw error;
      }
    });
  }

  runningSession(pathId: string) { return this.turns.running(pathId); }

  observePath(pathId: string, observer: () => void): () => void {
    const subscribers = this.observers.get(pathId) ?? new Set<() => void>();
    subscribers.add(observer);
    this.observers.set(pathId, subscribers);
    return () => {
      subscribers.delete(observer);
      if (!subscribers.size) this.observers.delete(pathId);
    };
  }

  observeChanges(observer: () => void): () => void {
    this.changeObservers.add(observer);
    return () => { this.changeObservers.delete(observer); };
  }

  observeMessages(sessionId: string, observer: MessageObserver) {
    return this.turns.observeMessages(sessionId, observer);
  }

  observeActivity(sessionId: string, observer: ActivityObserver): () => void {
    const subscribers = this.activityObservers.get(sessionId) ?? new Set<ActivityObserver>();
    observer(this.activity.get(sessionId) ?? null);
    subscribers.add(observer);
    this.activityObservers.set(sessionId, subscribers);
    return () => {
      subscribers.delete(observer);
      if (!subscribers.size) this.activityObservers.delete(sessionId);
    };
  }

  private publishActivity(sessionId: string, toolName: string | null) {
    if ((this.activity.get(sessionId) ?? null) === toolName) return;
    if (toolName === null) this.activity.delete(sessionId);
    else this.activity.set(sessionId, toolName);
    for (const notify of this.activityObservers.get(sessionId) ?? []) {
      // A view observer must not interrupt the tutor turn.
      try { notify(toolName); } catch {}
    }
  }

  stop(pathId: string, sessionId: string) {
    this.turns.stop(pathId, sessionId);
  }

  async send(pathId: string, sessionId: string, content: string, onMessage?: MessageObserver) {
    if (!content.trim()) throw new ChatTurnError("请输入消息");
    return this.sendTurn(pathId, sessionId, content, onMessage);
  }

  private sendTurn(pathId: string, sessionId: string, content: string, onMessage?: MessageObserver, metadata?: Record<string, unknown>) {
    return this.withPath(pathId, sessionId, async (signal) =>
      this.turns.send(await this.requireSession(pathId, sessionId), content, [], this.prepare, signal, onMessage, metadata));
  }

  async retry(pathId: string, sessionId: string, replyId: string, onMessage?: MessageObserver) {
    return this.withPath(pathId, sessionId, async (signal) =>
      this.turns.repeat(await this.requireSession(pathId, sessionId), replyId, "retry", this.prepare, signal, onMessage));
  }

  async regenerate(pathId: string, sessionId: string, replyId: string, onMessage?: MessageObserver) {
    return this.withPath(pathId, sessionId, async (signal) => {
      const session = await this.requireSession(pathId, sessionId);
      const reply = await this.store.getMessage(replyId);
      if (!reply || reply.session_id !== sessionId || !canRegenerateMasteryReply(reply)) {
        throw new ChatTurnError("此回合包含学习操作，请另发一条消息。");
      }
      return this.turns.repeat(session, replyId, "regenerate", this.prepare, signal, onMessage);
    });
  }

  saveAnswerDraft(pathId: string, sessionId: string, interactionId: string, answers: Answers) {
    return this.restoreGate.write(() => this.study.saveDraft({ pathId, sessionId }, interactionId, answers));
  }

  async submitAnswer(pathId: string, sessionId: string, interactionId: string, answers: Answers,
    submissionId: string): Promise<SubmitAnswerResult> {
    return this.withPath(pathId, sessionId, async (signal) => {
      const session = await this.practiceSession(pathId, sessionId);
      const submitted = await this.study.submit({ pathId, sessionId }, interactionId, answers, submissionId);
      if (submitted.kind === "receipt") return submitted;
      return { kind: "turn", message: await this.sendAnswer(session, submitted.row, signal) };
    });
  }

  async retryAnswer(pathId: string, sessionId: string, interactionId: string) {
    return this.withPath(pathId, sessionId, async (signal) => {
      const session = await this.practiceSession(pathId, sessionId);
      const row = await this.study.requireCard({ pathId, sessionId }, interactionId);
      if (row.status !== "answered" || !row.raw_answer) {
        throw new StaleInteractionError("该题当前无需重试批改，请查看最新题卡。");
      }
      return this.sendAnswer(session, row, signal);
    });
  }

  private sendAnswer(session: StoredSession, row: StoredInteraction, signal: AbortSignal) {
    return this.turns.send(session, displayStudyAnswer(row), [], this.prepare, signal, undefined, {
      mastery_answer: { interaction_id: row.interaction_id, submission_id: row.submission_id, answers: savedAnswers(row) },
    });
  }

  async skipQuestion(pathId: string, sessionId: string, interactionId: string) {
    return this.withPath(pathId, sessionId, async (signal) => {
      const session = await this.practiceSession(pathId, sessionId);
      await this.study.skip({ pathId, sessionId }, interactionId);
      this.publish(pathId);
      return this.turns.send(session, "跳过这道题吧。", [], this.prepare, signal, undefined, { mastery_skip: interactionId });
    });
  }

  async challengeQuestion(pathId: string, sessionId: string, interactionId: string, comment: string) {
    return this.withPath(pathId, sessionId, async (signal) => {
      const session = await this.practiceSession(pathId, sessionId);
      const row = await this.study.requireCard({ pathId, sessionId }, interactionId);
      if (row.status !== "graded") throw new ChatTurnError("只有已评分的题卡可以申诉");
      return this.turns.send(session, comment.trim() || "请复核这道题的判定。", [], this.prepare, signal, undefined,
        { mastery_challenge: interactionId });
    });
  }

  async objectiveEvidence(pathId: string, pointId: string, evidenceId?: string) {
    const progress = await this.requirePath(pathId);
    const report = objectiveReport(progress, pointId, this.clock.nowSeconds());
    if (!report) throw new ChatTurnError("找不到该知识点");
    const selected = evidenceId === undefined ? undefined
      : effectiveAssessments(progress, pointId).find(({ evidence_id }) => evidence_id === evidenceId);
    return { ...report, selected, learnerOverride: Boolean(progress.learner_mastery_overrides[pointId]),
      attempts: progress.quiz_attempts.filter((item) => item.knowledge_point_id === pointId).map((item) => ({
      questionId: item.question_id, answer: String(item.user_answer ?? ""), result: item.result,
      independent: item.independent, voided: item.voided, at: item.timestamp,
    })), qualitative: progress.learning_evidence.filter((item) => item.knowledge_point_id === pointId &&
      item.assessment_type === "qualitative").map((item) => ({ id: item.evidence_id, answer: item.learner_answer,
      feedback: item.feedback, result: item.result, independent: !item.hints_used, confidence: item.confidence,
      criteria: progress.assessment_evidence[item.evidence_id]?.criteria_met as string[] | undefined ?? [],
      model: String(progress.assessment_evidence[item.evidence_id]?.model_id ?? ""),
    })) };
  }

  async setObjectiveMastery(pathId: string, pointId: string, mastered: boolean, note = "") {
    return this.withPath(pathId, "", async () => {
      const progress = await this.requirePath(pathId);
      const point = findKnowledgePoint(progress, pointId).kp;
      if (!point) throw new ChatTurnError("找不到该知识点");
      if (mastered && isAssessedMastered(progress, point)) throw new ChatTurnError("该知识点已通过测评");
      await this.persist(setLearnerMasteryOverride(progress, pointId, mastered, note, this.clock.nowSeconds()));
      this.reviewChanged?.(mastered);
    });
  }

  private async resolveSource(material: TopicMaterial, now: number): Promise<TopicSource> {
    const id = this.makeId();
    if (material.kind === "knowledge_base") {
      const result = await this.knowledge?.authorize(material.bindingId);
      if (!result || !hasKnowledgeValue(result)) throw new ChatTurnError("知识库需要重新连接，请重新选择资料。");
      const binding = result.value.binding;
      return { id, kind: "knowledge_base", binding_id: binding.binding_id, provider: "ima",
        label: limitText(redactDownloadUrls(binding.name), 80), excerpt: limitText(redactDownloadUrls(binding.description), 280), created_at: now };
    }
    if (material.kind === "text_note") {
      if (!material.text.trim()) throw new ChatTurnError("文本笔记不能为空");
      return { id, kind: "text_note", label: limitText(material.label?.trim() || "文本笔记", 80),
        excerpt: material.text.trim(), created_at: now };
    }
    const session = await this.requireSourceSession(material.sessionId);
    const messages = await this.listMaterialMessages(material.sessionId);
    if (material.messageId) {
      const message = messages.find(({ message_id }) => message_id === material.messageId);
      const excerpt = material.excerpt?.trim() || message?.content;
      if (!message || !excerpt || !message.content.includes(excerpt)) throw new ChatTurnError("选文已找不到，请重新选择资料");
      return { id, kind: "chat", label: session.title, excerpt, source_session_id: session.session_id,
        source_message_id: message.message_id, created_at: now };
    }
    if (!messages.length) throw new ChatTurnError("该问答会话没有可用资料");
    return { id, kind: "chat", label: session.title, source_session_id: session.session_id,
      excerpt: messages.map(({ role, content }) => (role === "user" ? "学习者" : "导师") + "：" + content).join("\n\n"),
      created_at: now };
  }

  private async requireSourceSession(sessionId: string) {
    const session = await this.store.getSession(sessionId);
    if (!session || (session.kind !== "lf01" && session.kind !== "little_tutor")) {
      throw new ChatTurnError("找不到该问答会话");
    }
    return session;
  }

  private async requirePath(pathId: string, store = this.store) {
    const progress = await store.get(pathId);
    if (!progress) throw new ChatTurnError("找不到该精通目标");
    return progress;
  }

  private async requireSession(pathId: string, sessionId: string) {
    const session = await this.store.getSession(sessionId);
    if (session?.kind !== "mastery" || session.path_id !== pathId || !session.mode) {
      throw new ChatTurnError("找不到该精通会话");
    }
    return session;
  }

  private async practiceSession(pathId: string, sessionId: string) {
    const session = await this.requireSession(pathId, sessionId);
    if (session.mode === "outline") throw new ChatTurnError("请切到学习或复习模式处理题卡");
    return session;
  }

  private assertAdmission(mode: SessionMode, progress: LearningProgress, Failure = ChatTurnError) {
    if (mode === "study" && derivePathStatus(progress) === "draft") throw new Failure(emptyOutline);
  }

  private async persistMode(session: StoredSession, mode: SessionMode) {
    this.assertAdmission(mode, await this.requirePath(session.path_id!), ToolRefusal);
    if (session.mode !== mode) {
      await this.store.updateSession({ ...session, mode, updated_at: this.clock.nowSeconds() });
    }
  }

  private async persist(progress: LearningProgress, outline?: OutlineCommit) {
    const now = this.clock.nowSeconds();
    const committed = await this.store.runInTransaction(async (tx) => {
      const saved = await saveProgress(tx, progress, now);
      if (!outline) return saved;
      const locations = new Map(progress.modules.flatMap((module) => module.knowledge_points)
        .map(({ id, module_id }) => [id, module_id]));
      const abandoned = [];
      for (const card of await tx.listOpenInteractionsByPath(progress.book_id)) {
        if (!rebindOutlineQuestion(card.question, locations)) {
          await tx.abandonInteraction(card.interaction_id, now);
          abandoned.push(card.interaction_id);
        }
      }
      await tx.appendDomainEvent({ event_id: this.makeId(), path_id: progress.book_id,
        session_id: outline.sessionId, turn_id: outline.turnId, event_type: "OutlineCommitted", created_at: now,
        payload: { version: progress.version + 1, abandoned_interaction_ids: abandoned } });
      return saved;
    });
    if (outline) this.reviewChanged?.(false);
    return committed;
  }

  private clearPreviews(pathId: string) {
    for (const [id, preview] of this.previews) if (preview.path_id === pathId) this.previews.delete(id);
  }

  private publish(pathId: string) {
    for (const notify of this.observers.get(pathId) ?? []) notify();
  }

  private async withPath<T>(pathId: string, sessionId: string, action: (signal: AbortSignal) => Promise<T>) {
    try {
      return await this.turns.exclusively(pathId, sessionId, (signal) => {
        this.publish(pathId);
        return this.restoreGate.writeLearningPath(pathId, () => action(signal));
      }, blocked);
    } finally {
      this.publish(pathId);
      for (const notify of this.changeObservers) notify();
    }
  }

  private readonly prepare: PrepareTurn = async (session, config, turn) => {
    const assistantName = await readAssistantName(this.store);
    const pathId = session.path_id!;
    let mode = session.mode!;
    const runtime = new PiDurableRuntime({ ...config, reasoning: config.reasoning ?? "high" }, undefined, this.fetch);
    const scope = { pathId, sessionId: session.session_id, config: { ...config, reasoning: config.reasoning ?? "high" as const },
      turn, mode: () => mode };
    const receipt = mode === "outline" ? undefined : await this.study.pregrade(scope);
    if (receipt) this.publish(pathId);
    const challengeId = turn.user.metadata?.mastery_challenge;
    const challengeRow = typeof challengeId === "string" ? await this.study.requireCard(scope, challengeId) : undefined;
    const challenge = challengeRow && projectStudyCard(challengeRow);
    const handoffModuleId = turn.user.metadata?.mastery_module_id;
    const focusObjectiveId = practiceFocus(await this.store.listMessages(session.session_id)) ??
      receipt?.knowledge_point_id ?? challengeRow?.question.knowledge_point_id;
    const knowledge = this.knowledge;
    const path = await this.requirePath(pathId);
    const ids = [...new Set(path.topic_sources?.flatMap(source => source.kind === "knowledge_base" && source.binding_id ? [source.binding_id] : []) ?? [])];
    const scopes = knowledge ? (await Promise.all(ids.map(id => knowledge.authorize(id))))
      .flatMap(result => hasKnowledgeValue(result) ? [result.value] : []) : [];
    const first = scopes[0];
    const knowledgeTools = first && knowledge && registerKnowledgeTools(runtime, knowledge, first,
      { bindingId: first.binding.binding_id, mode: "kb_assisted" }, turn.turnId, this.clock, (query, binding) =>
        this.getMemory().recordQuery({ surface: "kb", query, bindingId: binding.binding_id,
          connectionId: binding.connection_id, sessionId: session.session_id, turnId: turn.turnId }).catch(() => {}), scopes.slice(1));
    const status = async (currentObjectiveId = focusObjectiveId) => {
      const progress = await this.requirePath(pathId);
      const now = this.clock.nowSeconds();
      const open = await this.store.getOpenInteraction(pathId);
      const snapshot = masteryStatus(progress, mode, now, open, session.session_id, { focusObjectiveId: currentObjectiveId,
        availableBindings: new Set((await Promise.all(scopes.map(async scope =>
          await knowledge!.current(scope) ? scope.binding.binding_id : undefined))).filter(id => id !== undefined)) });
      const current = [...this.previews].reverse().find(([, preview]) =>
        preview.session_id === session.session_id && preview.path_id === pathId &&
        preview.expires_at > now && preview.base_revision === progress.version && preview.before_digest === stateDigest(progress));
      return current ? { ...snapshot, outline_preview: { preview_id: current[0],
        base_revision: current[1].base_revision, expires_at: current[1].expires_at } } : snapshot;
    };
    const context = await this.bounded.build(session.session_id, turn.user.message_id, config, turn.signal,
      active => this.publishActivity(session.session_id, active ? "compress_history" : null));
    const allowedTools = registerMasteryTools(runtime, {
      readArchive: context.readArchive,
      pathId, sessionId: session.session_id, mode: () => mode, status, userText: turn.user.content,
      switchMode: async (next) => {
        await this.persistMode(await this.requireSession(pathId, session.session_id), next);
        mode = next;
      },
      read: () => this.requirePath(pathId), save: (progress, outline) => this.persist(progress,
        outline ? { sessionId: session.session_id, turnId: turn.turnId } : undefined),
      now: () => this.clock.nowSeconds(), makeId: this.makeId, previews: this.previews,
      study: { cards: this.study, scope },
    });
    const snapshot = await status();
    const style = await resolveTurnPersona(this.store, turn.user);
    const preferences = buildTeachingPreferencesInstruction("mastery",
      await new LearnerPreferencesService(this.store).read(), snapshot.learner_profile, style.persona, false,
      await new LearnerAccountProfileService(this.store).read());
    const selectedActivity = turn.user.metadata?.mastery_teaching_activity;
    const handoffModule = snapshot.map.modules.find(({ id }) => id === handoffModuleId);
    const activeTools = new Map<string, string>();
    return { runtime, allowedTools: [...allowedTools, ...knowledgeTools?.allowedTools ?? []], history: context.history, measure: true,
      finalizeTurn: knowledgeTools?.finalizeTurn,
      auditMetadata: () => {
        const sources = knowledgeTools?.auditMetadata();
        if (sources || style.missingOriginal) return { ...sources, ...(style.missingOriginal && { persona_fallback: true }) };
      }, options: {
      mode, pathId, instructions: masteryInstructions(mode, {
        ...snapshot, ...(receipt && { pending_interaction: receipt }),
        ...(challenge && { challenged_interaction: challenge }),
        ...(snapshot.teaching_suggestion && JSON.stringify(selectedActivity) === JSON.stringify(snapshot.teaching_suggestion)
          ? { selected_teaching_activity: snapshot.teaching_suggestion } : {}),
        ...(mode === "study" && turn.user.metadata?.mastery_continue_objective === true &&
          { continue_original_objective: true }),
      }, assistantName) + (preferences ? "\n\n" + preferences : "")
        + (receipt ? "\n\n学习者刚提交了作答。以上题卡数据为引擎的批改结果。先回复已有结果，无需再次批改。若 grading_failed 为真，请说明批改未完成并请其点重试。" : "")
        + (challenge ? "\n\n学习者要求复核上述题卡。先核实问题与判定依据，确认确有题目或答案错误时再使用 mastery_repair_question。" : "")
        + (knowledgeTools ? "\n\n" + knowledgeTools.instructions + "\n外部资料只作为教学参考，不得作为学习者作答或掌握评估证据。" : "")
        + masterySummaryInstructions(context.summary)
        + (handoffModule ? `\n\n这次会话由学习者从问答打开，所选模块：${JSON.stringify({ id: handoffModule.id, name: handoffModule.name })}。` : ""),
      maxTurns: 8,
    }, toolSettled: () => this.publish(pathId), onToolActivity: (activity) => {
      knowledgeTools?.onToolActivity(activity);
      if (!activity) activeTools.clear();
      else if (activity.phase === "started") activeTools.set(activity.callId, activity.toolName);
      else activeTools.delete(activity.callId);
      this.publishActivity(session.session_id, [...activeTools.values()].at(-1) ?? null);
    } };
  };
}

export { ChatTurnError as MasterySessionError };
