# mastery-bounded-context Specification

## Purpose

定义精通长会话的有界上下文压缩与原文回查机制（对齐 DeepTutor `MasteryContextBuilder`），突破固定轮次截断导致的长期辅导失忆，同时确保压缩异常绝不阻断教学且过时摘要绝不覆盖实时掌握证据。

## Requirements

### Requirement: Bounded conversation summary persistence for long mastery sessions
当精通会话的已完成历史超出可配上下文预算（默认 20,000 估算 token）时，系统 SHALL 按完整问答轮次保留最新近期窗口，并将水位线 `summary_up_to_msg_id` 之后、近期窗口之前的较早完整轮次增量压缩为结构化 JSON 摘要（`version`、`covered_archive_ids`、`learner_state`、`preferences`、`open_items`、`teaching_history`、`source_anchors`），与新水位线在同一事务内持久化至 `sessions.compressed_summary` 与 `sessions.summary_up_to_msg_id`。每段归档轮次 SHALL 分配稳定标识 `hs-tutor-<last_msg_id>`。若压缩调用失败、返回非法结构或超上限（6,144 估算 token），系统 SHALL 记录退避窗口并无缝回退至近期有界窗口，MUST NOT 阻断当前辅导回合。

#### Scenario: Long mastery session folds older exchanges into actual outbound Pi requests
- **WHEN** 一条精通会话累计对话超过上下文预算，学习者发送新消息或对本轮执行重试/重新生成
- **THEN** 系统将较早完整轮次压缩入 `sessions.compressed_summary`（附 `covered_digest`）并更新 `summary_up_to_msg_id`，且最终送往 Pi `runTurn` 的实际出站请求携带该结构化摘要与由有界上下文服务产出的近期完整轮次（不再被 `chat-turns` 旧 6 轮 / 12,000 字符窗口覆盖）

#### Scenario: Compression failure falls back cleanly without blocking tutoring
- **WHEN** 长精通会话触发压缩时模型返回非 JSON 或网络超时
- **THEN** 系统保留原摘要并启用短期退避，本轮直接以近期有界窗口继续正常辅导而不报错中断

#### Scenario: Editing an earlier covered message or revoking its provenance invalidates summary even when tail ID remains
- **WHEN** 学习者删除或修改了水位线之前的某条消息，或者该消息关联的外部知识库被撤权（即使 SQLite 原始消息正文与水位线末条 `summary_up_to_msg_id` 均未变），随后继续发送
- **THEN** 系统基于经溯源过滤后的有效正文重算 `covered_digest` 并检测到漂移，立即判定旧摘要失效并按当前脱敏后真实历史重算，不将过时或已撤权摘要发给 Pi

### Requirement: On-demand verbatim recall of archived exchanges via read_source
精通会话的 `read_source` 工具 SHALL 支持按 `hs-tutor-<last_msg_id>` 读取本会话中已归档轮次的原始逐字对话内容，且仅限访问当前会话所属的归档轮次；返回前 MUST 对每条消息应用外部知识库溯源过滤，已撤权外部来源回复替换为不可用占位说明。摘要上下文 MUST 明确标注实时掌握度、有效证据与待答题卡以最新 `mastery_status` 为准。

#### Scenario: Tutor recovers an exact archived exchange via read_source
- **WHEN** 精通会话早期关于某道例题的推导已被折叠进 `compressed_summary`，导师需要核对学生原话并调用 `read_source("hs-tutor-<msg_id>")`
- **THEN** 工具返回该归档轮次的完整逐字问答文本，且禁止跨会话读取其他会话的 `hs-tutor-*` 归档
