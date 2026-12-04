# Design

## Context

动机与范围见 [proposal.md](./proposal.md)。当前基线（`repo/learn-pace-mobile/`）：
- 持久化为 SQLite v10（14 张表），备份为 `format_version: 2` / `schema_version: 10`，由 `packages/infra` 提供内存与 Expo SQLite 双实现及串行 `WriteQueue`。
- `packages/domain` 为零第三方依赖纯 TypeScript；`packages/app-host` 已引入 `@noble/hashes`、`yaml`、`fflate` 并通过 `packages/runtime`（Pi Durable）驱动 DeepSeek Flash 流式与工具调用。
- `apps/mobile` 为 Expo 58 + React Native 0.88.1（Hermes），使用 `react-native-enriched-markdown` 渲染 Markdown，**未安装 `react-native-svg` 或手势原生库**，且遵循「零新增原生 Android 模块」约束。
- 现有表达个性化链路包含：本机三项偏好（`settings["learner_teaching_preferences"]`）、共享 Persona 库（`personas` 表 + `sessions.persona_id`）、单路径精通档案（`learning_progress.progress.learner_profile`）与 LF01 单条只读「接续最近学习」（`learning-continuation.ts`）。

上游对齐参考：`upstream/deeptutor/deeptutor/services/memory/`、`upstream/deeptutor/deeptutor/tools/builtin/__init__.py`、`upstream/deeptutor/web/components/memory/`、`upstream/deeptutor/web/lib/memory-graph.ts` 以及 [docs/evaluation/deeptutor-user-profile-review.docx](../../../docs/evaluation/deeptutor-user-profile-review.docx)。

## Goals / Non-Goals

**Goals:**
- 在 `repo/learn-pace-mobile/` 完整复刻 DeepTutor 的三层记忆闭环：记忆首页 → L1 镜像 → L2 分模块摘要 → L3 跨模块综合（含 `preferences`）→ 记忆图谱 → 脚注逐级溯源跳转 → `update / audit / dedup / merge / undo / reset` → LF01 `read_memory` / `write_memory` / 输入框附加记忆。
- 在严格遵循上游语义契约的前提下，修复上游已实测确认的 4 项缺陷（L3 审计引用失配、仅按 ID 增量导致续聊/修改漏读、禁词/禁 `insert` 未接线、桌面三栏在 390px 手机屏挤压为 0px）。
- 保持 SQLite 事务一致性、20 MiB 备份完整性（向后兼容 v5–v10）、零新增原生 Android 模块，以及与小老师侧聊、精通判分和本机偏好之间的硬隔离边界。

**Non-Goals:**
- 不引入多账号/权限管理、账号级 6 字段人口学档案、`book`/`partner`/`cowriter` 新业务模块、知识点级 `teaching_observations` 或精通长会话摘要压缩（`MasteryContextBuilder`）。
- 不做后台自动定时 LLM 整理任务；不在本次变更同步修改 `repo/deeptutor-mobile/`。

## Decisions

### 1. 存储模型（SQLite v10 → v11，14 → 19 表）与备份（v2 schema 11）

不采用手机端散落文件存储，而将三层记忆统一落入 SQLite v11 事务与 19 表一致性快照，避免文件与数据库双写撕裂：

| 新增表 | 主键与核心列 | 用途 |
|---|---|---|
| `memory_docs` | `(layer, doc_key)` PK；`content TEXT NOT NULL`、`updated_at REAL NOT NULL` | 保存 L2（`chat`/`quiz`/`notebook`/`kb`）与 L3（`recent`/`profile`/`scope`/`preferences`）Markdown 原文 |
| `memory_meta` | `(layer, doc_key)` PK；`meta_json TEXT NOT NULL`、`updated_at REAL NOT NULL` | 保存增量游标、L2 选择题证据指纹及 L3 条目到实际 L2 证据的指纹映射 |
| `memory_snapshots` | `surface TEXT PK`；`state_json TEXT NOT NULL`、`updated_at REAL NOT NULL` | 保存 L1 各 surface 最近一次已刷新基线的实体指纹映射 |
| `memory_snapshot_changes` | `change_id TEXT PK`；`surface`、`kind`（`added`/`modified`/`removed`）、`entity_id`、`label`、`prev_fingerprint`、`new_fingerprint`、`created_at` | L1 手动刷新提交的变更历史日志（支持按 surface 查询与清空） |
| `memory_traces` | `trace_id TEXT PK`（`<surface>:<ULID>`）；`surface`、`kind`、`payload_json`、`session_id`、`turn_id`、`created_at` | L1 追加事件流（`chat:query`、`kb:query`、`chat:preference_stated`） |

