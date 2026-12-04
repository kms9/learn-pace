# memory-chat-integration Specification

## Purpose

定义记忆体系与对话系统的读写集成与安全边界：LF01 普通问答按需调用 `read_memory`、显式记录长期偏好的 `write_memory`、输入框显式记忆附加，以及与小老师侧聊、精通评估和本机教学偏好的严格隔离。

## Requirements

### Requirement: Conditional read_memory and explicit write_memory tools in LF01 chat
LF01 普通问答回合 SHALL 在至少一份 L3 记忆文档非空时自动挂载只读工具 `read_memory`，调用时返回 `recent`、`profile`、`scope`、`preferences` 中全部非空文档的拼接文本。LF01 普通问答回合 SHALL 常驻挂载受控写入工具 `write_memory`（`op: "add" | "edit"`、`text ≤ 240`、`target_id?`、`reason?`），仅用于记录学习者明确表述的长期偏好。执行 `write_memory` 时系统 MUST 先写入一条 `chat:preference_stated` L1 Trace，再将其写入 `L3/preferences` 并附带该 Trace 引用；若 `L3/preferences` 中已存在忽略大小写与空白后的等价条目，系统 MUST 幂等跳过重复写入并返回已保存提示。小老师侧聊与精通会话 MUST NOT 挂载 `read_memory` 或 `write_memory`。

#### Scenario: read_memory is mounted only when L3 memory exists
- **WHEN** 本机所有 L3 文档均为空时用户在普通问答发问；随后用户生成了 L3 `profile` 并在新一轮普通问答发问
- **THEN** 空记忆回合的工具白名单不包含 `read_memory`；存在 L3 内容后的回合自动挂载 `read_memory`，模型调用时收到非空 L3 拼接正文

#### Scenario: write_memory records explicit preference with trace and idempotent deduplication
- **WHEN** 用户在普通问答中明确表示「以后代码例子请优先用 TypeScript」「请记录一下：代码示例用 TypeScript」或「帮我把之前那条偏好改成优先用 Python」并触发 `write_memory`；后续回合模型重复提交等价文本
- **THEN** 首次新增与后续编辑均正常写入 `chat:preference_stated` Trace 并更新 `L3/preferences`；重复提交被幂等跳过，且 `settings["learner_teaching_preferences"]` 不被修改

#### Scenario: Little Tutor stays strictly isolated from memory tools
- **WHEN** 设备上已有完整 L3 记忆，用户在小老师侧聊中追问选文
- **THEN** 该侧聊回合的工具白名单不包含 `read_memory` 与 `write_memory`，且不向全局 L1 Trace 写入 `chat:query`

### Requirement: Explicit memory attachment in LF01 composer
LF01 普通问答输入框 SHALL 提供「记忆」附加选择器，列出 `profile`、`recent`、`scope`、`preferences` 四个 L3 槽位及其当前条目数/空态。用户可选择将一项或多项非空 L3 文档附加到当前提问；发送时系统 SHALL 将用户所选的非空 L3 文档作为当轮只读上下文数据块注入请求，并在用户消息 `messages.metadata` 记录所选槽位标识用于界面展示与手动重试/重新生成复原。若某一已选槽位在重试时已变空或被重置，系统 SHALL 省略该空槽位并给出轻量提示而不阻断发送。记忆附加仅限当前提问回合，MUST NOT 自动泄漏到后续未勾选回合或小老师侧聊。

#### Scenario: Attaching L3 profile and preferences to a chat turn
- **WHEN** 用户在普通问答输入框打开「记忆」选择器，勾选非空的「用户画像」与「显式偏好」后发送问题
- **THEN** 当前提问消息显示已附加记忆标签，模型请求携带所选 L3 文档内容作为只读参考数据；下一轮未再勾选时不再携带该记忆数据块

#### Scenario: Regenerating a turn preserves its original memory attachment selection
- **WHEN** 用户对曾附加「用户画像」的上一轮回答点击「重新生成」
- **THEN** 重新生成按原消息记录的槽位标识重新读取当前 `L3/profile` 内容并注入；若原槽位已清空则提示后继续以剩余有效上下文重新生成

#### Scenario: Both attachment and read_memory recheck derived evidence
- **WHEN** 某个已经归纳到 L3 的外部知识库来源失效，用户附加该槽位或模型调用 `read_memory`
- **THEN** 当轮上下文与工具结果都排除受影响条目；如果所选槽位无剩余可用内容，则按空槽位处理

### Requirement: Presentation-only scope and priority alignment
通过 `read_memory` 读取或通过输入框附加的记忆内容（含 `L3/preferences`）SHALL 仅视为学习背景与表达参考数据。表达冲突时，系统 MUST 维持既有优先级：**本轮学习者的明确要求 > 当前精通主题的明确偏好 > 本机已保存三项教学偏好 > 所选 Persona 回答风格 > 长期记忆参考 > 场景默认**。记忆内容 MUST NOT 授予额外工具权限、改变精通之路的判分标准、掌握门槛或复习调度，也 MUST NOT 自动修改本机三项偏好或会话所选 Persona。当本机三项教学偏好存在已显式保存的固定项时，`write_memory` 的工具返回值 SHALL 附带当前已锁定本机偏好项的事实提示，便于助手如实向学习者说明优先级。

#### Scenario: Explicit device preference overrides conflicting long-term memory
- **WHEN** `L3/preferences` 中记录了「回答尽量简短」，但用户在本机设置保存了「详细讲解」或本轮明确要求「详细展开推导」
- **THEN** 回合提示词明确要求以本轮要求及本机设置为先，长期记忆仅作补充参考，且本机设置与会话 Persona 保持不变

#### Scenario: write_memory surfaces active locked device preferences without mutating settings
- **WHEN** 用户已在「我的 → 学习偏好」中保存了讲解语言为「中文」，随后在普通问答中表达「以后尽量用英文」并触发 `write_memory`
- **THEN** 该偏好照常写入 `L3/preferences` 且本机三项设置保持不变，同时工具结果附带当前已锁定本机偏好（讲解语言=中文）的事实说明供助手提示用户
