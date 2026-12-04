# Proposal

## Why

Learn Pace 能恢复精通会话。学习者过几天回来时，仍需要自行判断哪条记录是上次实际学习的，以及未完成的题目或当前建议是什么；在普通问答里想接着上次精通进度提问时，也缺少可控、可见的只读交接引用。

## What Changes

- 在「学习」首页顶部提供「继续上次」，从本机有效精通主题中按发生时间选取最近一条可打开原会话的可接续活动（未完成题卡、待判分作答或已提交的有效评估），一键直达原会话。
- 与学习首页的「待办」和「近期需补练」严格去重：当「继续上次」已展示某条待作答或待评分题卡时，「待办」不再重复展示该题卡；当「继续上次」已展示某知识点的近期活动时，「近期需补练」排除同一 `(path_id, knowledge_point_id)` 后顺延补齐最多三项。
- 在普通问答输入框提供可选的「接续最近学习」引用。用户发送前可预览来源与将用于本轮的只读字段，也可打开原会话或移除引用；引用仅在用户确认附带的该轮生效，不写入后续多轮历史，也不被 Dito 小老师继承。
- 每次从现有主题、有效评估和会话状态实时生成交接；在打开来源、首次发送、重试和重新生成前均复核来源有效性，发生重置、删除、作废或改判时提示用户重新预览确认或移除引用。

### 上游流程映射

| DeepTutor 完整包 | Learn Pace 的对应流程 |
| --- | --- |
| [学习日志写入目标、最近一课和学习记录](../../../../upstream/deeptutor/deeptutor/tools/learning_journal_tools.py#L47) | 从已保存的精通目标、未完成/待判分题卡及统一的有效评估查询实时生成交接内容。 |
| [普通对话可自动读到上次交接，选文侧聊独立](../../../../upstream/deeptutor/deeptutor/services/session/turns/executor.py#L600) | 「学习」首页一键打开原会话并与待办/补练去重；普通问答由用户主动选中并预览后携带，小老师保持选文上下文独立。 |
| [精通会话摘要通过档案 ID 回看原交流](../../../../upstream/deeptutor/deeptutor/capabilities/mastery/memory.py#L35) | 交接引用直接指向本机原主题、会话和证据，沿用 [精通导航](../../../../repo/learn-pace-mobile/packages/app-host/src/lf01-chat.ts#L425) 与知识点证据抽屉。 |
| [Memory 工作台从场景摘要整理跨场景画像](../../../../upstream/deeptutor/web/components/memory/MemoryHub.tsx#L121)，[问答收到引用后读取整组 L3](../../../../upstream/deeptutor/deeptutor/services/session/turns/executor.py#L593) | 首版沿用「可预览、可移除、可回看来源」的轻量交互，用户确认一条交接后，问答请求仅携带该条预览字段。 |

### 与现有变更的关系

- 与 [add-recent-learning-status](../2026-12-03-add-recent-learning-status/proposal.md) 共享 `packages/domain` 有效评估口径和学习首页三区去重协议（继续上次 → 待办 → 近期需补练）。
- 回到原精通会话后，自动结合 [add-mastery-teaching-strategies](../2026-12-03-add-mastery-teaching-strategies/proposal.md) 获取最新教学建议。

## Capabilities

### New Capabilities

- `learning-continuation`: 负责选取最近可接续精通活动、学习首页去重与原会话直达、普通问答显式交接引用以及发送/重发/点击时的来源复核。

## Impact

涉及 `repo/learn-pace-mobile` 中的 `packages/domain`（复用统一有效评估查询）、`packages/app-host`（`learning-home.ts` 首页联合投影与去重、`lf01-chat.ts` 与 `chat-turns.ts` 交接引用校验/注入/重发确认）和 `apps/mobile`（学习首页「继续上次」卡片、普通问答输入框引用芯片与预览/失效确认弹层）。交接数据实时投影，消息级引用存入现有 `messages.metadata`，零数据库 Schema 变更。

## Non-Goals

跨场景评估入账、后台摘要任务、独立学习日志编辑器、将仅含讲解或大纲维护的事件纳入「继续上次」，以及 L1–L3 Memory 工作台属于独立需求。