- **记忆参数设置**：复用既有 `settings` 表，键名 `"memory-settings"`，结构与 DeepTutor `MemorySettings` 对齐并做边界裁剪。
- **Undo 检查点栈**：与上游 `RunManager.undo_stack` 一致，由 `MemoryRunController` 在内存中按 `(layer, doc_key)` 维护当前运行产生的检查点（每步落盘前保存 `{ prevContent, prevMetaJson }`），避免临时快照膨胀备份体积；执行备份恢复后立即清空运行控制器与撤销栈。
- **迁移与备份**：
  - `migrateV11` 在原子事务内建表建索引，支持故障注入回滚测试。
  - `backup-format.ts` 升级至 `schema_version: 11`（`tablesForSchema = { 5: 7, 6: 8, 7: 11, 8: 13, 9: 13, 10: 14, 11: 19 }`），校验 `memory_docs` 的 `layer/doc_key` 白名单、`memory-settings` 合法性；恢复 v5–v10 旧备份时将 5 张记忆表归一化为空数组、记忆设置回退默认值。

### 2. 纯 TypeScript 领域内核（`packages/domain/src/memory/`）

保持 `@learn-pace/domain` 零外部依赖，集中承载全部确定性算法（均可脱离 RN/SQLite 单测）：
- **`ids.ts`**：Crockford Base32 ULID 生成（接收注入时钟与随机字节源便于确定性单测）、`m_<ULID>` 校验、L2 复合实体引用校验（`^[a-z][a-z0-9_-]*:[A-Za-z0-9_.:-]+$`，修复上游正则漏冒号/点号问题）、L3 裸 surface 白名单校验与 `preferences` 的 `chat:<ULID>` 校验。
- **`document.ts`**：完全兼容 DeepTutor 的 `parseMemoryDoc` / `serializeMemoryDoc` / `applyMemoryOps`（`AddOp`/`EditOp`/`DeleteOp`），支持 ref-keyed 数字归并脚注 `[^1], [^2]`、行尾 `<!--m_ULID-->` 锚点以及旧版 `[^m_ULID]` 解析迁移。
- **`line-doc.ts`**：1-based `renderLineView`（不含脚注区）与逆序 `applyLineEdits`（`replace`/`delete`/`insert`），按 `entry_id` 锚定防行号漂移，自动清理空分区；支持 `allowInsert: false` 选项供 `dedup` 强制禁用插入。
- **`guards.ts`**：单行与 240 字符上限检查、中英文绝对化禁词清单（`深刻/彻底/完美掌握/完全理解/专家/热爱/总是/从来不/deeply/truly/mastered/expert/passionate/loves/hates/always/never/fully understands`），自动放行用 `"..."` 或 `「...」` 引用的用户原话。
- **`chunker.ts`**：移植 `chunkWithBoundary`（按 `budget`、`overlapRatio`、`minChunkChars`、`maxChunkChars` 与段落/中英文句末边界切分）。
- **`settings.ts`**：`MemorySettings` 默认值、解析与区间裁剪。
- **`graph.ts`**：移植 `web/lib/memory-graph.ts` 的同心三环布局算法（1200×1200 逻辑坐标系，L3 内环 `70–190`、`profile` 置顶 12 点钟、L2 中环 `240–360`、L1 外环 `400–570`、仅按活跃 4 surface 分配扇区、确定性抖动六角网格、L2→L1 强边与 L3→L2 锚点软边、2 跳 BFS 邻接查询，并修复遗留无冒号 `m_ULID` 匹配边界），同时提供纯函数 `buildMemoryTree(graph, layerOn)` 派生 `L3 → [L2 模块分组] → L2 条目 → L1 实体` 及「未归纳 L2/L1」纯文字层级树。

### 3. 本地 L1 适配层（`packages/app-host/src/memory/l1-adapters.ts`）与轻量 `recall`

使用 `@noble/hashes/sha1` 计算 16 位十六进制确定性指纹（与上游 `_sha1` 长度一致），将安卓端 4 个真实模块映射为 L1 Surface（预留 `book`/`partner`/`cowriter` 枚举但不对空模块建 UI 标签）：

