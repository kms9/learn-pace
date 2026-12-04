# memory-workbench-ui Specification

## Purpose

定义适配移动端的记忆工作台与记忆图谱界面交互契约：记忆首页、L1 工作区镜像、L2/L3 单栏工作台与底部运行抽屉、跨层脚注证据溯源跳转、零原生依赖同心圆记忆图谱以及记忆设置页。

## Requirements

### Requirement: Memory Hub overview screen
应用 SHALL 提供「记忆」首页（`/memory`），展示 L1 实时实体总数、L2 摘要事实总数与 L3 综合及显式偏好条目总数三张层级卡片、待更新提示、记忆图谱入口卡片、刷新按钮与跳转「记忆设置」入口。任意卡片点击后 SHALL 进入对应层级工作台。

#### Scenario: Opening Memory Hub with populated and empty layers
- **WHEN** 用户从侧边栏进入「记忆」首页
- **THEN** 页面并行汇总当前 L1 实体数、L2 事实数与 L3 条目数（空层显示 `0` 与引导说明），并提供直达 L1、L2、L3、记忆图谱与记忆设置的入口

### Requirement: L1 Workspace Mirror screen with origin deep-links
L1 工作区镜像页（`/memory/l1`）SHALL 支持在活跃 surface（`chat`、`quiz`、`notebook`、`kb`）间切换并显示各自实体数与未提交变更角标（`N pending`）。每个 surface SHALL 提供「快照」与「变更日志」标签页，`kb` 额外提供「查询记录」标签页。页面 SHALL 提供手动「刷新」提交变更与清空变更日志操作；点击任意快照实体 SHALL 跳转至其原始位置（原问答会话、知识卡或对应精通路径）。通过 `?surface=<s>&ref=<surface>:<id>` 深链进入时，页面 SHALL 自动切换到对应 surface 并滚动高亮目标实体。

#### Scenario: Jumping from an L1 entity back to the original conversation
- **WHEN** 用户在 L1 `chat` 快照列表中点击某条问答实体卡片打开原会话，随后点击「新对话」或通过侧栏切换到其他一级页面
- **THEN** 应用在单一主导航栈内打开对应普通问答会话，不叠出重复导航栈；新建对话或切走一级页后自动清除临时返回记忆标记

#### Scenario: Landing on L1 via footnote deep-link highlights the target entity
- **WHEN** 用户从其他模块携带 `?surface=quiz&ref=quiz:path_1:q_1` 进入 L1 镜像页
- **THEN** 页面在列表挂载就绪后自动切换到 `quiz`、准确滚动定位并渲染高亮目标实体卡片，短暂高亮结束后自动恢复常态

### Requirement: Mobile-adapted single-column L2 and L3 Workbench with provenance navigation
L2（`/memory/l2/[surface]`）与 L3（`/memory/l3/[slot]`，涵盖 `recent`、`profile`、`scope`、`preferences`）工作台 SHALL 采用适合手机窄屏的单栏布局（严禁出现桌面三栏导致正文宽度挤压为 0 的问题），顶部提供层级切换（L1/L2/L3）与当前层文档横向切换栏（带条目计数），中部全宽展示文档并支持「渲染视图 / 行号视图 / 原文编辑（保存与取消）」。页面底部 SHALL 提供「记忆整理」操作入口以展开运行抽屉，支持选择模式（更新 / 检查 / 去重；`L3/preferences` 仅开放去重）、调整本次预算或轮次、启动/取消运行、实时查看阶段进度与可折叠的 LLM 输入输出记录、查看可撤销次数并执行「撤销」以及二次确认后执行「重置」。点击文档脚注 SHALL 完成完整证据溯源链：L3 裸 surface 脚注跳对应 L2 文档，L2 实体脚注（含复合 ID）跳 L1 并定位目标实体；通过 `?focus=m_ULID` 进入 L2/L3 时自动滚动并短暂高亮目标条目。

