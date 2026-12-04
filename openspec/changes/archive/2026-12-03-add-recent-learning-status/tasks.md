# Tasks

## 1. 领域层统一有效评估查询

- [x] 1.1 在 `repo/learn-pace-mobile/packages/domain/src/evidence.ts` 新增纯函数 `effectiveAssessments` 与 `latestIndependentAssessment`，覆盖 `quiz`、`review` 与 `qualitative` 评估，过滤不在当前大纲或已作废的记录，按 `timestamp` 倒序且同时间按 `evidence_id` 稳定排序，并以 `hints_used === 0` 及非辅助作答口径区分独立评估；从 `packages/domain/src/index.ts` 导出。
- [x] 1.2 在 `repo/learn-pace-mobile/packages/domain/src/__tests__/evidence.test.ts` 补充单元测试（重复错答取较晚项、讲解/辅助/待评分不计入独立错答、最新独立答对移出补练、改判与作废重算、同时间戳稳定排序），在 `repo/learn-pace-mobile/` 运行 `corepack pnpm test packages/domain`。

## 2. Host 首页补练投影、去重与待处理题卡优先保护

- [x] 2.1 在 `repo/learn-pace-mobile/packages/app-host/src/learning-home.ts` 扩展 `LearningHomeService.read()` 输出 `remediation`（最多 3 项），按 `(path_id, knowledge_point_id)` 去重，排除已在「待办」待处理题卡（或后续「继续上次」）占据的同一知识点后再截取前 3 项，并提供点击前复核方法 `recheckRemediation`。
- [x] 2.2 在 `repo/learn-pace-mobile/packages/app-host/src/mastery/session-service.ts` 加固 `startObjectivePractice(pathId, objectiveId)`：当路径已存在待作答或待评分题卡（`getOpenInteraction`）时优先返回原题卡所属会话，不新建冲突会话。
- [x] 2.3 在 `repo/learn-pace-mobile/packages/app-host/src/__tests__/` 增加学习首页补练投影与去重测试（超过 3 项截断、与待处理题卡去重顺延、改判/作废/重置/删主题/恢复备份后刷新及失效点击复核、有待处理题卡时「去补练」跳回原会话），运行 `corepack pnpm test packages/app-host`。

## 3. 移动端学习首页「近期需补练」与证据抽屉深链

- [x] 3.1 在 `repo/learn-pace-mobile/apps/mobile/app/mastery/[pathId]/index.tsx` 与 `src/components/mastery/ObjectiveEvidence.tsx` 支持路由参数 `objectiveId` 与 `evidenceId`，打开路径页时自动展开对应知识点证据抽屉并高亮指明原题卡或定性评估。
- [x] 3.2 在 `repo/learn-pace-mobile/apps/mobile/app/(tabs)/index.tsx` 的「待办」与「学习工具 / 精通目标」之间渲染「近期需补练」区块（无候选时隐藏），接入「查看依据」与「去补练」点击前复核、失效提示与自动刷新，并确认页面聚焦、回到前台及离线重置/恢复后实时更新。

## 4. 验证

- [x] 4.1 在 `repo/learn-pace-mobile/` 运行 `corepack pnpm typecheck` 与 `corepack pnpm test`，在仓库根目录运行 `openspec validate add-recent-learning-status --strict`；在 Android 上核验离线展示、去重、查看依据定位、待答题卡优先与重置/恢复刷新。

2026-12-03 在 Android 14 ARM64 模拟器的独立 Release 包上关闭网络，恢复 v9 验收备份。首页去重后显示三条补练建议，「查看依据」定位到原错答，「去补练」打开同路径另一知识点的原待答题卡。重置该路径后建议顺延补齐，恢复空备份后学习入口按空态刷新。
