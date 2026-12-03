# Spec Delta

## MODIFIED Requirements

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
