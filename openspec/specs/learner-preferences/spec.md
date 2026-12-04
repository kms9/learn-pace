# learner-preferences Specification

## Purpose

让学习者在本机配置讲解语言、详略与示例偏好，并结合本轮要求与精通主题学习档案按明确优先级指导表达，同时确保偏好只影响讲解方式而不影响评估与权限。

## Requirements

### Requirement: Editable teaching preferences on this device

「我的 → 学习偏好」SHALL 提供讲解语言、讲解详略和是否优先举例三项可选设置。应用 SHALL 提供保存、取消和恢复默认操作，并支持离线编辑。仅已确认保存的设置 SHALL 生效并在重启后保留。旧安装和新安装缺少偏好时 SHALL 使用各场景原有的讲解行为。

#### Scenario: Saving some optional preferences offline

- **WHEN** 学习者离线选择详细讲解和优先举例，保留语言为默认并保存，随后重启
- **THEN** 设置页显示已保存的两项偏好，语言仍按该场景的原有行为选择

#### Scenario: Canceling edits and clearing saved preferences

- **WHEN** 学习者修改讲解语言后取消，随后主动恢复默认并保存
- **THEN** 取消时仍使用上次保存的语言，恢复默认后下一轮请求省略已清除的本机偏好

### Requirement: Teaching preferences are applied at turn start

普通问答、Dito 小老师及精通导师开始一次模型请求时 SHALL 读取当前已保存的教学偏好，按字段使用「本轮明确要求、当前精通主题的明确偏好、本机默认值」的优先级。主题偏好仅用于该精通主题。一次流式请求内使用同一份偏好快照，之后的请求（含手动重试和重新生成）读取最新值。

#### Scenario: A topic preference takes precedence over the device default

- **WHEN** 本机默认优先举例，而当前精通主题的档案明确要求先讲公式
- **THEN** 当前精通轮次以主题要求指导讲解，另开的普通问答仍使用本机默认值

#### Scenario: A turn request takes precedence without changing saved settings

- **WHEN** 本机或主题偏好为中文，学习者在该轮要求「这次用英文」
- **THEN** 回合上下文要求以本轮的英文要求为准，后续回合仍读取原来保存的偏好

#### Scenario: Updating preferences during a streamed response

- **WHEN** 模型正在生成，学习者保存不同的讲解详略，然后手动重新生成
- **THEN** 当前请求沿用发起时的数据，重新生成的请求读取新设置

### Requirement: Personalization is scoped to presentation

设置页 SHALL 说明生效的场景以及讲解偏好会随这些场景的请求发送给用户配置的模型服务。模型请求 SHALL 仅携带当前场景所需的已设置字段，将其标记为讲解背景数据。偏好 MUST NOT 授予工具权限、改变评分或掌握与复习决策。模型回复、会话材料和选文 MUST NOT 自动写入全局设置。

#### Scenario: Little Tutor receives only relevant device preferences

- **WHEN** 学习者在 Dito 小老师追问选文，同时设备上有另一精通主题的档案及已保存的本机偏好
- **THEN** 请求可使用本机讲解偏好和当前选文，其他主题的档案及证据不随请求发送，工具权限仍按小老师作用域计算

#### Scenario: Preferences carry no grading authority

- **WHEN** 当前保存的教学偏好适用于一轮精通讲解，之后学习者独立完成一道题
- **THEN** 讲解可参考偏好，判分和复习按原题、有效证据及既有规则执行

### Requirement: Optional six-field learner account profile with draft and apply
「我的 → 学习偏好」SHALL 提供可选的 6 字段基础学习档案（年龄 3–120 整数、年级、课程体系、偏好语言、阅读水平、讲解风格，文本字段 1–80 字符且禁止控制字符），并同时提供独立的「存草稿」与「应用更改」操作。点击「存草稿」SHALL 将未应用内容持久化在本地（跨页离开与重启后仍可继续编辑）且 MUST NOT 随任何模型请求发送；仅点击「应用更改」后才持久化生效并清除草稿；清空全部 6 个字段并应用 SHALL 清除档案。回合开始前系统 SHALL 将已生效的基础档案以不可信数据封装形式注入普通问答、小老师与精通会话，优先级位于本轮明确要求、主题档案及本机三项教学开关之后、所选 Persona 与长期记忆参考之前，且 MUST NOT 越权修改评分标准、掌握门槛或工具权限。

#### Scenario: Saving a local draft before applying the six-field learner profile
- **WHEN** 学习者在「我的 → 学习偏好」填写年龄 `14`、年级「初二」、课程体系「人教版数学」并点击「存草稿」，离开该页面并在普通问答发送一轮消息后再返回本页点击「应用更改」
- **THEN** 点击「存草稿」后该轮模型请求不携带未应用的草稿内容，返回页面后草稿内容完整保留；点击「应用更改」后档案正式生效且草稿清除，重启后保留并在下一轮问答与精通请求以不可信数据块携带该档案适配讲解难度

#### Scenario: Rejecting invalid age and clearing all fields
- **WHEN** 学习者输入非法年龄 `2` 或 `121` 尝试应用；随后清空全部 6 个字段并点击「应用更改」
- **THEN** 非法年龄被拦截并提示允许范围 3–120；清空全部字段应用后基础档案被移除，后续回合省略该数据块
