# Tasks

## 1. SQLite v9→v10 迁移、Persona 仓储与 14 表快照

- [x] 1.1 在 `repo/learn-pace-mobile/packages/infra/src/migrations.ts` 将 `databaseSchemaVersion` 升至 `10`，新增原子迁移 `migrateV10`：创建 `personas` 表并为 `sessions` 添加可空列 `persona_id`；同步更新 `packages/infra/src/index.ts`、`memory.ts`、`expo.ts` 与 `snapshot.ts`，扩展 `StoredSession.persona_id`、`PersonaStore` 契约与 14 表快照读写。
- [x] 1.2 在 `repo/learn-pace-mobile/packages/infra/src/__tests__/` 增加 v9→v10 正常升级、故障注入回滚、`PersonaStore` 与 14 表快照的内存/SQLite 一致性测试，在 `repo/learn-pace-mobile/` 运行 `corepack pnpm test packages/infra`。

## 2. Host Persona 风格库、双端回合注入与备份 v2 schema v10

- [x] 2.1 在 `repo/learn-pace-mobile/packages/app-host/src/personas.ts` 实现 `PersonaService`：定义内置只读风格（`teacher`、`peer`、`research-assistant`）、自定义 Persona 的创建/编辑/删除与字段校验、按 `persona_id` 解析风格及悬空引用检测，并扩展 `buildTeachingPreferencesInstruction` 接入五层表达优先级（`本轮要求 > 精通主题偏好 > 本机偏好 > 所选 Persona > 场景默认`）。
- [x] 2.2 在 `repo/learn-pace-mobile/packages/app-host/src/lf01-chat.ts` 与 `mastery/session-service.ts` 接入会话级 `persona_id` 持久化（已有会话确认即保存、草稿建会话时保存、精通切模式保留）、每轮首次模型调用前单风格快照解析、重试/重新生成按原轮 `user.metadata.persona_id` 读取最新正文或回退默认提示，以及 `little_tutor` 显式跳过 Persona 注入。
- [x] 2.3 在 `repo/learn-pace-mobile/packages/app-host/src/backup-format.ts` 与 `backup-restore.ts` 升级导出格式至 `format_version: 2` / `schema_version: 10`（14 表，含 `personas` 计数与预览字段 `hasCustomPersonas` / `sessionPersonaCount`），补齐 `v5/v6/v7/v8/v9 → v10` 恢复兼容及缺失/悬空 `persona_id` 归一化为「默认」。
- [x] 2.4 在 `repo/learn-pace-mobile/packages/app-host/src/__tests__/` 增加 Persona 风格库 CRUD、跨会话独立持久化、流式切换不影响当前轮、重发沿用原轮 ID 与已删回退、小老师隔离及全版本备份恢复测试，运行 `corepack pnpm test packages/app-host`。

## 3. 移动端风格库管理与双输入框「偏好 → 回答风格」

- [x] 3.1 在 `repo/learn-pace-mobile/apps/mobile/app/settings/preferences.tsx`（或子页面）增加本机 Persona 风格库管理区块，支持只读查看三个内置 Persona 以及离线创建、编辑和确认删除自定义 Persona。
- [x] 3.2 新建共享组件 `repo/learn-pace-mobile/apps/mobile/src/components/ResponseStylePicker.tsx`，在 `ChatConversation.tsx`（仅 `scope === "lf01"`）与 `app/mastery/[pathId]/session/[sessionId].tsx` 输入框接入「偏好 → 回答风格」选择器、当前选择标识及原自定义风格被删除时的不可用回退提示。
- [x] 3.3 更新 `repo/learn-pace-mobile/apps/mobile/src/components/BackupCard.tsx` 恢复预览文案，标明备份是否包含自定义风格与会话风格选择。

## 4. 验证与实测门禁

- [x] 4.1 在 `repo/learn-pace-mobile/` 运行 `corepack pnpm typecheck` 与 `corepack pnpm test`，在仓库根目录运行 `openspec validate add-response-personas --strict`。
- [x] 4.2 使用 DeepSeek Flash 对 `teacher`、`peer`、`research-assistant` 与本轮覆写指令及精通工具循环执行小样本实测验证，并在 Android 真机核验双输入框切换、重启持久化、删除自定义风格回退及 v9→v10 迁移/备份恢复。

  DeepSeek 实测已通过。模型为 `deepseek-v4.1-flash`，7 次请求覆盖三个内置风格、本轮英文与举例要求覆盖既有偏好、精通题卡登记和正确作答落盘。

  2026-12-03 在 Redmi K20 Pro Android 11 真机安装使用独立应用 ID 的验收包，在 SQLite v9 创建学习目标后以同一应用 ID 和签名覆盖升级到 v10。首次安装时间保持一致，v10 冷启动后可从学习记录打开原有目标。

  通过临时验收包提供固定 v10 备份，原有预览显示一个自定义风格和两个已选风格的会话，确认后完成恢复。普通问答选择自定义风格，精通会话选择「同伴」。重新安装常规 Release 验收包并冷启动后，两项选择均保留。删除该自定义风格后，普通问答回退为「默认」并提示原风格已不可用。