#### Scenario: Running Update from the mobile bottom sheet and inspecting live LLM turns
- **WHEN** 用户在手机窄屏打开 L2 `chat` 工作台，展开底部运行抽屉选择「更新」并启动
- **THEN** 文档正文始终保持可读全宽；运行抽屉实时流式展示分块进度与可折叠的 LLM 请求/响应卡片，完成后正文与条目数自动刷新并显示可用撤销次数

#### Scenario: Following the full L3 -> L2 -> L1 provenance chain
- **WHEN** 用户在 L3 `profile` 点击脚注 `[^1]`（`chat`），再在打开的 L2 `chat` 文档中点击脚注 `[^1]`（`chat:sess_1`）
- **THEN** 第一次点击进入 L2 `chat` 文档，第二次点击进入 L1 `chat` 并滚动高亮 `chat:sess_1` 实体卡片

### Requirement: Interactive concentric Memory Graph without new native modules
记忆图谱页（`/memory/graph`）SHALL 以零新增原生 Android 模块的上下双区布局呈现记忆关系：上半区渲染手机适配的同心三环图（内环 L3、中环 L2 活跃 surface、外环 L1 活跃 surface，屏幕固定可读字号、最小可视圆点直径、28dp 最近邻吸附点击、拖动/按钮缩放/居中与 2 跳 BFS 高亮）；下半区常驻纯文字可展开的分层树（`L3 槽位 → 关联 L2 模块与条目 → 关联 L1 实体`，附「未归纳的 L2/L1」兜底组）。两区共用顶部 L1/L2/L3 图层开关并双向联动：点击树行展开子级并高亮聚焦上方同心圆节点，点击圆点自动展开定位下方树行，任意树节点均提供「查看」一键跳转对应 L3/L2/L1 文档或原活动。

#### Scenario: Exploring a 2-hop evidence chain via concentric rings and text tree
- **WHEN** 用户打开记忆图谱，在上方同心圆点选某条 L3 `profile` 节点，随后在下方文字树展开关联分支、点击任意 L1 叶子行再展开上方其他分支
- **THEN** 同心圆高亮 2 跳关联节点与连线；下方文字树点击叶子行即时更新选中高亮且展开其他分支时不会被旧圆点选中态强行拉回滚动；点击「查看」直接进入对应页面定位目标条目

#### Scenario: Browsing un-consolidated L2 and L1 entries from the text tree
- **WHEN** 当前设备已有 L1 活动与 L2 摘要但尚未生成任何 L3 归纳，用户打开记忆图谱并在下方文字树展开「未归纳」分组点击某条 L2 事实
- **THEN** 文字树清晰展示所有可浏览的 L2 与关联 L1 条目，点击该 L2 行时上方同心圆同步高亮对应节点与连线

#### Scenario: Toggling layer visibility and resetting viewport
- **WHEN** 用户在图谱顶部关闭 L1 图层开关并多次拖动放大画布，随后点击「居中适配」
- **THEN** 同心圆中的 L1 节点与连线及下方树中的 L1 子级均立即隐藏，点击「居中适配」后画布恢复完整居中视口

### Requirement: Memory settings screen
应用 SHALL 提供「记忆设置」页面（`/settings/memory`，可从记忆首页或「我的」进入），允许用户离线编辑并保存或恢复默认全部记忆整理参数（更新/检查预算、去重轮次与更新后自动去重、自动归并开关、分块策略与引用校验开关）。

#### Scenario: Updating memory consolidation defaults offline
- **WHEN** 用户在「记忆设置」将 `overlap_ratio` 清空并输入 `0.25`、将去重轮次改为 `2` 并关闭「更新后自动去重」后保存（即便此前在运行抽屉改过单次预算）
- **THEN** 输入框正常接受小数输入不吞掉小数点；再次打开运行抽屉时默认去重轮次刷新为 `2`，且下次执行「更新」后不再自动触发去重
