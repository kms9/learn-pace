# app-navigation Specification

## Purpose

定义移动端应用的左侧一级导航、默认问答页和子页面返回行为。用户可以从同一入口访问学习工具和本地会话，并在切换页面时保留当前任务的上下文。

## Requirements

### Requirement: Sidebar primary navigation
应用 SHALL 以左侧抽屉作为唯一的一级导航，提供「问答」「学习记录」「精通之路」「我的」以及「知识库管理」快捷入口。侧栏 SHALL 标明当前页面，并提供本地会话搜索、历史与新建对话操作。切换一级页面 MUST 保留已有页面的活动状态。

#### Scenario: Launching the app opens chat
- **WHEN** 用户启动应用
- **THEN** 应用直接进入「问答」
- **AND** 打开侧栏时「问答」高亮为主色

#### Scenario: User switches between primary screens
- **WHEN** 用户从侧栏切换到另一个一级页面后返回原页面
- **THEN** 原页面保留已加载的数据、筛选和输入状态

### Requirement: Immersive route support and safe-area layout
应用 SHALL 为新建精通目标、精通详情、精通会话和小老师侧聊提供独立子页面。一级页面和子页面 MUST 遵守系统状态栏与底部手势导航的安全区域。

#### Scenario: Returning from a secondary route restores page context
- **WHEN** 用户进入子页面后按系统返回键或页头返回按钮
- **THEN** 应用返回来源页面并保留页面状态
