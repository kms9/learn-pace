# Tasks

## 1. Domain 纯逻辑内核（`repo/learn-pace-mobile/packages/domain`）

- [x] 1.1 在 `packages/domain/src/memory/` 新增 `ids.ts` 与 `settings.ts`：实现 Crockford Base32 ULID 生成/校验、`m_<ULID>` 校验、L2 复合实体引用（支持 `:` 与 `.`）及 L3 裸 surface 白名单校验，以及 `MemorySettings` 默认值与边界裁剪。
- [x] 1.2 在 `packages/domain/src/memory/` 新增 `document.ts`、`guards.ts`、`line-doc.ts` 与 `chunker.ts`：实现与 DeepTutor 兼容的 Markdown 往返解析/序列化（数字归并脚注 `[^1], [^2]`、`<!--m_ULID-->` 锚点、旧版 `[^m_ULID]` 迁移）、`applyMemoryOps`、单行/240 字符与中英文禁词护栏（放行引号原话）、1-based 行号视图与逆序 `applyLineEdits`（支持 `allowInsert: false`）以及段落/句末边界重叠分块器。
- [x] 1.3 在 `packages/domain/src/memory/graph.ts` 移植同心三环图谱纯布局算法（L3 内环 / L2 中环 / L1 外环、按活跃 surface 分配扇区与保底角度、确定性抖动网格、L2→L1 强边、L3→L2 锚点软边与遗留 `m_ULID` 强边、2 跳 BFS 邻接查询）及 `buildMemoryTree(graph, layerOn)` 纯文字分层树派生函数（含 `[L2 模块分组]` 与「未归纳 L2/L1」兜底组），并在 `packages/domain/src/index.ts` 导出。
- [x] 1.4 编写 `packages/domain/src/__tests__/memory-document.test.ts` 与 `memory-graph.test.ts`，验证文档往返、复合 ID 校验、禁词护栏、行编辑防漂移、分块边界、2 跳图谱布局及分层树派生（含空 L3 兜底与图层过滤）；在 `repo/learn-pace-mobile/` 运行 `corepack pnpm test packages/domain && corepack pnpm --filter @learn-pace/domain typecheck`。

## 2. 本地存储与 SQLite v10→v11 迁移（`repo/learn-pace-mobile/packages/infra`）

- [x] 2.1 在 `packages/infra/src/index.ts` 定义 `MemoryStore` 仓储接口与 5 张记忆表行类型（`memory_docs`、`memory_meta`、`memory_snapshots`、`memory_snapshot_changes`、`memory_traces`），并将 `DatabaseSnapshot` 扩展至 19 张表。
- [x] 2.2 在 `packages/infra/src/migrations.ts` 将 `databaseSchemaVersion` 升至 `11`，实现原子事务 `migrateV11`（建表与索引）并保持 v1–v10 平滑升级与失败回滚。
- [x] 2.3 在 `packages/infra/src/memory.ts`、`packages/infra/src/expo.ts`、`packages/infra/src/snapshot.ts` 与 `packages/infra/src/testing/fault-store.ts` 实现 `MemoryStore` 双后端一致仓储与 19 表原子快照导出/替换。
- [x] 2.4 扩展 `packages/infra/src/__tests__/migration-sql.test.ts`、`memory-store.test.ts` 与 `store-transactions.ts`（覆盖 v10→v11 迁移与故障回滚、事务原子性、19 表快照一致替换）；在 `repo/learn-pace-mobile/` 运行 `corepack pnpm test packages/infra && corepack pnpm --filter @learn-pace/infra typecheck`。

## 3. 备份 v2 schema 11 升级与兼容恢复（`repo/learn-pace-mobile/packages/app-host`）

