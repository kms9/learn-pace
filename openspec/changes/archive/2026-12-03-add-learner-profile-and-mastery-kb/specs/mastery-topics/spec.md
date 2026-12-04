# Spec Delta

## ADDED Requirements

### Requirement: Selecting authorized external knowledge bases in topic creation wizard
新建精通目标向导的资料步骤 SHALL 在既有知识卡、问答会话与文本笔记之外，展示当前已连接且启用的只读外部知识库供勾选绑定；当设备尚未连接可用外部知识库时，界面 SHALL 提供清晰的轻量状态说明与前往知识库管理的入口，且不影响跳过资料直接创建主题。

#### Scenario: Creating a mastery topic with an authorized knowledge base
- **WHEN** 用户已连接一个只读 IMA 知识库，在新建精通目标第二步勾选该库并点击「和导师一起定大纲」
- **THEN** 创建的路径保存该知识库的只读 `knowledge_base` 资料引用，路径详情页展示对应资料标签且不保存任何凭据
