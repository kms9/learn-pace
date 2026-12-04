# Spec Delta

## ADDED Requirements

### Requirement: Teaching preferences in local backups

本机已保存的学习偏好 SHALL 随显式导出的本地备份携带。导出说明和恢复预览 SHALL 标明是否包含这份本机偏好。恢复确认后 SHALL 按备份替换当前值。若合法备份没有本机偏好，预览 SHALL 提示恢复后使用默认值，恢复成功后 SHALL 使用默认值。

#### Scenario: Restoring a backup with teaching preferences

- **WHEN** 用户导出包含语言与示例偏好的备份，再预览并恢复到另一台设备
- **THEN** 预览显示包含本机学习偏好，恢复后的设置和下一轮模型请求读取备份中的值

#### Scenario: Restoring a backup made before preferences were introduced

- **WHEN** 设备上已有学习偏好，用户预览一份受支持但未含本机偏好的旧备份
- **THEN** 预览提示恢复后使用默认值，取消恢复保留当前值，确认并恢复成功后使用默认值
