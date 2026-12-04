# Spec Delta

## ADDED Requirements

### Requirement: Optional six-field learner account profile with draft and apply
「我的 → 学习偏好」SHALL 提供可选的 6 字段基础学习档案（年龄 3–120 整数、年级、课程体系、偏好语言、阅读水平、讲解风格，文本字段 1–80 字符且禁止控制字符），并同时提供独立的「存草稿」与「应用更改」操作。点击「存草稿」SHALL 将未应用内容持久化在本地（跨页离开与重启后仍可继续编辑）且 MUST NOT 随任何模型请求发送；仅点击「应用更改」后才持久化生效并清除草稿；清空全部 6 个字段并应用 SHALL 清除档案。回合开始前系统 SHALL 将已生效的基础档案以不可信数据封装形式注入普通问答、小老师与精通会话，优先级位于本轮明确要求、主题档案及本机三项教学开关之后、所选 Persona 与长期记忆参考之前，且 MUST NOT 越权修改评分标准、掌握门槛或工具权限。

#### Scenario: Saving a local draft before applying the six-field learner profile
- **WHEN** 学习者在「我的 → 学习偏好」填写年龄 `14`、年级「初二」、课程体系「人教版数学」并点击「存草稿」，离开该页面并在普通问答发送一轮消息后再返回本页点击「应用更改」
- **THEN** 点击「存草稿」后该轮模型请求不携带未应用的草稿内容，返回页面后草稿内容完整保留；点击「应用更改」后档案正式生效且草稿清除，重启后保留并在下一轮问答与精通请求以不可信数据块携带该档案适配讲解难度

#### Scenario: Rejecting invalid age and clearing all fields
- **WHEN** 学习者输入非法年龄 `2` 或 `121` 尝试应用；随后清空全部 6 个字段并点击「应用更改」
- **THEN** 非法年龄被拦截并提示允许范围 3–120；清空全部字段应用后基础档案被移除，后续回合省略该数据块
