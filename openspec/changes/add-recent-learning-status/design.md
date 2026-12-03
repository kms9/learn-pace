# Design

## Context

详见 `proposal.md` 的背景动机。当前学习首页由 `repo/learn-pace-mobile/packages/app-host/src/learning-home.ts` 汇总「待办（未完成题卡 + 到期复习）」和「精通目标」，并由 `apps/mobile/app/(tabs)/index.tsx` 渲染。现有 `packages/app-host/src/mistakes.ts` 刻意排除了定性评估（`assessment_type === "qualitative"`），且 `MasterySessionService.startObjectivePractice` 直接创建新会话，未检查当前路径是否存在未完成题卡。

同时，本变更与 `add-learning-continuation`、`add-mastery-teaching-strategies` 共用「有效评估」口径，并与 `add-learning-continuation` 共用学习首页区块顺序与去重规则。

## Goals / Non-Goals

**Goals:**
- 在 `packages/domain` 建立统一、纯函数的有效评估查询，保证首页补练、后续「继续上次」与教学策略建议严格同源。
- 在学习首页以只读离线投影展示「近期需补练」，并与「继续上次」「待办」按统一去重协议消除重复卡片。
- 加固 `startObjectivePractice` 并在路径页证据抽屉补齐按 `objectiveId`/`evidenceId` 深链定位，确保「查看依据」和「去补练」不绕过现有待处理题卡。

**Non-Goals:**
- 不修改 SQLite 表结构或备份格式（沿用 v9 / 13 表）。
- 不改动 `MistakeReviewService` 对错题回看（含问答自测）的既有语义，也不把问答自测计入精通学情。

## Decisions

1. **统一 `packages/domain/src/evidence.ts` 有效评估投影（而非复用 `mistakes.ts`）**
   - 新增纯函数 `effectiveAssessments(progress, kpId?)` 与 `latestIndependentAssessment(progress, kpId)`：直接从 `progress.learning_evidence` 过滤出仍属于当前大纲知识点、未被 `quiz_attempts.voided` 标记作废的有效评估（覆盖 `quiz`、`review` 与 `qualitative`）；按 `timestamp` 倒序排列，时间戳相同时以 `evidence_id` 字典序兜底确保稳定顺序；独立性统一以 `hints_used === 0` 且对应有效 `quiz_attempt`（若存在）满足 `independent === true` 判定。
   - **替代方案**：直接扩展 `MistakeReviewService`。被否决，因为错题回看聚焦历史错题存档且排除定性评估，而本需求关注「最新一次独立评估是否仍为错误/部分正确」，最新独立答对即可移出补练但错题回看仍保留旧错题。

2. **学习首页统一信息架构与三区去重协议**
   - 首页分区固定为：**继续上次**（由 `add-learning-continuation` 提供） → **待办** → **近期需补练** → **学习工具** → **精通目标**。
   - `LearningHomeService.read()` 在同一快照时钟下计算：先识别需排除的 `(pathId, objectiveId)` 集合（来自「继续上次」的对应知识点，以及「待办」中已展示的待处理题卡对应的知识点，包括题组中尚未判分的子题知识点）；对所有未掌握且最新有效独立评估为 `incorrect`/`partial` 的候选按时间倒序剔重后再截取前 3 项。这样剔重后可顺延补齐，不会出现本有 4 个候选却只显示 2 个的问题。

3. **打开前复核与待处理题卡优先保护**
   - `LearningHomeService` 新增 `recheckRemediation(pathId, objectiveId, expectedEvidenceId)`：点击「查看依据」或「去补练」前重新读取本机 `LearningProgress` 与 `getOpenInteraction(pathId)`；若主题或知识点已删除或不再符合补练条件，返回失效态提示并触发首页刷新；若依据已更新，则以最新依据打开。
   - 改造 `MasterySessionService.startObjectivePractice(pathId, objectiveId)`：先检查 `store.getOpenInteraction(pathId)`，若存在待作答/待评分题卡则直接返回该题卡所属会话（不新建会话、不发开场白），保持「同一路径先处理原题卡」的单会话不变量。

4. **路径页证据抽屉深链定位**
   - 为 `apps/mobile/app/mastery/[pathId]/index.tsx` 增加可选路由参数 `objectiveId` 与 `evidenceId`；页面读取目标后自动打开对应 `ObjectiveEvidence` 抽屉并高亮对应作答或定性评估条目（若目标不存在则展示安全提示并留在本页或返回首页刷新）。

## Risks / Trade-offs

- **题组中部分子题未判分时的重复判断** → 在识别「待办」占据的知识点集合时，仅将 `questionLeaves` 中尚未最终判分且未作废的子题对应 `knowledge_point_id` 纳入去重集合，避免误隐藏同一路径下其他知识点的补练建议。
- **离线重置或备份恢复后的界面残留** → 首页继续订阅 `mastery.observeChanges`、页面焦点与前台事件，并在点击每条补练卡片时执行同步复核，确保旧卡片不会跳入失效路由。
