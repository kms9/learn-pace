# Proposal

## Why

Learn Pace 已有本机教学偏好和精通主题学习档案，能统一日常讲解的语言、详略与示例习惯。学习者还需要按会话切换不同的回答风格（Persona），例如在一个会话用苏格拉底式引导推理，在另一个会话以同伴讨论或核查证据的方式交流，同时不影响既有的评分、掌握与复习规则。

## What Changes

- 在普通问答和精通会话的输入框加入「偏好 → 回答风格」，提供「默认」与三个内置只读 Persona（`teacher`、`peer`、`research-assistant`），每个会话独立保存选择。
- 在「我的 → 学习偏好」提供本机共享的 Persona 风格库，支持查看内置风格及创建、编辑和删除自定义风格档案，供普通问答与精通会话共用。
- 每轮首次模型调用前解析并最多注入一个风格区块，与 `learner-preferences` 协同遵守五层表达优先级（本轮明确要求 > 精通主题偏好 > 本机偏好 > 所选 Persona > 场景默认）；手动重试或重新生成按原轮风格标识解析，原风格不可用时提示并回退为「默认」。Dito 小老师保持选文上下文独立，不继承父会话 Persona。
- SQLite 原子升级至 `schema_version: 10`（新增 `personas` 表与 `sessions.persona_id` 可空列），本地备份升级至 `format_version: 2` / `schema_version: 10`（14 表一致快照），保持向后兼容 `v1`（schema 5/6）与 `v2`（schema 7/8/9）历史备份恢复。

### 上游流程映射

| DeepTutor 完整包 | Learn Pace 的对应流程 |
| --- | --- |
| [输入框风格选择](../../../../upstream/deeptutor/web/components/chat/home/AnswerModeMenu.tsx#L176) · [精通会话接入](../../../../upstream/deeptutor/web/components/space/learning/MasteryComposer.tsx#L135) | 普通问答和精通输入框提供同一风格菜单。新会话从「默认」开始，学习者可选 `teacher`、`peer`、`research-assistant` 或自定义风格。 |
| [账号内 Persona 目录](../../../../upstream/deeptutor/deeptutor/services/persona/service.py#L378) · [显式会话保存](../../../../upstream/deeptutor/deeptutor/services/session/turns/request_preparer.py#L764) | 将账号内共用档案映射为本机共用风格库，风格引用由各会话独立保存；已有会话在用户确认选择后保存，草稿在首次建会话时落盘。 |
| [Persona 注入时保留能力步骤](../../../../upstream/deeptutor/deeptutor/services/persona/service.py#L197) · [重新生成的 Persona 选择](../../../../upstream/deeptutor/web/features/chat/ChatStateAdapter.tsx#L3161) | 回合开始读取单个风格正文；精通导师按当前模式与最新学情推进；重试或重新生成沿用原轮记录的风格标识。 |

### 与现有变更的关系

- 从 [add-learner-preferences](../2026-12-03-add-learner-preferences/proposal.md) 拆分独立演进，避免轻量本机偏好与档案直编被数据库 `v10` 迁移与双输入框改造阻塞。
- 与 [add-mastery-teaching-strategies](../2026-12-03-add-mastery-teaching-strategies/proposal.md) 协同：策略建议决定当前教学活动，Persona 只调整表达口吻。

## Capabilities

### New Capabilities

- `response-personas`: 负责内置与自定义 Persona 风格库、双输入框回答风格选择、会话级持久化与每轮单风格注入。

### Modified Capabilities

- `local-storage`: SQLite 原子升级至 v10，新增 `personas` 表与 `sessions.persona_id` 列并扩展 14 表快照仓储契约。
- `local-backup-restore`: 升级至 `format_version: 2` / `schema_version: 10`（14 表），携带自定义 Persona 档案与会话风格引用，恢复预览明确提示，并兼容历史 v5–v9 备份。

## Impact

涉及 `repo/learn-pace-mobile` 中的 `packages/infra`（SQLite v10 迁移、仓储与 14 表快照）、`packages/app-host`（Persona 服务、LF01 与精通回合准备、备份格式与恢复校验）和 `apps/mobile`（「我的 → 学习偏好」风格库管理、普通问答与精通输入框风格选择器）。使用现有本地持久化与 DeepSeek Flash 配置，零新增原生模块。

## Non-Goals

本机三项基础讲解偏好与主题学习档案直编（归属 `add-learner-preferences`）、账号及管理员多端同步、回答者委托、Dito 小老师独立风格选择、外部 Persona 市场及从聊天自动推断或切换会话风格属于非目标。