| Surface | 本地数据源 | 实体 ID 规则 | 指纹输入 | 原始深链目标 |
|---|---|---|---|---|
| `chat` | `sessions`（`kind = 'lf01'`）+ 已完成 `messages`（复用 `createProvenanceFilter` 过滤已撤权外部知识库回复与单轮接续占位） | `<session_id>` | `sha1(last_committed_msg_id, updated_at, msg_count)` | `/(tabs)/chat?sessionId=<id>` |
| `quiz` | `learning_progress.progress.learning_evidence`（排除已作废）+ LF01 `messages.metadata.quick_check` | `mastery:<path_id>:<evidence_id>` 或 `qc:<session_id>:<message_id>` | `sha1(question, answer, result, feedback)` | `/mastery/<pathId>?objectiveId=...&evidenceId=...` 或原问答会话 |
| `notebook` | `knowledge_cards`（`deleted_at IS NULL`） | `<card_id>` | `sha1(title, content, note, updated_at)` | `/learning/cards?cardId=<id>` |
| `kb` | `source_bindings`（已连接/已启用知识库元数据） | `<binding_id>` | `sha1(remote_kb_id, name, description, enabled)` | `/settings/knowledge` |

- **L1 Trace 写入**：
  - `lf01-chat.ts` 在普通问答持久化非空用户消息后写入 `chat:query`（小老师与重试不写；写入异常仅记日志不阻断回合）；
  - `knowledge-tools.ts` 在 `knowledge_search` 执行后写入 `kb:query`；
  - `write_memory` 工具先写入 `chat:preference_stated` 再落 `L3/preferences`。
- **`recall.ts`**：纯元数据轻量查询 `recent(days, limit)`（按实体时间戳倒序去重）与 `recentQueries(days, limit)`（读 `chat:query` 与 `kb:query` Trace），供后续首页建议或检索扩展使用。

### 4. 无状态流式完成端口与 Consolidator 整理引擎（含 4 项上游缺陷修复）

- **无状态流式完成端口（`packages/runtime`）**：参照 `quick-check.ts`、`qualitative-grading.ts` 模式，在 `packages/runtime` 新增无工具、无会话状态的 `streamTextCompletion(request, onDelta)`（基于 `@earendil-works/pi-ai` 流式接口，支持 `AbortSignal` 取消与 `<think>` 思考块剥离），不经过 `PiDurableRuntime` 会话检查点，避免 20 个分块污染 Pi Durable 内部会话状态，同时便于 Vitest 单测直接注入 stub。
- **运行控制（`packages/app-host/src/memory/consolidator.ts`）**：实现 `MemoryRunController`，内存维护 `(layer, doc_key)` 互斥锁、事件订阅流与每步写盘前的 `undoStack`，调用上述流式完成端口执行整理：

1. **修复增量跳过缺陷（Update）**：
   - `memory_meta.meta_json` 记录 `seen_entity_fingerprints: Record<string, string>`（L2）和 `seen_l2_entry_fingerprints: Record<string, Record<string, string>>`（L3）。
   - L1→L2 比对当前实体指纹与已存指纹。精通题卡与自测从已存题目还原学习者所选选项正文，单列批改反馈。L2→L3 按条目 ID 比对正文和引用的指纹。
   - 画像更新可附上其他模块的部分现有 L2 证据，用于交叉印证。增量游标只记录本轮处理的新增或已修改条目。画像写入统一要求至少两个当前有效模块。
   - **游标推进安全**：仅在模型返回合法 JSON 且通过校验写入（或明确返回 `{"facts": []}` 且未发生异常/取消）后，才更新该分块涵盖实体的指纹；若文档不存在或刚被 Reset，忽略旧 meta 全量重建。
   - 严格禁止对 `L3/preferences` 执行 `update` / `audit`（抛出明确业务拒绝错误）。
2. **修复 L3 Audit 引用失配缺陷**：
   - L2 Audit：按 `surface:entity_id` 读取完整可用的 L1 学习证据。选择题送模时标明没有提交过程，批改讲解只保留在本地镜像中。
   - L3 Audit：当引用为裸 surface 名（如 `chat`）时，直接从 `L2/<surface>` 读取该模块 L2 正文（并附注引用来源）作为审计依据，同时在 `audit_l3` 中文 Prompt 中将 `refs` 规则统一为裸 surface 名；若遇到遗留 `m_ULID` 则定位对应 L2 条目。
