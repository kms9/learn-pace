# Spec Delta

## ADDED Requirements

### Requirement: Next teaching action explains its evidence

路径详情 SHALL 在现有「下一个」区域显示适用的教学建议、相关知识点和一句具体依据。评估依据 SHALL 可打开原知识点的证据详情，先修依据 SHALL 可打开该先修知识点。若建议对象是先修，界面 SHALL 同时保留原目标及其继续学习入口。打开建议 SHALL 使用已有的精通会话或定向练习入口。查看建议 SHALL 支持离线。

#### Scenario: Showing a strategy from the same state as the tutor

- **WHEN** 操作类知识点的最近一条有效评估为错误，学习者从会话返回路径页
- **THEN** 「下一个」显示该点、建议示范步骤再练的理由，并可查看对应证据。进入学习时导师读取同一学情下的建议

#### Scenario: The prerequisite check remains optional

- **WHEN** 路径页在当前目标 B 旁建议先检查 A
- **THEN** 用户可以查看 A 的依据并进入检查，也可以从本页继续原定目标 B

#### Scenario: Due review keeps the standard path action

- **WHEN** 当前路径没有待处理题卡，有一项复习到期，还有一个未掌握知识点可补练
- **THEN** 「下一个」继续优先打开到期复习入口

### Requirement: Recheck teaching suggestions before opening them

路径页 SHALL 在评分、改判、作废、重置、大纲修订或恢复备份后从当前本机状态刷新建议。点击建议时 SHALL 复核目标及依据。如果当前记录已变化，SHALL 展示更新后的建议或下一项有效任务。已删除的目标和已失效的证据 MUST NOT 开启学习会话。

#### Scenario: An old recommendation is replaced after a correction

- **WHEN** 学习者打开路径后，建议依据被改判或相关先修从大纲中移除，再尝试点击旧建议
- **THEN** 路径页先刷新并显示当前建议，不用旧依据安排活动

#### Scenario: Resetting a topic clears prior remediation reasoning

- **WHEN** 用户已看到一条基于近期错答的建议，随后重置该主题进度
- **THEN** 「下一个」使用该主题重置后的状态，已清除的错答不再出现在建议依据中
