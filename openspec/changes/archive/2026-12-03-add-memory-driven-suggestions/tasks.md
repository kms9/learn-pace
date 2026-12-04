# Tasks

## 1. Domain 建议素材裁剪与指纹纯函数（`repo/learn-pace-mobile/packages/domain`）

- [x] 1.1 新增 `packages/domain/src/memory/suggestions.ts`（并在 `packages/domain/src/index.ts` 导出）：实现按 `preferences → scope → profile → recent` 顺序的 6,000 字符预算顺延裁剪、脚注与锚点剥离、占位标题过滤与建议条目 JSON 校验纯函数。
- [x] 1.2 新增 `packages/domain/src/__tests__/memory-suggestions.test.ts`，覆盖预算结转、空槽位跳过、占位标题剔除与非法 JSON 拦截；在 `repo/learn-pace-mobile/` 运行 `corepack pnpm test packages/domain && corepack pnpm --filter @learn-pace/domain typecheck`。

## 2. App-Host 记忆建议服务与运行模型选择（`repo/learn-pace-mobile/packages/app-host`）

- [x] 2.1 更新 `packages/app-host/src/memory/recall.ts`、`extensions/knowledge/knowledge-tools.ts` 并新增 `packages/app-host/src/memory/suggestions.ts`：`kb:query` Trace 的 `payload_json` 记录 `binding_id`/`connection_id`，`MemoryRecall.recentQueries()` 过滤已撤权/不可用知识库的旧查询（含无 `binding_id` 的历史查询按来源溯源安全排除）；实现 `MemorySuggestionsService`（6 小时 TTL、60 秒节流、指纹比对、统一离线返回空列表、单调 `epoch` + `AbortController` 拦截生成途中撤权/重置的迟到写回、备份恢复清空缓存）。
- [x] 2.2 更新 `packages/app-host/src/memory/consolidator.ts`、`app-bootstrap.ts` 与 `backup-restore.ts`：`RunOptions` 支持可选 `modelOverride` 并在运行事件记录实际 `modelId`；`AppBootstrapService` 暴露 `listAvailableMemoryModels()` 与建议服务；备份导出剥离临时建议缓存且恢复后清空缓存。
- [x] 2.3 新增 `packages/app-host/src/__tests__/memory-suggestions.test.ts` 并扩展 `memory-consolidator.test.ts`、`memory-layers.test.ts` 与 `backup-restore.test.ts`，覆盖缓存命中、指纹变更重算、60 秒节流、离线统一回退空列表、**生成途中撤权拦截迟到写回**、**下次生成提示词不含已撤权知识库旧查询**以及运行事件记录 `modelId`；运行 `corepack pnpm test packages/app-host && corepack pnpm --filter @learn-pace/app-host typecheck`。

## 3. 移动端空白问答、学习首页与运行抽屉集成（`repo/learn-pace-mobile/apps/mobile`）

- [x] 3.1 更新 `apps/mobile/src/context/AppContext.tsx`、`apps/mobile/src/components/ChatConversation.tsx` 与 `apps/mobile/app/(tabs)/index.tsx`：空白普通问答优先展示个性化记忆起手建议（含手动「换一批」与离线/无记忆回退静态示例，点击只填入空草稿不自动发送）；学习首页在有建议时展示紧凑「探索建议」卡片且不改变三区去重。
- [x] 3.2 更新 `apps/mobile/src/components/memory/MemoryRunSheet.tsx`：参数区展示当前可用模型（多模型时可按次切换），可折叠 LLM 轮次日志抬头显示实际 `modelId`。
- [x] 3.3 执行全仓测试、类型检查与端到端实测门禁：`corepack pnpm test && corepack pnpm typecheck`、`corepack pnpm --filter @learn-pace/app-host smoke:memory`（补充校验基于真实 L3 生成有效个性化建议）。
- [x] 3.4 执行 V0.7 两阶段三端同步整体验收（复用「异分母分数加法」样本）：在 Android 真机经本地代理抓包先完成阶段 A 短样本闭环（6 字段档案存草稿/应用与偏好 → 精通定大纲并同会话学习 → 题卡误选 `1/6` 留待答第二题 → 问答报告 `2/5` 与英文公式显式偏好 → L1/L2/L3 整理与检查 → 聊天单槽位附加、`read_memory` 与探索建议），再于阶段 B 在同一主题追加足够长已完成轮次（或显式使用并记录测试预算阈值）触发首次长会话压缩并抓取压缩后的第一次出站 Pi 请求，同步核对手机页面、SQLite 快照与实际出站模型请求，形成结构化验收记录。

## 验收记录

Android 真机的两阶段分数样本已完成。短样本的档案、正式错答、自述错答、偏好、单槽位附件及探索建议，以及长课的真实压缩和早期原文修改复核，见[三端验收记录](./acceptance.md)与[结构化取证结果](./acceptance.json)。