3. **强化 Dedup 与消除重复 Merge**：
   - `dedup` 在代码层强制 `allowInsert: false`，并在写入前统一过 `guards.ts` 禁词与长度校验。
   - `update` 流程末尾：若 `dedup.auto_after_update` 为真且本次有新增事实，调用 `runDedup` 时由最外层统一决定是否执行一次 `runMerge`（避免上游 `dedup` 里跑一次 `merge`、`update` 末尾再跑一次 `merge` 导致发两次 `done`）。
4. **Prompt 模板**：在 `packages/app-host/src/memory/prompts.ts` 完整内置与 `upstream/deeptutor/deeptutor/services/memory/consolidator/prompts/zh/` 一致的中文模板（`_meta` 分区与焦点、`update_l2`、`update_l3`、`audit_l2`、`audit_l3`、`dedup`），并强制 JSON 输出约束以适配 DeepSeek Flash。
5. **送入模型前检查证据**：L2 按当前 L1 来源授权与实体引用检查。旧选择题摘要缺少作答证据指纹时重新提炼。L3 通过元数据中的 L2 条目及指纹跟踪依赖，旧裸模块引用依赖既有游标证据。来源失效时保留本地 Markdown 原文，从整理、LF01 附件和 `read_memory` 的模型输入中过滤相关条目。元数据沿用 SQLite v11 的既有表与备份格式。

### 5. LF01 对话集成与隔离边界

- **工具注册（`lf01-chat.ts`）**：
  - `read_memory`：仅在 `scope === "lf01"` 且 `memoryService.hasAnyL3Content()` 为真时加入本轮工具白名单，执行返回 `recent / profile / scope / preferences` 四份非空文档拼接正文（`---` 分隔）。
  - `write_memory`：在 `scope === "lf01"` 常驻加入工具白名单，参数 `{ op: "add" | "edit", text, target_id?, reason? }`；执行前校验非空与 ≤ 240 字符，在单事务内追加 `chat:preference_stated` Trace 并写入 `L3/preferences`（写入前按去空白+小写查重，命中则幂等返回 `already saved`）。若本机 `settings["learner_teaching_preferences"]` 当前存在已显式锁定的设置项（语言/详略/示例），工具返回值额外附带已锁定字段的事实提示，使助手能如实提醒用户「已记入长期记忆，但本机学习偏好中的固定选项优先」，避免静默失效感。
  - `little_tutor` 与 `mastery` 会话完全不注册这两个工具。
- **输入框显式记忆附加（`MemoryAttachmentPicker`，对齐 DeepTutor `ComposerResources` 心智）**：
  - 入口位于 LF01 输入框底栏操作区，与 `技能`、`知识库` 并列为本轮上下文附件按钮（未勾选时不占芯片区空间；勾选后在芯片区展示紧凑可移除标签 `记忆 · <摘要>`）。
  - 存储在用户消息 `messages.metadata.memory_refs: L3Slot[]`（如 `["profile", "preferences"]`），默认空数组。
  - 在 `lf01-chat.ts` 的 `prepare()` 阶段读取所选槽位的当前非空内容，作为当轮只读数据块注入系统提示词末尾，明确标注「以下为学习者主动附带的长期记忆参考数据，仅作表达与背景参考」，优先级排在既有 5 层（本轮明确要求 > 精通主题偏好 > 本机偏好 > 所选 Persona）之后、场景默认之前。
  - 重试/重新生成时按原用户消息的 `metadata.memory_refs` 复原附加选择；若槽位已清空则记录 `metadata.memory_refs_missing` 提示后继续发送。
  - 参照 `learning-continuation` 的防泄漏经验，记忆附加仅对当轮生效，后续未勾选回合与小老师父历史均不重新注入整篇 L3 正文。

### 6. 移动端单栏工作台与零原生依赖记忆图谱

