# Proposal

## Why

Learn Pace 移动端（`repo/learn-pace-mobile`）已补齐单主题精通档案（`mastery_profile`）、本机三项讲解偏好、自定义 Persona 与单条学习接续引用，但仍完全缺少 `upstream/deeptutor` 核心的 **L1 / L2 / L3 三层记忆体系、记忆图谱、人工触发整理流水线（更新 / 检查 / 去重 / 归并 / 撤销 / 重置）与聊天读写闭环（`read_memory`、`write_memory`、输入框附加记忆）**。用户需要跨会话、跨模块沉淀可溯源的长期学习画像与显式偏好，并在手机端以完整的「记忆首页 → L1/L2/L3 工作台 → 记忆图谱 → 证据逐级跳转」流程自主审阅与维护。

## What Changes

1. **三层本地记忆模型与存储（SQLite v10 → v11，备份 `format_version: 2` / `schema_version: 11`）**：
   - 移植 `upstream/deeptutor` 的 Markdown 记忆文档契约（`# Title` / `## Section` / `- text [^1] <!--m_ULID-->` / 底部归并脚注）、ID 规则、行号视图、逆序行编辑与客观性禁词护栏到 `packages/domain/src/memory/`。
   - 建立本地 4 个真实学习模块的 **L1 工作区镜像**（`chat`、`quiz`、`notebook`、`kb`），支持只读实体快照、SHA-1 指纹差异（`pending_changes` / `changes` 日志）、追加式事件流 `trace`（`chat:query`、`kb:query`、`chat:preference_stated`）与轻量 `recall`。
   - 建立 **L2 分模块摘要**（`chat` / `notebook` / `quiz` / `kb`）与 **L3 跨模块综合**（`recent` / `profile` / `scope` / `preferences`），并支持完整的记忆参数设置（`memory` settings）。
   - 将新增记忆数据表纳入 `local-storage` 事务/快照与 `local-backup-restore` 导出/预览/恢复（向后兼容 v5–v10 备份）。
2. **本地记忆整理引擎（Consolidator）**：
   - 在 `packages/app-host/src/memory/` 实现互斥运行、流式进度推送、可取消、检查点多步撤销（`undo`）与重置（`reset`）的本地运行控制器，调用用户已配置的语言模型（DeepSeek Flash）执行：
     - **更新（`update`）**：L1→L2 与 L2→L3 分块增量抽取，并修复上游两项缺陷——增量游标改按 `id -> content_fingerprint` 判定（避免续聊或编辑 L2 后永久跳过），明确返回合法的 `{"facts":[]}` 时确认该批证据已处理并推进游标，解析失败、输出不合法或取消时不推进对应游标。
     - **检查（`audit`）**：带完整未截断证据的行级核验，并修复上游 L3 审计引用失配缺陷（直接按裸 surface 名注入对应 L2 正文，而不再误判为 `malformed L2 id`）。
     - **去重（`dedup`）**：多轮整篇文档行级合并/删除（代码层强制禁止 `insert` 并接入禁词护栏）。
     - **归并（`merge`）**：无 LLM 的确定性脚注归并与遗留 `m_ULID` 引用迁移，并消除 `update` 后自动 `dedup` 导致的重复 `merge`。
3. **聊天读写与消费闭环**：
   - LF01 普通问答接入 `read_memory`（仅当至少一份 L3 文档非空时自动挂载，按需读取四份 L3 拼接正文）与 `write_memory`（常驻挂载，仅写入用户明确表达的长期偏好到 `L3/preferences.md`，同步记录 L1 `chat:preference_stated` Trace 并做幂等去重）。
   - LF01 普通问答自动采集 `chat:query` L1 Trace；IMA 知识库检索采集 `kb:query` L1 Trace。
   - LF01 输入框增加 **「记忆」附加选择器**（展示实际 `profile / recent / scope / preferences` 槽位与非空状态），用户勾选后将所选非空 L3 文档以当轮只读数据块注入提示词，并在 `messages.metadata` 记录溯源以支持重试/重新生成。
   - 小老师侧聊（`little_tutor`）与精通评估保持严格隔离：小老师不挂载 `read_memory` / `write_memory`、不继承记忆附加、不采集全局 Trace；任何记忆内容仅作为表达与背景参考，不得覆盖评分标准、掌握门槛、复习调度或 `settings["learner_teaching_preferences"]`。
4. **移动端记忆工作台与记忆图谱 UI（零新增原生 Android 模块）**：
   - 在侧边栏一级导航新增 **「记忆」** 入口，落地 **记忆首页（Hub）**、**L1 工作区镜像页**（Snapshot / Changes / KB Queries + 实体深链跳回原对话/知识卡/精通目标）、**L2/L3 单栏移动端工作台**（渲染视图 / 行号视图 / 原文编辑 + 脚注逐级跳转链 `L3 → L2 → L1 → 原活动` + 底部运行/撤销/重置抽屉，彻底解决上游桌面三栏在 390px 手机屏正文宽为 0px 的问题）、**记忆图谱页**（纯 React Native 视图实现的同心三环图，零新增原生模块，支持图层开关、拖动/缩放/居中、2 跳 BFS 证据链高亮与点击跳转）与 **记忆设置页**。

