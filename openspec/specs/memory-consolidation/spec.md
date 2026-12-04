# memory-consolidation Specification

## Purpose

定义本地记忆整理流水线（Consolidator）的行为契约，包括更新（Update）、检查（Audit）、去重（Dedup）、归并（Merge）、重置（Reset）、多步检查点撤销（Undo）、并发互斥与客观性/引用护栏。

## Requirements

### Requirement: Fingerprint-aware incremental Update for L2 and L3
系统 SHALL 支持对任意活跃 L2 文档与 L3 归纳槽位（`recent`、`profile`、`scope`）手动执行 `update`。L1→L2 更新 SHALL 按实体 `(entity_ref -> content_fingerprint)` 识别新增或内容已变更的实体（不再仅因 ID 曾出现而永久跳过续聊会话或已改知识卡），按配置的分块与边界策略切分未截断原文并严格限定每块仅可引用块内出现的 `surface:entity_id`。L2→L3 更新 SHALL 跨全部活跃 L2 文档按条目 ID 及正文和引用的指纹识别新增或已修改条目，强制模型仅引用本轮提供的裸 `<surface>` 名并采用对冲表述。画像更新 MAY 附上一部分其他模块的现有 L2 证据；补充证据不推进增量游标。对 `L3/preferences` 发起 `update` MUST 被明确拒绝。

#### Scenario: Updating L2 re-ingests a continued chat session
- **WHEN** 某普通问答会话在完成 2 轮时已执行过 L2 `chat` 更新，随后用户在同会话继续追问 5 轮并再次触发 L2 `chat` 更新
- **THEN** 系统检测到该会话指纹变化，将其重新纳入本次增量输入并抽取新事实，同时将更新后的指纹写入元数据

#### Scenario: Updating L3 re-ingests an edited L2 entry and rejects preferences slot
- **WHEN** 用户手动修改了 L2 `chat` 中某条已有 `entry_id` 的正文后触发 L3 `profile` 更新，随后尝试对 `L3/preferences` 触发 `update`
- **THEN** L3 `profile` 检测到该 L2 条目指纹变更并将其纳入增量综合，同时提供已可用的其他模块证据；画像脚注仍使用裸模块名。`L3/preferences` 的 `update` 请求被拒绝并返回明确说明

### Requirement: Incremental cursor tracks completed model input
模型明确返回合法的 `{"facts":[]}` 时 SHALL 推进该批已处理指纹游标；空响应、JSON 解析失败、事实未通过校验或取消时 MUST NOT 推进对应游标；文档文件被重置或不存在时 SHALL 从全量输入重建。

#### Scenario: An explicit empty facts list advances the incremental cursor
- **WHEN** 模型完成某分块的处理，明确返回合法 JSON `{"facts":[]}`，且该分块未取消
- **THEN** 系统保存已读取证据的当前指纹，不新增事实；相同证据在下次更新时被跳过，证据发生变化时重新处理

#### Scenario: Model error or invalid JSON preserves incremental cursor
- **WHEN** L2 或 L3 更新过程中模型调用失败或返回无法解析的非 JSON 内容
- **THEN** 系统报告失败事件且不推进对应分块的已处理指纹游标，用户重试更新时仍可重新处理该批输入

### Requirement: Evidence-grounded line-level Audit for L2 and L3
系统 SHALL 支持对 L2 文档与 L3 归纳槽位（`recent`、`profile`、`scope`）执行 `audit`。L2 检查 SHALL 为每条待核验条目附上其所引用 L1 实体的完整未截断学习证据；选择题的证据包括题目、选择及判分，批改讲解不作为作答过程证据。L3 检查 SHALL 直接按条目所引用的裸 `<surface>` 名附上对应 L2 文档正文（不得因非 `m_ULID` 而报畸形引用错误）。检查结果以行级编辑（`replace` / `delete` / `insert`）按条目锚点逆序应用，避免前面删除造成行号漂移；单条非法编辑 MUST 被安全跳过而不破坏其余合法编辑。对 `L3/preferences` 发起 `audit` MUST 被明确拒绝。

