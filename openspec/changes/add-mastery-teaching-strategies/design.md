# Design

## Context

详见 `proposal.md` 的背景动机。当前 `repo/learn-pace-mobile/packages/domain/src/policy.ts` 中的 `nextObjective` 严格按 DeepTutor 优先级决定下一步动作（`answer_pending` > `review` > 按模块顺序首个未掌握且未延期知识点 > 已延期回退），且不强制阻塞先修。`packages/app-host/src/mastery/status.ts` 将 `next` 装配到每轮导师状态快照和路径页投影中。

现状存在两处缺口：(1) 缺少基于最新有效评估与直接先修关系的结构化教学建议；(2) `MasterySessionService.startObjectivePractice` 仅将知识点名称拼进开场白文本，未把目标 `knowledge_point_id` 结构化传递给 `masteryStatus`；(3) 改判、作废或切模式后未主动回流最新建议。

## Goals / Non-Goals

**Goals:**
- 在 `packages/domain` 实现纯函数 `deriveTeachingSuggestion`，与 `nextObjective` 共享同一份状态与时钟，保证路径页「下一步」和导师每轮快照完全一致。
- 补齐定向练习会话的目标聚焦传递，让导师针对用户选定知识点 B 获取建议的同时保留路径全局下一目标 A。
- 在同轮改判、作废、评分或模式切换后，通过工具返回与重读机制把最新建议及时提供给导师。

**Non-Goals:**
- 不修改 `nextObjective` 的目标选取优先级、不新增强制入门测验或提示按钮、不修改掌握门槛与复习调度算法。
- 不变更 SQLite 表结构或备份格式（沿用 v9 / 13 表）。

## Decisions

1. **领域层纯函数 `packages/domain/src/teaching-strategy.ts`**
   - 复用 `add-recent-learning-status` 抽取的 `packages/domain/src/evidence.ts` 有效评估查询（若本变更独立先做，则同路径先行引入该 helper）。
   - 定义 `deriveTeachingSuggestion(progress, options: { now, next, focusObjectiveId? }): TeachingSuggestion | null`：
     - **优先级闸门**：若 `next.action === "answer_pending"` 或 `next.action === "complete"`，或非定向模式下 `next.action === "review"`，不覆盖既有主动作（返回 `null` 或仅透传既有动作语义，沿用原待答题卡/到期复习入口）。
     - **聚焦对象**：定向练习时以有效且允许在当前模式练习的 `focusObjectiveId` 为准，否则取 `next.knowledge_point_id`。若对象已掌握，则返回 `null`（复习模式只接纳已掌握目标，不输出学习补救建议）。
     - **分支 A（未测目标 + 未知直接先修）**：当聚焦对象无有效评估，按大纲顺序查找第一个满足 `!isMastered(progress, prereq)` 且无有效独立评估的直接先修 `prereq`（自报掌握视为已达标，不触发探查）。输出 `kind: "prerequisite_check"`（若 `learner_profile.teaching_strategy === "teach_first"` 且该先修未讲解则输出 `kind: "teach_then_check_prerequisite"`），携带 `prerequisite_id` 与原 `target_objective_id`，明确标示「确认基础、保留原目标」。
     - **分支 B（已有有效评估的未掌握目标）**：按最新有效评估选择：
       - `incorrect` / `partial`：`concept` / `design` → `contrast_clarify`（对比、反例或比较方案澄清）；`procedure` → `worked_step`（示范关键步骤再练）；`memory` → `targeted_recall`（针对遗漏项练习）。
       - `correct` 且为辅助作答（`hints_used > 0`），或独立 `correct` 但仍未通过掌握门槛 → `independent_variant`（既有题型下独立完成新任务确认）。
     - **依据摘录**：优先取最新有效评估的 `feedback` 首句/摘要（限长截断），若反馈为空或不足以定位错因则回退为结构化中性说明（如「最近一次作答有误，建议先补练」）。

2. **定向练习聚焦目标的结构化传递**
   - 在 `MasterySessionService.startObjectivePractice` 发送开场消息时，向用户消息 `metadata` 写入 `mastery_focus_objective_id: objectiveId`（零 Schema 变更，复用现有 `messages.metadata` 机制，与 `mastery_module_id` 一致）。
   - `openSession` 与 `prepare` 读取会话中最近一条声明了 `mastery_focus_objective_id` 的用户消息（仅当该知识点仍在当前大纲且符合当前模式范围时生效；若该点已达标或会话切换为通用复习则自动回退到全局 `next`），并将其传给 `masteryStatus` 计算 `teaching_suggestion`，同时保持 `snapshot.next` 为路径全局下一目标。

3. **同轮状态刷新与工具回流**
   - `prepare` 中 `pregrade` 落盘后再调用 `status()`，确保提交题卡后的首轮导师立即可见新评分对应的 `teaching_suggestion`。
   - `mastery_repair_question`（`void`/`correct`）、`mastery_grade`、`mastery_assess` 与 `mastery_mode` 在成功执行后，在工具返回 JSON 中附带最新的 `next` 与 `teaching_suggestion`（由 `host.status()` 重新计算），避免模型因漏调 `mastery_status` 而沿用旧错答建议。

4. **路径详情页「下一步」展示与点击前复核**
   - `readTopic` 返回 `teachingSuggestion`；路径页「下一步」卡片沿用 `answer_pending` / `review` 主入口，在学习建议生效时显示建议活动、关联知识点与一句具体依据。
   - 评估依据点击直接打开该知识点的 `ObjectiveEvidence` 抽屉；先修依据点击可查看该先修知识点详情或通过定向入口进入短检查，同时保留「继续原目标」按钮。
   - 点击任何建议入口前重新读取 `readTopic` 校验目标与依据是否仍有效；若已变更则就地刷新展示新建议而不开启失效会话。

## Risks / Trade-offs

- **模型过度刚性或忽略学习者临场要求** → 在学习模式提示词中明确 `teaching_suggestion` 是基于已保存证据的默认推荐，用户明确提出其他当前模式允许的活动时可响应，但不得把未保存证据当作已测结论。
- **题组混合知识点状态** → 依赖 `evidence.ts` 按小题叶子 `knowledge_point_id` 独立过滤已最终评分且未作废的证据，未判分子题不生成错答建议。
- **与偏好/Persona 共存** → 提示词中将「教学活动（做什么，来自 `teaching_suggestion`）」与「表达偏好/回答风格（怎么说，来自 `learner-preferences` / `response-personas`）」分块注入，避免概念混叠。