- [x] 3.1 更新 `packages/app-host/src/backup-format.ts` 与 `packages/app-host/src/backup-restore.ts`：升级至 `schema_version: 11`（19 表），校验记忆文档 `layer`/`doc_key` 白名单、`memory-settings` 合法性，扩展 `BackupPreview`（含记忆文档与 Trace 计数），并将 v5–v10 旧备份缺失的 5 张记忆表归一化为空、记忆设置回退默认值。
- [x] 3.2 更新 `packages/app-host/src/restore-gate.ts` 与 `packages/app-host/src/app-bootstrap.ts`：确保备份恢复成功后重建记忆服务并清空恢复前的内存整理运行态与 Undo 检查点栈。
- [x] 3.3 扩展 `packages/app-host/src/__tests__/backup-restore.test.ts`，覆盖 v11 导出/恢复、篡改拒绝、v10→v11 及更早旧备份兼容恢复；运行 `corepack pnpm test packages/app-host/src/__tests__/backup-restore.test.ts`。

## 4. 无状态流式完成端口、L1 适配、Recall 与 Consolidator 整理引擎（`packages/runtime` & `packages/app-host`）

- [x] 4.0 在 `packages/runtime/src/text-completion.ts`（并经 `packages/runtime/src/index.ts` 导出）新增无工具、无会话状态的 `streamTextCompletion(request, onDelta)` 接口（基于 `@earendil-works/pi-ai` 流式完成，支持 `AbortSignal` 与 `<think>` 块剥离），并补充 `packages/runtime/src/__tests__/text-completion.test.ts` 单测；运行 `corepack pnpm test packages/runtime && corepack pnpm --filter @learn-pace/runtime typecheck`。
- [x] 4.1 在 `packages/app-host/src/memory/l1-adapters.ts` 与 `recall.ts` 实现 `chat`、`quiz`、`notebook`、`kb` 四个本地只读 L1 适配器（`@noble/hashes/sha1` 16 位指纹、排除小老师与已删除知识卡、`chat` 复用 `createProvenanceFilter` 过滤已撤权外部知识库回复、原始深链信息）、快照 diff（只读 `pendingChanges` 与提交 `refreshSnapshot`）、`changes` 与 `traces` 读写清理，以及轻量 `recall.recent()` / `recall.recentQueries()`。
- [x] 4.2 在 `packages/app-host/src/memory/prompts.ts` 与 `service.ts` 移植 DeepTutor 中文记忆 Prompt（`_meta`、`update_l2`、`update_l3`、`audit_l2`、`audit_l3` 裸 surface 修复版、`dedup`），实现记忆概览（Hub 统计）、文档读写/行视图/原文编辑、`reset`、记忆设置读写与 `writePreference`（带 `chat:preference_stated` Trace 与标准化幂等去重）。
- [x] 4.3 在 `packages/app-host/src/memory/consolidator.ts` 实现 `MemoryRunController`：单 `(layer, doc_key)` 运行互斥、`AbortController` 取消、流式事件与 LLM 输入输出回调、每步检查点 `undo`；实现 `update`（指纹感知增量、合法的 `{"facts":[]}` 推进游标，空响应/校验失败/异常/取消不推动对应游标、拒绝 `L3/preferences`）、`audit`（L2 附 L1 全文、L3 按裸 surface 附 L2 正文、拒绝 `L3/preferences`）、`dedup`（多轮+代码层禁 `insert`+禁词护栏）与 `merge`（无 LLM 脚注归并，消除 `update` 后重复 `merge`）。
- [x] 4.4 编写 `packages/app-host/src/__tests__/memory-layers.test.ts` 与 `memory-consolidator.test.ts`，使用可控 Stub Runtime 验证 L1 快照/刷新/Trace、续聊指纹重抽、合法空事实列表推进游标而错误响应保留游标、编辑 L2 后 L3 重抽、L3 Audit 裸 surface 证据注入、Dedup 禁 `insert`、禁词拦截、取消与多步 `undo`、`reset` 与 `L3/preferences` 保护；运行 `corepack pnpm test packages/app-host/src/__tests__/memory-layers.test.ts packages/app-host/src/__tests__/memory-consolidator.test.ts`。

- [x] 4.5 修复走读发现的测验选项误归因、单来源画像与派生记忆撤权问题。以题卡的选项正文为作答证据，校验画像至少两个有效模块，在 `memory_meta` 跟踪派生证据并验证失效来源不会进入后续整理请求。

## 5. LF01 聊天读写与记忆附加集成（`repo/learn-pace-mobile/packages/app-host`）

