# learning-continuation Specification

## Purpose

从本机已保存的精通活动恢复上次学习。学习者可以直接回到原会话并与首页待办和补练去重，也可以在普通问答中主动引用一条近期学习记录并核对发送内容。

## Requirements

### Requirement: Resume the latest eligible Mastery activity

「学习」首页 SHALL 在顶部提供「继续上次」。可接续活动限于有效精通主题中、可打开原会话的未完成题卡、待判分作答或已提交的有效评估。系统 SHALL 按原记录发生时间选取最近一项，时间相同时保持稳定顺序。入口 SHALL 显示主题、知识点及当前任务或评估状态，点击后在本地打开原会话。没有合格记录时 SHALL 隐藏入口。

#### Scenario: Returning to an existing question after restarting

- **WHEN** 用户留下了一张有草稿的精通题卡，随后重启并点击「继续上次」
- **THEN** 首页显示题卡对应的主题和知识点，点击后回到原会话并看到原题卡和草稿

#### Scenario: Choosing from learning events rather than topic maintenance

- **WHEN** 学习者最近在主题 A 提交了有效评估，之后只给主题 B 改了名称
- **THEN** 「继续上次」仍指向主题 A 的评估和原会话

#### Scenario: Showing no continuation when only older chat exists

- **WHEN** 学习者只有普通问答或问答自测记录，且没有可接续的精通活动
- **THEN** 学习首页不显示「继续上次」

### Requirement: Deduplicate continuation with pending work and remediation on learning home

当「继续上次」指向某条未完成或待判分题卡时，「学习」首页的「待办」MUST NOT 重复展示同一会话的该题卡；若「待办」扣除后为空则 SHALL 隐藏「待办」。当「继续上次」指向某路径与知识点的学习活动时，「近期需补练」MUST NOT 重复展示同一路径与知识点，并顺延补齐剩余名额。

#### Scenario: Avoiding duplicate card between continuation and pending list

- **WHEN** 某精通会话有一张最新未完成题卡被「继续上次」选中，同时另一主题有一项到期复习
- **THEN** 「继续上次」显示该待答题卡，「待办」仅显示到期复习项，不再重复列出同一待答题卡

#### Scenario: Hiding pending section when continuation consumes the only open card

- **WHEN** 本机仅有一张待评分题卡且无到期复习，「继续上次」选中该题卡
- **THEN** 首页仅在「继续上次」展示该题卡，并隐藏空的「待办」区块

#### Scenario: Avoiding duplicate objective between continuation and recent remediation

- **WHEN** 「继续上次」指向知识点 A 的最新有效错答，且 A 同时符合「近期需补练」条件
- **THEN** 「近期需补练」不重复展示 A，而是顺延展示其余符合条件的知识点

### Requirement: Attach one reviewed continuation to an ordinary chat turn

普通问答输入框 SHALL 提供「接续最近学习」。用户 SHALL 能预览、打开来源并移除引用。每轮最多携带一条由用户选中的引用，内容限于预览可见的主题名称、知识点名称、最近评估结果或待处理状态及可用的下一步。发送后会话 SHALL 显示来源标识。仅当用户发送含引用的该轮消息时，模型请求 SHALL 携带这段学习背景。Dito 小老师 MUST NOT 继承该引用。

#### Scenario: Using a visible handoff in a new ordinary chat

- **WHEN** 用户在新问答中选择「接续最近学习」，确认预览后发送「我下一步怎么练」
- **THEN** 消息显示带来源的学习引用，模型只收到已预览的学习字段；用户可从来源打开原精通会话

#### Scenario: Sending an ordinary message without the handoff

- **WHEN** 用户查看后移除了引用，或只输入「继续上次」而未选择引用
- **THEN** 该轮按普通问答发送，模型请求不附带精通活动

#### Scenario: Keeping a selected-passage conversation independent

- **WHEN** 用户从一条曾附加学习引用的问答回复里选文，打开 Dito 小老师
- **THEN** 小老师沿用原选文入口，模型请求不继承问答附加的精通活动

### Requirement: Handoff references follow the original learning record

应用 SHALL 在打开来源或准备模型请求时复核所引用的主题、知识点、原会话及学情记录。来源删除、重置、作废或产生影响预览内容的改判时，SHALL 提示变化并让用户移除引用，或重新预览有效内容后再提交。此规则适用于首次发送、重试和重新生成。后续回合 MUST NOT 自动重放失效引用或附加未经确认的替代来源。历史消息正文按既有会话规则保留。交接只读，评分和复习继续由原精通流程处理。

#### Scenario: The source is reset after preview

- **WHEN** 学习者已在输入框添加一条交接引用，该主题随后重置
- **THEN** 发送前报告引用已失效，保留用户输入，允许移除引用后发送；请求不携带重置前的学情

#### Scenario: A corrected assessment requires renewed approval

- **WHEN** 已发送引用中的评估结果后来从错误改判为正确，用户尝试重新生成该轮
- **THEN** 应用提示来源变化，用户可查看新内容并确认重发，也可移除引用；未重新确认时两种判定都不随生成请求发送

#### Scenario: Opening a source that no longer exists

- **WHEN** 用户点击历史消息里的来源标识，而原主题或会话已删除
- **THEN** 显示来源不可用，不打开无效页面，也不改派到其他主题