## Non-Goals / Out of Scope

- 不实现多账号/管理员权限体系、账号级 6 项人口学「学习档案」（年龄/年级/课程体系/阅读水平）及阅读器年龄适配。
- 不在本变更中新增 `book`（阅读器）、`partner`（伙伴对话）、`cowriter`（协同写作）三大上游业务模块（接口预留 surface 枚举，L1/L2 仅启用安卓端实际存在的 `chat`、`quiz`、`notebook`、`kb`）。
- 不在本变更中实现精通路径的知识点级内部观察（`teaching_observations`）或精通长会话压缩归档（`MasteryContextBuilder` / `hs-tutor-*`）。
- 不在后台静默自动触发 LLM 记忆整理任务（所有 `update` / `audit` / `dedup` 均由用户在记忆工作台显式触发，与 DeepTutor 一致）。
- 不引入需要重新配置原生 Android 依赖的新图表/SVG 原生库；不改变现有「继续上次 / 待办 / 近期需补练」三区去重逻辑与既有精通评分算法。
- `repo/deeptutor-mobile/apps/mobile/` 的服务端远端记忆适配留作后续独立变更（按 `openspec/config.yaml` 先在 `repo/learn-pace-mobile/` 完成验证）。

## Capabilities

### New Capabilities
- `memory-layers`: 本地 L1 工作区镜像（4 模块快照、指纹 diff、变更日志、Trace 与 `recall`）、L2 分模块摘要与 L3 跨模块综合 Markdown 文档契约（含 `preferences`）、脚注归并格式与记忆参数设置。
- `memory-consolidation`: 本地 LLM 记忆整理流水线，包含 `update`（指纹感知增量）、`audit`（含 L3 surface 级证据修复）、`dedup`（多轮禁 insert）、`merge`（无 LLM 脚注整理）、`reset`、检查点 `undo`、流式进度、取消与单文档互斥运行控制。
- `memory-chat-integration`: LF01 普通问答的 `read_memory` / `write_memory` 工具集成、输入框显式记忆附加、Trace 采集，以及与小老师侧聊、精通评估、教学偏好和 Persona 之间的隔离与优先级边界。
- `memory-workbench-ui`: 移动端适配的记忆首页、L1 镜像页、L2/L3 单栏工作台与运行抽屉、全链路脚注证据溯源跳转、零原生依赖同心圆记忆图谱与记忆设置页。

### Modified Capabilities
- `local-storage`: 数据库从 SQLite v10 原子迁移至 v11，新增记忆相关表与仓储契约，快照导出/替换升级覆盖新表。
- `local-backup-restore`: 备份升级至 `format_version: 2` / `schema_version: 11`，携带记忆文档/元数据/快照/Trace/设置，预览展示记忆计数，并保持对 v5–v10 旧备份的兼容恢复。
- `lf01-chat`: 普通问答工具白名单扩展受控记忆工具（`read_memory` / `write_memory`）与输入框记忆附加，同时保持小老师侧聊无记忆工具及掌握状态零副作用。
- `app-navigation`: 左侧一级导航新增「记忆」入口并支持记忆首页、L1/L2/L3、记忆图谱与记忆设置等沉浸式子路由与状态保留。

## Impact

- **Affected packages (`repo/learn-pace-mobile`)**:
  - `packages/domain`: 新增 `src/memory/`（文档解析/序列化、ID/禁词护栏、分块器、行号编辑、同心圆图谱纯布局算法）及单测。
  - `packages/infra`: `migrations.ts`（v10→v11）、`expo.ts`、`memory.ts`、`snapshot.ts`、`index.ts` 与故障注入测试。
  - `packages/app-host`: 新增 `src/memory/`（L1 适配器、`recall`、存储服务、Consolidator 运行控制器、中文/英文 Prompt 模板、聊天工具），更新 `lf01-chat.ts`、`chat-turns.ts`、`backup-format.ts`、`backup-restore.ts`、`app-bootstrap.ts`、`index.ts`。
  - `apps/mobile`: 新增 `app/memory/` 路由组（`index.tsx`、`l1.tsx`、`l2/[surface].tsx`、`l3/[slot].tsx`、`graph.tsx`）、`app/settings/memory.tsx`、`src/components/memory/`（工作台、运行抽屉、图谱画布、记忆选择器），更新 `WorkspaceDrawer.tsx`、`ChatConversation.tsx`、`BackupCard.tsx`、`AppContext.tsx`、`app/(tabs)/me.tsx`。
- **Dependencies**: 零新增原生 Android 模块；全部文档解析、ULID/SHA-1、分块与同心圆图谱均以纯 TypeScript / React Native 基础视图实现（复用既有 `@noble/hashes`）。
- **Breaking Changes**: 无破坏性用户数据变更；v10 本地数据库和 v5–v10 本地备份均无缝平滑升级/兼容恢复。
