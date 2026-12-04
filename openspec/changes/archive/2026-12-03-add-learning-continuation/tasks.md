# Tasks

## 1. Host 可接续活动选举与学习首页三区去重

- [x] 1.1 在 `repo/learn-pace-mobile/packages/app-host/src/learning-continuation.ts` 实现 `latestLearningContinuation(store, now)` 与 `validateContinuation(store, now, ref)`：仅从有效精通主题且原会话存在的未完成题卡、待判分作答与有效已提交评估（复用 `packages/domain/src/evidence.ts`）中按发生时间倒序稳定选取最近一项，并生成规范化 `fingerprint` 与只读预览字段。
- [x] 1.2 更新 `repo/learn-pace-mobile/packages/app-host/src/learning-home.ts` 的 `LearningHomeService.read()` 输出 `continuation` 并落地三区去重：当 `continuation` 为待处理题卡时从「待办」扣除同一会话题卡；从「近期需补练」扣除与 `continuation` 相同的 `(path_id, knowledge_point_id)` 后顺延补齐最多 3 项。
- [x] 1.3 在 `repo/learn-pace-mobile/packages/app-host/src/__tests__/` 增加选举与去重测试（草稿题卡重启恢复、主题改名不覆盖最近评估、纯问答无入口、待办扣除及空态隐藏、补练去重顺延），运行 `corepack pnpm test packages/app-host`。

## 2. 普通问答显式交接引用、零泄漏注入与重发复核

- [x] 2.1 在 `repo/learn-pace-mobile/packages/app-host/src/lf01-chat.ts` 与 `chat-turns.ts` 支持普通问答（仅 `lf01`）单条可选交接引用：发送前校验来源有效性并存入当轮 `user.metadata.learning_continuation`（不写入 `user.content`），在 `prepare()` 中仅对当轮注入只读预览字段，确保后续多轮 `boundedHistory` 与 Dito 小老师 `parentTranscript` 均不携带或继承。
- [x] 2.2 扩展 `Lf01ChatService.send`、`sendNew`、`retry` 与 `regenerate` 的来源复核流程：来源删除、重置、作废或改判导致 `fingerprint` 变化时抛出结构化 `ContinuationStaleError`；支持用户选择「确认使用更新后的预览重发」或「移除引用后重发」（更新原 `user` 消息 `metadata` 而不改动消息正文）。
- [x] 2.3 在 `repo/learn-pace-mobile/packages/app-host/src/__tests__/` 增加普通问答引用注入、移除引用、重置后发送拦截、改判后重新生成二次确认、后续轮不重放以及 Dito 小老师隔离测试，运行 `corepack pnpm test packages/app-host`。

## 3. 移动端学习首页「继续上次」与普通问答引用交互

- [x] 3.1 在 `repo/learn-pace-mobile/apps/mobile/app/(tabs)/index.tsx` 顶部渲染「继续上次」卡片（无合格记录时隐藏），显示主题、知识点与任务/评估状态，点击本地直达原会话，并验证去重后「待办」与「近期需补练」无重复卡片。
- [x] 3.2 在 `repo/learn-pace-mobile/apps/mobile/src/components/ChatConversation.tsx`（仅 `scope === "lf01"`）新增「接续最近学习」按钮、引用芯片与预览/来源跳转/移除弹层；发送后在用户消息上展示可点击复核的来源标识，并在首次发送、重试或重新生成遇来源失效/变化时弹出确认弹层。

## 4. 验证

- [x] 4.1 在 `repo/learn-pace-mobile/` 运行 `corepack pnpm typecheck` 与 `corepack pnpm test`，在仓库根目录运行 `openspec validate add-learning-continuation --strict`；在 Android 上核验首页三区去重、冷启动恢复草稿题卡、普通问答预览/移除/改判重发及小老师隔离。

2026-12-03 在 Android 14 ARM64 模拟器验证首页三区去重，并在 Release 包中离线输入草稿、强停应用、冷启动后从「继续上次」找到原题卡和草稿。通过开发包连接本地测试模型端点，对照四次实际请求核验引用预览与移除、改判后确认重发，以及小老师只接收显式选文和追问，不继承学习引用。
