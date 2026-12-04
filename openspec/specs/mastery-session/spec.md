# mastery-session Specification

## Purpose

定义精通会话（对应 DeepTutor `mastery_path` 能力与 `MasteryStudy` 页面）：一条路径的多个会话、三种模式与切换、按模式校验的导师工具、每轮状态快照与导师提示词、单路径单回合，以及消息恢复、开场消息与起手提示。

## Requirements

### Requirement: Multiple sessions per path with switchable modes
A path SHALL support multiple mastery sessions, each with a current mode of outline (编辑大纲), study (学习), or review (复习) that the learner can switch from the session header and the tutor can switch through `mastery_mode`; switching MUST be unavailable while a reply is generating, and entering study MUST be refused when the outline is empty.

#### Scenario: Learner switches mode
- **WHEN** 路径已有大纲，用户在会话顶部从「编辑大纲」切到「学习」
- **THEN** 会话模式更新并持久化，重启后该会话仍为学习模式

#### Scenario: Study refused without an outline
- **WHEN** 路径大纲为空，用户或导师尝试切到学习模式
- **THEN** 切换被拒绝，并说明需要先在编辑大纲模式定下大纲

### Requirement: Mode-gated tutor tools
All mastery tools SHALL be available to the tutor in every turn, and each tool MUST check the session's current mode at execution time and return a refusal reason instead of acting when the mode does not allow it; path and session identity MUST come from the Host, not from model arguments.

#### Scenario: Outline tool refused in study mode
- **WHEN** 学习模式中导师调用 `mastery_build`
- **THEN** 工具返回「该工具只在编辑大纲模式可用」之类的拒绝原因，大纲不变

### Requirement: Per-turn status snapshot and tutor prompt
Each tutor turn SHALL include the ported DeepTutor Chinese tutor prompt for the current mode and a fresh `mastery_status` snapshot (path, goal, outline status, mode, materials, next objective, outline map, learning stages, learner profile, pending interaction, and path revision) supplied as data.

#### Scenario: Snapshot reflects the latest outline
- **WHEN** 导师在上一轮修订了大纲，学习者发送下一条消息
- **THEN** 本轮注入的快照包含修订后的大纲与新的 `path_revision`

### Requirement: One running tutor turn per path
The system SHALL allow at most one running tutor turn per path across all of its sessions, and a session MUST show why sending is waiting while another session of the same path is generating.

#### Scenario: Two sessions of the same path
- **WHEN** 路径的会话 A 正在生成回复时，用户在会话 B 发送消息
- **THEN** 会话 B 不发起请求，提示同一精通目标的另一会话正在进行，A 结束后可发送

### Requirement: Session recovery, opening message, and starters
Mastery sessions SHALL persist and recover messages with the same streaming, interruption, and retry rules as chat, SHALL show the mode note, empty-state title, and three DeepTutor starter prompts for an empty session, and MUST send the opening message only when the session is opened from the creation wizard.

#### Scenario: Empty study session
- **WHEN** 用户新建一个学习模式会话
- **THEN** 页面以当前目标为标题，显示「先出一道题，看看我已经会了什么」「从直觉和一个具体例子讲起」「直接来一道有挑战的题」，点击即发送

#### Scenario: Interrupted tutor reply after force-stop
- **WHEN** 导师回复生成中应用被强杀
- **THEN** 重启后该回复显示为 `interrupted`，保留已收到的内容并可重试，不自动重发

### Requirement: Current objective is visible in the session header
精通会话 SHALL 在标题区展示当前知识点，使用路径进度投影给出的知识点，并随会话更新。

#### Scenario: Finding the current topic without opening the outline
- **WHEN** 学习者打开一条已有当前知识点的会话
- **THEN** 用户可以从会话顶部看到当前知识点

### Requirement: Live tutor tool progress indicator
导师回合运行时，精通会话 SHALL 实时显示当前工具对应的中文状态提示。

