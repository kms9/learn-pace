# Design

## Context

动机见 [proposal.md](./proposal.md)。本变更建立在 Stage 1（`add-memory-system`）与 Stage 2（`align-mastery-memory-and-continuity`、`add-learner-profile-and-mastery-kb`）之上，对齐 `upstream/deeptutor/deeptutor/services/suggestions.py` 与 `web/components/memory/MemoryRunPanel.tsx` 的记忆消费与运行控制体验。

## Goals / Non-Goals

**Goals:**
- 让有效 L3 记忆与近期 `recall` 转化为具体、低噪声、可一键带入草稿的个性化探索建议。
- 采用 stale-while-revalidate 缓存与节流策略，保证手机端打开问答/学习首页零阻塞、省流量、离线可用。
- 在记忆整理运行抽屉提供清晰的单次运行模型展示/选择与日志归因。

**Non-Goals:**
- 不新增 SQLite 表；不将派生建议缓存纳入必须备份的用户资产（导出时可剥离或恢复后自动清空重建）。
- 不引入 `book`/`partner`/`cowriter` 或多账号后台。

## Decisions

### 1. L3 预算裁剪与素材采集（`packages/domain/src/memory/suggestions.ts`）

- 严格对齐 `upstream/deeptutor/deeptutor/services/suggestions.py:318-427`：
  - 总字符预算 `MAX_L3_CHARS = 6_000`；
  - 槽位优先级顺序固定为 `["preferences", "scope", "profile", "recent"]`；
  - 读取经过 `memory.readL3()` 证据与撤权过滤后的有效文档，剥离 `[^1]` 脚注标记、`<!--m_ULID-->` 锚点及底部脚注定义区；
  - 每个槽位分配初始均分预算，前序槽位（如精简的 `preferences`）未用完的字符预算顺延结转给后续槽位；
  - 叠加 `recall.recent(30, 18)` 与 `recall.recentQueries(30, 12)`，过滤过短或默认占位标题（如「新对话」「新建对话」「未命名」）。
  - **已撤权外部知识库查询隔离（修复 `kb:query` Trace 缺绑定标识问题）**：
    - `appendMemoryQuery()` 在写入 `kb:query` 时于 `payload_json` 追加可选 `binding_id`（及 `connection_id`），零表结构变更；
    - `MemoryRecall.recentQueries()` 校验每条 `kb:query` 的 `binding_id` 是否仍在当前已授权且启用的库集合（`knowledge.listAvailableBindings()`）内；对未含 `binding_id` 的历史旧 `kb:query`，反查关联会话/回合的完整溯源绑定（`knowledge_provenances` / 旧 `knowledge_provenance`）并同样受 `createProvenanceFilter` 过滤，无法证实全部来源仍有效时一律排除，确保撤权后的旧知识库查询绝不会在下次建议生成时重入提示词。
- 计算素材指纹 `materialFingerprint = sha256(canonicalJson({ l3Text, recentLabels, recentQueries, language }))`。

### 2. 缓存、统一离线行为、TTL 节流与在途撤权竞态保护（`packages/app-host/src/memory/suggestions.ts`）

- 缓存持久化在 `settings["memory-starter-suggestions"]`（最大 4,096 字符 JSON：`{ fingerprint, generated_at, last_attempt_at, items: [{ title, prompt, source_hint }] }`）。
- 读取与离线统一口径（`read({ online })` 与 `refresh({ force })`）：
  - **离线统一回退静态示例**：当设备处于离线（无网络）或未配置模型时，`read({ online: false })` 返回空列表，空白普通问答统一展示默认静态示例、学习首页隐藏探索建议卡（不再在离线态继续展示可能已陈旧的缓存建议）；
  - **在线即时读缓存 + 按需后台刷新**：在线且缓存存在且指纹未失效时立即返回缓存（首帧零等待）；仅当满足 `online && hasMaterial && configured && (force || (stale && now - last_attempt_at >= 60))`（`stale` 为 `fingerprint` 变化或超过 `6 * 3600` 秒 TTL）时，调用无状态 `streamTextCompletion`（JSON 模式）生成 1–3 条建议（每条 `prompt ≤ 120` 字符）；
  - **在途生成竞态拦截（单调 `epoch` + `AbortController`）**：`MemorySuggestionsService` 维护单调递增 `epoch` 与在途 `AbortController`；每次调用 `invalidate()`（记忆重置、IMA 撤权/断开或备份恢复时触发）立即递增 `epoch`、中止在途请求并清空缓存；模型返回后写盘前二次校验 `epoch` 与素材有效状态，**生成途中一旦发生撤权/重置，迟到结果严禁写回缓存或发布到界面**；
  - **备份排除**：`backup-restore.ts` 导出备份时剥离派生缓存键 `"memory-starter-suggestions"`（或恢复时忽略重建），保证备份聚焦真实学习资产。

### 3. 运行抽屉模型选择与归因（`memory-run-model-selection`）

