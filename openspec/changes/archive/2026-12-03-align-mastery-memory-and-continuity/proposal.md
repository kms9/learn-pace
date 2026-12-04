# Proposal

## Why

双端实测对比报告 [deeptutor-learn-pace-memory-flow-review.md](../../../docs/evaluation/deeptutor-learn-pace-memory-flow-review.md) 显示，Learn Pace 在完成 `add-memory-system`（Stage 1）后，与 `upstream/deeptutor` 之间最核心的两处学习记忆数据逻辑断层位于精通之路：
1. **精通辅导对话未流入记忆**：DeepTutor 的 L1 `chat` 同时纳入普通聊天与精通会话，学习者在定大纲与辅导过程中表述的基础、误解、追问与教法偏好都会进入 `L2/chat` 和 `L3/profile`；而 Learn Pace 当前仅把 `kind === "lf01"` 纳入 L1 `chat`，精通辅导对话对记忆系统不可见（仅有正式判分进入 `L1/quiz`）。
2. **大纲到学习会话割裂且长课易失忆**：DeepTutor 定稿大纲后点「开始学习」在**同一会话**无缝切入学习模式并保留大纲协商上下文，且长精通会话由 `MasteryContextBuilder` 自动做有界摘要压缩并支持 `read_source("hs-tutor-*")` 回查原文；而 Learn Pace 当前点击「开始学习」会另开空白会话，且所有精通会话仍按固定 6 轮 / 12,000 字符硬截断。

本变更（Stage 2A，前置依赖 Stage 1 `add-memory-system` 归档基线 SQLite v11）补齐这两项核心数据流与交互连续性，使精通辅导与记忆闭环在交互和底层数据逻辑上与 `upstream/deeptutor` 完整对齐。

## What Changes

1. **精通辅导会话安全纳入 L1/L2/L3 记忆（`mastery-memory-ingestion`）**：
   - 扩展 L1 `chat` 适配器：在保持普通问答会话列表干净隔离的前提下，将包含有效师生对话的精通会话（`kind === "mastery"`）一并投影为 L1 `chat` 实体（带清晰来源标签「精通辅导 · <主题名>」与原精通会话深链 `/mastery/<pathId>/session/<sessionId>`）。
   - 严格清洗精通会话转录正文：剔除内部题卡 JSON、系统控制载荷与重复判分模板，仅保留学习者与导师的真实问答讲解文本，避免与 `L1/quiz` 重复或产生单选过程幻觉；同时复用既有外部知识库撤权过滤（`createProvenanceFilter`）。
   - 支持从 L2 `chat` 脚注跳转到 L1 后直达原精通会话，并同步纳入 `recall.recent()` 与指纹感知增量更新。
2. **大纲定稿同会话延续学习（`mastery-session`）**：
   - 路径首次建出大纲后，编辑大纲会话中的「开始学习」主操作默认在**当前会话**将模式切换为 `study`（保留完整大纲协商与学习背景对话历史），同时在路径详情页继续保留「＋ 新建学习会话」入口以支持主动另开独立会话。
3. **精通长会话有界上下文压缩与原文回查（`mastery-bounded-context` · SQLite v11 → v12，备份 `schema_version: 12`）**：
   - 移植精简版 `upstream/deeptutor/deeptutor/capabilities/mastery/memory.py`（`MasteryContextBuilder`）：在 `sessions` 表新增可空列 `compressed_summary`（结构化 JSON：`version`、`covered_archive_ids`、`learner_state`、`preferences`、`open_items`、`teaching_history`、`source_anchors`）与 `summary_up_to_msg_id` 水位线。
   - 当精通会话历史超过可配字符/估算 token 预算（默认 20,000 估算 token，摘要上限 4,096 估算 token）时，按完整问答轮次将较早历史折叠压缩入 `compressed_summary`，每个归档轮次分配稳定锚点 `hs-tutor-<last_msg_id>`，并注册到当轮 `read_source` 索引，允许导师按需恢复原始逐字对话；压缩失败或截断时支持退避与安全回退至近期有界窗口，绝不阻断辅导回合。
   - 升级 `local-storage` 至 SQLite v12 与 `local-backup-restore` 至 `format_version: 2` / `schema_version: 12`（保持对 v5–v11 备份兼容恢复）。

