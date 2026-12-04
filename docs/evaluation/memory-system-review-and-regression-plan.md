# Learn Pace 记忆系统（`add-memory-system`）实现评估、问题清单与回归测试方案

- **评估日期**：2026-12-03
- **评估对象**：[openspec/changes/add-memory-system](../../openspec/changes/add-memory-system/proposal.md) 及 `repo/learn-pace-mobile/` 对应实现代码
- **上游基准**：`upstream/deeptutor`（`1284116f9`）及 [deeptutor-user-profile-review.docx](./deeptutor-user-profile-review.docx)
- **验证基线**：
  - 自动化单测：`corepack pnpm test` — **48 个测试文件 / 395 项测试全部通过**
  - 静态类型检查：`corepack pnpm typecheck` — **5 个 workspace 包全部通过**
  - 真实模型端到端实操：使用 `repo/learn-pace-mobile/.env` 中配置的 `openai/deepseek-v4.1-flash` 完整跑通 8 段真实数据流转，并针对发现的后端缺陷执行确定性脚本实况复现
  - 真机视觉核对：检查 [android-graph.png](../../tmp/memory-validate/android-graph.png)（Android 真机 `86ceabbf`）及全部移动端页面源码

---

## 一、总体结论与实操数据流转汇总

### 1.1 总体评价

1. **架构与规格覆盖完整**：`domain`（纯 TS 文档/护栏/分块/行编辑/同心圆图谱与层级树）、`runtime`（无状态流式 `streamTextCompletion`）、`infra`（SQLite v10→v11 五张记忆表与 19 表原子快照）、`app-host`（L1 适配器、Recall、Consolidator、`read_memory`/`write_memory`、记忆附加、v11 备份恢复）与 `apps/mobile`（记忆首页、L1/L2/L3 单栏工作台、零原生依赖双区图谱、记忆设置与 LF01 集成）均已完整落地，且**未新增任何原生 Android 模块**。
2. **存在必须修复的真实缺陷**：通过源码对抗审查与真实 DeepSeek Flash 全链路实操，共定位 **25 项具体问题**——其中 **4 项 P0（高危数据流/交互阻断）**、**13 项 P1（Major 功能与移动端交互缺陷）**、**8 项 P2（Minor 边界与体验打磨）**。核心后端 P0/P1 问题均已通过脚本实测 100% 复现。

### 1.2 真实 DeepSeek Flash 端到端操作与数据流转记录

| 阶段 | 实际操作 | 数据落库与流转观察 | 结论 |
|---|---|---|---|
| **Flow 1 · LF01 偏好写入与小老师隔离** | 锁定本机 `language=zh`；普通问答提问 TypeScript `extends` 并说「请记住以后代码例子优先用 TypeScript」；从回复发起小老师侧聊故意说「记住以后永远用 Rust」 | 普通问答自动调 `write_memory` 写入 `L3/preferences` 与 `chat:preference_stated` Trace；小老师不挂载记忆工具、不写 `chat:query` Trace、不进 L1 `chat` | 通过 |
| **Flow 2 · L1 镜像、刷新与 Recall** | 收藏知识卡（`notebook`）、写入精通测验错题（`quiz`），执行 `workspace.inspect`、`refreshSnapshot("chat")`、`recall.recent()` | L1 检出 3 个实体且 `pending=1`；刷新 `chat` 后写 `memory_snapshot_changes` 且 `pending` 归零；`recall` 返回 3 条活动与 1 条查询 | 通过 |
| **Flow 3 · L1→L2 更新与续聊指纹重抽** | 跑 `L2/chat`、`notebook`、`quiz` 更新；随后同会话追问 `infer` / `ReturnType` 再跑 `L2/chat` 更新 | `L2/chat` 首次产出 4 条；续聊后检测到会话指纹变化成功重抽至 5 条，脚注 `[^1]: chat:<sid>` 正确归并 | 通过 |
| **Flow 4 · L2→L3 综合与偏好保护** | 跑 `L3/profile`、`recent`、`scope` 更新；对 `L3/preferences` 尝试 `update`/`audit` | `profile`（3 条双源）、`recent`（8 条）、`scope`（3 条）均产出裸 surface 脚注；`L3/preferences` 明确拒绝 `update`/`audit` | **暴露 `M-BE-07`（当日活动全归「更早」）** |
| **Flow 5 · L2/L3 Audit、Dedup 与 Undo** | 跑 `L2/chat audit`、`L3/profile audit`、`L2/chat dedup`、`L2/chat undo` | L3 Audit 正确注入裸 surface 对应 L2 正文（无上游 `malformed L2 id` 缺陷）；Undo 正确回滚 | **暴露 `M-BE-01`（改 L2 后 L3 隐身）与 `M-BE-03`（`- - ` 双短横线 + 5→12 膨胀）** |
| **Flow 6 · 记忆附加与图谱/树投影** | 新会话勾选 `memoryRefs: ["profile", "preferences"]` 发送；构建同心圆图谱与分层树 | `messages.metadata.memory_refs` 与 `memory_context_used: true` 正常落库；图谱产出 39 节点 / 37 边 / 5 树根 / 32 个 2 跳邻接 | 受 `M-BE-01` 影响，附加时 `profile` 中引用 `chat` 的 2 条被静默过滤 |
| **Flow 7 · 缺陷实况复现** | 分别执行 L2 润色、L3 `saveRaw` 增引用、`write_memory` 修改偏好句式、`L3/preferences` 绝对化词去重 | 4 类问题全部按预期复现 | 见下文问题清单 |
| **Flow 8 · v11 备份导出与恢复** | 导出含 5 张记忆表的 19 表备份，在新库执行 `inspectBackup` + `restoreBackup` | `schema_version: 11`、SHA-256、预览计数（`memory_docs`/`memory_traces`/`hasMemorySettings`）与恢复后总览完全一致 | 通过 |

---

## 二、详细问题清单与修复建议

### 2.1 后端、领域与数据流问题（`M-BE-01` – `M-BE-11`）

