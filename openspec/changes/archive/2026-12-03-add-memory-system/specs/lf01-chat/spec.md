# Spec Delta

## MODIFIED Requirements

### Requirement: Chat tool isolation and mastery boundary
问答 SHALL 仅注册只读精通导航工具、受控记忆工具（L3 非空时挂载 `read_memory`，常驻挂载仅写 `L3/preferences` 的 `write_memory`）以及本轮获准的只读 Skill 与知识工具。小老师侧聊 MUST NOT 注册精通导航工具或任何记忆工具，仅可使用获准的只读 Skill 与知识工具，无适用项时工具白名单 SHALL 为空。两类回合均 MUST NOT 注册上传、脚本执行或未授权网络工具，也 MUST NOT 写入学习证据或掌握状态。

#### Scenario: Ordinary chat does not change mastery
- **WHEN** 用户在问答中提问、使用已启用教学 Skill、结合外部知识库问答、调用 `read_memory`/`write_memory`、附加 L3 记忆或表示「我懂了」
- **THEN** 只保存会话记录、轻量收据、离线引用快照或显式长期偏好条目，不写入任何精通之路的证据或掌握状态

#### Scenario: Side chat has no tools
- **WHEN** `little_tutor` 作用域未启用任何 Skill 且父会话回合未绑定外部知识库（即使设备存在非空 L3 记忆），用户在小老师侧聊中追问
- **THEN** 请求工具白名单为空，不携带任何工具（含 `read_memory` 与 `write_memory`）

#### Scenario: Side chat with an enabled skill only receives read-only skill tools
- **WHEN** 用户将某教学 Skill 启用并绑定至 `little_tutor` 作用域（且无绑定知识库）后在小老师侧聊中追问
- **THEN** 该回合仅允许调用受本轮快照约束的只读 Skill 工具，不包含精通导航工具与记忆工具，且不写回父会话或任何掌握状态

#### Scenario: Chat or side chat with a bound knowledge base only receives read-only knowledge tools
- **WHEN** 用户在问答选定已绑定知识库（或从该回合发起小老师追问）并发送消息
- **THEN** 小老师回合仅追加注册只读知识工具（`knowledge_list`、`knowledge_search`、`knowledge_read`），绝不注册文件上传或 URL 导入等写入工具，且不写入任何学习证据或掌握状态
