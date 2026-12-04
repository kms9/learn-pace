# Tasks

## 1. Domain 6 字段档案与 `TopicSource` 契约（`repo/learn-pace-mobile/packages/domain`）

- [x] 1.1 新增 `packages/domain/src/learner-account-profile.ts`（并在 `packages/domain/src/index.ts` 导出）：实现与 DeepTutor 一致的 6 字段校验与归一化（`age` 3–120、5 个文本字段 1–80 字符禁控制字符、全空返回 `null`）以及 `<`/`>` 转义后的不可信数据 Prompt 片段构造。
- [x] 1.2 更新 `packages/domain/src/models.ts` 扩展 `TopicSource` 支持 `kind: "knowledge_base"` 及可选 `binding_id`、`provider` 字段。
- [x] 1.3 新增 `packages/domain/src/__tests__/learner-account-profile.test.ts`，覆盖合法保存、全空清除、非法年龄（2 / 121 / 小数 / 布尔）、超 80 字符、控制字符拦截与尖括号转义；运行 `corepack pnpm test packages/domain && corepack pnpm --filter @learn-pace/domain typecheck`。

## 2. App-Host 基础档案服务与表达优先级融合（`repo/learn-pace-mobile/packages/app-host`）

- [x] 2.1 新增 `packages/app-host/src/learner-account-profile.ts` 实现 `LearnerAccountProfileService`（管理已生效 `settings["learner_account_profile"]` 与独立持久化草稿 `settings["learner_account_profile_draft"]` 的读写/应用/清除，保证草稿不进入任何模型回合且导出备份时剥离草稿），并更新 `packages/app-host/src/learner-preferences.ts`、`lf01-chat.ts` 与 `mastery/session-service.ts` 将生效档案按优先级注入普通问答、小老师与精通会话。
- [x] 2.2 更新 `packages/app-host/src/backup-format.ts` 与 `backup-restore.ts`：校验 `learner_account_profile` 与 `topic_sources` 中的 `knowledge_base` 引用，在 `BackupPreview` 暴露 `hasLearnerProfile`，并验证旧备份兼容恢复。
- [x] 2.3 扩展 `packages/app-host/src/__tests__/learner-preferences.test.ts` 与 `backup-restore.test.ts`，覆盖 6 字段保存/清除、与三项开关/主题档案/Persona/L3 记忆的优先级验证、小老师注入与备份往返；运行 `corepack pnpm test packages/app-host/src/__tests__/learner-preferences.test.ts packages/app-host/src/__tests__/backup-restore.test.ts`。

## 3. 精通之路只读 IMA 知识库集成与撤权隔离（`packages/app-host`）

- [x] 3.1 升级多知识库溯源与精通只读知识工具集成：更新 `packages/app-host/src/extensions/knowledge/provenance.ts`、`knowledge-tools.ts`、`chat-turns.ts`、`lf01-chat.ts`、`knowledge-cards.ts`、`memory/l1-adapters.ts` 与 `mastery/session-service.ts`、`prompts.ts`、`status.ts`、`app-bootstrap.ts`——支持单回合绑定多个有效知识库并在每条助手回复（及引用芯片）中持久化本轮实际使用的**全部绑定集合** `knowledge_provenances`（向后兼容旧单对象 `knowledge_provenance`）；`createProvenanceFilter` 升级为「全部记录绑定均有效才放行」，任一绑定失效即整条脱敏；严禁将外部资料写入学习证据或改变掌握门槛。
- [x] 3.2 验证并加固单库与全库撤权隔离（含单条混合引用 A+B 回复）：确保当主题同时绑定知识库 A、B，会话中既有分别引用 A、B 的回复也有**单条同时引用 A 与 B 的混合回复**，且仅撤权 A（数据库消息原文未变）时，混合回复整条脱敏，正常历史、已存 `compressed_summary`（经溯源过滤后的 `covered_digest` 失效重建）、`read_source("hs-tutor-*")` 原文回查与 L1/L2/L3 派生记忆四条路径均不再将 A 送往模型，同时单独查询 B 仍正常成功且原有大纲与掌握进度保持离线完整。
- [x] 3.3 新增 `packages/app-host/src/__tests__/mastery-knowledge.test.ts`，覆盖建目标绑定双库 A/B、大纲/学习/复习按需只读检索、零评估副作用、**单条回复同时综合引用 A 与 B** 后仅撤权 A（断言全部 4 条出站路径排除 A 与整条混合回复，且单独查询 B 仍成功）、旧单对象 `knowledge_provenance` 向后兼容以及备份恢复断开态；运行 `corepack pnpm test packages/app-host && corepack pnpm --filter @learn-pace/app-host typecheck`。

## 4. 移动端表单、向导集成与端到端验收（`apps/mobile`）

- [x] 4.1 更新 `apps/mobile/app/settings/preferences.tsx`：新增「学习者基础档案」6 字段编辑区，提供独立的「存草稿」（跨页离开与重启可恢复、未应用前不生效）、「应用更改」、「取消」与「清空档案」，非法年龄给出明确校验提示。
- [x] 4.2 更新 `apps/mobile/app/mastery/new.tsx`、`apps/mobile/app/mastery/[pathId]/index.tsx`、`apps/mobile/app/mastery/[pathId]/session/[sessionId].tsx` 与 `apps/mobile/src/components/BackupCard.tsx`：新建向导支持勾选已授权外部知识库，路径详情与会话展示资料/引用与撤权待重连提示，备份预览显示是否包含学习者基础档案。
- [x] 4.3 运行全仓 `corepack pnpm test && corepack pnpm typecheck` 与真实 DeepSeek Flash 冒烟验证（含 6 字段档案适配讲解 + 绑定只读 IMA 测试库建大纲与学习问答 + 撤权隔离），并在 Android 真机完成端到端走查。

## 验收记录

- 全仓 53 个测试文件、423 个用例与 5 个工作区类型检查通过。真实 DeepSeek Flash 通过 `smoke:mastery-knowledge`，从只读 IMA 合成测试笔记获得校验词。
- Android 11 真机在隔离应用中保存六字段草稿，重启后恢复并应用。新建精通目标绑定测试库，定大纲并在同会话学习，取得带来源的回复。断开连接后，路径页显示「需重新连接」，下一轮实际代理请求保留生效档案，已移除知识库工具与笔记校验词。
