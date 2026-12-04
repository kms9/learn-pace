# Spec Delta

## MODIFIED Requirements

### Requirement: SQLite WAL mode and versioned schema migration
本地数据库 `learn-pace.db` SHALL 使用 SQLite WAL 日志模式，MUST 幂等初始化或升级到版本 11。v8 添加外部知识库表，v9 扩展技能来源，v10 在原子事务中新增自定义风格表 `personas` 并为 `sessions` 增加可空列 `persona_id`，v11 在原子事务中新增五张记忆表（`memory_docs`、`memory_meta`、`memory_snapshots`、`memory_snapshot_changes`、`memory_traces`）及必要索引，保留全部既有学习数据、技能修订、绑定、知识库与自定义风格数据；迁移中途失败时 MUST 完整回滚并保持原版本号与数据不变。

#### Scenario: Opening a fresh database
- **WHEN** 应用首次打开空的 `learn-pace.db`
- **THEN** 数据库启用 `WAL` 日志模式并创建原有 14 张表及 `memory_docs`、`memory_meta`、`memory_snapshots`、`memory_snapshot_changes`、`memory_traces` 共 19 张表及必要索引
- **AND** 记录最新 Schema 版本号（v11）

#### Scenario: Upgrading an existing M1 database
- **WHEN** 应用打开已包含 M1 `learning_progress`、`interactions`、`settings` 数据的既有 `learn-pace.db`
- **THEN** 迁移流程平滑补齐至 v11 全部新增表与扩展字段，既有路径进度、待答题卡与设置记录保持完整可读

#### Scenario: Upgrading an existing M2-A v4 database to v5
- **WHEN** 应用打开已包含 M2-A v4 路径、会话、消息、侧聊与题卡数据的 `learn-pace.db`
- **THEN** 迁移流程从 `progress` JSON 回填 `learning_progress.version`，补齐 `domain_events` 表与 `submission_id` 唯一索引并平滑升级至 v11，既有数据完整可读

#### Scenario: Upgrading an existing M2-B v5 database to v6 with rollback on failure
- **WHEN** 应用打开 M2-B v5 数据库升级至 v6，或在迁移中途注入故障
- **THEN** 正常升级后 `knowledge_cards` 就绪且全部 v5 数据完整可读；若迁移失败则事务完整回滚，库版本与原数据保持 v5 不变

#### Scenario: Upgrading an existing M2-C v6 database to v7 with rollback on failure
- **WHEN** 应用打开 M2-C v6 数据库（含 `knowledge_cards`）升级至 v7，或在 `migrateV7` 中途注入故障
- **THEN** 正常升级后 `skills`、`skill_revisions` 与 `skill_bindings` 表及索引全部就绪且全部 v6 数据完整可读；若迁移失败则事务完整回滚，库版本与原数据保持 v6 不变

#### Scenario: Upgrading an existing M2-D v7 database to v8 with rollback on failure
- **WHEN** 应用打开 M2-D v7 数据库（含 Skill 表）升级至 v8，或在 `migrateV8` 中途注入故障
- **THEN** 正常升级后 `provider_connections` 与 `source_bindings` 表及索引全部就绪且全部 v7 数据完整可读；若迁移失败则事务完整回滚，库版本与原数据保持 v7 不变

#### Scenario: Upgrading a v8 database with installed skills
- **WHEN** 应用打开含已安装技能与已绑定知识库的 v8 数据库，或在 v9 迁移中途发生故障
- **THEN** 正常升级后保留每个已有来源和修订，支持保存市场包来源。迁移失败时原表和版本号完整回滚

#### Scenario: Upgrading a v9 database to v10 with rollback on failure
- **WHEN** 应用打开含既有会话、路径、技能与知识库的 v9 数据库升级至 v10，或在 `migrateV10` 中途发生故障
- **THEN** 正常升级后既有会话的 `persona_id` 为空、原数据完整可读且 `personas` 表可用；迁移失败时事务完整回滚，版本号与原数据保持 v9 不变