- **路由布局（`apps/mobile/app/`）**：
  - `app/memory/index.tsx`（记忆首页 Hub，侧边栏一级入口「记忆」）
  - `app/memory/l1.tsx`（L1 镜像：顶部横向 Surface 药丸 + Pending 角标 + 刷新按钮 + Snapshot/Changes/Queries 分段切换 + 实体卡片跳原处）
  - `app/memory/l2/[surface].tsx` 与 `app/memory/l3/[slot].tsx`（共用 `MemoryDocWorkbench`：顶部 L1/L2/L3 切换 + 文档横向列表；中部全宽切换「渲染 / 行号 / 原文编辑」，渲染态将条目按分区+可点脚注芯片原生渲染，解决 Markdown 引擎对 `[^1]` 跳转与 `<!--m_xxx-->` 锚点滚动高亮的兼容问题；底部固定操作条展开 `MemoryRunSheet`）
  - `app/memory/graph.tsx`（记忆图谱）
  - `app/settings/memory.tsx`（记忆设置，也可从「我的」进入）
- **零原生依赖双区记忆图谱实现（`MemoryGraphCanvas.tsx` + `MemoryHierarchyTree.tsx`）**：
  - 采用适合 9:16 竖屏手机的**上下双区双向联动布局**，不引入 `react-native-svg`：
    - **上半区（~46% 屏高，手机适配同心三环 `MemoryGraphCanvas`）**：直接消费 `packages/domain/src/memory/graph.ts` 坐标，画布缩放仅变换节点中心 `(x, y)`，而节点保持屏幕最小可视直径（L3 `12dp` / L2 `9dp` / L1 `6dp`）、簇标签保持屏幕固定字号（`11–12dp`）防缩成蚂蚁字；手势层采用 `PanResponder` 支持单指平移，点击时在落点 **28dp 半径内执行最近邻节点吸附（Nearest-Node Snap）** 解决小屏盲点难题；右下角悬浮 `+ / - / 居中适配`，顶部提供 `L1 / L2 / L3` 图层开关。
    - **下半区（~54% 屏高，纯文字分层树 `MemoryHierarchyTree`）**：消费 `buildMemoryTree(graph, layerOn)`，以可展开/折叠的纯文字树展示 `L3 槽位 → L3 判断 → [L2 surface 分组 (N 条)] → 具体 L2 条目 → 具体 L1 实体`，并在末尾提供 `[未归纳] L2 / L1` 兜底分组（L3 为空时仍完整可读）。支持「展开全部 / 收起」；点树行时展开子级并同步高亮居中上方同心圆的 2 跳证据链；点上方圆点时下方文字树自动展开路径并滚动高亮该行；每条有效节点行右侧均提供「查看」按钮直达对应 `/memory/l3/[slot]?focus=...`、`/memory/l2/[surface]?focus=...` 或 `/memory/l1?surface=...&ref=...`。

## Risks / Trade-offs

1. **DeepSeek Flash 结构化 JSON 遵循与长文分块耗时**
   - *风险*：移动端直接使用 DeepSeek Flash 执行 `update`/`audit`/`dedup` 时，可能出现代码块包裹 JSON、偶发编造 ref 或输出禁词。
   - *缓解*：解析器剥离 `<think>` 与 Markdown 围栏，严格执行 chunk-local ref 白名单 + 禁词护栏 + 失败不推游标，并在 `tasks.md` 中安排真实 DeepSeek Flash 冒烟验证门禁（验证中文 L1→L2、L2→L3、Audit、Dedup 与 `write_memory` 端到端通过）。
2. **渲染态脚注点击与锚点滚动高亮**
   - *风险*：`react-native-enriched-markdown` 不支持任意 HTML `<span id="m_xxx">` 锚点跳转与自定义脚注链接重写。
   - *缓解*：在 L2/L3 渲染视图中基于 `parseMemoryDoc()` 的结构化结果，按 `## Section` + 条目卡片渲染正文与可点击脚注徽章（`[^1] chat:sess_1`），既天然保留原汁原味的 Markdown 原文编辑模式，又能精准实现点击脚注跳转、复合 ID 支持以及 `?focus=m_ULID` 精准滚动与高亮动画。
3. **图谱在大量 L1 实体下的视图数量压力**
   - *风险*：若用户累积数百个聊天/题卡，纯 RN View 同时渲染上千条静态边会导致首帧卡顿。
   - *缓解*：对超出阈值（如单 surface 超过 80 条）的 L1 节点按最新活跃优先裁剪并在图谱顶部提示展示范围；默认态仅绘制选中节点 2 跳边及精简骨架软边，点选节点后立即完整高亮全部 2 跳强/软边。