#### Scenario: Auditing L3 profile with surface-level L2 evidence
- **WHEN** L3 `profile` 包含引用 `chat` 与 `quiz` 的条目，用户对其执行「检查」
- **THEN** 审计输入完整附带 `L2/chat` 与 `L2/quiz` 正文且不报 `malformed L2 id`，模型发现过度概括条目并输出 `replace` 或 `delete` 编辑后准确更新对应行

#### Scenario: Auditing L2 corrects a claim contradicted by source transcript
- **WHEN** L2 `chat` 有 5 条事实均引用同一会话（总长度未超单批字符上限）且默认审计预算为 20，用户执行「检查」，且模型返回带前导 `"- "` 的 `replace` 编辑
- **THEN** 系统按共享来源与字符预算将同源条目聚合并批审计（整次运行不把同一会话全文拆成 5 次独立发送），不产生重复增补膨胀，应用编辑时自动剥离前导列表符无双短横线 `- - `，并保留合法来源引用

#### Scenario: Benign L2 polish and unrelated revocation keep L3 visible, while revoking its actual source hides it
- **WHEN** 同批 `L2/chat` 同时包含来自会话 A 与无关会话 B 的事实，且某条 `L3/profile` 画像实际依赖会话 A 与一条测验；随后依次执行：① 润色 `L2/chat` 中会话 A 对应条目；② 撤销无关的会话 B；③ 撤销实际依赖的会话 A（同时 `L2/chat` 仍有其他可用记录）
- **THEN** 步骤 ① 润色后与步骤 ② 撤销无关的 B 后，该画像在聊天附件（`memory_refs`）与 `read_memory` 工具两条模型输入路径中均继续可见；步骤 ③ 撤销实际依赖的 A 后，即便同模块仍有其他正常记录，该条画像从两条模型输入路径中同时消失

#### Scenario: L3 recent update buckets by original L1 activity date rather than curation date
- **WHEN** 同一天内首次整理两条活动——一条为「今天做的问答/测验、今天整理」，另一条为「上月做的测验、今天首次整理」——并触发 `L3/recent` 更新
- **THEN** 传给模型的日期上下文取自可追溯的原始 L1 活动时间而非 L2 整理时间，「今天做、今天整理」归入「本周」，「上月做、今天整理」准确归入「更早」

### Requirement: Multi-pass Dedup, deterministic Merge, and objective guardrails
系统 SHALL 支持对全部 L2 与 L3 文档（含 `L3/preferences`）执行 `dedup` 与 `merge`。`dedup` SHALL 在单次最多 `iterations` 轮内对整篇文档做行级合并与删除，代码层 MUST 拒绝模型输出的 `insert` 操作并在某一轮零改动时提前停止，合并条目时保留并集合并来源引用。`merge` SHALL 不调用语言模型，确定性地重新归并数字脚注并将 L3 遗留 `m_ULID` 迁移为对应 surface 名；若启用自动去重且 `update` 已串行调用包含归并的 `dedup`，则 MUST NOT 在末尾重复执行无意义的第二轮 `merge`。系统 SHALL 在 `update`、`audit`、`dedup` 写入阶段统一执行单行/长度上限（≤ 240 字符）、合法引用校验以及客观性禁词护栏（非引号原话中出现绝对化用语时拦截或退回）。

#### Scenario: Dedup merges duplicate bullets, unions refs, and blocks inserts
- **WHEN** 某 L2 文档存在两条语义重复且引用不同会话的条目，用户执行去重且模型同时返回一条多余的 `insert` 操作
- **THEN** 两条重复条目被合并为一条并保留两个来源引用的并集，多余的 `insert` 被代码层拦截忽略；若第二轮无变更则提前结束

#### Scenario: Objective guardrail rejects unquoted absolutist wording
- **WHEN** 模型在 L2/L3 归纳更新或检查中输出包含「完全理解」「专家」等绝对化禁词且未加引号（`"..."`、`「...」` 或 `“...”`）引用用户原话的事实，而 `L3/preferences` 去重合并包含「总是用 TypeScript」的用户原话偏好
- **THEN** 归纳护栏拒绝未加引号的绝对化条目并放行带中文弯引号原话；`L3/preferences` 去重放行用户偏好用语并完整保留两条 `chat:<ULID>` 引用的并集

