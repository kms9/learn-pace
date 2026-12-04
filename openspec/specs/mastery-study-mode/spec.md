# mastery-study-mode Specification

## Purpose

定义学习模式中支撑导师教学的规则（对应 DeepTutor `session.study` 与相关工具）：下一个目标、讲解记录、延期，以及知识点达标时的升级庆祝。

## Requirements

### Requirement: Next objective follows DeepTutor policy
The status snapshot's next objective SHALL follow DeepTutor `next_objective`: an open card first, then due reviews, then the first unmastered non-deferred objective in module order (falling back to deferred ones), without enforcing prerequisites, and SHALL choose probe or teach for new objectives by the learner's teaching strategy.

#### Scenario: Prerequisites are advisory
- **WHEN** 大纲中排在前面的知识点 B 以 A 为先修，A 尚未掌握
- **THEN** 下一个目标仍按模块顺序给出 B，先修关系随大纲提供给导师参考

#### Scenario: Teach-first strategy
- **WHEN** 学习档案的教学偏好为先讲解，下一个目标是新知识点
- **THEN** 快照中的动作是 `teach`，路径页「下一个」显示「先讲解这个知识点，再检查你是否理解」

### Requirement: Recording delivered teaching
`mastery_note_explained` SHALL record partial coverage for an objective only when its quote appears in tutor text already shown to the learner in the current turn, and MUST NOT affect mastery.

#### Scenario: Quote not shown to the learner
- **WHEN** 导师调用 `mastery_note_explained`，引文不在本轮已展示的回复中
- **THEN** 工具拒绝记录并说明原因

### Requirement: Deferring an objective
`mastery_defer_objective` SHALL mark an unmastered objective as deferred so the next objective moves on, MUST NOT count it as mastered, and any later graded answer or self-report for it MUST clear the deferral.

#### Scenario: Deferral is not completion
- **WHEN** 路径只剩一个被延期的未掌握知识点
- **THEN** 路径不显示已完成，下一个目标回到该知识点

### Requirement: Level-up celebration
When a turn ends and an objective changed from unmastered to mastered, the session SHALL show a celebration naming the objective, and MUST show a static notice instead when the system reduce-motion setting is on.

#### Scenario: Objective mastered during the turn
- **WHEN** 学习者的作答使一个知识点通过门槛
- **THEN** 会话播放升级庆祝并显示该知识点名称

### Requirement: Teaching suggestions use current learning evidence

系统 SHALL 用当前精通主题、当前目标、大纲中的有效先修关系及最新有效评估生成教学建议。评估按发生时间选择，时间相同时采用稳定顺序。题组以已完成有效评分的子项为单位。作废证据 MUST 排除，改判 MUST 使用新结论。讲解记录、待答、待评分、问答自测及其他主题记录 MUST NOT 被解释为当前目标的作答结果。

#### Scenario: Distinguishing missing evidence from a wrong answer

- **WHEN** 某知识点只有讲解记录，或用户已提交答案但评分尚未完成
- **THEN** 建议不将该点标为答错或需要纠错。若评分仍待完成，继续显示原题卡的待评分入口

#### Scenario: Using the graded child of a mixed question group

- **WHEN** 一组题含两个知识点，目标 A 的小题已经有效判错，目标 B 的小题尚未判定
- **THEN** A 的错答只用于 A 的教学建议，B 保持实际的待作答或待评分状态

#### Scenario: Recomputing from the remaining evidence after a void

- **WHEN** 建议所依据的最新错答被作废，且该知识点没有其他有效评估
- **THEN** 建议根据当前证据重算，不再引用该错答或提示用户纠正它

### Requirement: Unassessed prerequisites prompt an optional check

当当前待学目标还没有有效评估，且大纲中有未达标、缺少独立有效评估的直接先修，系统 SHALL 建议一次简短检查，并明确这是确认基础。多个先修符合条件时按大纲所列顺序选择一个。若先修尚未学习且用户选择先讲解，先给必要说明再检查。建议 MUST 保留原定学习目标，学习者 SHALL 能继续学习该目标。

#### Scenario: Checking an unknown prerequisite without changing the target

- **WHEN** 下一个学习目标是 B，B 还没有有效评估，且其直接先修 A 尚未独立测过
- **THEN** 建议显示「先确认 A」，下一学习目标仍是 B。学习者可以接受短检查，也可以继续 B

#### Scenario: Teaching before checking when requested

- **WHEN** A 是 B 的未知直接先修，A 尚未学习，且主题明确设置为「先讲解」
- **THEN** 建议先讲 A 的必要基础再检查，仍可直接进入 B

#### Scenario: An assessed target uses its own evidence

- **WHEN** B 已有有效独立错答，且它的直接先修 A 仍未测
- **THEN** B 的有效评估决定当前补救建议，A 的未知状态仍可作为讲解背景

### Requirement: The latest result selects a follow-up teaching activity

对于未达标且已有有效评估的当前目标，系统 SHALL 根据最新结果选活动。错误或部分正确时，概念与设计类建议用对比、反例或比较方案澄清，操作类建议示范关键步骤再练，记忆类建议针对遗漏项练习。辅助下答对，或独立答对但尚未达标时，建议在既有题型中用新任务独立确认。可解释的错因 SHALL 来自有效证据。

#### Scenario: A partial conceptual answer calls for a contrast

- **WHEN** 学习者对概念或设计类目标给出部分正确的最终作答，反馈指出混淆了两个概念或约束
- **THEN** 建议围绕该反馈用对比、反例或比较方案澄清，再按现有定性评估流程确认理解

#### Scenario: A wrong procedural answer calls for a worked step

- **WHEN** 学习者对操作类知识点的最新有效作答是错答
- **THEN** 建议按现有反馈示范一个关键步骤，再针对该知识点练习。反馈不足以定位时只说明需要补练

#### Scenario: Assisted success is followed by a new independent task

- **WHEN** 学习者在帮助下答对，且知识点仍未达标
- **THEN** 建议在相同知识点上做一道需要独立完成的新任务，原答对仍显示为带辅助的证据

#### Scenario: An independent correct answer below the gate needs confirmation

- **WHEN** 最新独立评估为正确，但知识点仍未通过现有掌握门槛
- **THEN** 建议用一项新任务继续验证，说明已有正确作答但证据仍不足

### Requirement: Teaching suggestions preserve assessment and review rules

教学建议 SHALL 沿用待作答、待评分、到期复习和待学目标的既有优先级，适用活动 MUST 通过当前会话模式的工具校验。独立确认使用新任务，并按实际辅助情况及原评分规则记账。显示或采纳建议本身 MUST NOT 写入掌握证据。复习失败后需要补救的知识点 SHALL 在学习模式内继续补救。

#### Scenario: Pending work keeps its precedence over remediation

- **WHEN** 主题有针对某知识点的补练建议，同时已有原题卡待作答或待评分
- **THEN** 「下一个」优先回到原题卡，教学建议不创建替代题卡

#### Scenario: Reviewing a failed objective through the study route

- **WHEN** 用户独立答错复习题并使该点回落为未掌握
- **THEN** 导师解释本次结果并可以指引到学习模式补救，复习模式继续只接纳已掌握目标

#### Scenario: A variant uses the existing mastery gate

- **WHEN** 用户采纳独立确认建议并作答
- **THEN** 新任务按既有标准评分并更新证据，知识点只有满足原门槛才显示为测评达标
