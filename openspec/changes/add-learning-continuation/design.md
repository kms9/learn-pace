# Design

## Context

详见 `proposal.md` 的背景动机。学习首页当前在 `repo/learn-pace-mobile/packages/app-host/src/learning-home.ts` 汇总「待办」和「精通目标」；普通问答由 `packages/app-host/src/lf01-chat.ts` 与 `chat-turns.ts` 驱动，支持在用户消息 `metadata` 中保存结构化附件（`quotes`、`skill_selection`、`knowledge_selection`）并借助 `parentTranscript` 保证小老师上下文隔离。

本变更与 `add-recent-learning-status` 共享 `packages/domain/src/evidence.ts` 和学习首页三区去重协议，且所有交接数据从本机现有表实时投影，不引入独立日志表。

## Goals / Non-Goals

**Goals:**
- 实时投影最近一条可打开原会话的精通活动作为「继续上次」，并与学习首页的「待办」和「近期需补练」彻底去重。
- 为普通问答提供可选、可见、可移除、可回看来源的单条交接引用，并在发送、重试、重新生成和点击来源时做一致性复核。
- 严格保证后续多轮历史和 Dito 小老师不会继承或重放交接引用。

**Non-Goals:**
- 不新增数据库表或修改 Schema（沿用 v9 / 13 表）。
- 不把纯大纲维护（改名、编辑资料）或未作答讲解记录计入「继续上次」。
- 不实现自动隐式续接或跨场景评分入账。

## Decisions

1. **可接续活动的统一选举算法（`packages/app-host/src/learning-continuation.ts`）**
   - 扫描全部有效精通路径及可打开的 `kind === "mastery"` 会话，仅收集两类真实学习事件：
     1. `interactions` 中状态为 `awaiting_input` 或 `answered` 的未完成题卡（事件时间取 `interaction.updated_at`）；
     2. 通过 `packages/domain/src/evidence.ts` 查得的最新有效已提交评估（覆盖 `quiz`/`review`/`qualitative`，事件时间取 `evidence.timestamp`），要求 `evidence.session_id` 对应会话在本机存在。
   - 按事件时间倒序排列，时间相同时以确定性顺序（未完成题卡优先于已提交评估，再按 `pathId` / `sessionId` / `recordId` 字典序）取首项。
   - 生成结构化只读 `LearningContinuation`：`{ pathId, pathName, sessionId, objectiveId, objectiveName, kind: "awaiting_input" | "answered" | "assessment", interactionId?, evidenceId?, occurredAt, statusLabel, nextActionSummary, fingerprint }`，其中 `fingerprint` 由路径、知识点、会话与预览字段（状态/评估结果/下一步摘要）规范化哈希生成，用于快速检测改判或状态变化。

2. **学习首页三区去重协议（`learning-home.ts`）**
   - `LearningHomeService.read()` 返回 `{ continuation, attention, remediation, records }`：
     - 若 `continuation` 存在且 `kind` 为 `awaiting_input` 或 `answered`，从 `attention`（待办）中排除该 `(pathId, sessionId)` 对应的待处理题卡项（若 `attention` 扣除后为空，首页隐藏「待办」）；
     - 若 `continuation` 存在，从 `remediation`（近期需补练）候选中排除 `(continuation.pathId, continuation.objectiveId)`，再与「待办」待处理题卡去重后截取前 3 项。
   - 如此保证首页顶部永远只呈现最相关的一条「继续上次」，绝不与「待办」或「近期需补练」出现重复卡片。

3. **普通问答显式交接引用与零泄漏注入（`lf01-chat.ts` & `chat-turns.ts`）**
   - 用户在普通问答输入框点击「接续最近学习」后预览当前 `LearningContinuation`，确认附带时作为草稿附件，发送时写入该条 `user` 消息的 `metadata.learning_continuation`（仅包含来源标识、`fingerprint` 与用户已预览的 4 个只读字段：主题名、知识点名、最近评估/待处理状态、可用下一步）。
   - **绝不拼入 `user.content`，绝不进入 `boundedHistory` 或 `parentTranscript`**：在 `Lf01ChatService.prepare()` 中仅读取**当前这轮 `turn.user.metadata.learning_continuation`**，格式化为只读背景数据块附加到当轮 `instructions`（与选文/知识库边界一致），从而自动满足：
     - 后续新回合不会重放该引用（即便已失效）；
     - Dito 小老师基于 `parentTranscript` 读取父会话，天然不会继承 `learning_continuation`。

4. **发送、重试、重新生成与点击来源的统一复核**
   - 提供 `validateContinuation(ref)`：重新读取当前本机路径、知识点、会话与对应 `interaction`/`evidence`，重算 `LearningContinuation` 与 `fingerprint`：
     - 路径/知识点/会话不存在、主题已重置、或原记录被作废 → 返回 `{ status: "invalid", reason }`；
     - 记录仍有效但 `fingerprint` 变化（例如错答被改判为正确、待答题卡已评分） → 返回 `{ status: "changed", updated }`；
     - 一致 → 返回 `{ status: "valid", current }`。
   - 首次发送（`send`/`sendNew`）前复核：若 `invalid`/`changed`，抛出带结构化载荷的 `ContinuationStaleError`（不丢失用户草稿），由 UI 弹出提示供用户「移除引用后发送」或「预览更新后的内容并确认发送」。
   - 重试/重新生成（`retry`/`regenerate`）扩展可选参数 `continuationAction?: "approve_updated" | "remove"`：默认先复核；若 `invalid`/`changed` 且未传确认动作，则抛出 `ContinuationStaleError` 中止请求（两种判定都不发送），UI 弹确认后再次调用：选择 `approve_updated` 时先事务更新原 `user` 消息的 `metadata.learning_continuation` 为新快照再重发，选择 `remove` 时删除该 metadata 字段再重发。
   - 点击历史消息来源芯片前同样调用 `validateContinuation` 检查来源路径与会话是否存在，不可用时给出提示且不跳转无效页。

## Risks / Trade-offs

- **重发确认改变了原用户消息的 `metadata`** → 仅在用户显式确认「使用新内容重发」或「移除引用」后才更新该轮 `user.metadata.learning_continuation`，历史消息正文 `content` 保持完全不变，并在界面上清晰反映该轮实际使用的来源状态。
- **多路径并发修改导致预览与发送瞬间产生竞态** → 发送与重发时的复核均在会话独占锁（`exclusively`）与 `restoreGate` 内执行，杜绝并发重置/恢复导致旧预览混入请求。
