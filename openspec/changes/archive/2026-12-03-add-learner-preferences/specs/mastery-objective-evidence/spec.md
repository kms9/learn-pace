# Spec Delta

## MODIFIED Requirements

### Requirement: Learner profile card

路径页 SHALL 展示该主题保存的学习档案，包括已有基础、目标程度、时间预算、学习偏好、教学顺序和备注。学习者 SHALL 能直接编辑、清除单个字段或恢复默认教学顺序，也可在空档案时新增内容。确认前修改仅保留为草稿。应用 SHALL 在本地保存成功后刷新档案卡。若所依据的路径版本过时，SHALL 保留用户草稿，提示刷新并核对当前值后重试。

#### Scenario: Profile after outline intake

- **WHEN** 导师在编辑大纲会话中保存了学习档案
- **THEN** 路径页「学习档案」卡显示这些内容

#### Scenario: Editing or clearing a topic profile offline

- **WHEN** 用户离线把目标程度改为「能独立做题」，并清除备注后确认保存
- **THEN** 路径页显示新目标程度和空备注；重新打开应用后仍可查看，下一轮精通导师读取新值

#### Scenario: Cancelling changes to a topic profile

- **WHEN** 用户在路径页修改学习档案后点取消
- **THEN** 路径页和下一轮导师使用此前已保存的档案

#### Scenario: Tutor and learner update the same topic

- **WHEN** 用户正在编辑路径档案，导师已提交该路径的新版本，然后用户尝试保存基于旧版本的草稿
- **THEN** 应用显示冲突、保留草稿和已提交的版本，用户可以核对最新档案后提交
