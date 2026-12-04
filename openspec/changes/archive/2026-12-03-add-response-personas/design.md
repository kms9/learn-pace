# Design

## Context

详见 `proposal.md` 的背景动机。本变更由 `add-learner-preferences` 拆分而来，专门承载内置与自定义 Persona 风格库、双输入框「偏好 → 回答风格」选择器、会话级风格持久化以及对应的 SQLite v10 与备份格式升级。

当前 `repo/learn-pace-mobile/packages/infra/src/migrations.ts` 为 `databaseSchemaVersion = 9`（13 张表），`sessions` 表包含 `session_id, kind, path_id, mode, title, model_id, created_at, updated_at` 8 列，无 `persona_id` 字段；`backup-format.ts` 校验 `format_version: 2`（schema 7/8/9）与历史 `format_version: 1`（schema 5/6）。

## Goals / Non-Goals

**Goals:**
- 建立本机共享的内置只读 Persona（`teacher`、`peer`、`research-assistant`）与自定义 Persona 仓储（SQLite v10），并让每个普通问答和精通会话独立持久化所选 `persona_id`。
- 在每轮首次模型调用前解析最多一个 Persona 风格正文，支持流式期间切换不影响当前轮、重发/重新生成沿用原轮 `persona_id` 并在风格已删时提示回退默认。
- 完整升级本地备份至 `format_version: 2` / `schema_version: 10`（14 表），保证全部历史备份（v5/v6/v7/v8/v9）无损恢复且缺失/悬空引用安全归一化为「默认」。

**Non-Goals:**
- 不重复实现本机三项基础教学偏好与主题档案直编（归属 `add-learner-preferences`，本变更在五层优先级中与之自然衔接）。
- 不为 Dito 小老师提供风格选择器或继承父会话 Persona。
- 不引入外部 Persona 市场、脚本执行或远程同步。

## Decisions

1. **SQLite v9→v10 原子迁移与 14 表快照（`packages/infra`）**
   - 在 `migrations.ts` 中将 `databaseSchemaVersion` 升至 `10`，在 `BEGIN IMMEDIATE ... COMMIT` 原子事务中执行 `migrateV10`：
     - 创建表 `personas (persona_id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, summary TEXT NOT NULL, instructions TEXT NOT NULL, created_at REAL NOT NULL, updated_at REAL NOT NULL)`；
     - `ALTER TABLE sessions ADD COLUMN persona_id TEXT`（既有会话默认 `NULL`，即「默认」）；
     - 写入 `PRAGMA user_version = 10`。
   - **替代方案**：把自定义 Persona 和会话映射全塞进 `settings` JSON。被否决，因为随着会话数量增长，将每条会话的风格映射维护在单条 `settings` JSON 中容易产生孤儿引用、删主题清理困难且并发写热点高；使用 `personas` 表 + `sessions.persona_id` 与删除主题级联删会话一致，结构更清晰、快照校验更直观。
   - `StoredSession` 增加 `persona_id: string | null`（默认 `null`），`AppStore` 新增 `PersonaStore` 契约（`listPersonas` / `getPersona` / `savePersona` / `deletePersona`）并在 `MemoryAppStore` 与 `ExpoSqliteAppStore` 保持一致实现，`DatabaseSnapshot` 扩展为 14 张表。

2. **内置只读 Persona 与自定义风格库服务（`packages/app-host/src/personas.ts`）**
   - 内置三个只读预设采用保留 ID：`builtin:teacher`、`builtin:peer`、`builtin:research-assistant`（对外标识符 `teacher`、`peer`、`research-assistant`），由应用代码提供名称、简述与中文风格正文，不落入 `personas` 表，不可编辑或删除。
   - 自定义 Persona 使用稳定随机 ID（如 `custom:<uuid>`），名称（1–40 字）、简述（0–120 字）与讲解正文（1–4,000 字）均做边界校验；重命名或修改正文保持 `persona_id` 不变，因此已选该风格的会话自动展示新名称并在下一轮生效。
   - 删除自定义 Persona 时仅移除 `personas` 行；保留已有会话上的旧 `persona_id`（或由读取层检测悬空引用并返回 `{ resolved: null, missingOriginal: true }`），从而实现「受影响会话下次打开显示『默认』并提示原风格已不可用」，同时用户确认改选或忽略后不再反复弹窗。