4. **备份体积上限（20 MiB）与 `memory_traces` 增长**
   - *风险*：长期使用后 `memory_traces` 和 `memory_snapshot_changes` 持续追加可能占用备份空间。
   - *缓解*：`chat:query` payload 截断至 2,000 字符（与上游一致），工作台提供「清空变更日志」与「清空 Trace」操作，备份导出继续严格执行 20 MiB 上限校验。

## Stage 1 加固设计（基于实现审查与真实 DeepSeek Flash 实测）

详见评估报告 [docs/evaluation/memory-system-review-and-regression-plan.md](../../../docs/evaluation/memory-system-review-and-regression-plan.md)。在归档 `add-memory-system` 前收口以下关键设计调整（零新表、零 Schema 变更）：

1. **解耦「撤权隔离」与「正常 L2 文案修订」并实现条目级来源精确归因（修复 `M-BE-01` / `M-BE-02` / `M-BE-06`）**：
   - **如何解决「模型只输出裸 `chat`/`quiz`、同批有问答 A/B 无法分辨依赖谁」的问题**：
     - 落盘的 L3 Markdown 文档仍严格保持 DeepTutor 契约（底部脚注只写裸 surface 名 `[^1]: chat`、`[^2]: quiz`）。
     - 在 `update_l3` 与 `audit_l3` 送给模型的分块输入中，为每条 L2 事实附带短分块内序号标签（如 `[E1]`、`[E2]`，与该 L2 条目及其底层 L1 实体集合确定性映射），并在模型 JSON 输出契约中要求返回 `evidence_ids: string[]`（例如 `{"text":"...","section":"...","refs":["chat","quiz"],"evidence_ids":["E1","E3"]}`）。
     - **唯一候选自动补全 + 多候选强校验规则（杜绝并集误记无关来源）**：
       - 写盘前按该事实引用的每个 `surface` 检查当前分块中的候选 L1 来源集合：
         - 若某引用 `surface` 在当前分块内仅存在**唯一候选来源**（例如 `quiz` 在本批只有 1 条测验），即使模型未在 `evidence_ids` 中列出该模块标签，系统也允许自动补全该唯一来源；
         - 若某引用 `surface` 在当前分块内存在**多个不同候选来源**（例如 `chat` 同时有会话 A 与会话 B），模型**必须**在 `evidence_ids` 中提供指向该模块的有效分块标签；若缺失 `evidence_ids`、包含非法/未知标签、或未能覆盖任意多候选引用模块，**绝不取并集兜底**，而是判定该条事实**校验失败并拒绝写入**，同时**保留对应分块的增量游标**（遵循失败不推游标契约）；
       - 校验通过后，将 `evidence_ids`（及唯一候选自动补全项）映射的底层 L1 实体集合写入 `memory_meta.source_entities[l3EntryId]`（如 `{ chat: ["chat:s_A"], quiz: ["quiz:mastery:p1:e1"] }`），确保不会把同批未被选中的无关会话 B（`chat:s_B`）混入依赖；
       - 仅对**无模型参与的人工 `saveRaw` 原文编辑**（用户手动新增一个裸模块脚注）按该模块当前有效来源刷新 `source_entities[id]`；`audit_l3` 仅改写文案且未增删 `refs`、未提供新 `evidence_ids` 时保留该条目既有 `source_entities[id]`，新增多候选模块引用或 `insert` 新条目时同样适用多候选强校验。
   - **三向判定口径**：
     - **正向润色**：润色 L2 文案（或对 L2 跑去重/审计/撤销）时，只要该条 L3 记录的 `source_entities` 仍然有效且未受限，该条 L3 在工作台、`read_memory` 与聊天附件中**全部保持可见**；
     - **反向隔离（撤销无关 B）**：同一模块 `chat` 中存在问答 A 与无关问答 B；若画像只依赖 A + 测验，**撤销无关的 B 后，该条画像仍保持可见**；
     - **精准撤权（撤销实际依赖 A）**：撤销该画像实际依赖的 A 后，**即使同模块仍有其他可用记录**，该条画像立即从 `read_memory` 与聊天附件两条模型输入路径中同时消失。
   - `saveRaw` 保存 L3 文档时按当前有效 `entry.refs` 刷新或移除对应 `source_entities[id]`，禁止沿用过期记录导致新增合法引用后条目隐身。
   - L3 `saveCuration` 严禁将同次删改中无关被删条目的 `removedPins` 广播混入其他条目，仅按每条最新 `entry.refs` 与实际保留/合并来源计算。
