# Spec Delta

## ADDED Requirements

### Requirement: Optional memory-driven exploration card on learning home
当本地存在有效的记忆个性化起手建议时，学习首页 SHALL 展示紧凑的「探索建议」卡片，允许用户手动刷新或一键将建议带入普通问答草稿（不自动发送）。无有效建议时 SHALL 隐藏该卡片；该卡片 MUST NOT 改变或影响「继续上次」「待办」「近期需补练」既有三区的展示顺序与去重口径。

#### Scenario: Exploration suggestion card coexists without altering home deduplication
- **WHEN** 学习首页同时存在「继续上次」「待办」「近期需补练」以及有效个性化起手建议，用户点击探索建议卡片中的一条建议
- **THEN** 既有三区内容与去重规则保持完全不变；点击建议跳转到普通问答并将对应文本填入草稿，不自动发送
