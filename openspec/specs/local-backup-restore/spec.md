# local-backup-restore Specification

## Purpose

定义 Learn Pace 的本地数据备份导出与恢复能力：一致性快照导出、覆盖 `manifest` 与 `payload` 的 SHA-256 完整性校验、显式凭据隔离、恢复前预览、全局写互斥以及含对账在内的原子无损回滚（对应 PRD 08 §9.3、NFR-07、AC-07）。

## Requirements

### Requirement: Consistent local snapshot export with manifest and checksum
应用 SHALL 导出 `format_version: 2`、`schema_version: 12` 的自包含本地备份，包含全部 19 张持久化表（含带有可空 `compressed_summary` 与 `summary_up_to_msg_id` 的 `sessions` 与五张记忆表）的一致性快照。模型配置（`credentialRef: null`）与外部知识库连接（`credential_ref: null`）MUST 显式标记为未绑定凭据，备份 MUST NOT 包含任何 `SecureStore` 凭据或签名下载 URL。清单 `manifest` SHALL 记录格式与 Schema 版本、`app_version`、`exported_at`、各表实体计数和 `includes_credentials: false`，并包含覆盖规范化 `{ manifest, payload }` 的 SHA-256 摘要；超过 20 MiB 时 MUST 拒绝导出。

#### Scenario: Exporting a complete learning backup
- **WHEN** 用户在「我的」点击「导出本地备份」
- **THEN** 系统生成 `format_version: 2`、`schema_version: 12`、包含全部 19 张表与精通会话压缩摘要、实体计数摘要及 SHA-256 校验值的一致性备份文件
- **AND** 应用通过系统分享或文件保存将备份交付给用户

### Requirement: Credential exclusion and explicit unbound state
导出的备份 MUST 排除 `SecureStore` 中的所有密钥，并通过 `credentialRef: null` 将模型配置显式标记为未绑定。若备份中的网关来源与本机不同，或备份与本机任一方没有模型配置，恢复后 MUST 保持未绑定，禁止回退到旧版密钥槽位。恢复期间 MUST 保留设备上的密钥。应用 SHALL 将不再引用的槽位标记为退役，并在新密钥保存成功后删除这些槽位。

#### Scenario: Inspecting an exported backup for secret leakage
- **WHEN** 用户已配置 DeepSeek Flash API Key 并导出本地备份
- **THEN** 导出的备份文件任意字段中均不包含 API Key 原文或有效 `credentialRef`，模型配置显式标注为未绑定凭据

#### Scenario: Restoring a cross-origin backup onto a device with a legacy key slot
- **WHEN** 目标设备 `SecureStore` 中残留旧版 `deepseek-api-key` 槽位，且用户恢复一份不同网关 origin 的备份
- **THEN** 应用保留本机旧凭据不删不发往新网关，配置读取器识别显式未绑定状态并返回「未配置」，提示用户为目标网关填写 API Key，且全部历史数据可离线浏览

#### Scenario: Retired device key is removed after a new key is saved
- **WHEN** 设备已为网关 A 配置 API Key，用户恢复一份网关 B 的备份，随后在「我的」为网关 B 填写并成功保存新 API Key
- **THEN** 恢复时网关 A 的 Key 未被删除，但被记为退役；保存新 Key 成功后，网关 A 的 Key 从 `SecureStore` 中删除，配置只引用新 Key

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

### Requirement: Atomic restore with reconciliation and write exclusion
恢复期间 MUST 独占全局写入权限以阻止并发写入。应用 MUST 在全局写入互斥期间先校验备份文件，校验失败时保留原有数据。数据表替换与对账 MUST 在同一原子事务内完成，任一步骤失败时整体回滚并保留原有数据。恢复成功后，应用 SHALL 重建内存中的服务实例并丢弃恢复前的内存状态，例如尚未提交的大纲预览。

#### Scenario: Successful restore updates all screens consistently
- **WHEN** 用户确认恢复备份并在恢复完成后依次查看学习首页、问答、精通之路与路径详情
- **THEN** 全部页面展示备份中的会话、路径、大纲、证据与复习计划，且冷启动强杀重启后数据完整保留

