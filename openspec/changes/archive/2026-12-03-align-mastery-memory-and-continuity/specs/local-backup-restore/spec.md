# Spec Delta

## MODIFIED Requirements

### Requirement: Consistent local snapshot export with manifest and checksum
应用 SHALL 导出 `format_version: 2`、`schema_version: 12` 的自包含本地备份，包含全部 19 张持久化表（含带有可空 `compressed_summary` 与 `summary_up_to_msg_id` 的 `sessions` 与五张记忆表）的一致性快照。模型配置（`credentialRef: null`）与外部知识库连接（`credential_ref: null`）MUST 显式标记为未绑定凭据，备份 MUST NOT 包含任何 `SecureStore` 凭据或签名下载 URL。清单 `manifest` SHALL 记录格式与 Schema 版本、`app_version`、`exported_at`、各表实体计数和 `includes_credentials: false`，并包含覆盖规范化 `{ manifest, payload }` 的 SHA-256 摘要；超过 20 MiB 时 MUST 拒绝导出。

#### Scenario: Exporting a complete learning backup
- **WHEN** 用户在「我的」点击「导出本地备份」
- **THEN** 系统生成 `format_version: 2`、`schema_version: 12`、包含全部 19 张表与精通会话压缩摘要、实体计数摘要及 SHA-256 校验值的一致性备份文件
- **AND** 应用通过系统分享或文件保存将备份交付给用户

### Requirement: Restore preview and integrity validation
覆盖任何本地数据前，应用 SHALL 校验文件大小（至多 20 MiB）、JSON 语法、`format_version` 与 `schema_version` 兼容性（支持 `format_version: 2` 下的 `schema_version: 12` 与 `11` 19 表、`10` 14 表、`9`/`8` 13 表、`7` 11 表，以及历史 `format_version: 1` 下的 `6` 8 表与 `5` 7 表），按原始 `{ manifest, payload }` 校验 SHA-256 摘要与 `sessions.compressed_summary` 合法性并展示预览。超限、被篡改、损坏或未来版本 MUST 被拒绝并保留原数据。

#### Scenario: Previewing a valid backup before confirmation
- **WHEN** 用户在「我的」选择一个有效的本地备份文件（`format_version: 2` 或兼容的旧版 `format_version: 1`）
- **THEN** 应用弹出恢复预览，展示导出时间、各实体计数与覆盖提示，等待用户二次确认

#### Scenario: Rejecting a tampered manifest or payload
- **WHEN** 用户选择的备份文件超过 20 MiB，或 `manifest`、`payload`（含非法 `compressed_summary` JSON）被篡改、损坏或版本高于当前支持版本
- **THEN** 系统拒绝恢复并展示明确失败原因，当前本地数据与凭据保持完全不变

#### Scenario: Restoring a legacy v1 schema v5 backup
- **WHEN** 用户在当前 v12 应用中选择一份有效 v1 schema v5 旧备份并确认恢复
- **THEN** 应用按原始 v1 格式校验后，将缺失表归一化为空、会话扩展列（`persona_id`/`compressed_summary`/`summary_up_to_msg_id`）归一化为空并原子完成恢复

#### Scenario: Restoring a legacy v1 schema v6 backup
- **WHEN** 用户在当前 v12 应用中选择一份有效 v1 schema v6 旧备份并确认恢复
- **THEN** 应用按原始 v1 格式校验后，将缺失表与会话扩展列归一化为空并原子完成恢复

#### Scenario: Restoring a v2 schema v7 backup into a v8 database
- **WHEN** 用户在当前 v12 应用中选择一份有效 v2 schema v7 旧备份并确认恢复
- **THEN** 应用按原始 v2 schema v7 格式校验后，将缺失表与会话扩展列归一化为空并原子完成恢复，恢复的 Skill 默认停用

#### Scenario: Restoring marketplace and legacy skill sources
- **WHEN** 用户恢复一份含市场技能的 v9 备份，或恢复既有 v8 备份
- **THEN** 应用校验并保留技能来源与固定版本，恢复后的技能及绑定停用，缺失表与会话扩展列归一化为空/默认

#### Scenario: Restoring a v2 schema v9 backup into a v10 database
- **WHEN** 用户在当前 v12 应用中选择一份有效 v2 schema v9 旧备份并确认恢复
- **THEN** 应用按原始 v9 格式校验后，将缺失表与会话扩展列归一化为空并原子完成恢复

#### Scenario: Restoring a v2 schema v10 backup into a v11 database
- **WHEN** 用户在 v11 应用中选择一份有效 `format_version: 2`、`schema_version: 10`（14 表）的旧备份并确认恢复
- **THEN** 应用按原始 v10 格式通过完整性校验后，预览提示记忆数据为空、记忆设置使用默认值，确认后将缺失的 5 张记忆表归一化为空列表并原子完成恢复

#### Scenario: Restoring a v2 schema v11 backup into a v12 database
- **WHEN** 用户在 v12 应用中选择一份有效 `format_version: 2`、`schema_version: 11`（19 表）的旧备份并确认恢复
- **THEN** 应用按原始 v11 格式校验后，将全部会话的 `compressed_summary` 与 `summary_up_to_msg_id` 归一化为 `null` 并原子完成恢复，原有记忆与学习数据完整保留
