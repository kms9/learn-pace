# Spec Delta

## ADDED Requirements

### Requirement: Six-field learner profile and mastery knowledge references in local backups
本地备份导出与恢复前校验 SHALL 覆盖 `settings["learner_account_profile"]` 与精通路径 `topic_sources` 中的 `knowledge_base` 只读引用，并确保不包含任何外部知识库凭据。恢复预览 SHALL 标明备份是否包含学习者基础档案；恢复旧版不含基础档案的备份时 SHALL 将基础档案归一化为空，恢复含知识库引用的精通路径后外部连接保持断开待重连。

#### Scenario: Restoring a backup containing six-field learner profile and mastery KB reference
- **WHEN** 用户导出包含基础学习档案与绑定了 IMA 知识库的精通路径的本地备份，并在另一设备预览与恢复
- **THEN** 预览显示包含学习者基础档案，恢复后 6 字段档案完整还原生效，精通路径大纲与进度完整可用且外部知识库处于未连接待重连状态