#### Scenario: In-memory state from before the restore is discarded
- **WHEN** 恢复前某精通会话中存在尚未提交的大纲修订预览，随后完成备份恢复
- **THEN** 应用重建服务后该预览不再可提交，导师需基于恢复后的大纲重新预览

#### Scenario: Failure during replace or reconciliation preserves original data
- **WHEN** 恢复替换表或恢复内对账步骤发生异常
- **THEN** 整个恢复事务回滚，原有本地路径、会话、题卡与设置 100% 保持原状，不出现空库或半恢复状态

#### Scenario: Concurrent write attempts are blocked during restore
- **WHEN** 恢复正在执行期间，其他页面或服务尝试发起问答发送、作答提交或主题修改
- **THEN** 系统拒绝并发写入并提示正在恢复备份，避免恢复竞态

### Requirement: Export only active skill revisions
导出 `format_version: 2` 备份时，`skill_revisions` MUST 只包含与 `skills` 按 `(skill_id, active_revision)` 一一对应的行，排除卸载后待回收的孤儿版本与更新后暂时保留的旧版本；历史消息及其中的 `skill_receipts` 照常导出。`manifest.counts` 与 SHA-256 摘要 MUST 按过滤后的实际载荷计算，导出的文件 MUST 能通过本机的 v2 恢复校验。

#### Scenario: Exporting after uninstalling a skill during an active turn
- **WHEN** 某回合正在使用 Skill A 的固定版本时用户卸载 A（或把 A 更新到新版本），随后在回收完成前导出本地备份，再在本机或另一设备恢复该备份
- **THEN** 导出的 `skill_revisions` 不包含 A 的待回收版本，计数与摘要与实际载荷一致，引用 A 的历史消息与收据照常导出
- **AND** 该备份能通过 v2 完整性校验并成功恢复

### Requirement: Portable bounded Skill library extension
`format_version: 2` 备份恢复前 MUST 校验 `skill_revisions` 与 `skills` 按 `(skill_id, active_revision)` 一一对应、`skill_bindings` 只引用已有 Skill，以及安全路径、manifest、重算 `directory-sha256` 与容量上限。恢复成功时，全部恢复的 Skill 与作用域绑定 MUST 强制停用（`enabled = 0`）待重新启用，保留历史收据只读展示，且 MUST NOT 自动联网或执行脚本。任一校验失败 MUST 整体拒绝并保留原数据与凭据。

#### Scenario: Restore v2 backup containing valid skills
- **WHEN** 用户确认恢复包含合法 Skill 包、绑定与历史收据的 `format_version: 2` 备份
- **THEN** 全部学习数据、Skill 包与历史收据原子恢复且一致，所有恢复后的 Skill 与绑定均处于停用状态，未发生任何网络请求或脚本执行

#### Scenario: Reject v2 backup with corrupted or unsafe skill revision
- **WHEN** `format_version: 2` 备份中的某 `skill_revision` 存在包内容与 `directory-sha256` 不匹配、不安全路径、缺失 `active_revision` 引用、没有对应 Skill 的孤儿版本或超出容量限制
- **THEN** 恢复整体拒绝并给出明确错误，原有本地 Skill、学习数据与 `SecureStore` 凭据保持完全不变

### Requirement: Portable external knowledge bindings without credentials
`format_version: 2`（`schema_version: 8`）备份导出与恢复前 MUST 校验 `provider_connections` 不含非空 `credential_ref` 且 `source_bindings` 仅引用存在的 `connection_id`。恢复成功后，全部外部知识库连接 MUST 保持未连接状态（`status = 'disconnected'`、`credential_ref = null`）待用户显式重新配置凭据与确认绑定，MUST NOT 按相同 origin 自动复用本机既有 `ima` 凭据；恢复期间保留本机旧凭据并记为退役待重配后清理，且恢复后不得对远端发起任何请求。

