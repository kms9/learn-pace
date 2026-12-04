# Spec Delta

## MODIFIED Requirements

### Requirement: Consistent local snapshot export with manifest and checksum
应用 SHALL 导出 `format_version: 2`、`schema_version: 11` 的自包含本地备份，包含全部 19 张持久化表（原 14 表加上 `memory_docs`、`memory_meta`、`memory_snapshots`、`memory_snapshot_changes`、`memory_traces`）的一致性快照。模型配置（`credentialRef: null`）与外部知识库连接（`credential_ref: null`）MUST 显式标记为未绑定凭据，备份 MUST NOT 包含任何 `SecureStore` 凭据或签名下载 URL。清单 `manifest` SHALL 记录格式与 Schema 版本、`app_version`、`exported_at`、含记忆文档与 Trace 计数在内的各表实体计数和 `includes_credentials: false`。备份 SHALL 包含覆盖规范化 `{ manifest, payload }` 的 SHA-256 摘要；超过 20 MiB 时 MUST 拒绝导出。

#### Scenario: Exporting a complete learning backup
- **WHEN** 用户在「我的」点击「导出本地备份」
- **THEN** 系统生成 `format_version: 2`、`schema_version: 11`、包含全部 19 张表数据、实体计数摘要（含知识卡、技能、知识库连接/绑定、自定义风格与记忆文档/Trace 计数）及覆盖 `manifest` 与 `payload` 的 SHA-256 校验值的一致性备份文件，所有外部连接均标记为未绑定凭据与断开态
- **AND** 应用通过系统分享或文件保存将备份交付给用户

### Requirement: Restore preview and integrity validation
覆盖任何本地数据前，应用 SHALL 校验文件大小（至多 20 MiB）、JSON 语法、`format_version` 与 `schema_version` 兼容性（支持 `format_version: 2` 下的 `schema_version: 11` 19 表、`schema_version: 10` 14 表、`schema_version: 9` 和 `schema_version: 8` 13 表、`schema_version: 7` 11 表，以及历史 `format_version: 1` 下的 `schema_version: 6` 8 表与 `schema_version: 5` 7 表），按原始 `{ manifest, payload }` 校验 SHA-256 摘要并预览导出时间、实体计数（含自定义风格、会话风格与记忆文档提示）与空库/停用/需重连提示。超限、被篡改、损坏或未来版本 MUST 被拒绝并保留原数据。

#### Scenario: Previewing a valid backup before confirmation
- **WHEN** 用户在「我的」选择一个有效的本地备份文件（`format_version: 2` 或兼容的旧版 `format_version: 1`）
- **THEN** 应用弹出恢复预览，展示导出时间、路径/会话/消息/证据/知识卡/技能/知识库绑定/自定义风格/记忆文档数量以及将覆盖当前本地数据的提示（明确技能恢复后默认停用、知识库需重新连接授权，旧版无对应表或记忆数据时提示将为空或默认），等待用户二次确认

#### Scenario: Rejecting a tampered manifest or payload
- **WHEN** 用户选择的备份文件超过 20 MiB，或 `manifest`（如计数或导出时间）或 `payload` 任一语义字段被篡改、JSON 损坏、`format_version` 或 `schema_version` 高于当前支持版本
- **THEN** 系统拒绝恢复并展示明确失败原因，当前本地学习数据、技能、自定义风格、记忆数据、知识库连接与凭据保持完全不变

#### Scenario: Restoring a legacy v1 schema v5 backup
- **WHEN** 用户在当前 v11 应用中选择一份由 M2-B（`format_version: 1`、`schema_version: 5`、仅含 7 张表）导出的有效旧备份并确认恢复
- **THEN** 应用先按原始 v1 格式通过完整性校验，再将缺失的 `knowledge_cards`、技能表、`provider_connections`/`source_bindings`、`personas` 与五张记忆表归一化为空列表、各会话 `persona_id` 归一化为空并完成原子恢复，全部既有路径、会话与进度完整可用且不残留旧绑定

#### Scenario: Restoring a legacy v1 schema v6 backup
- **WHEN** 用户在当前 v11 应用中选择一份由 M2-C（`format_version: 1`、`schema_version: 6`、含 8 张表）导出的有效旧备份，在预览确认技能、外部知识库、自定义风格与记忆数据将为空后执行恢复
- **THEN** 应用先按原始 v1 格式通过完整性校验，再将缺失的技能表、`provider_connections`/`source_bindings`、`personas` 与五张记忆表归一化为空列表、各会话 `persona_id` 归一化为空并完成原子恢复，既有路径、会话、进度与知识卡完整可用

#### Scenario: Restoring a v2 schema v7 backup into a v8 database
- **WHEN** 用户在当前 v11 应用中选择一份由 Change 13（`format_version: 2`、`schema_version: 7`、含 11 张表）导出的有效备份并确认恢复
- **THEN** 应用先按原始 v2 schema v7 格式通过完整性与 Skill 包校验，再将缺失的 `provider_connections`、`source_bindings`、`personas` 与五张记忆表归一化为空列表、各会话 `persona_id` 归一化为空并完成原子恢复，所有恢复的 Skill 默认停用

#### Scenario: Restoring marketplace and legacy skill sources
- **WHEN** 用户恢复一份含市场技能的 v9 备份，或恢复既有 v8 备份
- **THEN** 应用校验并保留技能来源与固定版本，恢复后的技能及绑定停用，缺失的 `personas`、会话风格与五张记忆表归一化为空/默认。任何来源格式无效时拒绝整个备份

#### Scenario: Restoring a v2 schema v9 backup into a v10 database
- **WHEN** 用户在 v11 应用中选择一份有效 `format_version: 2`、`schema_version: 9`（13 表）的旧备份并确认恢复
- **THEN** 应用按原始 v9 格式通过完整性校验后，将缺失的 `personas` 表与五张记忆表归一化为空列表、各会话 `persona_id` 归一化为空，并原子完成恢复

#### Scenario: Restoring a v2 schema v10 backup into a v11 database
- **WHEN** 用户在 v11 应用中选择一份有效 `format_version: 2`、`schema_version: 10`（14 表）的旧备份并确认恢复
- **THEN** 应用按原始 v10 格式通过完整性校验后，预览提示记忆数据为空、记忆设置使用默认值，确认后将缺失的 5 张记忆表归一化为空列表并原子完成恢复

## ADDED Requirements

### Requirement: Memory documents, traces, and settings in local backups
本地已保存的 L2/L3 记忆文档、增量指纹元数据、L1 快照基线与变更日志、事件 Trace 及 `memory-settings` 配置 SHALL 随显式导出的 v11 本地备份携带。恢复前 MUST 校验记忆文档层级（`L2`/`L3`）与键名合法性及设置 JSON 合法性；恢复成功后 SHALL 丢弃恢复前内存中任何运行中的记忆整理状态或 Undo 检查点栈。

#### Scenario: Restoring a v11 backup preserves memory docs and clears prior in-memory undo stack
- **WHEN** 用户导出包含 L2 `chat`、L3 `profile`/`preferences` 与自定义记忆设置的 v11 备份，并在另一台设备或重置后恢复
- **THEN** 预览显示记忆文档数量，恢复后 L2/L3 文档、增量游标、快照与记忆设置完整可用，且恢复前的内存整理任务与撤销栈被清空
