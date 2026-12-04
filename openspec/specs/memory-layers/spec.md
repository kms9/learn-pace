# memory-layers Specification

## Purpose

定义 Learn Pace 本地三层记忆的数据模型与可观测行为：L1 工作区镜像（本地模块快照、指纹变更日志、事件 Trace 与轻量 `recall`）、L2 分模块摘要与 L3 跨模块综合 Markdown 文档格式（含脚注归并、锚点与行号视图），以及可配置的记忆参数。

## Requirements

### Requirement: L1 workspace mirror across active local surfaces
系统 SHALL 为本地已有的学习模块提供只读 L1 工作区镜像，覆盖 `chat`（普通问答会话）、`quiz`（精通之路评估作答与问答自测记录）、`notebook`（轻量知识卡）与 `kb`（已绑定的外部知识库）四个活跃 surface，并按 DeepTutor 规范预留其余 surface 标识符以便未来扩展。每个实体 SHALL 具备稳定的 `(surface, entity_id)` 标识、标题标签、时间戳、完整内容与确定性指纹；小老师侧聊与已软删除的知识卡 MUST NOT 进入 L1 镜像。L1 `chat` 读取已完成助手消息时 MUST 复用外部知识库溯源过滤，已撤权外部知识库来源的回复内容不得以原文暴露给 L1 镜像或后续 L2 模型整理请求。

#### Scenario: Inspecting live L1 snapshot and pending changes
- **WHEN** 用户完成一轮普通问答并收藏一条知识卡后，打开 L1 镜像查看 `chat` 与 `notebook`
- **THEN** 实时快照分别展示该会话与知识卡实体，并与上次已提交快照状态对比列出未提交的 `added` 或 `modified` 变更计数，而不修改原会话或知识卡数据

#### Scenario: Revoked external knowledge replies are redacted in L1 chat mirror
- **WHEN** 某普通问答会话包含来自外部 IMA 知识库的回复，随后用户断开或撤权该知识库并打开 L1 `chat` 镜像或触发 L2 `chat` 更新
- **THEN** 该会话中受撤权来源影响的回复正文被替换为不可用占位说明，撤权后的外部正文不会暴露在 L1 正文或发送给后续 L2 更新模型

#### Scenario: Choice evidence distinguishes the selected option from grading feedback
- **WHEN** 用户在精通之路题卡或问答自测中选择 B，B 的选项正文为「1/6」，批改反馈写有正确答案「2/5」
- **THEN** L1 测验作答明确记录「B · 1/6」，并把批改反馈放在独立字段；旧题卡缺少选项正文时明确标记缺失。送给整理模型的选择题证据只包含题目、实际选择、判分和过程缺失标记，批改讲解保留在 L1

#### Scenario: Committing a manual snapshot refresh
- **WHEN** 用户在 L1 镜像的某一 surface 点击「刷新」
- **THEN** 系统将当前实体指纹与上次快照对比，把新增、修改与移除记录追加写入变更日志并更新该 surface 的快照基线，随后未提交变更计数归零

#### Scenario: Clearing snapshot changes log
- **WHEN** 用户在 L1 镜像清空某一 surface 的变更日志
- **THEN** 该 surface 的历史变更列表清空，但实时实体快照与基线指纹保持不变

### Requirement: Append-only L1 event trace and lightweight recall
系统 SHALL 维护按 surface 分类的 L1 追加式事件流 `trace`，记录普通问答提问（`chat:query`）、显式偏好写入（`chat:preference_stated`）与外部知识库检索（`kb:query`），并支持按 surface 查询与清空。系统 SHALL 提供无需读取全文的轻量 `recall` 查询，返回最近指定天数内去重后的活跃实体与近期查询记录；小老师侧聊与失败/空提问 MUST NOT 写入 `chat:query` Trace。

#### Scenario: Recording chat and KB query traces without blocking turns
- **WHEN** 用户在普通问答发送一条非空提问，或在绑定外部知识库后发起一次知识库检索
- **THEN** 系统分别追加一条 `chat:query` 与 `kb:query` Trace 记录，且 Trace 写入异常 MUST NOT 中断原对话或检索流程

#### Scenario: Querying lightweight recent activity recall
- **WHEN** 调用方请求最近 7 天的 `recall` 活动列表与近期查询列表
- **THEN** 系统按时间倒序返回去重后的活跃实体与查询记录，且不包含小老师侧聊或空标题占位项

### Requirement: Canonical L2 and L3 Markdown document contract
L2（`chat`、`notebook`、`quiz`、`kb`）与 L3（`recent`、`profile`、`scope`、`preferences`）文档 SHALL 采用与 DeepTutor 一致的纯 Markdown 格式：`# 标题`、`## 分区`、单行条目 `- 正文 [^1], [^2] <!--m_ULID-->`、`---` 分隔线及底部数字归并脚注 `[^1]: <ref>`。每条事实正文 MUST 为单行且不超过 240 个字符，且 MUST 绑定至少一个合法来源引用（L2 仅允许 `<surface>:<entity_id>`，支持含冒号/点号的复合实体 ID；L3 归纳槽位仅允许裸 `<surface>` 名；`L3/preferences` 允许 `chat:<ULID>`）。文档解析后再序列化 SHALL 无损保留条目顺序、锚点 ID 与来源引用集合，并兼容解析旧版 `[^m_ULID]` 脚注格式。

#### Scenario: Round-tripping consolidated footnotes and composite entity references
- **WHEN** 某份 L2 `quiz` 文档中两条事实分别引用 `quiz:path_1:q_1`、`quiz:path_1:q_2` 与共享引用 `quiz:path_1:q_1`，或用户原文编辑时紧贴中文正文写 `[^1]` 与重复分区标题
- **THEN** 序列化结果按首次出现顺序为每个唯一引用分配编号脚注（`[^1]`、`[^2]`），紧贴中文的 `[^1]` 正常解析、重复分区自动合并，非法跨模块 L2 引用被拒绝

#### Scenario: Editing raw Markdown and inspecting line-numbered view
- **WHEN** 用户在 L2 或 L3 文档中切换至行号视图，或在原文编辑模式下修改正文（包括在 L3 为已有条目新增合法模块引用）并保存
- **THEN** 行号视图按 1-based 行号展示不含底部脚注区的可编辑结构，原文保存后文档内容、条目计数、行号视图与对话侧 L3 可见性保持一致更新

### Requirement: Configurable memory curation settings
系统 SHALL 在本地持久化完整的记忆参数设置并提供合理默认值与边界裁剪，涵盖：更新分块预算（L2 默认 20、L3 默认 10，范围 1–200）、检查分块预算（L2 默认 20、L3 默认 10，范围 1–200）、去重最大轮次（默认 3，范围 1–20）与更新后自动去重开关（默认开启）、更新/检查/去重后自动归并开关（默认开启）、分块参数（重叠比例默认 0.10 范围 0–0.5、边界模式 `paragraph`/`sentence`、最小/最大分块字符数 200–64000）以及引用强校验开关（`enforce_required` 与 `drop_invalid_refs`，默认开启）。

#### Scenario: Persisting and clamping memory settings
- **WHEN** 用户修改去重轮次、自动去重开关或分块重叠比例并保存，或恢复旧设置包含越界数值
- **THEN** 合法修改在重启后保持生效，越界数值自动裁剪到允许区间内且不抛错
