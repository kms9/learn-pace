# Spec Delta

## ADDED Requirements

### Requirement: Tutor receives a current evidence-backed teaching suggestion

学习模式的每轮状态 SHALL 将当前目标、建议活动及其证据或先修依据作为数据提供给导师。若本轮作答先完成评分，状态 SHALL 反映已提交的新结果。若本轮改判、作废或改变路径、模式后仍需根据学情推进，导师 SHALL 读取更新后的状态。尚有待作答或待评分题卡时，导师 SHALL 先处理原题卡。

#### Scenario: Adapting after grading in the same turn

- **WHEN** 学习者提交操作类题卡，模型回合开始前已将最终错答写入学情
- **THEN** 导师本轮收到该结果和分步示范建议，并先回复真实判定

#### Scenario: Reading again after correcting the evidence

- **WHEN** 导师在复核回合将错答改判为正确，然后准备给出下一步
- **THEN** 导师根据更正后的证据和新建议推进，不再按原错答安排讲解

### Requirement: Tutor keeps the recommended activity in the active scope

导师 SHALL 在当前路径、目标和会话模式允许的范围内使用教学建议。经既有定向入口选定可练的知识点后，建议 SHALL 以该点的证据为准。用户可请求其他当前模式允许的讲法或活动，本机教学偏好及已选回答风格按各自规则影响表达。只有已保存的有效评估才能支持已测结论。改变策略时 MUST 遵守现有题卡和模式约束。

#### Scenario: Opening targeted practice uses the selected evidence

- **WHEN** 用户从错题回看选择重练 B，且当前模式允许练习 B，路径的全局下一目标为 A
- **THEN** 会话针对 B 的有效评估生成建议，保留全局下一目标

#### Scenario: The learner requests a different allowed explanation

- **WHEN** 导师建议用对比解释，用户要求先看一个具体例子
- **THEN** 导师可根据该要求先展示例子，同一知识点的判定和掌握证据维持原规则
