# Proposal

## Why

Learn Pace 的精通主题已经可以记录用户的基础和目标，但学习者既无法在路径页直接修正或清除主题档案，也无法在设备上保存跨会话复用的日常讲解偏好（语言、详略与示例习惯）。将本机轻量讲解偏好与主题档案直编独立为一期变更，可在不升级数据库表结构的前提下快速落地。

## What Changes

- 在「我的 → 学习偏好」增加本机可选设置，涵盖讲解语言、讲解详略和是否优先举例三项，持久化于既有 `settings` 表（零 Schema 升级）。普通问答、Dito 小老师和精通导师在回合开始按当前场景读取这些设置。
- 模型上下文明确三层表达优先级：本轮明确要求 > 当前精通主题的明确偏好 > 本机已保存默认值 > 场景默认行为；仅作用于表达，不改变评分、掌握、复习或工具权限。
- 在精通路径的学习档案卡增加直接编辑、单字段清除与恢复默认教学顺序，处理与导师并发修改时的 CAS 版本冲突并保留用户草稿。
- 强化导师 `mastery_profile` 工具：增量合并时忽略省略或空白字段；清除字段须携带当前路径版本与用户本轮明确要求清除的原话，由应用做确定性核验后才执行，并按真实落盘结果回执。
- 本机教学偏好随现有 `format_version: 2` / `schema_version: 9` 本地备份的 `settings` 表携带，导出说明和恢复预览标明是否包含该偏好，旧备份恢复时显式提示回退为默认值。

### 上游流程映射

| DeepTutor 完整包 | Learn Pace 的对应流程 |
| --- | --- |
| [Learner 账号自行编辑或由管理员填写](../../../../upstream/deeptutor/deeptutor/api/routers/auth.py#L1647) | 当前设备上的学习者在「我的 → 学习偏好」离线编辑本机教学偏好。 |
| [每轮装配账号档案作为讲解背景](../../../../upstream/deeptutor/deeptutor/services/session/turns/executor.py#L620) | 回合准备阶段读取当前已保存偏好，按本轮要求与主题偏好决定优先级。[问答入口](../../../../repo/learn-pace-mobile/packages/app-host/src/lf01-chat.ts#L408) · [精通会话入口](../../../../repo/learn-pace-mobile/packages/app-host/src/mastery/session-service.ts#L522) |
| [主题档案增量写入，清除须有明确请求和当前版本](../../../../upstream/deeptutor/deeptutor/learning/service.py#L2122) | 完善已有的 [主题档案和导师工具](../../../../repo/learn-pace-mobile/packages/app-host/src/mastery/tools/index.ts#L50)，增加路径页档案卡直编入口、原话核验与版本冲突反馈。 |
| [知识点教学观察区分学习者反馈和暂定推测](../../../../upstream/deeptutor/deeptutor/learning/models.py#L626) | 首版只保存用户明确给出的档案字段。教学观察的来源、展示和更正作为后续独立规格。 |

### 与现有变更的关系

- 原提案中的内置/自定义 Persona 风格库、双输入框回答风格选择器及会话级风格持久化（需 SQLite v10 迁移）已拆分为独立变更 [add-response-personas](../2026-12-03-add-response-personas/proposal.md)。
- 与 [add-mastery-teaching-strategies](../2026-12-03-add-mastery-teaching-strategies/proposal.md) 协同：本变更控制表达偏好与档案编辑，后者根据作答证据选择教学活动。

## Capabilities

### New Capabilities

- `learner-preferences`: 负责本机三项教学偏好的离线编辑、回合开始按优先级注入与表达边界约束。

### Modified Capabilities

- `mastery-outline`: 补充主题学习档案的字段合并、空白保护、带原话核验与版本检查的显式清除及保存回执。
- `mastery-objective-evidence`: 在路径学习档案卡提供直接编辑、单字段清除、恢复默认顺序和 CAS 冲突反馈。
- `local-backup-restore`: 定义本机教学偏好在现有备份预览、导出校验与恢复回退中的行为（不升级表数量与 Schema 版本）。

## Impact

涉及 `repo/learn-pace-mobile` 中的 `packages/app-host`（本机偏好读写与备份校验、LF01/小老师/精通回合准备、`mastery_profile` 工具与路径档案更新命令）及 `apps/mobile`（「我的 → 学习偏好」设置页、路径页 `LearnerProfileCard` 编辑态、备份恢复预览文案）。复用既有 `settings` 表与 `learning_progress` CAS 机制，零 Schema 迁移、零新增原生模块。

## Non-Goals

内置与自定义 Persona 风格库、会话级回答风格选择器与 SQLite v10 升级（已拆分至 `add-response-personas`）；年龄、年级、课程体系、未成年人阅读交互、账号及管理员管理、回答者委托、按知识点记录教学观察和从聊天自动推断全局偏好属于独立需求。