- [x] 5.1 在 `packages/app-host/src/memory/chat-tools.ts` 实现 `read_memory` 与 `write_memory` 工具定义与执行器（含本机已锁定教学偏好冲突事实提示），并在 `packages/app-host/src/lf01-chat.ts` 与 `packages/app-host/src/extensions/knowledge/knowledge-tools.ts` 接线：LF01 按 L3 非空条件挂载 `read_memory`、常驻挂载 `write_memory`；普通问答写 `chat:query` Trace、知识库检索写 `kb:query` Trace；小老师与精通会话严格隔离不挂载记忆工具、不写全局 Trace。
- [x] 5.2 在 `packages/app-host/src/lf01-chat.ts`、`packages/app-host/src/chat-turns.ts` 与 `packages/app-host/src/learner-preferences.ts` 接入输入框显式记忆附加（`messages.metadata.memory_refs` 持久化、当轮只读数据块注入、重发/重试复原与空槽位回退提示、六层表达优先级声明、不泄漏至后续回合与小老师）。
- [x] 5.3 在 `packages/app-host/src/index.ts` 与 `app-bootstrap.ts` 暴露记忆服务与运行控制器，并扩展 `packages/app-host/src/__tests__/lf01-chat.test.ts`、`chat-turns.test.ts` 与新增 `memory-chat.test.ts`，覆盖工具条件挂载、`write_memory` 幂等去重、小老师隔离、附加记忆与重试复原；运行 `corepack pnpm test packages/app-host && corepack pnpm --filter @learn-pace/app-host typecheck`。

- [x] 5.4 让 LF01 正式附件与 `read_memory` 按当前证据过滤 L3，验证解绑后真实请求正文与工具结果均省略相关记忆。

## 6. 移动端记忆工作台、图谱 UI 与端到端验收（`repo/learn-pace-mobile/apps/mobile`）

- [x] 6.1 更新 `apps/mobile/src/context/AppContext.tsx`、`apps/mobile/src/context/WorkspaceDrawer.tsx`、`apps/mobile/app/_layout.tsx`、`apps/mobile/app/(tabs)/me.tsx` 与 `apps/mobile/src/components/BackupCard.tsx`：接入记忆服务、侧栏新增「记忆」一级入口、「我的」增加「记忆设置」入口、备份预览展示记忆文档计数。
- [x] 6.2 新增 `apps/mobile/app/memory/index.tsx`（记忆首页 Hub）、`apps/mobile/app/memory/l1.tsx`（L1 镜像：Surface 药丸、`N pending` 角标、刷新、Snapshot/Changes/KB Queries、点击跳原会话/知识卡/精通路径、`?ref=` 定位高亮）与 `apps/mobile/app/settings/memory.tsx`（记忆设置离线编辑/保存/恢复默认）。
- [x] 6.3 新增 `apps/mobile/src/components/memory/MemoryDocWorkbench.tsx`、`MemoryRunSheet.tsx` 及路由 `apps/mobile/app/memory/l2/[surface].tsx`、`apps/mobile/app/memory/l3/[slot].tsx`：实现手机单栏布局、渲染视图（含可点击复合 ID 脚注徽章与 `?focus=m_ULID` 滚动闪烁高亮）/ 行号视图 / 原文编辑、底部整理抽屉（更新/检查/去重、参数覆写、流式进度与可折叠 LLM 轮次日志、取消、多步撤销、二次确认重置）以及完整 `L3 → L2 → L1 → 原活动` 跳转链。
- [x] 6.4 新增 `apps/mobile/src/components/memory/MemoryGraphCanvas.tsx`、`MemoryHierarchyTree.tsx` 与 `apps/mobile/app/memory/graph.tsx`：零新增原生模块实现上下双区图谱（上半区手机适配同心三环：屏幕固定字号、最小可视圆点直径、28dp 最近邻吸附、拖动/缩放/居中与 2 跳 BFS 高亮；下半区纯文字可展开分层树 `L3 → L2 → L1` + 未归纳分组，支持展开/收起、与上方同心圆双向联动定位及「查看」一键跳转）。
- [x] 6.5 新增 `apps/mobile/src/components/memory/MemoryAttachmentPicker.tsx` 并接入 `apps/mobile/src/components/ChatConversation.tsx`（仅 `scope="lf01"`）：在底栏资源操作区与「技能」「知识库」并列增加「记忆」按钮与四槽位选择抽屉，仅勾选后在芯片区显示已附加标签，并在消息气泡展示已附加记忆标签与缺失回退提示。
- [x] 6.6 执行全仓静态校验与单元测试：`corepack pnpm test && corepack pnpm typecheck`（在 `repo/learn-pace-mobile/` 运行）；运行 DeepSeek Flash 实测门禁验证中文 L1→L2、L2→L3、Audit、Dedup 与 `write_memory` 端到端闭环，并在 Android 模拟器或真机走查记忆首页、L1/L2/L3、脚注跳转、图谱交互、聊天读写与 v11 备份恢复。

