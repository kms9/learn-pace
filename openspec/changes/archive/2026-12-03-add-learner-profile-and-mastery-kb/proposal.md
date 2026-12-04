# Proposal

## Why

双端实测对比报告 [deeptutor-learn-pace-memory-flow-review.md](../../../docs/evaluation/deeptutor-learn-pace-memory-flow-review.md) 与 [deeptutor-user-profile-review.docx](../../../docs/evaluation/deeptutor-user-profile-review.docx) 指出了 Learn Pace 与 `upstream/deeptutor` 在学习背景输入上的两项重要差异：
1. **缺少结构化的 6 字段学习者基础档案**：DeepTutor 在「设置 → 学习档案」提供年龄（3–120）、年级、课程体系、偏好语言、阅读水平、讲解风格 6 项结构化字段（支持草稿编辑与应用更改），每轮以不可信数据块注入模型以稳定适配难度与表述；Learn Pace 目前仅有 3 项讲解开关（语言/详略/示例），缺少学段与课程体系锚点。
2. **精通之路尚未打通外部只读 IMA 知识库资料（原规划 Change 15 `m2d-knowledge-mastery`）**：DeepTutor 新建精通目标可从知识库等多源导入资料并在定大纲/学习/复习中复用；Learn Pace 虽在 LF01 与小老师接入了只读 IMA 知识库，但精通之路资料页仅支持知识卡、普通问答与文本笔记。

本变更（Stage 2B，零新增 SQLite 表、零新原生模块）补齐这两项能力，使学习者基础档案与外部知识库资料都能完整汇入 Learn Pace 的个性化学习与记忆闭环。

## What Changes

1. **融合 6 字段学习者基础档案（「我的 → 学习偏好」，零新表）**：
   - 在 `settings` 表新增可选 JSON 键 `"learner_account_profile"`（与既有 `"learner_teaching_preferences"` 并存互补），支持 DeepTutor 同款 6 字段：
     - `age`（整数 3–120，可选）
     - `grade_level`（年级/学段，1–80 字符，可选）
     - `curriculum`（课程体系，1–80 字符，可选）
     - `language`（偏好语言，1–80 字符，可选）
     - `reading_level`（阅读水平，1–80 字符，可选）
     - `explanation_style`（讲解风格，1–80 字符，可选）
   - 复用 `upstream/deeptutor/deeptutor/multi_user/learner_profile.py` 的校验规则（禁止控制字符、整份替换、全部留空即清除档案）与不可信数据包装（untrusted data framing），在普通问答、小老师与精通会话每轮首调前按优先级注入（与既有 3 项教学开关协同，绝不越权改变评分、掌握门槛或工具权限）。
   - 「我的 → 学习偏好」提供「基础学习档案」分区，支持本地编辑草稿（未应用前不生效）、点击「应用更改」持久化、取消与一键清空。
2. **精通之路绑定只读 IMA 知识库资料（`mastery-knowledge-sources`，原 Change 15）**：
   - 精通之路新建目标向导第二步（资料步骤）新增「外部知识库」分组，列出当前已连接且启用的只读 IMA 知识库（复用 `KnowledgeService.listAvailableBindings()`），允许绑定至主题 `topic_sources`（`kind: "knowledge_base"`，仅存只读元数据与 `binding_id`，绝不存凭据）。
   - 精通会话（`outline` / `study` / `review`）在主题绑定有效知识库且当前凭据有效时，追加只读知识工具（`knowledge_list`、`knowledge_search`、`knowledge_read`），供导师制定大纲、举出贴合教材的例题与解释概念。
   - **严格隔离边界**：外部知识库仅作「资料证据」，绝不计入「学习评估证据」或修改掌握度/复习调度；撤权或断开 IMA 连接后，精通会话立即阻断读取该库、历史引用消息与 L1/L2/L3 派生记忆自动触发脱敏隔离，并保留路径原有大纲与已掌握进度不受破坏。
3. **备份兼容性（`local-backup-restore`）**：
   - 备份导出与恢复预览识别并校验 `"learner_account_profile"` 与精通主题 `topic_sources` 中的 `knowledge_base` 引用（零凭据，恢复后知识库保持断开待重连，旧备份无此字段时平稳回退为空）。

## Non-Goals / Out of Scope

- 不引入多账号登录、管理员后台（`/admin/users`）或角色权限 403 拦截体系（保持 Learn Pace 单设备本地优先定位）。
- 不新增向外部 IMA 知识库上传文件或导入 URL 的写入工具（继续保留给独立的 Change 14b）。
- 不新增 `book`（沉浸式阅读器）、`partner` 或 `cowriter` 业务模块，不改变现有 SQLite Schema 表数量（复用 `settings` 与 `learning_progress.progress` JSON）。
- 不在本变更中实现首页 L3 驱动起手建议或运行面板多模型选择（归属 Stage 3 `add-memory-driven-suggestions`）。

## Capabilities

### New Capabilities
- `mastery-knowledge-sources`: 精通之路绑定只读外部 IMA 知识库资料并在大纲/学习/复习会话中按需只读检索与引用，保持资料证据与学习评估证据严格分离，支持撤权后无缝隔离与记忆脱敏。

### Modified Capabilities
- `learner-preferences`: 在既有三项讲解开关之外新增可选 6 字段学习者基础档案（年龄/年级/课程体系/偏好语言/阅读水平/讲解风格），支持草稿与应用更改、不可信数据安全注入与明确表达优先级。
- `mastery-topics`: 新建精通目标向导的资料步骤支持选择已授权的只读外部知识库并在路径详情页展示资料标签及撤权提示。
- `local-backup-restore`: 备份校验与恢复预览覆盖本机 6 字段基础学习档案与精通主题外部知识库资料引用，且保持零凭据与旧备份兼容。

## Impact

- **Affected packages (`repo/learn-pace-mobile`)**:
  - `packages/domain`: `models.ts`（扩展 `TopicSource.kind` 支持 `"knowledge_base"` 及 `binding_id` 字段）、新增 `learner-account-profile.ts`（6 字段纯 TS 归一化/校验与不可信数据提示词构造函数）。
  - `packages/app-host`: 新增 `learner-account-profile.ts`（设置读写与草稿支持）、更新 `learner-preferences.ts`（与基础档案优先级融合）、`mastery/session-service.ts` & `mastery/prompts.ts`（只读知识库工具挂载、撤权检测与 `provenance` 记录）、`memory/l1-adapters.ts`（精通会话外部知识撤权脱敏）、`backup-format.ts` & `backup-restore.ts` 及配套单测。
  - `apps/mobile`: `app/settings/preferences.tsx`（6 字段基础学习档案分区，含草稿/应用/清空）、`app/mastery/new.tsx`（外部知识库选择分组）、`app/mastery/[pathId]/index.tsx` & `session/[sessionId].tsx`（知识库资料标签与撤权提示）、`src/components/BackupCard.tsx`。
- **Dependencies**: 零新增 SQLite 迁移、零新增原生 Android 模块。
