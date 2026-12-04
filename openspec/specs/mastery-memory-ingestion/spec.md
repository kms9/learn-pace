# mastery-memory-ingestion Specification

## Purpose

定义精通之路教学对话进入本地三层记忆（L1/L2/L3）的采集、清洗、来源标识与溯源跳转规则，使学习者在精通定大纲与辅导中的口头背景、误解与追问能像普通问答一样沉淀为长期学习记忆，同时与 `L1/quiz` 正式评估保持清晰分工。

## Requirements

### Requirement: Mastery tutoring conversations flow into L1 chat mirror
L1 `chat` 工作区镜像 SHALL 在既有普通问答会话之外纳入包含有效师生对话的精通会话（`kind = "mastery"`），并为其赋予稳定的 `mastery:<session_id>` 实体标识与「精通辅导 · <主题名>」标题标签。采集正文时 MUST 仅保留学习者与导师的自然语言问答与讲解，剔除内部题卡 JSON、结构化作答/跳过提交占位消息，并复用外部知识库溯源过滤对已撤权来源消息脱敏。小老师侧聊与普通问答会话列表的既有隔离规则 MUST 保持不变。

#### Scenario: Mastery outline and study discussion form L2/chat first and L3/profile only after a second module corroborates
- **WHEN** 学习者仅在精通之路大纲和学习会话中说明自己的基础背景并追问概念（尚未产生有效测验或笔记等第二个模块的证据），随后触发 L2 `chat` 与 L3 `profile` 更新；之后学习者完成一道正式题卡（或收藏笔记）形成第二个模块的 L2 证据，再次触发 L3 `profile` 更新
- **THEN** 仅有精通辅导对话时，L1 `chat` 列出该精通会话实体（不含结构化题卡提交噪音）且 L2 `chat` 正常抽取背景与误解，但 `L3/profile` 严格维持双来源门槛不生成单模块画像；取得有效测验等第二个模块证据后，`L3/profile` 才生成同时引用 `chat` 与第二个模块的画像条目

#### Scenario: Jumping from L1 mastery conversation entity back to the mastery session
- **WHEN** 用户在 L1 `chat` 镜像中点击一条标记为「精通辅导」的实体卡片（或从 L2 `chat` 脚注跳转定位后点「打开原活动」）
- **THEN** 应用直接导航至对应的精通会话页面（`/mastery/<pathId>/session/<sessionId>`），且普通问答会话列表仍不混入该精通会话