2. **Audit 分批策略修复、文本规范化与 `L3/recent` 原活动日期上下文（修复 `M-BE-03` / `M-BE-05` / `M-BE-07`）**：
   - **修复 L2 `audit` 5→12 膨胀的真实根因**：当前 `consolidator.ts` 虽已在单批内对来源去重，但 `batchSize = Math.ceil(bullets.length / budget)` 在默认 `budget = 20`、条目数为 `5` 时算出 `batchSize = 1`，把同源 5 条强拆成 **5 个 1 条目批次**，同一会话全文仍被发送 5 次并反复 `insert`。改为按字符预算（`max_chunk_chars`）与**共享来源实体聚合分批**（同源条目优先聚在同一批内一次审计，仅当超出单批字符上限才拆分，并在每批附带该来源已有同组条目视图），同时在 `applyLineEdits` / `curation-edits.ts` 统一剥离 `text`/`new_text` 前导列表符（`^\s*[-*•]\s+`）消除 `- - ` 双短横线。
   - `L3/preferences` 去重放行用户显式偏好的绝对化用语（校验 `isMemoryLine`）；合并引用时按 `isValidMemoryReference` 归一化，且配对的 `replace` 失败时联动取消对应 `delete` 防止静默丢引用。
   - **`L3/recent` 按可追溯的原活动时间归类（禁止用 L2 整理时间代替）**：L2 条目的 `m_<ULID>` 记录的是整理时间而非活动发生时间（上月做的题今天首次整理会被错标为今天）。L2→L3 拼装时必须按 L2 条目引用的 L1 实体反查其**原始活动时间戳**（取所引有效 L1 实体的最新 `entity.timestamp` 格式化为 `YYYY-MM-DD`，仅当无可用 L1 时间戳时才回退），确保「今天做、今天整理」进「本周」，「上月做、今天首次整理」准确归入「更早」。
3. **偏好工具自然句式与解析/护栏细节（修复 `M-BE-04` / `M-BE-08`–`M-BE-11`）**：
   - `explicitPreference()` 扩充对中英文偏好编辑/记录常用句式（`把.*偏好.*改`、`修改/更新偏好`、`记录一下`、`preference`）的匹配，并放宽 `op === "edit"` 命中既有 `target_id` 时的时间词要求。
   - `document.ts` 允许紧贴中文正文的脚注 `[^1]` 并合并重复 `## Section`；`guards.ts` 放行中文弯引号 `“...”` 且校验 L2 引用 surface 归属；`consolidator.ts` 更新纯元数据时用当前时钟；`recall.recent()` 保持与 `snapshot("quiz")` 一致的作废定性评估过滤。
4. **移动端交互与导航修复（修复 `M-UI-01`–`M-UI-14`）**：
   - `l1.tsx` 与 `MemoryHierarchyTree.tsx` 的 `<FlatList>` 补传 `extraData`；`l1.tsx` 滚动门控在 `relevant` 挂载后执行；图谱树采用一次性 `revealTick` 避免展开上方分支抢滚。
   - `chat.tsx` / `WorkspaceDrawer.tsx` / `navigation.ts` 改为复用根 `(tabs)` 栈打开原会话并兼容 `sessionId`，切换新对话或侧栏时清除 `returnToMemory`。
   - `settings/memory.tsx` 允许小数输入中间态（`"0."`）仅在失焦/保存时格式化；`MemoryDocWorkbench` 与 `cards.tsx` 为焦点滚动增加一次性消费守卫，并抽取 `resolveFootnoteTarget` 统一按钮可用态与跳转逻辑；`MemoryRunSheet` 每次打开同步最新设置且 `consolidator.reset()` 清空 `history`；Android 端表单与 `ChatSheet` 启用跨平台 `KeyboardAvoidingView behavior="padding"`；`ChatConversation` 回填保留 `memorySlots` 并允许窄屏底栏折行。
5. **4 层回归门禁**：补齐 `domain`、`app-host`、`apps/mobile` 回归单测，以及可复用真实 DeepSeek Flash 冒烟脚本 `packages/app-host/scripts/smoke-memory.ts`（`"smoke:memory"`）与 Android 真机 6 场景回归验收。
