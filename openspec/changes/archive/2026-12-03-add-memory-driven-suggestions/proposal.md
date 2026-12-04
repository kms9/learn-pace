# Proposal

## Why

在 Stage 1（`add-memory-system`）与 Stage 2（精通辅导入记忆、长会话压缩、6 字段学习者档案与精通知识库绑定）完成后，三层记忆的数据采集与维护链路已完整对齐 `upstream/deeptutor`。但记忆在日常入口处仍偏「被动消费」（等待模型按需调用 `read_memory` 或用户手动勾选附加），尚未像 DeepTutor（`deeptutor/services/suggestions.py` 与 `MemoryRunPanel.tsx`）那样主动反哺空白问答起手探索建议、学习首页探索引导，以及在记忆整理运行面板展示并支持按次选择可用模型。

本变更（Stage 3，零新增 SQLite 表、零新原生模块）补齐记忆主动消费闭环与运行模型选择能力，让沉淀出的 L3 用户画像、学习范围与近期活动真正转化为开箱即用的下一步学习建议。

## What Changes

1. **L3 记忆与 `recall` 驱动的个性化学习起手建议（`memory-driven-suggestions`）**：
   - 移植 `upstream/deeptutor/deeptutor/services/suggestions.py` 的核心裁剪与缓存策略：按 `preferences → scope → profile → recent` 优先级在 6,000 字符预算内裁剪当前有效 L3 文档（剥离脚注标记与 HTML 锚点，前序槽位未用完的预算顺延给后续槽位），并结合 `recall.recent(days=30)` 与 `recall.recentQueries(days=30)`（过滤占位标题）作为素材，通过无状态 `streamTextCompletion` 生成 1–3 条具体的下一步探索起手建议。
   - **缓存、离线一致性与撤权安全**：结果连同输入指纹（基于 L3 有效正文 + 经撤权过滤的近期活动/查询 + 输出语言）与生成时间存于本地 `settings["memory-starter-suggestions"]`（6 小时 TTL、60 秒探测节流、支持手动「换一批」刷新）；**离线、未配置模型或 L3/近期活动全空时统一展示静态默认起手示例（学习首页隐藏探索建议卡）**，绝不展示过期缓存。为 `kb:query` Trace 扩展记录 `binding_id` 以便撤权后在 `recall.recentQueries()` 与下次建议生成中排除已撤权库的旧查询；同时用单调代际号 + `AbortController` 拦截「生成途中发生撤权/重置/恢复」时的迟到写回。点击任意建议仅填入问答草稿供修改后手动发送，MUST NOT 自动发送或修改任何掌握状态。
2. **空白问答页与学习首页消费集成（`lf01-chat` & `learning-home`）**：
   - 空白普通问答页优先展示由记忆生成的个性化起手建议（保留点击填入草稿且不覆盖非空草稿的既有规则）。
   - 学习首页在既有五区（继续上次 / 待办 / 近期需补练 / 学习工具 / 精通目标）之外，当存在有效记忆建议时提供紧凑的「探索建议」卡片（含手动刷新与一键带入问答草稿），严格不干扰「继续上次 / 待办 / 近期需补练」既有三区去重逻辑。
3. **记忆整理运行抽屉模型展示与按次选择（`memory-run-model-selection`）**：
   - 扩展 `MemoryRunController` 与 `MemoryRunSheet`：在运行抽屉展示当前可用的本地模型配置列表（支持从已配置的默认/扩展模型配置中为单次整理选择模型；当前仅配置单一模型时清晰展示实际模型 ID 并置为只读默认），并在每轮运行日志中记录实际执行的 `model_id`。

## Non-Goals / Out of Scope

- 不在本次变更中实现多账号权限后台、`book`（阅读器）、`partner`（伙伴）或 `cowriter`（协同写作）三大上游独立业务模块。
- 不实现跨设备云同步或后台静默定时唤醒拉取建议（仅在页面展示需要刷新且超过 TTL/节流窗口或用户手动点刷新时按需生成）。
- 不引入独立的 `learning_journal` JSON 文件编辑器（跨会话衔接继续由既有的 `learning-continuation` + `L3/recent` 承担，避免与记忆工作台概念重叠）。
- 不新增 SQLite 数据表，不改变备份表数量与旧备份兼容策略（建议缓存属可重建派生缓存，恢复备份后自动按恢复后的记忆重新计算）。

## Capabilities

### New Capabilities
- `memory-driven-suggestions`: 基于有效 L3 记忆（`preferences → scope → profile → recent` 预算裁剪）与 30 天 `recall` 生成个性化探索起手建议，含指纹缓存、TTL 节流、手动刷新、离线/空态回退与撤权过滤。
- `memory-run-model-selection`: 记忆整理运行抽屉支持展示并按次选择已配置的可用语言模型，并在运行日志中记录每轮实际使用的模型 ID。

### Modified Capabilities
- `lf01-chat`: 空白普通问答起手示例支持优先展示个性化记忆建议，离线或无记忆时平稳回退静态示例，点击仅填入草稿且不覆盖非空草稿。
- `learning-home`: 学习首页在既有五区去重口径不变的前提下，有有效记忆建议时展示可刷新、可带入问答草稿的探索建议卡片。

## Impact

- **Affected packages (`repo/learn-pace-mobile`)**:
  - `packages/domain`: 新增 `src/memory/suggestions.ts`（L3 预算顺延裁剪、占位标题过滤、去脚注清洗与输入指纹规范化纯函数）。
  - `packages/app-host`: 新增 `src/memory/suggestions.ts`（`MemorySuggestionsService`：缓存、TTL/节流、无状态模型生成、备份恢复清理）、更新 `memory/consolidator.ts`（支持 `modelSelection` 覆盖与日志记录 `model_id`）、`app-bootstrap.ts`、`backup-restore.ts`（恢复备份时清空过期建议缓存）及单测。
  - `apps/mobile`: `src/components/ChatConversation.tsx`（空白问答接入个性化起手建议与刷新）、`app/(tabs)/index.tsx`（学习首页紧凑「探索建议」卡片）、`src/components/memory/MemoryRunSheet.tsx`（展示与选择当次运行模型及日志模型标识）。
- **Dependencies**: 零新增 SQLite 迁移、零新增原生 Android 模块。