### Requirement: Valid evidence for derived memory
系统 MUST 校验模型生成或修改的每条 L3 `profile` 至少引用两个本轮可用的不同 L2 模块，并精确记录每条 L3 实际依赖的底层 L1 来源实体（保持裸模块名 Markdown 脚注）：当某引用模块在当前分块内仅存在唯一候选来源时 MAY 自动补全；存在多个候选来源时 MUST 校验模型返回的有效 `evidence_ids`，缺失或无效导致无法确认具体来源的事实按校验失败拒绝且 MUST NOT 推进对应游标。对所有整理请求，系统 MUST 在发送前排除来源已失效的事实和证据；旧条目若无法确认所依赖证据有效，SHALL 保留在本地原文中并排除在模型输入之外。

#### Scenario: A profile entry requires two eligible modules
- **WHEN** 模型同时返回一条仅引用 `chat` 的画像和一条引用有效 `chat`、`quiz` 证据的画像
- **THEN** 仅接受双模块条目，检查和去重也不能把画像改写为单模块条目

#### Scenario: Missing or invalid evidence_ids under multiple candidates fails validation and preserves cursor
- **WHEN** 某 L3 更新分块中 `chat` 同时包含会话 A 与会话 B 两个候选来源、且 `quiz` 仅包含 1 条测验，模型返回引用 `["chat", "quiz"]` 但省略 `evidence_ids` 或返回未知标识
- **THEN** 系统不得将 A、B 并集写入来源元数据，而是将该事实判定为校验失败并拒绝写入，同时保留该分块的增量游标以便重试；当模型为多候选模块返回有效标识（如仅指向 A，唯一候选 `quiz` 允许自动补全）时才接受写入并精确记录 A 与测验为依赖

#### Scenario: Derived entries stop reaching subsequent model requests when a source is revoked
- **WHEN** 一条外部知识库来源的 L1 内容已进入 L2 和 L3，随后知识库被解绑
- **THEN** 后续更新、检查和去重只发送仍可用的内容；即使同模块另有有效条目，也不得将它们当作原归纳的替代证据

#### Scenario: Old choice summaries are re-extracted from the authoritative option
- **WHEN** 旧版 L2 测验摘要没有从实际选项正文生成，且题卡有可识别的选择记录
- **THEN** 重新整理时排除旧摘要及其派生记忆，并用包含实际选项的题卡记录重新提炼

### Requirement: Single-doc mutual exclusion, streaming trace, cancellation, Undo, and Reset
同一 `(layer, key)` 文档同时 MUST 仅允许一个运行中的整理任务，重复启动 MUST 被拒绝。运行期间 SHALL 实时发出结构化阶段事件与每轮 LLM 的输入/流式输出事件，且支持用户随时取消（保留取消前已落盘的检查点结果）。每次文档写入前 SHALL 保存检查点，任务结束后支持多步 `undo` 逐级回滚（含对应的文档正文与元数据状态）。系统 SHALL 支持经用户二次确认的 `reset`：在无运行任务时清空该文档正文与增量指纹元数据（运行中拒绝重置），使下次 `update` 可从头重建。

#### Scenario: Canceling and undoing a multi-chunk Update
- **WHEN** 用户启动一个包含多个分块的 L2 更新，在第 1 块写盘后取消任务，随后点击「撤销」
- **THEN** 取消后立即停止后续模型调用并保留第 1 块写入结果；点击「撤销」后文档正文与增量游标恢复到第 1 块写入前的检查点状态

#### Scenario: Resetting a memory document clears both content and cursor
- **WHEN** 用户对已有内容的 L2 `chat` 确认执行「重置」，退出并重新进入该文档
- **THEN** `L2/chat` 文档、增量指纹记录与内存运行历史日志均被清空，不再重放重置前日志，再次点击「更新」时从全部现有 `chat` 实体重新抽取事实
