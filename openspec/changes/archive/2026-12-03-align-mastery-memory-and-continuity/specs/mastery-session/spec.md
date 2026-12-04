# Spec Delta

## ADDED Requirements

### Requirement: Seamless study continuation within the outline session
当路径在编辑大纲会话中首次建出大纲后，会话内提示的「开始学习」操作 SHALL 在当前会话中将模式直接切换为 `study` 并持久化，完整保留此前的大纲协商与学习背景消息；路径详情页的「＋ 新建学习会话」仍 SHALL 允许学习者按需创建独立的新学习会话。

#### Scenario: Starting study from the outline-ready banner preserves outline history
- **WHEN** 导师在编辑大纲会话中调用 `mastery_build` 建出首个大纲，学习者点击会话内的「开始学习」
- **THEN** 当前会话原地切换为 `study` 模式且历史消息完整保留，不额外创建空白学习会话，重启后该会话仍保持 `study` 模式
