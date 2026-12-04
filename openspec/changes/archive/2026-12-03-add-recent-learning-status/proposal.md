# Proposal

## Why

学习首页已能继续主题、完成待答题和安排复习。学习者要判断某个知识点为什么值得补练，仍需在主题页和错题回看之间查找。

## What Changes

- 在「学习」首页的「待办」与「学习工具 / 学习记录」之间提供「近期需补练」，展示最多三条来自仍在当前大纲中、未掌握精通知识点的补练建议，显示主题、知识点、最近一次有效独立评估结果、时间和下一步操作。
- 在 `packages/domain` 抽取统一的有效评估查询规则（排除作废、改判采用新结论、按发生时间倒序且同时间稳定排序、区分独立与辅助），供首页学情、后续「继续上次」及教学策略建议共用。
- 与学习首页的「待办」和「继续上次」统一去重：同一 `(path_id, knowledge_point_id)` 若已作为「继续上次」或「待办」中的待处理题卡展示，则在「近期需补练」中排除后再截取前三项，避免重复卡片。
- 复用现有知识点证据抽屉（支持从首页直达并定位原评估）与定向练习入口；当目标路径已有待作答或待评分题卡时，优先带用户回到原题卡会话。

### 上游流程映射

| DeepTutor 完整包 | Learn Pace 的对应流程 |
| --- | --- |
| [Learning Dashboard 按来源聚合近期活动及待复习项](../../../../upstream/deeptutor/web/lib/learning-dashboard.ts#L195) | 「学习」沿用待办和主题进度，在待办之后增加来自精通有效评估的补练建议，并与待办/继续上次去重。 |
| [知识点报告汇总门槛、评估和复习](../../../../upstream/deeptutor/deeptutor/learning/policy.py#L491) | 使用当前路径和知识点 ID 关联已有证据。点「查看依据」打开路径页知识点证据抽屉并指明原评估，点「去补练」走加固后的定向练习入口。[现有学习首页投影](../../../../repo/learn-pace-mobile/packages/app-host/src/learning-home.ts#L5) · [定向练习入口](../../../../repo/learn-pace-mobile/apps/mobile/app/learning/mistakes.tsx#L33) |
| [阅读进度使用位置记录](../../../../upstream/deeptutor/web/app/(utility)/settings/progress/page.tsx#L23)，[测验凭可信关联影响精通复习](../../../../upstream/deeptutor/deeptutor/learning/assessment.py#L427) | 近期学情仅采用精通路径的有效独立评估。普通问答自测沿用原会话和错题回看，不混入精通学情。 |

### 与现有变更的关系

- 与 [add-learning-continuation](../2026-12-03-add-learning-continuation/proposal.md) 共享学习首页去重协议与信息架构顺序（继续上次 → 待办 → 近期需补练 → 学习工具 → 精通目标）。
- 为 [add-mastery-teaching-strategies](../2026-12-03-add-mastery-teaching-strategies/proposal.md) 提供共享的 `packages/domain` 有效评估口径。

## Capabilities

### Modified Capabilities

- `learning-home`: 增加「近期需补练」建议、与待办/继续上次的去重规则、原证据直达与待处理题卡优先跳转，以及随本地记录实时刷新与打开前复核。

## Impact

涉及 `repo/learn-pace-mobile` 中的 `packages/domain`（统一有效评估纯函数）、`packages/app-host`（`learning-home.ts` 投影与 `MasterySessionService.startObjectivePractice` 待处理题卡优先保护）及 `apps/mobile`（学习首页「近期需补练」区块与路径详情页证据抽屉深链定位）。零数据库 Schema 变更、零备份变更。

## Non-Goals

阅读与观看统计、跨主题知识点合并、问答自测计入精通、模型生成学情结论以及新增持久化表属于后续独立需求。