#### Scenario: Restoring a v2 schema v8 backup never auto-reuses local IMA credentials
- **WHEN** 本机已配置 `ima` 连接，用户恢复一份包含 `provider_connections` 与 `source_bindings` 的有效 v8 备份
- **THEN** 恢复后所有外部连接均处于未连接待重连态且 `credential_ref = null`，历史引用快照可离线浏览，原历史外部正文默认不自动外发，本机旧 `ima` 凭据在恢复期间不被删除且记为退役直到用户重新配置凭据

### Requirement: Teaching preferences in local backups

本机已保存的学习偏好 SHALL 随显式导出的本地备份携带。导出说明和恢复预览 SHALL 标明是否包含这份本机偏好。恢复确认后 SHALL 按备份替换当前值。若合法备份没有本机偏好，预览 SHALL 提示恢复后使用默认值，恢复成功后 SHALL 使用默认值。

#### Scenario: Restoring a backup with teaching preferences

- **WHEN** 用户导出包含语言与示例偏好的备份，再预览并恢复到另一台设备
- **THEN** 预览显示包含本机学习偏好，恢复后的设置和下一轮模型请求读取备份中的值

#### Scenario: Restoring a backup made before preferences were introduced

- **WHEN** 设备上已有学习偏好，用户预览一份受支持但未含本机偏好的旧备份
- **THEN** 预览提示恢复后使用默认值，取消恢复保留当前值，确认并恢复成功后使用默认值

### Requirement: Persona library and conversation selections in local backups

本机自定义 Persona 档案及会话中已保存的风格引用 SHALL 随显式导出的本地备份携带。恢复预览 SHALL 标明是否包含自定义风格及会话风格选择。恢复后系统 SHALL 按备份恢复自定义档案和风格引用，内置风格由应用提供。旧备份中缺少的会话选择或缺少对应档案的引用 SHALL 解析为「默认」。

#### Scenario: Restoring a custom style and an independent built-in selection

- **WHEN** 备份含一条使用自定义风格的问答和一条选用 `teacher` 的精通会话，用户在另一台设备确认恢复
- **THEN** 本机库包含该自定义风格，两个会话各自恢复原选择

#### Scenario: Restoring a legacy backup or an unavailable persona reference

- **WHEN** 恢复一份受支持但没有 Persona 数据的旧备份，或某会话的风格引用缺少对应档案
- **THEN** 相关会话显示「默认」并可继续对话

### Requirement: Memory documents, traces, and settings in local backups
本地已保存的 L2/L3 记忆文档、增量指纹元数据、L1 快照基线与变更日志、事件 Trace 及 `memory-settings` 配置 SHALL 随显式导出的 v11 本地备份携带。恢复前 MUST 校验记忆文档层级（`L2`/`L3`）与键名合法性及设置 JSON 合法性；恢复成功后 SHALL 丢弃恢复前内存中任何运行中的记忆整理状态或 Undo 检查点栈。

#### Scenario: Restoring a v11 backup preserves memory docs and clears prior in-memory undo stack
- **WHEN** 用户导出包含 L2 `chat`、L3 `profile`/`preferences` 与自定义记忆设置的 v11 备份，并在另一台设备或重置后恢复
- **THEN** 预览显示记忆文档数量，恢复后 L2/L3 文档、增量游标、快照与记忆设置完整可用，且恢复前的内存整理任务与撤销栈被清空

### Requirement: Six-field learner profile and mastery knowledge references in local backups
本地备份导出与恢复前校验 SHALL 覆盖 `settings["learner_account_profile"]` 与精通路径 `topic_sources` 中的 `knowledge_base` 只读引用，并确保不包含任何外部知识库凭据。恢复预览 SHALL 标明备份是否包含学习者基础档案；恢复旧版不含基础档案的备份时 SHALL 将基础档案归一化为空，恢复含知识库引用的精通路径后外部连接保持断开待重连。

#### Scenario: Restoring a backup containing six-field learner profile and mastery KB reference
- **WHEN** 用户导出包含基础学习档案与绑定了 IMA 知识库的精通路径的本地备份，并在另一设备预览与恢复
- **THEN** 预览显示包含学习者基础档案，恢复后 6 字段档案完整还原生效，精通路径大纲与进度完整可用且外部知识库处于未连接待重连状态
