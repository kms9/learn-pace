# Design

## Context

动机见 [proposal.md](./proposal.md) 与 [deeptutor-learn-pace-memory-flow-review.md](../../../docs/evaluation/deeptutor-learn-pace-memory-flow-review.md)。本变更建立在 Stage 1（`add-memory-system`，SQLite v11 / 19 表 + `streamTextCompletion` 无状态完成接口）收口归档后的基线之上。

上游参考：
- `upstream/deeptutor/deeptutor/services/memory/snapshot/adapters.py`（L1 `chat` 跨会话采集）
- `upstream/deeptutor/deeptutor/capabilities/mastery/memory.py`（`MasteryContextBuilder` 有界摘要压缩与 `hs-tutor-*` 归档回查）
- `upstream/deeptutor/web/app/(workspace)/learning/mastery/[pathId]/page.tsx`（大纲到学习同会话延续）

## Goals / Non-Goals

**Goals:**
- 让精通辅导对话安全流入 L1 `chat` → L2 `chat` → L3 画像，同时严格避免与 `L1/quiz` 重复或产生题卡过程幻觉。
- 让大纲定稿后在同会话无缝切入学习模式，保留协商背景；在长精通会话中自动压缩早期轮次入库并支持 `read_source("hs-tutor-*")` 按需回查原文。
- 保持 SQLite v11→v12 原子可回滚迁移、v2 schema 12 备份兼容 v5–v11、零新增原生 Android 模块。

**Non-Goals:**
- 不在普通问答会话列表中混入精通会话；不在精通会话挂载 `read_memory` / `write_memory`。
- 不实现账号 6 字段档案、IMA 知识库绑定精通路径或首页 L3 建议（分属 Stage 2B / Stage 3）。

## Decisions

### 1. SQLite v11 → v12 迁移与备份 `schema_version: 12`

- 在 `sessions` 表新增两个可空列（不新增表，保持 19 张表）：
  - `compressed_summary TEXT`（JSON 字符串，存储校验后的 `MasteryCompressedSummary`，仅 `kind = 'mastery'` 写入）
  - `summary_up_to_msg_id TEXT`（已纳入压缩摘要的最后一条消息 `message_id` 水位线）
- `migrateV12` 在 `BEGIN IMMEDIATE` 事务中执行 `ALTER TABLE sessions ADD COLUMN ...`，支持故障注入回滚。
- `backup-format.ts` 升级至 `schema_version: 12`（`tableCounts[12] = 19`），对 `sessions.compressed_summary` 做合法 JSON/Schema 校验，恢复 v5–v11 旧备份时两列归一化为 `null`。

### 2. 精通辅导会话接入 L1 `chat`（`packages/app-host/src/memory/l1-adapters.ts`）

- **实体 ID 与标识**：
  - 普通问答延续 `<session_id>`；精通会话使用 `mastery:<session_id>`（或直接 `<session_id>` 并在 `origin` 中携带 `{ kind: "mastery_session", pathId, sessionId }`，保留唯一且合法的 L2 复合引用 `chat:mastery:<session_id>`）。
  - 实体标题展示为 `精通辅导 · <pathName>`（若无路径名退回会话标题），便于学习者在 L1 镜像与图谱文字树中一眼区分普通问答与精通辅导。
- **正文清洗规则（防与 `L1/quiz` 重复及防噪音）**：
  - 仅收集 `status === "committed"` 且角色为 `user` / `assistant` 的非空消息；
  - 跳过纯内部提交占位消息（`metadata.mastery_answer`、`metadata.mastery_skip`、`metadata.mastery_assessment_pending` 等结构化题卡交互消息，因为正式作答与反馈已由 `L1/quiz` 精确建模）；
  - 保留学习者自述背景、提问、澄清、反问、对讲解的反馈以及导师的概念讲解正文；
  - 复用 `createProvenanceFilter` 对已撤权外部知识库来源消息做脱敏拦截。
- **指纹与增量**：指纹输入为 `[session_id, lastIncludedMsgId, updated_at, includedCount, content]`，确保精通会话续聊后 L2 `chat` 更新可准确重抽。
- **深链导航**：`apps/mobile/src/components/memory/navigation.ts` 支持 `origin.kind === "mastery_session"` 跳至 `/mastery/<pathId>/session/<sessionId>`。

### 3. 大纲定稿同会话延续学习（`mastery/session-service.ts` + `session/[sessionId].tsx`）

- 当路径在编辑大纲会话中完成首次 `mastery_build`（大纲从空变为就绪）时，界面上的「开始学习」按钮调用既有 `switchMode(sessionId, "study")` 在**当前会话**切换至学习模式，完整保留前面所有大纲协商与学习者背景消息。
- 路径详情页仍保留「＋ 新建学习会话」按钮，满足学习者想开启干净新会话的需求。
- 兼容既有历史数据：升级前已有的独立大纲会话和学习会话行为不变。

### 4. 精通长会话有界上下文压缩（`packages/domain/src/mastery-context.ts` + `packages/app-host/src/mastery/bounded-memory.ts`）

- **预算常量（对齐上游 `capabilities/mastery/memory.py`）**：
  - `HISTORY_TOKEN_BUDGET = 20_000`（按中英文混合保守估算：CJK 字符 1 token / 非 CJK 4 字符 1 token，或等价字符预算）
  - `SUMMARY_TARGET_TOKENS = 4_096`，`SUMMARY_HARD_CAP_TOKENS = 6_144`
  - `TRUNCATION_BACKOFF_SECONDS = 900`（单会话内存退避 15 分钟，防止超长摘要循环失败）