#### Scenario: Upgrading a v10 database to v11 with rollback on failure
- **WHEN** 应用打开含既有路径、会话、自定义风格与知识库的 v10 数据库升级至 v11，或在 `migrateV11` 中途注入故障
- **THEN** 正常升级后五张记忆表与索引全部就绪且全部 v10 数据完整可读；若迁移中途失败则事务完整回滚，版本号与原数据保持 v10 不变

### Requirement: Sequential persistence repositories for core M2-A entities
存储层 SHALL 为设置、学习路径、交互（含已判分查询）、会话（含可空 `persona_id`）、消息、小老师、领域事件、知识卡、Skill 包/修订版本/作用域绑定（`SkillStore`）、外部知识库连接与绑定（`KnowledgeStore`）、自定义 Persona 风格库（`PersonaStore`）及本地三层记忆（`MemoryStore`：文档、增量元数据、L1 快照基线、快照变更日志与事件 Trace）提供纯 TypeScript 仓储契约及内存、Expo SQLite 一致实现，支持原子短事务 `runInTransaction`、CAS 保存 `saveWithCas`、19 张表一致性快照（`exportSnapshot` / `replaceSnapshot`）以及跨连接串行写入。

#### Scenario: Persisting and reloading sessions, messages, and threads
- **WHEN** 调用方通过 Repository 写入一条会话、关联消息以及锚定到指定消息的小老师侧聊后重新读取
- **THEN** 内存实现与 SQLite 实现返回结构一致的会话列表、按时间排序的消息流及侧聊锚点元数据（`parent_session_id`、`source_message_id`、`selected_text`、选区起止、解除关联时间）

#### Scenario: Deleting messages and side chats
- **WHEN** 调用方删除一轮问答的两条消息，或删除一个侧聊
- **THEN** 两种实现都不再返回被删除的消息或侧聊，其余记录保持不变

#### Scenario: Persisting path metadata alongside aggregate progress
- **WHEN** 调用方保存学习路径进度（含路径名称、状态与更新时间）并查询路径列表或汇总计数
- **THEN** 存储层能够按最近更新时间列出路径，并准确返回已存储的路径与未完成交互记录

#### Scenario: Atomic transaction rolls back on failure
- **WHEN** 调用方在 `runInTransaction` 中先写入更新后的路径进度，随后在更新题卡前抛出错误
- **THEN** 内存实现与 SQLite 实现均完整回滚该事务，路径进度与题卡保持事务开始前的原状

#### Scenario: Listing graded interactions and managing knowledge cards
- **WHEN** 调用方查询所有已批改题卡，或写入、更新、搜索、软删除与解绑知识卡
- **THEN** 内存实现与 SQLite 实现返回一致的已批改题卡与知识卡记录

#### Scenario: Atomic persistence and cleanup of skills, revisions, and bindings
- **WHEN** 调用方在事务内保存 Skill、修订版本与作用域绑定，切换 `active_revision`，或清理未引用旧版本与导出/替换 19 表快照
- **THEN** 内存实现与 SQLite 实现返回完全一致的 Skill、修订版本与绑定状态，任一写入失败均完整回滚

#### Scenario: Persisting external knowledge connections, bindings, and 13-table snapshots
- **WHEN** 调用方在事务内保存、更新或删除 `provider_connections` 与 `source_bindings`，或执行快照导出与替换
- **THEN** 内存实现与 SQLite 实现返回一致的连接、绑定与快照结果，任一写入失败均完整回滚

#### Scenario: Persisting custom personas and conversation style selections
- **WHEN** 调用方通过 Repository 创建、更新或删除自定义 Persona，并为会话保存或清除 `persona_id`，再导出与替换 19 表快照
- **THEN** 内存实现与 SQLite 实现返回完全一致的自定义风格列表、会话 `persona_id` 与快照内容，事务内失败时完整回滚

#### Scenario: Persisting memory docs, metadata, snapshots, changes, and traces
- **WHEN** 调用方通过 `MemoryStore` 原子写入或重置记忆文档与增量元数据、更新 L1 快照基线并追加变更日志、写入或按 surface 清空 Trace，随后导出与替换 19 表快照
- **THEN** 内存实现与 SQLite 实现返回完全一致的记忆文档、元数据、快照状态、变更日志与 Trace 记录，事务内失败时完整回滚