- 在 `packages/app-host/src/memory/consolidator.ts` 为 `RunOptions` 增加可选 `modelOverride?: { modelId: string; label?: string }`，并在 `MemoryRunEvent` 的 `started` 与 `input` 事件附带实际 `modelId`。
- `AppBootstrapService` 暴露 `listAvailableMemoryModels()`：返回当前已配置的可用模型列表（单模型配置下返回 1 项当前模型；若后续扩展多模型预设自动列出全部可用项）。
- `MemoryRunSheet.tsx` 在参数栏展示当前模型胶囊：单模型时清晰展示当前模型名称与前往「模型服务」入口，多模型时支持弹出列表为本次整理切换模型；每张可折叠 LLM 轮次日志卡片抬头标出实际 `modelId`。

### 4. 界面集成与防干扰边界

- **空白普通问答（`ChatConversation.tsx`）**：有有效个性化建议时优先渲染为起手示例芯片 + 轻量「换一批」图标；无建议时无缝展示原有静态示例；点击仍严格遵守「仅填入空草稿，不覆盖非空草稿、不自动发送」。
- **学习首页（`app/(tabs)/index.tsx`）**：在「近期需补练」与「学习工具」之间（或「学习工具」下方）仅当存在有效记忆建议时展示紧凑的单卡「探索建议」（展示 1–2 条，点选跳转到问答并填入草稿），不改动「继续上次 / 待办 / 近期需补练」三区任何去重规则。

## Risks / Trade-offs

1. **首页/空白问答触发额外模型调用的成本控制**
   - *缓解*：严格执行 6 小时 TTL + 指纹去重（记忆没变就不调模型）+ 60 秒失败节流；仅在有真实 L3 或近期活动素材时触发；提供单次约 300–500 token 的紧凑 JSON 输出上限。
2. **建议内容引用已撤权外部知识库**
   - *缓解*：素材只从 `memory.readL3()` 与脱敏后的 `recall` 获取，且 IMA 撤权/断开时立刻清除缓存。

## 最终整体验收方案（复用「异分母分数加法」样本 · 两阶段三端证据同步核对）

参照 [deeptutor-learn-pace-memory-flow-review.md](../../../docs/evaluation/deeptutor-learn-pace-memory-flow-review.md) 的同题实测基线（上次短样本大纲与学习会话各 4 条已完成消息，合计仅 1,727 字符，不足以触发默认 20,000 估算 token 压缩阈值），在 Stage 1 + 2A + 2B + 3 全部落地后执行**两阶段三端同步整体验收**（Android 实机经本地代理抓包，留存页面截图/可访问性树、SQLite 关键节点快照与实际出站模型请求 `model.jsonl`）：

1. **阶段 A（短样本闭环：验证画像、偏好、待答题与探索建议）**：
   - 保存本机偏好与 6 字段基础档案（含先「存草稿」确认不生效再「应用更改」）→ 新建「异分母分数加法」精通目标并定大纲 → 在同会话点「开始学习」→ 正式题卡选 `1/6` 判错并生成第二张待答题 → 普通问答报告独立练习 `2/5` 并明确要求「记住以后长期用英文讲解数学公式」→ 执行 L1 刷新、L2/L3 更新与检查 → 回到聊天分别验单槽位附加、按需 `read_memory` 与探索建议。
2. **阶段 B（同一主题长课压缩触发：验证 Pi 真实出站「摘要 + 近期完整轮次」）**：
   - 在**同一分数主题的精通会话**中继续追加足够长的已完成教学轮次以超过压缩阈值（或显式启用并记录测试专用压缩预算阈值，例如在验收记录中写明实际 `historyTokenBudget` 数值），触发首次压缩并抓取压缩后的第一次出站 Pi 请求与 SQLite 快照，额外验证：
     - `sessions.compressed_summary`（含 `covered_digest`）与 `sessions.summary_up_to_msg_id` 已原子落库；
     - 实际出站 Pi `runTurn` 请求真实携带「压缩摘要 + 近期完整轮次」（非旧 6 轮硬截断），且 `read_source("hs-tutor-*")` 可按需回查早期原文；
     - 改掉一条早期已覆盖消息（末条 `summary_up_to_msg_id` 仍在）或撤权其外部来源后，旧摘要失效重建。
3. **四项核心核对结论**：
   - **画像依据是什么**：核对 L3 画像脚注 → L2 问答/测验 → L1 实体与原活动，`1/6`（正式题卡）与 `2/5`（普通问答自述）归属清晰且可点击溯源；
   - **显式偏好写到了哪里**：核对 SQLite `memory_docs(L3/preferences)` 与 `memory_traces(chat:preference_stated)` 已落盘，同时 `settings["learner_teaching_preferences"]` 与 `settings["learner_account_profile"]` 未被篡改；
   - **Pi 这次真正读到了什么**：直接核对代理捕获的实际出站请求——普通问答单槽位附加仅带所选槽位、`read_memory` 按需返回全部有效 L3、每轮正确注入 6 字段档案与优先级，阶段 B 长课真实送出「摘要 + 近期完整轮次」；
   - **探索建议和正式待答题分别发生了什么变化**：验证探索建议基于最新 L3 更新且点击仅填入草稿不自动发送（离线时统一回退静态示例），同时精通路径的第二张待答题卡、有效评估证据与「待办/继续上次/近期需补练」三区去重保持原状零副作用。