## 7. Stage 1 实测缺陷修复、4 层回归单测与真实模型门禁（对应 [评估报告](../../../docs/evaluation/memory-system-review-and-regression-plan.md)）

- [x] 7.1 修复 Domain 解析与护栏缺陷（`M-BE-03`、`M-BE-05`、`M-BE-08`、`M-BE-09`）：在 `packages/domain/src/memory/line-doc.ts` 剥离编辑文本前导列表符（`^\s*[-*•]\s+`）并为 `L3/preferences` 放行用户显式偏好用语；在 `document.ts` 支持紧贴中文的 `[^1]` 脚注与同名分区合并；在 `guards.ts` 放行中文弯引号 `“...”` 并校验 L2 引用 surface 归属。
- [x] 7.2 修复后端数据流 P0/P1 缺陷（`M-BE-01`、`M-BE-02`、`M-BE-03`、`M-BE-06`、`M-BE-07`、`M-BE-10`、`M-BE-11`）：重构 `packages/app-host/src/memory/evidence.ts`、`service.ts`、`consolidator.ts`、`curation-edits.ts`、`prompts.ts` 与 `l1-adapters.ts`：
  - 在 `update_l3`/`audit_l3` 分块输入中为每条 L2 事实附带分块内短序号 `[E1]`、`[E2]`，要求模型 JSON 返回 `evidence_ids`（落盘 Markdown 仍只写裸 surface 脚注）：候选来源唯一时允许自动补全，某引用模块存在多个候选来源时 MUST 校验有效 `evidence_ids`，缺失或非法导致无法确认具体依赖的事实按校验失败拒绝写入且不推进对应游标（严禁并集混入同批无关会话）；校验通过后精确写入 `memory_meta.source_entities[l3Id]`，确保润色 L2 保持可见、撤销同模块无关会话 B 时仍可见、撤销实际依赖会话 A 时即使同模块仍有其他可用记录也立即从聊天附件与 `read_memory` 消失；
  - `saveRaw` 按当前有效引用刷新来源记录；修复 `removedPins` 跨条目污染；
  - 修复 L2 `audit` 默认预算 20 导致 5 条同源事实被拆成 5 块的问题：按共享来源与字符预算聚合并批审计并收紧 Prompt 防止重复增补；
  - `L3/recent` 输入反查所引 L1 实体的**原始活动时间**（禁止用 L2 条目整理时间代替）；
  - `reset()` 清空 `history`；纯元数据更新使用当前时钟；`recall.recent()` 过滤作废定性评估。
