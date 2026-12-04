# Tasks

## 1. 本机教学偏好存储、装配器与现有 v9 备份校验

- [x] 1.1 在 `repo/learn-pace-mobile/packages/app-host/src/learner-preferences.ts` 实现 `LearnerPreferencesService`（读写既有 `settings` 表的 `learner_teaching_preferences` 键，支持保存、恢复默认与离线编辑）以及统一提示词装配函数 `buildTeachingPreferencesInstruction(scene, devicePrefs, topicProfile?)`，明确 `本轮要求 > 精通主题偏好 > 本机默认值 > 场景默认` 优先级与纯表达边界。
- [x] 1.2 在 `repo/learn-pace-mobile/packages/app-host/src/lf01-chat.ts` 与 `mastery/session-service.ts` 的 `prepare()` 接入回合开始偏好读取（单次流式请求保持同一快照，重试/重新生成读取最新已保存设置；`lf01` 与 `little_tutor` 严禁读取其他精通主题档案）。
- [x] 1.3 在 `repo/learn-pace-mobile/packages/app-host/src/backup-format.ts` 与 `backup-restore.ts` 增加 `learner_teaching_preferences` 设置值严格校验与 `hasTeachingPreferences` 预览字段，确认未含偏好的受支持旧备份（v5–v9）预览提示使用默认值、取消保留现状、确认恢复后回退默认值（保持 SQLite v9 / 13 表不变）。

## 2. 精通主题学习档案直编与 `mastery_profile` 防误清

- [x] 2.1 在 `repo/learn-pace-mobile/packages/app-host/src/mastery/session-service.ts` 新增 `updateLearnerProfile(pathId, patch, expectedVersion)`，支持路径页离线新增、修改、单字段清除与恢复默认教学顺序（`probe_first`），使用 `saveWithCas` 检测并发版本冲突并返回最新状态以保留用户草稿。
- [x] 2.2 改造 `repo/learn-pace-mobile/packages/app-host/src/mastery/tools/index.ts` 的 `mastery_profile` 工具与 `ToolContext`：增量合并时忽略省略或空白字符串字段；清除字段须校验 `expected_revision` 与逐字匹配本轮 `turn.user.content` 的 `clear_request_quote`，返回实际落盘后的档案与修订号，失败/冲突时明确返回拒绝或错误码。
- [x] 2.3 在 `repo/learn-pace-mobile/packages/app-host/src/__tests__/` 补充单元测试（偏好保存/取消/恢复默认、三场景优先级与小老师隔离、流式重发快照、档案直编与 CAS 冲突、`mastery_profile` 空白保护/原话校验清除/拒绝未请求清除、备份预览与旧备份恢复），运行 `corepack pnpm test packages/app-host`。

## 3. 移动端「我的 → 学习偏好」与路径页档案卡编辑

- [x] 3.1 在 `repo/learn-pace-mobile/apps/mobile/app/(tabs)/me.tsx` 增加「学习偏好」入口，新建 `apps/mobile/app/settings/preferences.tsx` 提供讲解语言、详略与优先举例离线编辑、保存、取消、恢复默认，并清晰展示生效场景与外发至已配置模型服务的说明。
- [x] 3.2 升级 `repo/learn-pace-mobile/apps/mobile/src/components/mastery/ObjectiveEvidence.tsx` 中的 `LearnerProfileCard` 与 `app/mastery/[pathId]/index.tsx`：空档案也展示入口，支持离线编辑、清除单个字段、恢复默认顺序、取消还原及 CAS 冲突时保留草稿并展示已提交版本供核对。
- [x] 3.3 更新 `repo/learn-pace-mobile/apps/mobile/src/components/BackupCard.tsx`（及备份设置页）导出说明与恢复预览，展示是否包含本机学习偏好或将恢复默认值的提示。

## 4. 验证

- [x] 4.1 在 `repo/learn-pace-mobile/` 运行 `corepack pnpm typecheck` 与 `corepack pnpm test`，在仓库根目录运行 `openspec validate add-learner-preferences --strict`；在 Android 真机核验离线编辑/重启保留、路径档案直编与冲突提示、备份预览恢复。

  2026-12-03 在 Redmi K20 Pro Android 11 真机开启飞行模式并关闭 Wi-Fi，保存双语讲解、详细程度和优先举例。强停应用并冷启动后，三项偏好均保留。

  在路径页编辑学习档案时重置该主题的练习进度，触发版本冲突提示。草稿中的可投入时间保留，核对后再次保存，路径页显示了新值。

  在同一台真机上，临时验收包通过 Android 文件返回接口提供固定备份，验证应用原有的预览、确认与实际恢复流程。无讲解偏好的 v9 备份恢复后，三项均回退为默认；带偏好的 v10 备份恢复后，双语、简洁和优先举例均正确选中。