3. **每轮单风格解析、五层优先级与重发快照（`lf01-chat.ts` & `mastery/session-service.ts`）**
   - 普通问答（`lf01`）与精通会话在发送新消息时读取当前会话 `session.persona_id`（未创建会话的草稿通过 `sendNew` / `createSession` 传入所选 `personaId` 一并落盘），在 `user.metadata` 中记录 `persona_id: string | null`（默认时省略或记 `null`）。
   - `prepare()` 在首次模型调用前按 `persona_id` 解析出单个风格快照并构建独立风格区块，与 `learner-preferences` 装配器按顺序拼接：**本轮明确要求 > 当前精通主题偏好 > 本机已保存偏好 > 所选 Persona > 场景默认行为**；同时显式约束 Persona 不得覆盖当前精通模式步骤、题卡、评分标准、掌握门槛、复习安排或工具权限（尤其是 `research-assistant` 要求注明证据局限且不得编造引用，工具权限仍按本轮授权计算）。
   - `retry` / `regenerate` 时：读取原 `turn.user.metadata.persona_id` 并查当前风格库正文；若该自定义 Persona 已被删除，则返回可观测回退标记供 UI 提示「原风格已不可用，已使用默认风格重试」，本轮省略风格区块；其他本机教学偏好仍按本次请求时的最新已保存设置读取。
   - `little_tutor` 会话在 `Lf01ChatService.prepare()` 中明确跳过 Persona 解析，绝不读取父会话的 `persona_id`。

4. **备份 `format_version: 2` / `schema_version: 10` 兼容矩阵（`backup-format.ts` & `backup-restore.ts`）**
   - `tableCounts[10] = 14`，`manifest.counts` 新增 `personas` 计数，恢复预览额外暴露 `hasCustomPersonas: boolean` 与 `sessionPersonaCount: number`（统计携带非空 `persona_id` 的会话数）。
   - 校验规则：
     - `personas` 行仅使用 `custom:` 标识。应用内置风格由代码提供，持久化引用使用 `builtin:teacher`、`builtin:peer`、`builtin:research-assistant`。
     - `schema === 10` 时 `sessions` 行允许可空 `persona_id`；若某会话引用了既非内置也未出现在 `payload.personas` 中的 `persona_id`，不直接拒签整个备份，而是允许恢复并在打开/解析时安全回退为「默认」（符合规格「缺少对应档案的引用 SHALL 解析为默认」）。
   - 向后兼容：恢复 `v1 schema 5/6` 与 `v2 schema 7/8/9` 时，先按原始 schema 通过 SHA-256 与载荷校验，再将缺失的 `personas` 归一化为 `[]`、各会话缺失的 `persona_id` 归一化为 `null`。

5. **移动端输入框布局收敛（`apps/mobile`）**
   - 为避免普通问答输入框控件过挤，将回答风格收纳在输入框的「偏好 → 回答风格」统一弹层入口（与精通会话输入框共用同一 `ResponseStylePicker` 组件），仅在非默认时展示紧凑风格标签，保持移动端触控区简洁。

## Risks / Trade-offs

- **DeepSeek Flash 在多层指令叠加下的遵循度与工具稳定性** → 在 `tasks.md` 纳入专门的 DeepSeek Flash 实测验证项，检验 `teacher`/`peer`/`research-assistant` 叠加本机偏好、主题档案及精通工具循环时，本轮明确覆写生效且评分/工具门控不退化。
- **v9→v10 迁移失败风险** → 在 SQLite 迁移执行器中注入故障，验证事务回滚后仍是 v9，原表和会话数据可读。仓储事务测试另行覆盖风格库和会话引用的回滚。
- **备份跨版本回归面扩大** → 在 `backup-restore.test.ts` 中覆盖 `v5/v6/v7/v8/v9 → v10` 恢复矩阵及悬空 `persona_id` 回退用例。

## Migration Plan

1. 先合入并验证 `add-learner-preferences`（v9 零迁移），确保本机偏好与提示词装配基线稳定。
2. 升级 `packages/infra` 至 SQLite v10（`personas` + `sessions.persona_id`）及 14 表快照，补齐迁移故障回滚与全版本备份兼容测试。
3. 接入 `app-host` Persona 服务、双端回合注入与移动端设置页/双输入框选择器，最后执行 DeepSeek Flash 遵循度与 Android 真机回归验证。
