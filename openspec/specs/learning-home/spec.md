# learning-home Specification

## Purpose

定义「学习」Tab 的学习首页（对应 DeepTutor `LearningDashboard`）与跨页面的进度一致性。

## Requirements

### Requirement: What needs your attention
「学习」Tab SHALL 在「待办」中最多展示五项。排除已在「继续上次」中展示的同一会话题卡后，先列出有待作答或待评分题卡的精通会话，再列出有到期复习的精通之路。点击会话项 SHALL 打开对应会话。到期路径 SHALL 标注「N 项复习已到期」，点击后开启复习会话并发送列出到期项的开场消息。

#### Scenario: Due reviews on the learning home
- **WHEN** 一条精通之路有 2 项复习到期
- **THEN** 「待办」显示该路径与「2 项复习已到期」，点击后新建复习会话并发送列出这两项的开场消息

#### Scenario: Waiting question card
- **WHEN** 某个精通会话中有一张未作答且未在「继续上次」中展示的题卡
- **THEN** 「待办」列出该会话与题干摘要，点击回到该会话且题卡仍可作答

### Requirement: Learning records and empty state
学习首页 SHALL 在「学习记录」中列出所有精通目标，展示表情图标、名称、已掌握数与总数；仅当 `dueCount > 0` 时展示到期徽章，无到期项时 MUST NOT 显示「0 项复习已到期」。「待办」中的待答题卡与到期复习项 SHALL 以不同语义标签区分。默认展示六条，用户可点「展开显示」查看其余记录；无目标时显示「精通之路」入口卡片，点击打开新建向导。

#### Scenario: Path with zero due reviews hides due badge
- **WHEN** 一条精通之路共有 4 个知识点、已掌握 2 个且当前到期数为 0
- **THEN** 学习首页的「学习记录」卡片仅显示进度「已掌握 2 / 共 4（50%）」，不显示「0 项复习已到期」

#### Scenario: Distinguishing pending questions from due reviews
- **WHEN** 「待办」同时包含一张待作答题卡和一条到期复习路径
- **THEN** 两类卡片分别展示清晰的语义状态标签（如「待作答」与「N 项复习已到期」），点击各自直达对应会话

#### Scenario: First launch with no topics
- **WHEN** 用户没有任何精通之路时打开「学习」
- **THEN** 页面显示「精通之路」入口卡片，点击打开新建精通目标向导

### Requirement: Consistent progress across screens
学习首页、精通之路列表、路径页与会话进度环 SHALL 使用同一个摘要函数和时钟计算已掌握数（含自报掌握）、总数、百分比、到期数和下一步操作。页面获得焦点、应用回到前台或导师回合结束后，各处 SHALL 刷新这些数据。

#### Scenario: Same numbers everywhere
- **WHEN** 某路径共 4 个知识点、已掌握 2 个、1 项到期，用户依次查看学习首页、精通之路列表、路径页与会话
- **THEN** 四处都显示 2 / 4（50%）与 1 项到期

#### Scenario: Refresh after a review failure
- **WHEN** 学习者在复习中答错使一个知识点回落，然后回到学习首页
- **THEN** 已掌握数减 1，该路径不再显示为已完成

### Requirement: Recent remediation suggestions from assessed evidence

「学习」首页 SHALL 在「待办」之后展示「近期需补练」。候选 MUST 来自仍在当前大纲中、当前未掌握的精通知识点，且该点最近一次有效独立评估结果为错误或部分正确。系统 SHALL 按路径与知识点 ID 去重，排除已在「继续上次」或「待办」待处理题卡中展示的同一路径与知识点后，按评估发生时间倒序展示最多三项，时间相同时保持稳定顺序。没有候选时 SHALL 隐藏此区块。

#### Scenario: Showing the most recent evidence for each objective

- **WHEN** 同一知识点有两次独立错答，另一主题也有一个同名但独立作答正确的知识点
- **THEN** 区块只为错答所属的主题显示一项，依据指向较晚的有效错答

#### Scenario: Distinguishing insufficient evidence from a difficulty