#### `M-BE-01` [P0 · 已实测复现] 正常编辑 / Audit / Dedup / Undo L2 文档会静默清空下游 L3 在对话中的可见性
- **代码位置**：
  - [evidence.ts](../../repo/learn-pace-mobile/packages/app-host/src/memory/evidence.ts#L75-L89)
  - [service.ts](../../repo/learn-pace-mobile/packages/app-host/src/memory/service.ts#L101-L107)（工作台 `readDocument`）与 [service.ts](../../repo/learn-pace-mobile/packages/app-host/src/memory/service.ts#L211-L224)（对话 `readL3`）
- **复现条件与现象**：
  1. 生成 `L3/profile` 或 `L3/scope`（引用 `chat`），此时 `readL3` 正常返回全部条目。
  2. 用户对 `L2/chat` 做任何正常维护（例如原文修正错别字、跑一次 `audit`、`dedup` 或 `undo`）。
  3. 实测结果：工作台 `readDocument` 仍完整显示 L3 条目（`count=1`），但对话 `read_memory` 与 LF01 记忆附加调用的 `readL3` 立即返回 **`count=0`**（所有引用 `chat` 的 L3 条目被静默丢弃），出现「工作台看得见、聊天却提示空记忆」的严重双标。
- **根因分析**：
  - Task 4.5 为拦截已撤权 IMA 知识库的派生记忆，在 `l3Evidence()` 中对 `meta.l2_evidence` 做了全量 L2 条目正文指纹精确匹配（`pins.every(([ref, fp]) => current[ref] === fp)`）。该逻辑无法区分「来源撤权/删除」与「用户/Consolidator 正常改写或去重 L2 文案」，导致任何正常维护 L2 都会误杀全部下游 L3。
- **修复建议**：
  - **解耦「撤权隔离」与「文案版本一致」，并精确归因到实际依赖实体**：
    1. 在 L3 整理输入给每条 L2 条目附带批次内短标签（如 `[E1]`、`[E2]`），要求模型在 JSON 中通过 `evidence_ids` 回传本条 L3 实际依据的短标签（同时仍保持 Markdown 脚注仅存裸模块名 `refs: ["chat", "quiz"]`）：当某引用模块在当前分块内仅有唯一候选来源时允许自动补全；存在多个候选来源时必须校验有效 `evidence_ids`，缺失或非法导致无法确认具体依赖的事实按校验失败拒绝写入且不推进对应游标（严禁取并集把同批无关会话混入依赖）；校验通过后写入 `memory_meta.source_entities[l3Id]`（仅人工 `saveRaw` 新增模块脚注时按该模块当前有效来源刷新）；
    2. 只要该 L3 条目依赖的底层 L1 实体仍然有效且未受限，用户对 L2 的正常润色、审计、去重或撤销不会导致 L3 在 `read_memory` 与聊天附件中静默消失；
    3. 必须用同一组数据三步连验（画像依赖问答 A 与一条测验，同批还存在无关问答 B）：① 润色 L2 后仍可见；② 撤销无关问答 B 后仍可见；③ 撤销实际依赖的问答 A 后（即使 B 或同模块仍有其他可用记录），该条画像必须从聊天附件与 `read_memory` 两条模型输入路径中同时消失。

---

#### `M-BE-02` [P0 · 已实测复现] L3 原文编辑（`saveRaw`）为已有条目新增合法模块引用后，该条目立刻被 `readL3` 隐藏
- **代码位置**：[service.ts](../../repo/learn-pace-mobile/packages/app-host/src/memory/service.ts#L163-L168)
- **复现条件与现象**：
  1. `L3/scope` 已有条目 `m_xxx` 引用 `chat`，且 `L2/notebook` 存在有效内容。
  2. 用户通过原文编辑给 `m_xxx` 补充引用 `notebook`（`[^1]: chat`、`[^2]: notebook`）并保存。
  3. 实测结果：`readL3(["scope"])` 立即从 `1` 变为 `0`，且之后重复 `saveRaw` 同一条目 ID 也无法恢复。
- **根因分析**：`saveRaw` 中 `if (Object.hasOwn(pins, id)) return [id, pins[id]]` 遇到已有 `id` 时直接沿用旧 `pins`，从未将新增的 `notebook` 写入 `l2_evidence[id]`；而 `l3Evidence()` 要求 `[...surfaces].every((s) => pinnedSurfaces.has(s))`，导致新引用的 `notebook` 永远校验失败。
- **修复建议**：
  - 在 `saveRaw` 中，对每条保存后的 L3 条目按当前 `entry.refs` 补齐缺失 surface 的有效引用记录，同时剔除已从 `entry.refs` 中删除的旧 surface pin（确保与最新引用集合 1:1 对齐）。

---

#### `M-BE-03` [P0 · 真实模型实测复现] DeepSeek Flash 执行 `audit` 产出双短横线 `- - `，且 L2 `audit` 出现分块与条目膨胀
- **代码位置**：
  - [curation-edits.ts](../../repo/learn-pace-mobile/packages/app-host/src/memory/curation-edits.ts)
  - [line-doc.ts](../../repo/learn-pace-mobile/packages/domain/src/memory/line-doc.ts)
  - [consolidator.ts](../../repo/learn-pace-mobile/packages/app-host/src/memory/consolidator.ts#L436-L480)
  - [prompts.ts](../../repo/learn-pace-mobile/packages/app-host/src/memory/prompts.ts)
- **复现条件与现象**：
  1. 实跑 `L2/chat audit` 与 `L3/profile audit` 时，DeepSeek Flash 在 JSON 的 `new_text`/`text` 开头带有 `"- "`，系统直接序列化成 `- - 条件类型联合分发题上...` 和 `- - 学习者询问 TypeScript 的 infer...`。
  2. 原有 5 条 `L2/chat` 条目全部引用同一会话 `chat:<sid>`；审计拼装输入时把整段会话原文重复附在了每一条下方，输入暴涨并拆成 5 个 chunk，模型在 5 轮中不断触发 `insert`，把 5 条膨胀成 **12 条重复条目**。
- **根因分析**：
  1. 行编辑未清洗模型文本开头自带的 Markdown 列表前缀（`- ` / `* ` / `• `）。
  2. 当前 `consolidator.ts#L458-L468` 虽然已在**单批内**对 `referenced` 来源去重，但因 `batchSize = Math.ceil(bullets.length / budget)` 在默认 `budget = 20`、条目数为 `5` 时算出 `batchSize = 1`，把同源 5 条强拆成 **5 个 1 条目批次**，导致同一会话全文仍被发送 5 次，每批独立触发 `insert` 造成 5→12 膨胀。
- **修复建议**：
  1. 在 `applyLineEdits`（或 `curation-edits.ts` 归一化层）循环剥离 `text` / `new_text` 开头的 `^\s*[-*•]\s+`。
  2. 改为按字符预算（`max_chunk_chars`）与**共享来源实体聚合分批**（同源 5 条在未超单批字符上限时合并为同一批一次审计，不再按 `bullets.length / 20` 拆成 5 个 1 条目请求）。
  3. 收紧 `audit_l2` / `audit_l3` Prompt：明确 `insert` 仅用于补足被严重遗漏的关键矛盾事实，禁止重复改写已有条目。
  4. **验收口径**：拿同源 5 条样本检查**整次运行的总请求数与最终条目数**，确认未重复发送 5 次、无重复增补膨胀且零 `- - `（不能只断言「单批内只有一份原文」）。

---

#### `M-BE-04` [P0 · 已实测复现] `write_memory` 前置正则 `explicitPreference()` 误杀常见中英文偏好修改与添加请求
- **代码位置**：[chat-tools.ts](../../repo/learn-pace-mobile/packages/app-host/src/memory/chat-tools.ts#L10-L13) & [L54](../../repo/learn-pace-mobile/packages/app-host/src/memory/chat-tools.ts#L54)
- **复现条件与现象**：
  以下明确指令调用 `write_memory` 均被硬编码正则拦截（返回 `{ saved: false, message: "本轮没有确认可保存的长期偏好。" }`）：
  - `"帮我把之前那条偏好改成优先用 Python"`（`op: "edit"`）
  - `"请记录一下：代码示例用 TypeScript"`（`记录一下` 未命中 `记住|记一下`）
  - `"Please save this preference: use TypeScript"`（`\bprefer\b` 未命中 `preference`）
- **根因分析**：正则关键词集合过窄，且未针对 `op === "edit"`（修改已有偏好）与「偏好」名词搭配做匹配。
- **修复建议**：
  1. 扩充正向匹配词根：覆盖 `记录一下|记下|保存.*偏好|修改.*偏好|更新.*偏好|把.*偏好.*改|偏好改成|平时.*请|默认用|\bpreference\b|\bupdate\b.*\bpreference\b|\bsave\b.*\bpreference\b`。
  2. 当 `op === "edit"` 且已命中真实存在的 `target_id` 时，放宽对「以后/今后」等时间词的硬要求（只要用户本轮明确提到修改/更新/改成偏好且无否定保存指令即可放行）。
  3. 仅在否定词直接修饰保存意愿且整句不含独立正向保存请求时拒绝（避免复合句误判）。

---

#### `M-BE-05` [P1 · 已实测复现] `L3/preferences` 含绝对化词条目在 `dedup` 时丢弃合并脚注；L3 `dedup` 遗留 `m_ULID` 亦会误删引用
- **代码位置**：
  - [curation-edits.ts](../../repo/learn-pace-mobile/packages/app-host/src/memory/curation-edits.ts#L103,L122-L125,L138,L148-L158)
  - [consolidator.ts](../../repo/learn-pace-mobile/packages/app-host/src/memory/consolidator.ts#L490)
  - [line-doc.ts](../../repo/learn-pace-mobile/packages/domain/src/memory/line-doc.ts#L87-L91)
- **复现条件与现象**：
  1. **实测已复现**：`L3/preferences` 中有两条 `"总是用 TypeScript 写代码"`（引用不同 `chat:<ULID>`），跑 `dedup` 后，补发的合并引用 `replace` 因包含禁词 `总是` 被 `memoryTextError` 拒绝，而 `delete` 仍执行成功，导致剩余条目从 2 条引用掉成 1 条引用。
  2. 若 L3 文档在 `merge` 前带有遗留 `m_ULID` 引用，`curation-edits.ts:124` 会把该 `m_ULID` 拷回 `edit.refs`，随后 `applyLineEdits` 校验 `isValidMemoryReference` 失败拒掉 `replace`，而配对的 `delete` 仍被执行。
- **修复建议**：
  1. 为 `L3/preferences` 传入 `allowAbsolutist: true`（或使用 `isMemoryLine` 校验），因为显式偏好来自用户亲口约束（如「总是用中文」「永远给代码」），不应套用 AI 归纳客观性禁词表。
  2. `curation-edits.ts` 在合并 `refs` 时过滤并归一化只保留通过 `isValidMemoryReference(ref, key)` 的引用；且当一组「合并到 Lx」的 `replace` 失败时，必须联动取消其配对的 `delete`，确保原子性不丢数据。

---

#### `M-BE-06` [P1 · 源码确认] L3 `saveCuration` 将被删条目的 `removedPins` 污染到无关被编辑条目，且不清理已移除引用
- **代码位置**：[consolidator.ts](../../repo/learn-pace-mobile/packages/app-host/src/memory/consolidator.ts#L308-L323)
- **复现条件与现象**：
  1. 在一次 L3 `audit` 或 `dedup` 中，若同时删除条目 B（引用 `kb`）并微调无关条目 A（仅引用 `chat`），第 322 行 `{ ...before, ...removedPins, ...sources }` 会把 B 的 `kb` pin 混入 A 的 `l2_evidence[A]`；后续撤权/删除 `kb` 时误伤 A。
  2. 若 `audit` 把条目 A 的引用从 `["chat", "kb"]` 收缩为 `["chat"]`，`before` 仍保留旧的 `kb` pin，撤权 `kb` 仍会隐藏 A。
- **修复建议**：
  - 仅按条目当前实际 `entry.refs` 对应的 surface 过滤保留/写入 `l2_evidence[entry.id]`；不要把全篇所有被删条目的 `removedPins` 广播合并给无关条目（仅在显式合并来源时按当前 `entry.refs` 计算）。

---

#### `M-BE-07` [P1 · 真实模型实测复现] `L3/recent` 缺少时间上下文，当日活动被全部归类到 `## 更早`
- **代码位置**：[consolidator.ts](../../repo/learn-pace-mobile/packages/app-host/src/memory/consolidator.ts#L329-L347)（L2→L3 输入片段构造）
- **复现条件与现象**：真实 DeepSeek Flash 实跑中，2 分钟前刚生成的 8 条 `chat/notebook/quiz` L2 事实在执行 `L3/recent update` 后**全部被写入 `## 更早`**，而非 `## 本周`。
- **根因分析**：传给 L3 的 L2 文本只有 `### surface: chat` 与 `- [分区] 正文`，未附带原始活动日期；且注意**不能**从 L2 条目 ID `m_<ULID>` 解码日期（该 ULID 记录的是整理时间，会把上月做的题今天首次整理错标成今天）。
- **修复建议**：
  - 按每条 L2 引用的 L1 实体反查可追溯的**原始活动时间戳**（取所引有效 L1 实体的最新 `entity.timestamp` 格式化为 `YYYY-MM-DD`，仅无可用 L1 时间戳时才回退），在喂给 `L3/recent` 的片段中附带 `[YYYY-MM-DD]` 日期前缀；
  - **验收口径**：必须同时覆盖「今天做、今天整理 → 本周」与「上月做、今天首次整理 → 更早」两例。

---

#### `M-BE-08` [P2 · 源码确认] `document.ts` 强制 `[^1]` 前有空格且重复 `## Section` 未合并
- **代码位置**：[document.ts](../../repo/learn-pace-mobile/packages/domain/src/memory/document.ts#L29,L50-L55)
- **问题说明**：
  1. `trailingMarkers = /(\s+(?:\[\^\d+\]\s*,?\s*)+)$/` 要求第一个脚注标记前必须有空白字符。中文用户在原文编辑中习惯写 `- 练习约分[^1] <!--m_ULID-->`（无空格），解析会得到 `refs: []` 导致 `saveRaw` 拒存。
  2. 原文若包含两个同名 `## 话题` 标题，解析会生成两个重复 section 而非合并。
- **修复建议**：将前导 `\s+` 改为 `\s*`（允许紧贴中文正文写 `[^1]`）；遇到同名 `## Section` 时复用 `getMemorySection(doc, name)` 合并。

---

#### `M-BE-09` [P2 · 源码确认] `guards.ts` 未放行中文弯引号 `“...”` 且 L2 引用未校验归属 surface
- **代码位置**：[guards.ts](../../repo/learn-pace-mobile/packages/domain/src/memory/guards.ts#L19,L24-L28)
- **问题说明**：
  1. `stripQuoted` 仅剥离了 `"..."` 和 `「...」`，未剥离中文模型极常输出的弯引号 `“...”`（`U+201C` / `U+201D`），可能导致引用用户原话被误拦。
  2. `isValidMemoryReference` 对 L2 仅检查 `isMemoryEntityRef(ref)`，未检查 `splitMemoryRef(ref).surface === key.docKey`，允许 `saveRaw` 在 `L2/chat` 中写入 `quiz:...` 跨模块引用。
- **修复建议**：在 `stripQuoted` 补充 `“[^”]*”`；在 `isValidMemoryReference` 中对 L2 增加 `splitMemoryRef(ref).surface === key.docKey` 约束。

---

#### `M-BE-10` [P2 · 源码确认] `consolidator.ts` 仅更新元数据未改正文时写出过期 `updated_at`
- **代码位置**：[consolidator.ts](../../repo/learn-pace-mobile/packages/app-host/src/memory/consolidator.ts#L234-L238)
- **问题说明**：当模型返回 `{"facts": []}` 仅推进游标而正文未变时，`memory_meta.updated_at` 复用了旧 `previous.row.updated_at` 而非 `clock.nowSeconds()`。
- **修复建议**：写入 `memory_meta` 时统一使用当前 `this.memory.clock.nowSeconds()`。

---

#### `M-BE-11` [P2 · 源码确认] `recall.recent()` 对无 `QuizAttempt` 的已作废定性评估未做过滤
- **代码位置**：[l1-adapters.ts](../../repo/learn-pace-mobile/packages/app-host/src/memory/l1-adapters.ts#L96,L108-L109)
- **问题说明**：`recall.recent()` 调用 `activity("quiz")`（`includeContent=false`）时传入空 `interactions = []`，跳过对 `interaction.grade.questions[id].voided` 的检查，可能让已被作废的定性评估出现在 `recall` 中（而 `snapshot("quiz")` 已排除它）。
- **修复建议**：在 `quizSource` 中即使 `includeContent=false` 也轻量读取已作废题卡集合（或仅在存在定性评估路径时查询）保持 `activity` 与 `snapshot` 口径完全一致。

---

### 2.2 移动端 UI 与导航交互问题（`M-UI-01` – `M-UI-14`）

#### `M-UI-01` [P1 · 源码确认] L1 镜像 `<FlatList>` 漏传 `extraData={flash}` 导致深链高亮不刷新或常驻不消退
- **代码位置**：[apps/mobile/app/memory/l1.tsx](../../repo/learn-pace-mobile/apps/mobile/app/memory/l1.tsx#L54-L60) & [L105-L127](../../repo/learn-pace-mobile/apps/mobile/app/memory/l1.tsx#L105-L127)
- **问题说明**：`setFlash(targetRef)` 与 2.8 秒后的 `setFlash("")` 未改变 `entities` 数组引用，`<FlatList>` 未传 `extraData={flash}`，React Native `VirtualizedList` 跳过已挂载 item 的重渲染，导致目标卡片不高亮或高亮后不消失。
- **修复建议**：给 `<FlatList>` 传入 `extraData={flash}`。

---

#### `M-UI-02` [P1 · 源码确认] L1 跨模块深链切换时 `scrollToIndex` 与未挂载 `<FlatList>` 竞态
- **代码位置**：[apps/mobile/app/memory/l1.tsx](../../repo/learn-pace-mobile/apps/mobile/app/memory/l1.tsx#L45-L60,L105)
- **问题说明**：切 surface 时 `entities` 先读到旧缓存 `data?.snapshots`，但 `<FlatList>` 仅在 `relevant`（`data?.surface === surface`）为真时才挂载；`useEffect` 未以 `relevant` 为门控，140ms 定时器打到 `list.current === null` 后不再重试。
- **修复建议**：将滚动 `useEffect` 依赖并门控在 `Boolean(relevant)` 上，且消费完一次深链 `ref` 后清理标记，并补充 `onScrollToIndexFailed` 回退（按估算高度 `scrollToOffset` 后二次重试）。

---

#### `M-UI-03` [P1 · 源码确认] 图谱文字树 `<FlatList>` 漏传 `extraData={selected}` 导致点击叶子行不高亮
- **代码位置**：[MemoryHierarchyTree.tsx](../../repo/learn-pace-mobile/apps/mobile/src/components/memory/MemoryHierarchyTree.tsx#L33,L53-L62,L70-L98)
- **问题说明**：点击任意叶子行（所有 L1 实体行、无子级的 L2/L3 行）直接 `onSelect(row.nodeId)` 返回而不触发 `setExpanded`，`visible` 引用未变且 `<FlatList>` 缺少 `extraData={selected}`，导致选中态高亮不移动。
- **修复建议**：给 `<FlatList>` 传入 `extraData={selected}`。

---

#### `M-UI-04` [P1 · 源码确认] 图谱文字树 `reveal` 永不清空，展开上方分支会把列表强行拽回旧位置
- **代码位置**：[MemoryHierarchyTree.tsx](../../repo/learn-pace-mobile/apps/mobile/src/components/memory/MemoryHierarchyTree.tsx#L38-L51)、[graph.tsx](../../repo/learn-pace-mobile/apps/mobile/app/memory/graph.tsx#L54-L62)
- **问题说明**：点击上方同心圆圆点后设置 `reveal`，但在树内继续操作时从未清零 `reveal`；后续展开/收起上方任意分支导致 `position` 变化，触发 `useEffect([position, reveal])` 强行把列表滚回旧圆点对应行。
- **修复建议**：仅用递增版本号 `revealTick`（一次性消费）触发自动滚动，并在用户点击树行或手动滚动列表时立即放弃旧 `reveal`。

---

#### `M-UI-05` [P1 · 源码确认] L1 `chat` 跳回原会话叠出重复 `(tabs)` 栈、`returnToMemory` 泄漏且未兼容 `sessionId` 参数
- **代码位置**：
  - [apps/mobile/app/(tabs)/chat.tsx](../../repo/learn-pace-mobile/apps/mobile/app/(tabs)/chat.tsx#L22-L24,L59-L66,L125-L128)
  - [WorkspaceDrawer.tsx](../../repo/learn-pace-mobile/apps/mobile/src/context/WorkspaceDrawer.tsx#L39-L47)
  - [navigation.ts](../../repo/learn-pace-mobile/apps/mobile/src/components/memory/navigation.ts#L21-L22)
- **问题说明**：
  1. `router.push({ pathname: "/chat", params: { openSessionId, returnToMemory: "1" } })` 在根栈上叠起第二个 `(tabs)` 导航器；
  2. `chat.tsx` 从未清除 `returnToMemory`（点「新对话」后页头仍残留返回箭头）；
  3. 从该重复栈打开侧栏切到「学习记录/精通之路/我的」时，因 `/chat` 属于 `primaryPaths`，侧栏不会 `dismissAll()` 回根栈，原主页面活动状态被隔在底层；
  4. `chat.tsx` 未兼容 `design.md` 中的 `sessionId` 参数；`navigation.ts` 丢弃了 `quiz` 自测起源的 `origin.messageId`。
- **修复建议**：
  - 切回已有 `(tabs)/chat` 采用 `router.navigate`（或由 `AppContext` 管理待打开会话并切回根栈）而非叠加第二个 `(tabs)` 栈；若需「返回记忆」快捷入口，在点击「新对话」或侧栏切一级页时立即清除 `returnToMemory` 状态；同时兼容读取 `openSessionId ?? sessionId`。

---

#### `M-UI-06` [P1 · 源码确认] 记忆设置 `NumberField` 吃掉小数点，无法输入 `overlap_ratio`
- **代码位置**：[apps/mobile/app/settings/memory.tsx](../../repo/learn-pace-mobile/apps/mobile/app/settings/memory.tsx#L9-L24)
- **问题说明**：`overlap_ratio` 默认 `0.1`，清空输入 `"0."` 时 `Number("0.") === 0` 触发 `onChange(0)` → `useEffect([value])` 立即把输入框改写回 `"0"` 吃掉小数点，打 `"0.2"` 变成 `"02"`；留空非法值点「保存设置」后，由于 `value` 没变，输入框仍停留在空白文本。
- **修复建议**：将输入框草稿文本受控在父级或仅在 `onBlur` / 保存成功 / 重置默认时将规范化后的数值回写到 `text`，输入过程中允许中间态 `"0."`、`"0.0"` 与空字符串。

---

#### `M-UI-07` [P1 · 源码确认] L2/L3 `?focus=m_ULID` 缺一次性守卫反复重闪，同页变更 `focus` 不触发滚动
- **代码位置**：[MemoryDocWorkbench.tsx](../../repo/learn-pace-mobile/apps/mobile/src/components/memory/MemoryDocWorkbench.tsx#L41-L57,L132-L143)
- **问题说明**：`onLayout` 每次触发都会重新调用 `showFocus(entry.id)`（切视图、整理完成、提示条显隐都会反复抢滚并重闪）；反过来同页更新 `focus` 到另一条已布局条目时 `onLayout` 不再触发。
- **修复建议**：引入 `consumedFocusRef` 记录已消费的 `focus` ID（每个新 `focus` 值仅滚动闪烁一次），并在 `useEffect([focus, view])` 中直接读取已缓存的 `offsets.current[focus]` 执行滚动。

---

#### `M-UI-08` [P1 · 源码确认] 知识卡 `?cardId` 编辑备注时每次换行都把滚动条拉回卡片顶部
- **代码位置**：[apps/mobile/app/learning/cards.tsx](../../repo/learn-pace-mobile/apps/mobile/app/learning/cards.tsx#L50-L51)
- **问题说明**：卡片 `onLayout` 无一次性守卫，点「编辑备注」展开卡片或输入多行备注改变高度时持续触发 `scrollTo`。
- **修复建议**：记录已消费的 `scrolledCardIdRef`，每个 `cardId` 深链只滚动定位一次。

---

#### `M-UI-09` [P1 · 源码确认] `MemoryRunSheet` 不跟随设置更新且 Reset 后重放旧运行日志
- **代码位置**：
  - [MemoryRunSheet.tsx](../../repo/learn-pace-mobile/apps/mobile/src/components/memory/MemoryRunSheet.tsx#L32-L84)
  - [consolidator.ts](../../repo/learn-pace-mobile/packages/app-host/src/memory/consolidator.ts#L125,L155-L160)
- **问题说明**：
  1. `MemoryRunSheet` 关闭时不卸载，改过一次单次预算（`custom=true`）后，去 `/settings/memory` 改默认值再重开抽屉不会拉取新默认值（违反 `memory-workbench-ui` 规格场景）；
  2. `MemoryRunController.reset()` 清空了 `checkpoints` 却漏清 `history`，重进已重置文档会重放重置前的旧日志与 `"整理已完成。"`，并触发多余重载。
- **修复建议**：每次抽屉关闭（或重新打开且非运行中）重置 `custom=false` 并重新读取最新 `MemorySettings`；`consolidator.reset()` 同步执行 `this.history.delete(id)`。

---

#### `M-UI-10` [P1 · 源码确认] Android 端原文编辑、记忆设置与运行抽屉缺少软键盘避让
- **代码位置**：[Shell.tsx](../../repo/learn-pace-mobile/apps/mobile/src/components/Shell.tsx#L20)、[chat-controls.tsx](../../repo/learn-pace-mobile/apps/mobile/src/components/chat-controls.tsx#L133)
- **问题说明**：`Page` 仅依赖 iOS 专属的 `automaticallyAdjustKeyboardInsets`，`ChatSheet` 仅在 `Platform.OS === "ios"` 启用 `behavior="padding"`；在 Android RN 0.88 edge-to-edge 模式下，软键盘弹出可能遮挡原文编辑底部按钮、设置页靠下输入框与运行抽屉数值框。
- **修复建议**：参考 `chat.tsx:123` 与 `thread/[threadId].tsx:33`，在 `ChatSheet` 及需要输入的表单页统一使用跨平台 `<KeyboardAvoidingView behavior="padding">`。

---

#### `M-UI-11` – `M-UI-14` [P2 · 体验与边界打磨]
- **`M-UI-11` 脚注可点击态与实际跳转不一致**（[MemoryDocWorkbench.tsx#L79-L93,L146-L148](../../repo/learn-pace-mobile/apps/mobile/src/components/memory/MemoryDocWorkbench.tsx#L79-L93)）：`enabled` 判断比 `visit()` 宽松，导致部分非法或跨层引用渲染成可点按钮但点击无响应；建议统一提取 `resolveFootnoteTarget(key, ref)` 同时驱动 `enabled` 与 `visit()`。
- **`M-UI-12` 原文编辑态点「记忆整理」残留旧 `draft`**（[MemoryDocWorkbench.tsx#L100-L103,L163-L170](../../repo/learn-pace-mobile/apps/mobile/src/components/memory/MemoryDocWorkbench.tsx#L100-L103)）：在 `raw` 视图直接点底栏「记忆整理」完成后，编辑器仍留旧草稿，点「保存原文」会静默覆盖整理结果；建议整理开始前提示退出编辑态，或整理完成后刷新同步 `draft`。
- **`M-UI-13` LF01 底栏按钮窄屏/大字号挤压**（[chat-controls.tsx#L167](../../repo/learn-pace-mobile/apps/mobile/src/components/chat-controls.tsx#L167) & [ChatConversation.tsx#L569-L576](../../repo/learn-pace-mobile/apps/mobile/src/components/ChatConversation.tsx#L569-L576)）：模型名 + 4 个按钮 + 发送键在 360dp 单行不换行，大字号（≥1.3×）下有截断/裁切风险；建议允许 `composerActions` 折行或将低频按钮折叠。
- **`M-UI-14` 技能/知识库失败回填丢失 `memorySlots`**（[ChatConversation.tsx#L278-L291,L311-L324](../../repo/learn-pace-mobile/apps/mobile/src/components/ChatConversation.tsx#L278-L291)）：`useCurrentVersion` 与 `switchToOrdinary` 回填草稿和引用时未从失败消息的 `metadata.memory_refs` 恢复 `memorySlots`；建议同步回填。

---

## 三、需要补充的回归单测流程与验证方案

为确保上述问题修复后不再回归，建议按 **4 层测试金字塔** 补齐自动化单测与端到端门禁：

### 3.1 Layer 1：Domain 纯规则单测（`packages/domain`）

目标文件：[memory-document.test.ts](../../repo/learn-pace-mobile/packages/domain/src/__tests__/memory-document.test.ts)

| 新增用例 | 覆盖缺陷 | 关键断言 |
|---|---|---|
| `strips leading bullet markers in applyLineEdits` | `M-BE-03` | `replace` / `insert` 传入 `"- 条目"`、`"* 条目"`、`"- - 条目"` 后，序列化产物仅含单个 `"- 条目"` |
| `parses Chinese footnotes without preceding whitespace and merges duplicate sections` | `M-BE-08` | `- 练习约分[^1] <!--m_...-->` 正常解析出引用；两个 `## 话题` 合并为一个 section |
| `allows Chinese curly quotes in objective guardrail` | `M-BE-09` | `学习者原话称“完全理解了”` 放行；不带引号的 `学习者完全理解了` 被拦截 |
| `rejects cross-surface entity refs on L2 documents` | `M-BE-09` | `isValidMemoryReference("quiz:mastery:p1:e1", { layer: "L2", docKey: "chat" }) === false` |
| `allows absolutist wording when editing L3/preferences` | `M-BE-05` | `applyLineEdits` 在 `{ layer: "L3", docKey: "preferences" }` 放行 `"总是用 TypeScript"`，但在 `L2/chat` 仍拦截 |

验证命令（在 `repo/learn-pace-mobile/` 运行）：
```bash
corepack pnpm test packages/domain/src/__tests__/memory-document.test.ts packages/domain/src/__tests__/memory-graph.test.ts
```

---

### 3.2 Layer 2：App-Host 数据流与 Consolidator 回归单测（`packages/app-host`）

#### A. [memory-consolidator.test.ts](../../repo/learn-pace-mobile/packages/app-host/src/__tests__/memory-consolidator.test.ts)

| 新增用例 | 覆盖缺陷 | 关键断言 |
|---|---|---|
| `missing or invalid evidence_ids under multiple candidates fails validation and preserves cursor` | `M-BE-01` | 同批 `chat` 含会话 A 与会话 B、`quiz` 含 1 条测验时，模型返回 `refs: ["chat", "quiz"]` 但省略或错填 `evidence_ids`：断言该事实校验失败不写盘（不把 A/B 并集记为依赖）且不推进该块游标；唯一候选 `quiz` 允许自动补全 |
| `benign L2 polish and revoking unrelated chat keep L3 visible, revoking actual source hides it` | `M-BE-01` | 同批含问答 A、无关问答 B 与一条测验，画像依赖 A + 测验（通过 `[E1]`/`evidence_ids` 精确归因），同一组数据三步连验：① 润色 `L2/chat` 后，画像在 LF01 附件（`memory_refs`）与 `read_memory` 均仍可见；② 撤销无关问答 B 后画像仍可见；③ 撤销实际依赖的问答 A 后（即使同模块仍有其他可用记录），该画像从两条模型输入路径同时消失 |
| `saveRaw on L3 adding or removing valid surface refs updates l2_evidence` | `M-BE-02` | `L3/scope` 已有条目由 `["chat"]` 改为 `["chat", "notebook"]` 并 `saveRaw` 后，`readL3(["scope"])` 仍返回 `count === 1`；若随后撤权 `notebook` 才受影响 |
| `L3 audit/dedup does not contaminate unrelated edited entry with removedPins` | `M-BE-06` | 同时 `replace` 条目 A（`chat`）并 `delete` 条目 B（`notebook`），检查 `meta.l2_evidence[A]` 不含任何 `notebook:*` 键，删除 `notebook` 后 A 依然可见 |
| `L3/preferences dedup with absolutist wording unions trace refs without dropping` | `M-BE-05` | 两条 `"总是用 TypeScript 写代码"` 去重后保留 1 条条目且 `refs.length === 2`（包含两条 `chat:<ULID>`） |
| `L3 dedup with legacy m_ULID ref preserves merged refs atomically` | `M-BE-05` | 含旧 `m_ULID` 引用的 L3 去重时不会出现 `replace` 被拒而 `delete` 生效的数据丢失 |
| `L2 audit batches 5 same-source bullets without sending 5 requests or inflating entries` | `M-BE-03` | 默认 `budget=20` 下拿同源 5 条 `L2/chat` 样本跑整次 `audit`：断言整次运行不拆成 5 次独立请求、最终条目无重复增补膨胀，且模型返回带 `"- "` 的 `new_text` 落库无双短横线 |
| `L3/recent update passes original L1 activity dates (today vs last month curated today)` | `M-BE-07` | 同时验两例：①「今天做、今天整理」携带今日日期归入「本周」；②「上月做、今天首次整理」携带上月原活动日期而非今日整理日期归入「更早」 |
| `reset clears run history so re-subscribing does not replay stale completion logs` | `M-UI-09` | 跑完 `update` 后调用 `runs.reset(key)`，新订阅者 `runs.subscribe(key, fn)` 收到 0 条历史事件 |
| `metadata-only update advances memory_meta.updated_at to current clock` | `M-BE-10` | `{"facts": []}` 推进游标后，`memory_meta.updated_at === clock.nowSeconds()` |

#### B. [memory-chat.test.ts](../../repo/learn-pace-mobile/packages/app-host/src/__tests__/memory-chat.test.ts) & [memory-layers.test.ts](../../repo/learn-pace-mobile/packages/app-host/src/__tests__/memory-layers.test.ts)

| 新增用例 | 覆盖缺陷 | 关键断言 |
|---|---|---|
| `write_memory accepts natural CN/EN preference add and edit phrasings` | `M-BE-04` | 依次验证 `"帮我把之前那条偏好改成优先用 Python"`（`edit`）、`"请记录一下：代码示例用 TypeScript"`（`add`）、`"Please save this preference: use TypeScript"`（`add`）均返回 `saved: true`；纯闲聊/反问与明确拒绝保存（`"这次别记住"`）仍返回 `saved: false` |
| `recall.recent excludes voided qualitative mastery assessments` | `M-BE-11` | 作废无 `QuizAttempt` 的定性评估后，`recall.recent()` 与 `workspace.snapshot("quiz")` 均不包含该条目 |

验证命令：
```bash
corepack pnpm test packages/app-host/src/__tests__/memory-layers.test.ts packages/app-host/src/__tests__/memory-consolidator.test.ts packages/app-host/src/__tests__/memory-chat.test.ts
```

---

### 3.3 Layer 3：移动端逻辑回归测试与 Android 真机走查清单（`apps/mobile`）

建议将移动端易出错的纯状态逻辑抽成可单测辅助函数（或放入 `packages/domain` / 组件单测），并配套一份标准 Android 真机走查步骤：

1. **可自动化校验的纯逻辑用例**：
   - `parseDecimalInput`（`NumberField` 中间态）：输入 `""` → `"0"` → `"0."` → `"0.2"` 全程不被回写吞点，失焦/保存时才格式化；
   - `resolveFootnoteTarget(docKey, ref)`：逐项覆盖 L2 复合 ID、L3 裸 surface、L3 旧 `m_ULID`、`L3/preferences` 的 `chat:<ULID>` 与非法跨层引用，确保 `enabled` 与跳转目标 100% 一致；
   - 图谱文字树 `revealTick` 状态机：画布点击递增 `revealTick` → 滚动一次后消费；树内展开/折叠不改变 `revealTick`，不触发二次抢滚。
2. **Android 真机手工回归清单（6 个核心场景）**：
   - **场景 A（L2→L1 跨模块深链）**：在 L2 `quiz` 点一条复合 ID 脚注 → 验证自动切到 `quiz`、自动滚动到目标卡片、高亮出现并在约 2.8 秒后正常消退（覆验 `M-UI-01`、`M-UI-02`）。
   - **场景 B（L1→原会话往返不叠栈）**：在 L1 `chat` 点会话卡片打开原对话 → 点「新对话」确认返回箭头消失 → 打开侧栏切到「学习记录」再切回「问答」，验证无重复栈且页面状态保留（覆验 `M-UI-05`）。
   - **场景 C（记忆图谱双向联动）**：在 `/memory/graph` 点上方同心圆圆点 → 下方树自动展开并高亮；再点击树中任意 L1 叶子行 → 高亮立刻切换至该叶子行；展开树上方其他分支 → 列表不被拽回旧位置（覆验 `M-UI-03`、`M-UI-04`）。
   - **场景 D（设置页小数与运行抽屉同步）**：打开 `/settings/memory` 将 `overlap_ratio` 清空重新输入 `0.25`、把去重轮次改为 `2` 并保存 → 返回 L2 工作台打开运行抽屉（即便此前改过单次预算），确认默认去重轮次刷新为 `2`；执行 Reset 后退出重进，确认不再重放旧日志（覆验 `M-UI-06`、`M-UI-09`）。
   - **场景 E（知识卡深链编辑 & Android 键盘避让）**：从 L1 `notebook` 跳到 `/learning/cards?cardId=...` → 点「编辑备注」连打 5 行文字，验证滚动条不被拉回顶部；在 L2 原文编辑、记忆设置、运行抽屉弹出软键盘，确认保存按钮与输入框不被遮挡（覆验 `M-UI-07`、`M-UI-08`、`M-UI-10`）。
   - **场景 F（L2 润色后对话仍能读到 L3）**：生成 L3 `profile` → 回到 L2 `chat` 润色一条正文 → 进入 LF01 新对话附加 `profile` 并提问，确认气泡无「已跳过空记忆」提示且回答引用了画像内容（覆验 `M-BE-01`、`M-BE-02`）。

---

### 3.4 Layer 4：可复用的真实 DeepSeek Flash 冒烟脚本门禁

参考现有的 `packages/app-host/scripts/smoke-skill-discovery.ts`，建议新增 `packages/app-host/scripts/smoke-memory.ts`（并配置 `"smoke:memory"` npm script），每次改动记忆 Prompt、Consolidator 或聊天记忆工具时执行一次：

1. **输入固定场景**：1 段含明确偏好的 LF01 问答 + 1 条小老师隔离追问 + 1 张知识卡 + 1 条精通测验错题。
2. **门禁断言（硬失败退出非零）**：
   - `write_memory` 首次添加成功、同句重复调用幂等跳过、后续「把之前那条偏好改成优先用 Python」修改成功；
   - 小老师零记忆工具调用、零 `chat:query` Trace、零 `L3/preferences` 写入；
   - `L2/chat` 续聊后指纹变更并成功重抽；
   - `L2/chat audit` 与 `L3/profile audit` 产出中**零双短横线**（`!/^\s*-\s+-/m`），且 `L2/chat audit` 条目数不发生异常翻倍膨胀；
   - `L3/recent` 中当日新活动归入 `## 本周` 而非全部落入 `## 更早`；
   - 同组数据三步连验（同批含问答 A、无关问答 B 与一条测验，画像依赖 A + 测验）：① 对 `L2/chat` 执行 `saveRaw` 润色与 `dedup` 后，画像在 `memory_refs` 与 `read_memory` 均仍可见；② 撤销无关问答 B 后，画像仍可见；③ 撤销实际依赖的问答 A 后，即使同模块仍有其他可用记录，该画像从两条模型输入路径同时消失；
   - 导出 v11 19 表备份并恢复至空库，校验 `overview()` 计数与原文完全一致。

---

## 四、推荐修复实施顺序

1. **第一批（数据正确性 P0）**：`M-BE-01`、`M-BE-02`、`M-BE-03`、`M-BE-04` + 对应 `domain`/`app-host` 回归单测。
2. **第二批（整理引擎与边界 P1/P2）**：`M-BE-05`、`M-BE-06`、`M-BE-07`、`M-BE-08`、`M-BE-09`、`M-BE-10`、`M-BE-11` + `smoke-memory.ts` 实测门禁。
3. **第三批（移动端 UI 与导航 P1/P2）**：`M-UI-01`–`M-UI-14` + `corepack pnpm test && corepack pnpm typecheck` 全绿 + Android 真机 6 场景走查。
