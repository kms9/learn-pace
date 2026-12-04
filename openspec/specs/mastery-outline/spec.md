# mastery-outline Specification

## Purpose

定义编辑大纲模式（对应 DeepTutor `session.outline`、`mastery_build`、`mastery_revise`）：导师了解学习者并保存学习档案、建出大纲并保持知识点身份、直接修改或预览后提交修订、先修关系校验，以及大纲弹层与「大纲已就绪」提示。

## Requirements

### Requirement: Learner profile captured by the tutor

导师 SHALL 通过 `mastery_profile` 按主题合并保存学习者明确提供或确认的基础、目标程度、可投入时间、学习偏好、先探查或先讲解的顺序及备注。每次只更新明确提交的字段。省略字段或传入空白文本 MUST 保留已保存的字段。通过导师清除字段 MUST 提交用户本轮明确要求清除的原话和当前路径版本。清除教学顺序后恢复默认的先探查。导师 SHALL 根据保存结果确认实际生效的改动。档案改动只影响后续教学。

#### Scenario: Saving what the learner already knows

- **WHEN** 学习者在编辑大纲会话中说明自己已有的基础与想达到的程度
- **THEN** 导师调用 `mastery_profile` 保存，路径的学习档案包含这些内容

#### Scenario: Updating only one field

- **WHEN** 学习者说「现在每周只有一小时」，更新请求省略基础且为目标程度传入了空白
- **THEN** 只更新可投入时间，之前的基础和目标程度继续保留

#### Scenario: Clearing a field through an explicit request

- **WHEN** 学习者在精通会话中明确要求删除时间预算，导师用当前路径版本提交该请求
- **THEN** 该主题时间预算被清空，其他档案字段继续保留，下一轮导师取得更新后的档案

#### Scenario: Reporting a failed profile change

- **WHEN** 导师提交的清除操作所依据的路径版本已经过时，或保存失败
- **THEN** 原来已保存的档案不会被覆盖，导师说明这次改动未保存

#### Scenario: Refusing a clearance without the learner's request

- **WHEN** 导师尝试清除一个字段，但用户本轮未提出对应的清除请求
- **THEN** 应用拒绝清除，路径页仍可查看原档案

### Requirement: Building an outline with stable objective identity
`mastery_build` SHALL create or replace the outline from modules and knowledge points (name, type memory/concept/procedure/design, prerequisites, source references) only in outline mode; on replace, knowledge points whose trimmed case-insensitive name and type uniquely match an existing one MUST keep its ID and progress.

#### Scenario: First outline unlocks study
- **WHEN** 导师在空路径的编辑大纲会话中调用 `mastery_build` 建出大纲
- **THEN** 路径状态从无大纲变为学习中，会话显示「大纲已就绪——共 N 个知识点」与「开始学习」

#### Scenario: Replacing an outline keeps matching objectives
- **WHEN** 已有大纲中的知识点「比例的化简」（procedure）已有作答记录，导师整体替换大纲且新大纲仍含同名同类型知识点
- **THEN** 该知识点沿用原 ID 与作答记录

### Requirement: Prerequisite and source validation
Every outline write SHALL be validated before persistence, rejecting duplicate IDs, self-prerequisites, unknown prerequisites, prerequisite cycles, and references to unknown or goal sources, and the rejection reason MUST be returned to the tutor without changing the outline.

#### Scenario: Rejecting a cyclic prerequisite graph
- **WHEN** 导师提交的大纲中 A 依赖 B、B 又依赖 A
- **THEN** 工具返回先修环路错误（含环路链路），大纲保持不变

### Requirement: Revising an outline directly or through preview and commit
`mastery_revise` SHALL apply small module edits immediately or create a preview tied to the session and current path revision that expires after one hour; committing MUST accept only a `preview_id` and MUST be refused when the preview is expired, belongs to another session, or the path changed since the preview.

#### Scenario: Committing a fresh preview
- **WHEN** 导师预览一次多模块修订并在下一轮用该 `preview_id` 提交，期间大纲未变化
- **THEN** 修订生效，`path_revision` 加 1，重排的模块保持知识点 ID 与进度

#### Scenario: Stale preview is refused
- **WHEN** 预览之后大纲已被另一次修改改变，导师仍用旧 `preview_id` 提交
- **THEN** 提交被拒绝并要求重新预览，大纲保持当前版本

### Requirement: Outline sheet in the session
The session SHALL provide an outline sheet showing modules, knowledge points, types, and prerequisites that refreshes after outline tools complete and highlights the current objective.

#### Scenario: Live outline refresh
- **WHEN** 导师在本轮调用 `mastery_revise` 修改了一个模块
- **THEN** 打开大纲弹层即可看到修改后的模块与知识点
