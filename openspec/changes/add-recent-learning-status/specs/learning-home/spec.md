# Spec Delta

## ADDED Requirements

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