#### Scenario: Viewing real-time tutor tool progress
- **WHEN** 导师在编辑大纲或学习回合中调用 `read_source` 或 `mastery_build` 等工具
- **THEN** 正在生成的回复区实时显示对应中文阶段提示（如「正在读取资料…」「正在整理大纲…」），工具完成进入正文输出后切换为流式内容

### Requirement: Compact mode note, interactive outline sheet, and scroll-to-bottom
精通会话出现首条消息后，顶部模式说明 SHALL 自动收起。点击会话大纲弹层中的任一知识点 SHALL 打开其证据抽屉。上翻离开最新消息时，应用 SHALL 显示悬浮的「回到底部」按钮。

#### Scenario: Mode description collapses after conversation begins
- **WHEN** 用户在编辑大纲或复习会话中发出首条消息
- **THEN** 顶部模式说明行自动收起，仅在空会话时展开显示，为对话和题卡留出更多可视空间

#### Scenario: Inspecting objective evidence from the session outline sheet
- **WHEN** 用户在精通会话顶部点「大纲」打开大纲弹层，并点击其中某个知识点
- **THEN** 应用直接展示该知识点的掌握证据抽屉（含自报掌握入口），关闭抽屉后返回当前精通会话

#### Scenario: Scrolling up in a long mastery session
- **WHEN** 用户在长精通会话中向上翻看历史消息或题卡，距底部超过阈值
- **THEN** 界面在输入框上方显示悬浮的「↓ 回到底部」按钮；点击后平滑滚回最新消息并恢复自动跟随

### Requirement: Tutor receives a current evidence-backed teaching suggestion

学习模式的每轮状态 SHALL 将当前目标、建议活动及其证据或先修依据作为数据提供给导师。若本轮作答先完成评分，状态 SHALL 反映已提交的新结果。若本轮改判、作废或改变路径、模式后仍需根据学情推进，导师 SHALL 读取更新后的状态。尚有待作答或待评分题卡时，导师 SHALL 先处理原题卡。

#### Scenario: Adapting after grading in the same turn

- **WHEN** 学习者提交操作类题卡，模型回合开始前已将最终错答写入学情
- **THEN** 导师本轮收到该结果和分步示范建议，并先回复真实判定

#### Scenario: Reading again after correcting the evidence

- **WHEN** 导师在复核回合将错答改判为正确，然后准备给出下一步
- **THEN** 导师根据更正后的证据和新建议推进，不再按原错答安排讲解

### Requirement: Tutor keeps the recommended activity in the active scope

导师 SHALL 在当前路径、目标和会话模式允许的范围内使用教学建议。经既有定向入口选定可练的知识点后，建议 SHALL 以该点的证据为准。用户可请求其他当前模式允许的讲法或活动，本机教学偏好及已选回答风格按各自规则影响表达。只有已保存的有效评估才能支持已测结论。改变策略时 MUST 遵守现有题卡和模式约束。

#### Scenario: Opening targeted practice uses the selected evidence

- **WHEN** 用户从错题回看选择重练 B，且当前模式允许练习 B，路径的全局下一目标为 A
- **THEN** 会话针对 B 的有效评估生成建议，保留全局下一目标

#### Scenario: The learner requests a different allowed explanation

- **WHEN** 导师建议用对比解释，用户要求先看一个具体例子
- **THEN** 导师可根据该要求先展示例子，同一知识点的判定和掌握证据维持原规则

### Requirement: Seamless study continuation within the outline session
当路径在编辑大纲会话中首次建出大纲后，会话内提示的「开始学习」操作 SHALL 在当前会话中将模式直接切换为 `study` 并持久化，完整保留此前的大纲协商与学习背景消息；路径详情页的「＋ 新建学习会话」仍 SHALL 允许学习者按需创建独立的新学习会话。

#### Scenario: Starting study from the outline-ready banner preserves outline history
- **WHEN** 导师在编辑大纲会话中调用 `mastery_build` 建出首个大纲，学习者点击会话内的「开始学习」
- **THEN** 当前会话原地切换为 `study` 模式且历史消息完整保留，不额外创建空白学习会话，重启后该会话仍保持 `study` 模式