- **折叠与归档算法**：
  1. 在 `mastery/session-service.ts` 准备本轮请求前，先按完整问答轮次（user + assistant 成对，永不劈开单轮）切分 `session` 已完成消息；
  2. 若全部消息都在预算内，不触发压缩，直接按原顺序传入；
  3. 超预算时保留末尾最近若干完整轮次进入直传历史，将水位线 `summary_up_to_msg_id` 之后、近期窗口之前的较早完整轮次标记为归档段 `hs-tutor-<last_msg_id>`；
  4. 调用 `packages/runtime` 无状态 `streamTextCompletion`（JSON 模式）将旧 `compressed_summary` + 新归档轮次合并为严格校验的结构化 JSON（并记录覆盖范围的**溯源过滤后**内容指纹 `covered_digest`：对水位线之前每条已完成消息先经过 `createProvenanceFilter` 映射为有效正文后再计算 `(message_id, role, effectiveContent)` 哈希，确保即使原文未变、但外部知识库撤权导致某条回复被脱敏时也能立刻触发旧摘要失效）：
     ```json
     {
       "version": 1,
       "covered_digest": "<sha256-16>",
       "covered_archive_ids": ["hs-tutor-..."],
       "learner_state": [{ "note": "...", "archive_ids": ["hs-tutor-..."] }],
       "preferences": [{ "note": "...", "archive_ids": ["hs-tutor-..."] }],
       "open_items": [{ "note": "...", "archive_ids": ["hs-tutor-..."] }],
       "teaching_history": [{ "note": "...", "archive_ids": ["hs-tutor-..."] }],
       "source_anchors": [{ "note": "...", "archive_ids": ["hs-tutor-..."] }]
     }
     ```
  5. 校验通过后在单事务内原子落库 `sessions.compressed_summary` 与 `sessions.summary_up_to_msg_id`；若模型超时/JSON 校验失败/被取消，记录退避时间并无缝回退到既有近期有界窗口，**绝不阻塞本轮教学**。
- **打通 `chat-turns.ts` → Pi 实际出站 `history`（关键接线）**：
  - 当前 [chat-turns.ts](../../../repo/learn-pace-mobile/packages/app-host/src/chat-turns.ts#L71-L93) 在 `send` 与 `retry`/`regenerate` 时用 `boundedHistory()` 硬截断最近 6 轮 / 12,000 字符，且第 316 行将局部 `history` 写在 `...options` 之后，直接覆盖任何来自 `prepare()` 的历史构造。
  - 本变更扩展 `PreparedTurn` 支持可选 `history?: History` 字段，在 `chat-turns.ts:314-316` 改为 `history: preparedHistory ?? history`（覆盖首次发送、中断重试与重新生成三条路径），确保最终送往 Pi `runtime.runTurn()` 的真实请求同时包含**压缩摘要（注入 `instructions`）+ 近期完整轮次（由 `MasteryBoundedContextService` 提供的 `history`，不再被旧 6 轮窗口截断覆盖）**。
- **`read_source("hs-tutor-*")` 原文回查**：
  - 每次精通回合准备阶段，基于当前会话中早于近期窗口的完整归档轮次（每条消息先经 `createProvenanceFilter` 脱敏过滤，已撤权外部知识库来源回复替换为不可用占位说明），在内存中构建 `hs-tutor-<last_msg_id> -> 过滤后的逐字轮次文本` 索引，注入到 `read_source` 工具可读集合中，并在系统提示词中附带简要说明（仅在需要核对早期逐字原话时调用）。
  - 摘要内容明确标注为「历史对话压缩记录，仅作上下文参考；当前掌握状态与待答题卡以最新 `mastery_status` 为准」，杜绝过时摘要覆盖实时证据。

## Risks / Trade-offs

1. **精通会话纳入 L1 `chat` 后与 `L1/quiz` 信息重叠**
   - *缓解*：清洗阶段严格剔除题卡 JSON 与结构化作答提交消息，只保留自然语言讲解与学习者追问；L2 `chat` 侧重误解/话题/偏好，`L1/quiz` 侧重正式题卡作答与判分结果，两者在 L3 `profile` 形成双模块互证。
2. **手机端触发会话压缩增加单轮首字延迟（TTFT）**
   - *缓解*：仅在会话长度真正超出预算阈值时按增量批处理触发（前 6–12 轮普通课程零额外调用）；压缩期间界面展示「正在整理早期课堂记录…」状态提示，且支持随时中止与退避回退。
3. **重发、修改、删除早期历史消息或外部来源撤权导致旧摘要失真（即便末条水位线 ID 与消息原文均未变）**
   - *缓解*：每轮先对水位线之前全部已完成消息执行 `createProvenanceFilter` 再重算 `covered_digest` 并与 `compressed_summary.covered_digest` 比对；只要任意一条早期消息被修改/删改，或因外部知识库撤权导致其有效正文变为脱敏占位（即使 SQLite 原文与 `summary_up_to_msg_id` 完全不变），立即判定旧摘要失效并基于脱敏后历史重算，杜绝已撤权内容经摘要或 `read_source("hs-tutor-*")` 泄漏。
