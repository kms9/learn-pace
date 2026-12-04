# Spec Delta

## ADDED Requirements

### Requirement: Memory-personalized starters on empty chat without auto-sending
当本地存在有效的记忆个性化起手建议时，普通问答新对话的空态 SHALL 优先展示这些建议并提供轻量手动刷新入口；点击任一建议 MUST 仅将其填入空草稿，绝不覆盖非空草稿或自动发送。当无有效记忆建议或处于离线状态时，空态 SHALL 平稳回退至既有默认静态示例。

#### Scenario: Picking a memory-driven starter populates draft without sending
- **WHEN** 本机已生成个性化起手建议，用户在空白普通问答点击其中一条建议
- **THEN** 该建议文本填入输入框草稿供用户修改，未自动发起模型请求；若草稿原本非空则不覆盖既有输入
