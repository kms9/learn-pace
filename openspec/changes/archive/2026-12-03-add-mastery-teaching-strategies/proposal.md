# Proposal

## Why

精通之路会根据题卡、复习计划和大纲选择下一学习目标。学习者答错、借助帮助答对或尚未测过先修知识时，导师和学习者还需要知道下一步适合讲解、探查还是独立练习，以及建议基于什么。

## What Changes

- 在现有精通路径的「下一个」里显示一条有依据的教学建议。沿用待作答、待评分、到期复习和待学目标的既有顺序。
- 复用 `packages/domain` 统一的有效评估口径，基于当前知识点的有效作答及大纲中的先修关系，通过纯函数选择短探查、对比或反例、分步示范、针对性练习或无提示变式。未知先修只作为当前可选教学建议，精通目标仍按既有规则选择。
- 补齐定向练习的目标透传与工具状态回流：导师每轮读取与路径页同源的建议，定向练习会话针对所选知识点生成建议而保留全局下一目标，并在题卡评分、改判、作废或切模式后立即获得更新后的建议。用户仍可按现有方式请求其他允许的学习活动。

### 上游流程映射

| Prova Learn | Learn Pace Android |
| --- | --- |
| [S4 对未知关键先修追加短探查](https://github.com/kms9/prova-learn/blob/ce6c6fd536140031dfb96b98729765b9f28815a8/.agents/skills/s4-diagnose-learner-frontier/SKILL.md#L19-L41) | 用现有知识点关系、掌握状态和独立作答检查是否需要短探查。在当前主题内提供可选建议，并尊重先讲解偏好。 |
| [S5 按错误、提示依赖和表现选策略](https://github.com/kms9/prova-learn/blob/ce6c6fd536140031dfb96b98729765b9f28815a8/.agents/skills/s5-plan-learning-sessions/SKILL.md#L19-L53) | 依据有效判定和知识类型给出补救活动。现有下一目标投影与策略纯函数同时供路径页和导师使用。[现有下一目标规则](../../../../repo/learn-pace-mobile/packages/domain/src/policy.ts#L242) |
| [S6 撤除帮助并安排未见独立任务](https://github.com/kms9/prova-learn/blob/ce6c6fd536140031dfb96b98729765b9f28815a8/.agents/skills/s6-run-instructional-interaction/SKILL.md#L36-L63) · [S7 用新任务复测](https://github.com/kms9/prova-learn/blob/ce6c6fd536140031dfb96b98729765b9f28815a8/.agents/skills/s7-verify-mastery-and-replan/SKILL.md#L109-L120) | 使用已有题卡或定性评估入口安排新题。作答通过现有评分和复习逻辑入账，建议读取已提交的结果。 |

### 与现有变更的关系

- [近期学情](../2026-12-03-add-recent-learning-status/proposal.md) 与本变更共享 `packages/domain` 有效评估口径；前者决定首页补练候选，本变更负责进入精通流程后建议做什么。
- [学习偏好](../2026-12-03-add-learner-preferences/proposal.md) 与 [回答风格 Persona](../2026-12-03-add-response-personas/proposal.md) 控制日常表达与会话口吻；本变更根据作答证据选择教学活动，可独立落地并在同一精通回合协同工作。
- [继续上次](../2026-12-03-add-learning-continuation/proposal.md) 找回原学习记录；回到精通会话后读取当前有效建议。

## Capabilities

### Modified Capabilities

- `mastery-study-mode`: 定义教学建议的证据范围、策略选择和独立确认规则。
- `mastery-session`: 定义每轮状态如何提供建议、定向练习目标作用域与证据更新时机。
- `mastery-topics`: 在路径详情的「下一个」中显示建议、一句具体依据及先修/证据跳转，沿用原有会话入口并在打开前复核。

## Impact

覆盖 `repo/learn-pace-mobile` 的 `packages/domain`（教学策略纯函数）、`packages/app-host`（`mastery/status.ts`、`mastery/session-service.ts`、`mastery/tools/` 状态回流与定向聚焦）和 `apps/mobile`（路径详情页「下一步」建议展示与复核）。使用现有本地状态，零数据库 Schema 变更、零备份变更。

## Non-Goals

完整 S1–S7 阶段编排、强制入门测验、独立学习者模型、跨主题证据合并、重设精通门槛和新增提示按钮属于独立需求。
