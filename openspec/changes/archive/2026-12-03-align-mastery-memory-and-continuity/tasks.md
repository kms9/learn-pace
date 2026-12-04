# Tasks

## 1. Domain 有界上下文摘要与归档纯函数（`repo/learn-pace-mobile/packages/domain`）

- [x] 1.1 在 `packages/domain/src/mastery-context.ts` 实现 `MasteryCompressedSummary` 结构化 Schema 解析与校验（含覆盖内容指纹 `covered_digest`）、`hs-tutor-<last_msg_id>` 归档 ID 编解码、按完整问答轮次切分与中英文混合 token 估算纯函数，并在 `packages/domain/src/index.ts` 导出。
- [x] 1.2 新增 `packages/domain/src/__tests__/mastery-context.test.ts`，覆盖完整轮次切分不劈开单轮、预算窗口计算、非法/超限摘要校验与 `hs-tutor-*` 索引生成；在 `repo/learn-pace-mobile/` 运行 `corepack pnpm test packages/domain && corepack pnpm --filter @learn-pace/domain typecheck`。

## 2. SQLite v11→v12 迁移与备份 v2 schema 12（`packages/infra` & `packages/app-host`）

- [x] 2.1 在 `packages/infra/src/index.ts` 为 `StoredSession` 新增可空 `compressed_summary: string | null` 与 `summary_up_to_msg_id: string | null`，在 `migrations.ts` 将 `databaseSchemaVersion` 升至 `12` 并实现原子可回滚 `migrateV12`。
- [x] 2.2 更新 `packages/infra/src/memory.ts`、`expo.ts`、`snapshot.ts`、`testing/fault-store.ts` 与 `packages/infra/src/__tests__/migration-sql.test.ts`、`memory-store.test.ts`（验证 v11→v12 升级与故障回滚、19 表快照含新列一致读写）；运行 `corepack pnpm test packages/infra && corepack pnpm --filter @learn-pace/infra typecheck`。
- [x] 2.3 更新 `packages/app-host/src/backup-format.ts` 与 `backup-restore.ts` 升级至 `schema_version: 12`（校验 `sessions.compressed_summary` 合法性并兼容归一化 v5–v11 旧备份），扩展 `packages/app-host/src/__tests__/backup-restore.test.ts`；运行 `corepack pnpm test packages/app-host/src/__tests__/backup-restore.test.ts`。

## 3. 精通辅导会话纳入 L1/L2/L3 记忆（`packages/app-host`）

- [x] 3.1 扩展 `packages/app-host/src/memory/l1-adapters.ts`：将含有效自然语言对话的精通会话（`kind === "mastery"`）纳入 L1 `chat` 镜像（实体 ID `mastery:<session_id>`、来源标签 `精通辅导 · <主题名>`、剔除内部题卡提交占位消息、复用 `createProvenanceFilter` 撤权过滤、保留 `mastery_session` 深链元数据），同时确保普通问答会话列表继续排除精通会话。
- [x] 3.2 扩展 `packages/app-host/src/__tests__/memory-layers.test.ts` 与 `memory-consolidator.test.ts`，验证两步结果：① 仅有精通辅导对话时生成 `L1/chat` 与 `L2/chat`（不含题卡 JSON 噪音、续聊指纹重抽），且 `L3/profile` 严格遵守双来源门槛不生成单模块画像；② 加入有效测验等第二个模块证据后才生成双源 `L3/profile`；并验证撤权外部知识库来源脱敏；运行 `corepack pnpm test packages/app-host/src/__tests__/memory-layers.test.ts packages/app-host/src/__tests__/memory-consolidator.test.ts`。

## 4. 大纲同会话延续学习与有界上下文压缩（`packages/app-host`）

- [x] 4.1 在 `packages/app-host/src/mastery/bounded-memory.ts` 实现 `MasteryBoundedContextService`：超预算时调用无状态 `streamTextCompletion` 增量合并 `compressed_summary`（`covered_digest` 基于经 `createProvenanceFilter` 过滤后的有效正文计算）与 `summary_up_to_msg_id` 原子落库、支持 15 分钟失败退避回退、水位线缺失或早期已覆盖消息正文/撤权状态变化（即便末条 ID 与原文均未变）时自动失效重建，并构建经溯源过滤后的 `hs-tutor-*` 原文归档表。
- [x] 4.2 更新 `packages/app-host/src/chat-turns.ts`、`mastery/session-service.ts`、`mastery/prompts.ts` 与 `mastery/tools/index.ts`：扩展 `PreparedTurn` 支持显式出站 `history` 覆盖并在 `chat-turns.ts` 发送与重试/重新生成路径中优先使用（避免被旧 6 轮 / 12,000 字符 `boundedHistory` 覆盖）；大纲就绪后支持在原会话直接切至 `study` 模式；每轮回合接入 `MasteryBoundedContextService` 将「摘要 + 近期完整轮次」真实送入 Pi 请求并把 `hs-tutor-*` 归档源注入 `read_source` 工具；在 `masteryStatus` 保持实时证据高于压缩摘要。
- [x] 4.3 新增 `packages/app-host/src/__tests__/mastery-bounded-memory.test.ts` 并扩展 `mastery-session.test.ts` 与 `chat-turns.test.ts`，直接拦截校验**最终送往 Pi `runTurn` 的实际出站请求（`instructions` + `history`）**：覆盖大纲→学习同会话延续、发送与重试路径均传出「摘要 + 近期完整轮次」、改掉一条早期已覆盖消息但末条 `summary_up_to_msg_id` 仍在时旧摘要失效重建、`read_source("hs-tutor-*")` 原文回查与压缩失败退避回退；运行 `corepack pnpm test packages/app-host && corepack pnpm --filter @learn-pace/app-host typecheck`。

## 5. 移动端适配、真机走查与端到端回归（`apps/mobile`）

- [x] 5.1 更新 `apps/mobile/app/mastery/[pathId]/session/[sessionId].tsx`：大纲就绪卡片的「开始学习」改为在当前会话直接切换至 `study` 模式并展示压缩阶段进度文案（「正在整理早期课堂记录…」）。
- [x] 5.2 更新 `apps/mobile/src/components/memory/navigation.ts` 与 `apps/mobile/app/memory/l1.tsx`：支持 L1 `chat` 区分展示「问答 / 精通辅导」标签并点击直达 `/mastery/<pathId>/session/<sessionId>`。
- [x] 5.3 执行全仓校验与真实 DeepSeek Flash 冒烟：`corepack pnpm test && corepack pnpm typecheck` 与 `corepack pnpm --filter @learn-pace/app-host smoke:memory`；在 Android 真机走查「定大纲 → 同会话点开始学习 → 多轮辅导 → L1/L2/L3 归纳精通对话 → 从 L3 脚注跳回原精通会话 → 长会话压缩与 v12 备份恢复」。

### 验收记录（2026-12-03）

- 51 个测试文件、419 个测试通过，5 个工作区包通过类型检查。真实 DeepSeek Flash 通过 `smoke:memory`，v12 备份维持 19 表。
- Android 真机在同一大纲会话中开始学习并完成两轮月饼分数辅导。精通对话进入 L2 后，与测验记录共同生成 L3 画像，从画像脚注经 L2、L1 返回原课堂。
- 在 24 轮合成长课上实际触发压缩，确认 v12 导出文件的结构化摘要覆盖 11 轮，水位线为 `a10`。用系统文档选择器恢复后再导出，摘要、水位线和其余会话字段一致。