## Non-Goals / Out of Scope

- 不在本次变更中实现 6 字段账号级基础学习档案或精通之路绑定 IMA 外部知识库（归属 Stage 2B `add-learner-profile-and-mastery-kb`）。
- 不在本次变更中实现首页 L3 驱动起手建议或记忆运行多模型切换（归属 Stage 3 `add-memory-driven-suggestions`）。
- 不改变精通之路的定量/定性评分标准、掌握门槛、FSRS 复习调度或小老师侧聊隔离规则；精通会话依然不挂载 `read_memory` / `write_memory`（仍由单路径 `mastery_profile` 与单会话 `compressed_summary` 负责）。
- 不对普通问答（LF01）会话启用 `compressed_summary`（LF01 继续保持既有有界窗口 + 长期 L1/L2/L3 记忆体系）。

## Capabilities

### New Capabilities
- `mastery-memory-ingestion`: 将精通之路有效教学对话（清洗内部题卡载荷、保留来源标签与撤权隔离）纳入 L1/L2/L3 记忆采集与溯源跳转，与 `L1/quiz` 结构化评估分工互补。
- `mastery-bounded-context`: 精通长会话有界上下文压缩（`compressed_summary` + `summary_up_to_msg_id` 水位线 + `hs-tutor-*` 归档索引与 `read_source` 原文回查 + 失败安全退避）。

### Modified Capabilities
- `mastery-session`: 大纲定稿后支持在当前会话直接切换至学习模式延续大纲历史，并在精通 `read_source` 工具中支持按 `hs-tutor-*` 回查已归档的早期对话轮次。
- `local-storage`: 数据库从 SQLite v11 原子升级至 v12，为 `sessions` 表新增可空 `compressed_summary` 与 `summary_up_to_msg_id` 列，维持 19 表一致仓储与快照。
- `local-backup-restore`: 备份升级至 `format_version: 2` / `schema_version: 12`，校验并携带 `sessions` 摘要列，同时向后兼容恢复 v5–v11 旧备份。

## Impact

- **Affected packages (`repo/learn-pace-mobile`)**:
  - `packages/domain`: 新增 `src/mastery-context.ts`（结构化摘要 Schema 校验、`hs-tutor-*` 归档 ID 与轮次切分纯函数）。
  - `packages/infra`: `migrations.ts`（v11→v12）、`index.ts`、`memory.ts`、`expo.ts`、`snapshot.ts` 及迁移回滚测试。
  - `packages/app-host`: `memory/l1-adapters.ts`（精通会话 L1 投影与正文清洗）、`chat-turns.ts`（支持 `prepare()` 显式提供精通会话出站 `history` 覆盖，避免发送与重试时被旧 6 轮 / 12,000 字符 `boundedHistory` 覆盖）、`mastery/bounded-memory.ts`（摘要压缩协调、覆盖消息内容摘要校验与退避）、`mastery/session-service.ts`（大纲同会话切学习、有界摘要与近期完整轮次注入、`read_source` 回查）、`backup-format.ts`、`backup-restore.ts` 及配套单测与冒烟脚本。
  - `apps/mobile`: `app/mastery/[pathId]/session/[sessionId].tsx`（「开始学习」同会话切模式）、`src/components/memory/navigation.ts`（L1 精通辅导实体深链跳转至原精通会话）、`app/memory/l1.tsx`（展示「问答 / 精通辅导」来源标签）。
- **Dependencies**: 零新增原生 Android 模块，复用 Stage 1 新增的 `packages/runtime` 无状态 `streamTextCompletion`。
