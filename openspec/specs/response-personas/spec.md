# response-personas Specification

## Purpose

提供本机共享的内置与自定义 Persona 回答风格库，让学习者在普通问答和精通会话中独立选择并持久化会话风格，在每轮首次模型调用前解析注入且不干扰评估与权限。

## Requirements

### Requirement: Response style picker and bundled personas

普通问答和精通会话的输入框 SHALL 提供「偏好 → 回答风格」，显示当前选择并允许选择「默认」或库中的一个 Persona。三个内置 Persona SHALL 离线可选并显示名称及简述。`teacher` 用针对性提问了解基础，分步引导并检查理解；`peer` 像学习同伴一样共同推理、提出异议或备选思路；`research-assistant` 强调证据、可核实引用、方法和局限。选择「默认」时使用当前场景的基础讲解行为。

#### Scenario: Finding the bundled styles in both composers

- **WHEN** 学习者离线打开普通问答或精通会话的「偏好 → 回答风格」
- **THEN** 列表显示「默认」和三个内置 Persona 及各自简述，并标明当前选项

#### Scenario: Research style asks for evidence without expanding tool access

- **WHEN** 用户选用 `research-assistant`，并就一个缺少可核实来源的问题发送消息
- **THEN** 回合指令要求说明证据局限并避免杜撰引用，工具权限仍按本轮既有授权计算

### Requirement: Device-local persona library

Learn Pace SHALL 提供本机共享的 Persona 库，每项风格 SHALL 有稳定标识、名称、简述和讲解正文。学习者 SHALL 能从「我的 → 学习偏好」查看内置风格和创建、编辑、删除自定义风格。本机的普通问答和精通会话 SHALL 共享可选库，各自保存所选风格。内置风格为只读。

#### Scenario: A custom style can be used in both session kinds

- **WHEN** 用户保存自定义 Persona「先给结论，再解释依据」
- **THEN** 普通问答和精通会话都能选用它，创建行为本身不替换任何会话的风格

#### Scenario: Editing a custom style by stable identity

- **WHEN** 用户重命名已被一个会话选中的自定义 Persona 并修改正文
- **THEN** 该会话保留对同一风格的选择，重新打开时显示新名称，下一次模型请求可使用新正文

#### Scenario: Deleting a selected custom style

- **WHEN** 用户确认删除已被会话选中的自定义 Persona
- **THEN** 该 Persona 从可用库移除，受影响的会话下次打开时显示「默认」并提示原风格已不可用

### Requirement: One persisted persona selection per conversation

应用 SHALL 按会话独立保存风格。已创建的会话确认选择后 SHALL 保存，未发送的草稿 SHALL 在首次创建会话时保存所选风格。用户重新打开会话或重启应用后 SHALL 看到该会话的选择。新会话和无风格字段的旧会话 SHALL 使用「默认」。已有精通会话切换编辑大纲、学习或复习模式时 SHALL 保留该会话所选风格。

#### Scenario: Reopening different selections after restart

- **WHEN** 用户为一个普通问答选择 `teacher`，为一个精通会话选择 `peer`，随后重启应用
- **THEN** 重新打开时，各会话显示自己的选择，同一精通主题下的全新会话使用「默认」

#### Scenario: Clearing the session style without deleting its preset

- **WHEN** 用户在已选 `teacher` 的精通会话里改选「默认」，随后切换模式并重新打开会话
- **THEN** 会话仍显示「默认」，`teacher` 仍可在风格库中选择

#### Scenario: Default applies to existing sessions without a style field

- **WHEN** 用户打开升级前创建且从未保存风格的普通问答或精通会话
- **THEN** 输入框显示「默认」，可继续原会话

### Requirement: Resolve one persona before the first model call of each turn

普通问答及精通的每轮模型请求 SHALL 在首次模型调用前准备所选 Persona 的正文，最多注入一个独立的风格区块。默认或已不可用的风格 SHALL 省略此区块。一次请求内采用同一风格快照。手动重试或重新生成 SHALL 按原轮的 Persona 标识读取当前有效正文，原风格不可用时提示并使用默认。其他讲解偏好按本次请求的已保存设置读取。

#### Scenario: A style changes only for the next new turn

- **WHEN** 用户用 `teacher` 发送一轮，在其生成期间为会话选择 `peer`，然后发送下一条消息
- **THEN** 第一轮各模型调用仍使用 `teacher`，下一轮仅携带 `peer`

#### Scenario: Regenerating keeps the original persona choice

- **WHEN** 用户用 `teacher` 生成一轮，随后改选 `peer` 并重新生成原轮
- **THEN** 重新生成使用原轮的 `teacher`，输入框和之后的新回合仍使用 `peer`

#### Scenario: Retrying after the original preset is removed

- **WHEN** 原轮选用的自定义 Persona 已删除，用户手动重试
- **THEN** 应用提示原风格不可用，本轮用「默认」重试

### Requirement: Persona provides style within the active teaching flow

Persona SHALL 用于教学表达。表达冲突时，模型上下文 SHALL 按本轮明确要求、当前精通主题的明确偏好、本机已保存偏好、所选 Persona、场景默认行为的顺序处理。精通导师 SHALL 结合最新学情执行当前模式的步骤。Persona MUST NOT 改变当前题卡、评分标准、掌握门槛、复习安排或工具权限。画像和作答结果 MUST NOT 自动写入或替换会话的风格选择。

#### Scenario: Current request adjusts a Socratic style

- **WHEN** 精通会话选用 `teacher`，学习者说「这次先举个例子，别先问我」
- **THEN** 当前回合的风格指令以该明确要求为准，会话仍选中 `teacher`，精通状态继续由既有教学模式与证据决定

#### Scenario: Review follows current evidence in the selected voice

- **WHEN** 精通会话选用 `peer`，用户独立答错一张复习题卡
- **THEN** 导师可以用同伴式口吻解释判定和下一步，题卡按既有规则判分，复习和后续补练按当前有效证据计算

#### Scenario: A Little Tutor thread keeps its own context

- **WHEN** 学习者从应用了 `teacher` 的父会话选文，打开助教追问
- **THEN** 助教按自己的基础提示和适用的本机教学偏好解释选文，父会话的 Persona 不随该请求注入