- **WHEN** 某知识点只有讲解、辅助作答、等待判分的题卡或问答自测结果
- **THEN** 「近期需补练」没有基于这些记录生成的建议，待答或待评分仍可从现有「待办」进入

#### Scenario: Latest independent result supersedes earlier difficulty

- **WHEN** 学习者独立答错后又独立答对，最新结果已保存，但证据数量尚未达到该点的掌握门槛
- **THEN** 该点移出「近期需补练」，主题进度仍按原门槛计算，前一次错答仍可从错题回看访问

#### Scenario: Showing the three most recent candidates

- **WHEN** 有四个不同的知识点都符合补练条件且未被「继续上次」或「待办」待处理题卡占据
- **THEN** 区块按评估发生时间倒序展示最近三项

#### Scenario: Deduplicating with continuation and pending cards

- **WHEN** 有四个不同的知识点符合补练条件，其中最新一项的知识点已在「继续上次」或「待办」待处理题卡中展示
- **THEN** 「近期需补练」跳过该重复项，按时间倒序展示其余三项；若剔重后无剩余候选则隐藏该区块

### Requirement: Remediation links open the original evidence and practice

每条建议 SHALL 显示主题、知识点、评估结果和时间。「查看依据」SHALL 打开该知识点的证据详情并指明对应题卡或定性评估。「去补练」SHALL 使用现有定向练习入口。若路径已有待作答或待评分题卡，操作 SHALL 带用户处理原题卡；返回首页后可继续定向补练。

#### Scenario: Inspecting and practicing a recent difficulty

- **WHEN** 学习者点击一条建议的「查看依据」再点「去补练」，且原路径没有待处理题卡
- **THEN** 证据详情能找到该评估，定向练习进入同一主题的同一知识点

#### Scenario: Handling open work before targeted practice

- **WHEN** 有补练建议的路径上另一知识点已经存在一张待作答或待评分题卡
- **THEN** 点击「去补练」打开该题卡所属的会话，原题卡仍可继续处理

### Requirement: Learning status follows current local records

学情概览 SHALL 从当前已提交的学习记录和同一学习时钟读取，离线可用。页面打开、返回前台或应用内评分、改判、作废、掌握状态变化、大纲修订、重置、删除或备份恢复提交后，SHALL 刷新受影响的结果。计数、到期状态和下一步 SHALL 沿用学习首页的现有规则。打开建议前 MUST 重新核对来源及补练条件，依据变化时更新依据，失去资格时提示用户并刷新列表。

#### Scenario: Recomputing a recommendation after correction or voiding

- **WHEN** 建议所依据的错答被改判为正确或确认作废
- **THEN** 首页按该点当前有效证据重新计算，建议不再引用原来的错答判定

#### Scenario: Restoring or resetting learning records while offline

- **WHEN** 用户离线查看学情，随后重置一个主题或恢复另一份备份
- **THEN** 首页根据当前本机数据刷新，之前失效的证据和下一步不再显示

#### Scenario: Attempting to open an outdated recommendation

- **WHEN** 用户看到一条补练建议之后，对应主题或知识点被移除
- **THEN** 点击该建议提示记录已变化、刷新首页，并留在可用页面

### Requirement: Optional memory-driven exploration card on learning home
当本地存在有效的记忆个性化起手建议时，学习首页 SHALL 展示紧凑的「探索建议」卡片，允许用户手动刷新或一键将建议带入普通问答草稿（不自动发送）。无有效建议时 SHALL 隐藏该卡片；该卡片 MUST NOT 改变或影响「继续上次」「待办」「近期需补练」既有三区的展示顺序与去重口径。

#### Scenario: Exploration suggestion card coexists without altering home deduplication
- **WHEN** 学习首页同时存在「继续上次」「待办」「近期需补练」以及有效个性化起手建议，用户点击探索建议卡片中的一条建议
- **THEN** 既有三区内容与去重规则保持完全不变；点击建议跳转到普通问答并将对应文本填入草稿，不自动发送
