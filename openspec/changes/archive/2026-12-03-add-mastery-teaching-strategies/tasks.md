# Tasks

## 1. 领域层教学策略建议纯函数

- [x] 1.1 在 `repo/learn-pace-mobile/packages/domain/src/teaching-strategy.ts` 实现 `deriveTeachingSuggestion`（复用 `packages/domain/src/evidence.ts` 有效评估查询）：保持 `answer_pending` / `review` / 待学目标优先级不变，实现未测目标直接先修短探查（尊重 `teach_first` 与自报掌握达标排除）及已测未达标目标的按知识类型/辅助状态策略选择（`contrast_clarify`、`worked_step`、`targeted_recall`、`independent_variant`），并输出限长且可回退的依据摘要；从 `packages/domain/src/index.ts` 导出。
- [x] 1.2 在 `repo/learn-pace-mobile/packages/domain/src/__tests__/teaching-strategy.test.ts` 覆盖全部规格场景（讲解/待评分不视作错答、混合题组只消费已判分子题、作废/改判重算、未知直接先修与先讲解偏好、四类知识错答与辅助/未达标独立答对变式、复习失败回落），在 `repo/learn-pace-mobile/` 运行 `corepack pnpm test packages/domain`。

## 2. Host 定向聚焦、每轮状态快照与工具回流

- [x] 2.1 在 `repo/learn-pace-mobile/packages/app-host/src/mastery/status.ts` 与 `prompts.ts` 中将 `teaching_suggestion` 注入 `masteryStatus` 快照，支持可选 `focusObjectiveId`（保留路径全局 `next`），并在学习模式提示词中说明建议仅作数据参考且须遵守当前模式、题卡与既有评分/复习规则。
- [x] 2.2 在 `repo/learn-pace-mobile/packages/app-host/src/mastery/session-service.ts` 的 `startObjectivePractice` 开场消息 `metadata` 中写入 `mastery_focus_objective_id`，并在 `openSession`、`prepare` 与 `readTopic` 中解析有效聚焦目标、保持路径页与导师同源计算。
- [x] 2.3 在 `repo/learn-pace-mobile/packages/app-host/src/mastery/tools/study.ts` 与 `tools/index.ts` 中让 `mastery_repair_question`（`void`/`correct`）、`mastery_grade`、`mastery_assess` 与 `mastery_mode` 成功返回时附带最新重算的 `next` 与 `teaching_suggestion`，确保同轮改判/作废后导师立即可见最新建议。
- [x] 2.4 在 `repo/learn-pace-mobile/packages/app-host/src/__tests__/` 增加导师状态、定向练习聚焦、同轮预评分与改判/作废工具回流测试，运行 `corepack pnpm test packages/app-host`。

## 3. 移动端路径详情「下一步」建议展示与复核

- [x] 3.1 在 `repo/learn-pace-mobile/apps/mobile/app/mastery/[pathId]/index.tsx` 的「下一步」卡片展示适用教学建议、相关知识点及一句具体依据（保持待处理题卡与到期复习主入口优先，支持离线查看）。
- [x] 3.2 接入依据跳转与打开前复核：评估依据打开对应知识点证据抽屉，先修依据可查看该先修或发起先修短检查同时保留原目标「继续学习」入口；点击前重读路径状态，若依据已改判、先修移除或主题重置则就地刷新且不开启失效会话。

## 4. 验证

- [x] 4.1 在 `repo/learn-pace-mobile/` 运行 `corepack pnpm typecheck` 与 `corepack pnpm test`，在仓库根目录运行 `openspec validate add-mastery-teaching-strategies --strict`；在 Android 真机走查路径页建议展示、先修可选检查、定向练习与改判/重置后实时刷新。

  2026-12-03 在 Redmi K20 Pro（Android 11）走查。路径页同时提供先修检查和继续原目标，两个入口分别进入 Common Factors 和 Fraction Simplification 的定向会话。先修题组记录两次独立错答，重置后路径页恢复未评估提示。随后用 DeepSeek Flash 更正合成题卡的答案键，重新评分为正确，返回路径页后建议立即变为「独立完成一道新题」。