- [x] 7.3 修复聊天偏好写入正则（`M-BE-04`）：更新 `packages/app-host/src/memory/chat-tools.ts` 中 `explicitPreference()`，覆盖中英文常见偏好编辑/记录句式（含 `op === "edit"` 命中已有 `target_id` 场景），确保不误杀合法偏好指令同时保留防误记护栏。
- [x] 7.4 补齐 Layer 1 & Layer 2 自动化回归单测：在 `packages/domain/src/__tests__/memory-document.test.ts`、`packages/app-host/src/__tests__/memory-consolidator.test.ts`、`memory-chat.test.ts`、`memory-layers.test.ts` 新增评估报告 §3.1–§3.2 全部回归用例，重点包含：① 外审同源 5 条 `L2/chat` 样本整次 `audit` 请求数与最终条目数验证（无 5 次重复发送、无增补膨胀、无 `- - `）；② `L3/recent`「今天做、今天整理」与「上月做、今天整理」双例时间归类验证；③ 多候选缺失/非法 `evidence_ids` 强校验用例（同批含会话 A、B 与 1 条测验时，省略或错误 `evidence_ids` 判定校验失败拒绝写入且不推进游标，唯一候选测验可自动补全）；④ 同组数据三步连验（同批含会话 A、无关会话 B 与一条测验，画像依赖 A 与测验）：先润色 L2 确认可见 → 再撤销无关会话 B 确认画像仍可见 → 最后撤销实际依赖会话 A（同模块仍有其他可用记录）确认画像从聊天附件与 `read_memory` 两条模型输入路径均消失；在 `repo/learn-pace-mobile/` 运行 `corepack pnpm test packages/domain packages/app-host && corepack pnpm -r typecheck`。
- [x] 7.5 修复移动端列表、图谱与深链缺陷（`M-UI-01`–`M-UI-05`、`M-UI-07`、`M-UI-08`）：为 `apps/mobile/app/memory/l1.tsx` 与 `MemoryHierarchyTree.tsx` 的 `<FlatList>` 补传 `extraData` 并修复 `l1.tsx` 跨模块 `scrollToIndex` 挂载竞态；在 `graph.tsx` / `MemoryHierarchyTree.tsx` 使用一次性 `revealTick` 消除展开抢滚；重构 `chat.tsx` / `WorkspaceDrawer.tsx` / `navigation.ts` 避免 L1→chat 叠双 `(tabs)` 栈并兼容 `sessionId`；为 `MemoryDocWorkbench.tsx` 与 `cards.tsx` 的焦点滚动增加一次性消费守卫。
- [x] 7.6 修复移动端表单、运行抽屉与体验缺陷（`M-UI-06`、`M-UI-09`–`M-UI-14`）：修复 `apps/mobile/app/settings/memory.tsx` `NumberField` 吞小数点与非法文本残留；`MemoryRunSheet.tsx` 重开时同步最新默认设置；为 Android 端 `Shell.tsx` / `chat-controls.tsx` 补齐 `KeyboardAvoidingView behavior="padding"`；抽取 `resolveFootnoteTarget` 统一脚注可用态与跳转；`raw` 态整理同步刷新 `draft`；`ChatConversation.tsx` 回填保留 `memorySlots` 并允许窄屏底栏折行。
- [x] 7.7 落地 Layer 4 真实 DeepSeek Flash 冒烟门禁：新增 `repo/learn-pace-mobile/packages/app-host/scripts/smoke-memory.ts` 并在 `packages/app-host/package.json` 注册 `"smoke:memory"`，固化自动化硬断言（偏好添加/幂等/修改、小老师隔离、续聊指纹更新、同源 5 条 `L2/chat audit` 整次请求不拆 5 块且零 `- - ` 与不膨胀、`L3/recent`「今日活动→本周 / 上月活动→更早」双例归类、同组数据三步连验「同批含问答 A、无关问答 B 与一条测验且画像依赖 A + 测验：① 润色 L2 仍可见 → ② 撤销无关 B 仍可见 → ③ 撤权实际依赖 A 即从 `memory_refs` 与 `read_memory` 双路径消失」、v11 备份导出再导入往返一致）并实际运行通过。
- [x] 7.8 执行全仓回归与 Android 真机 6 场景验收：在 `repo/learn-pace-mobile/` 运行 `corepack pnpm test && corepack pnpm typecheck` 全绿，并按评估报告 §3.3 在 Android 真机完整走查场景 A–F 后再归档 `add-memory-system`。

### 第 7 节验收记录（2026-12-03）

- 全仓 49 个测试文件、408 个测试通过，5 个工作区包通过类型检查。
- 真实 DeepSeek Flash 通过 `smoke:memory` 全部 6 项检查，覆盖同源审计、润色与撤权后的实际模型输入和 v11 的 19 表备份恢复。
- Android 真机使用独立安装包与合成学习记录完成 A–F。复核了跨模块脚注定位与高亮消退、原会话往返、图谱双向选中、设置保存与重置、四处键盘编辑，以及 L2 正文润色保存后 LF01 对 L3 画像的引用。最后一轮回复分别引用了问答中的约分和小测中的异分母加法错题。
