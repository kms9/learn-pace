# Learn Pace · OpenSpec 竖切规划（V0.4）

> 基线：M1（S1–S6，`c77ea75`）、S7 导师循环（`GO`）、M2-A 全部 6 个 Change + 两轮移动体验打磨（`refine-mobile-learning-experience`、`m2a-mobile-ux-polish`）以及 M2-B 全部 3 个加固 Change（Change 7–9）均已完成并归档。
> 方向（2026-11-26 · V0.4）：在过完 **M3（AC-08）真机发布门禁并锁定 Release 基线** 后，进入 **M2-C（V0.4）**：聚焦本地复习提醒、问答自测（LF01-05）、错题回看与轻量知识卡；语音输入交由系统中文输入法，多源资料输入继续按 D7 冻结待专项调研。

## 一、已完成里程碑（M2-A & M2-B · 全部归档）

| 阶段 | Change ID | 核心能力 | 状态 |
| --- | --- | --- | --- |
| **M2-A** | `m2a-app-shell-and-storage`、`m2a-lf01-chat-and-little-tutor`、`m2a-mastery-topics-and-outline`、`m2a-mastery-study-session`、`m2a-mastery-review`、`m2a-learning-home-and-shell` | 4 Tab 壳体与 SQLite、问答与小老师、精通之路（大纲/学习/复习三模式）、学习首页与聊天交接卡 | ✅ 全部归档 |
| **M2-A 打磨** | `refine-mobile-learning-experience`、`m2a-mobile-ux-polish` | 原生渲染选区、题卡焦点提交栏、搜索、4 Tab 图标、减噪重排、工具实时进度与证据弹层 | ✅ 全部归档 |
| **M2-B** | `m2b-transactions-and-idempotency`（7）、`m2b-crash-recovery-and-clock`（8）、`m2b-backup-and-restore`（9） | SQLite v5 事务与写入队列、统一 CAS 与幂等、冷启动全局与题组对账、故障注入与时钟回归、7 表一致快照备份与原子恢复 | ✅ 全部归档 |

---

## 二、阶段 0：M3 发布基线与 V0.4 范围决策（进入 M2-C 前置）

1. **M3（AC-08）真机发布验收已完成**。在 Android ARM64 真机（`86ceabbf`）完成 AC-01–08 走查。Release APK 为 38,843,754 字节，冷启动中位数为 225 ms。后续新增原生模块以此为比较基线。[真机记录](../repo/learn-pace-mobile/apps/mobile/README.md)
2. **V0.4 范围决策表（已同步至 PRD `00 / 03 / 08 / 09` 与 `openspec/config.yaml` D9）**：
   - 本地复习提醒：纳入（Change 10，`expo-notifications`）；
   - 问答自测（LF01-05）：纳入（Change 11，Host 直接 JSON 生成，存入 `messages.metadata`，零掌握度副作用）；
   - 笔记本能力：局部放开（Change 12，只做只读错题回看 + `knowledge_cards` 轻量知识卡，不做重型编辑器）；
   - 语音作答：不自研，依托 Android 系统中文输入法（讯飞/搜狗等），验收时实测；
   - 多源资料（PDF/识图/网页）：继续按 D7 冻结，待专项调研后再规划。

---

## 三、M2-C · V0.4 留存、自测与资产沉淀（Change 10–12 · 全部归档）

| 顺序 | Change ID | 负责能力（Capabilities） | 覆盖范围 | 验收基线 | 当前状态 |
| --- | --- | --- | --- | --- | --- |
| **10** | `m2c-review-reminders` | `review-reminders` | `packages/domain` 纯排程函数、`packages/app-host` 提醒服务、`apps/mobile` `expo-notifications` + 通知渠道 + 深链跳转 +「我的」提醒设置 | **AC-09** | ✅ 已归档 |
| **11** | `m2c-chat-quick-check` | `chat-quick-check` | 小验证脚本（DeepSeek Flash JSON 出题）、Host 直接出题与评分（复用 `semantic-assessment`）、消息 `metadata` 持久化、`QuestionCard` 子部件复用 | **AC-10** | ✅ 已归档 |
| **12** | `m2c-mistakes-and-knowledge-cards` | `mistake-review`、`knowledge-cards`；修改 `local-storage`、`local-backup-restore`、`mastery-topics` | 3a 只读错题回看（`learning_evidence ∩ interactions` + 自测错题）；3b `knowledge_cards`（SQLite v6、8 表备份 + v5 兼容恢复、收藏与搜索、向导作 `text_note`）；系统输入法语音与阶段 4 全链路整合验收 | **AC-11、AC-12** | ✅ 已归档 |

### 依赖与并行关系

```text
M2-B 全部归档 --> 阶段 0: M3 (AC-08 Release 基线) + V0.4 范围决策
                     |
                     +--> Change 10 (m2c-review-reminders) -----------------------+
                     |                                                            |
                     +--> [并行] Change 11 小验证 --> Change 11 (chat-quick-check) +--> Change 12 (mistakes & knowledge-cards, SQLite v6 + 阶段4整合)
```

> 说明：3a 错题回看为纯只读投影，不改 Schema；3b 知识卡涉及 SQLite v6 与备份 7→8 表升级，已完成并归档。

---

## 四、M2-D · V0.5 移动端 Skill 管理与 ima 知识库扩展（Change 13–15）

在 M2-C（Change 10–12，SQLite v6 / 8 表备份）归档基线上继续演进，不改变 P0 学习闭环与四 Tab 架构。产品需求与独立验收编号见 [PRD 10：移动端 Skill 管理与 ima 知识库](../docs/prd/10-mobile-skills-and-ima-knowledge.md)，技术设计参见 [移动端 Skill 与 ima 扩展设计](../docs/evaluation/mobile-skill-ima-extension-plan-v0.4.md)，冻结决策见 `openspec/config.yaml` **D10–D11**。

| 顺序 | Change ID | 范围 | Gate | 当前状态 |
|---|---|---|---|---|
| **13** | [m2d-mobile-skill-management](changes/archive/2026-11-26-m2d-mobile-skill-management/proposal.md) | 移动端 Skill 导入/管理/作用域/按需加载（LF01 & 小老师）、SQLite v6→v7、备份 `format_version: 2`（兼容 v1 schema 5/6）、纯 JS 依赖（`yaml`/`fflate`/`@noble/hashes`） | 自定义教学 Skill 真机闭环 + DeepSeek Flash 自动发现门禁 + 原 P0/V0.4 回归 | ✅ 已归档（自动发现保持关闭） |
| **14a** | [m2d-ima-knowledge-lf01](changes/archive/2026-11-26-m2d-ima-knowledge-lf01/proposal.md) | 只读 `KnowledgeProvider`、`ima` 凭据隔离连接、选库浏览与检索、笔记和文本原文读取、LF01 与小老师带引用问答、撤权后的来源隔离、只读 `ima-knowledge` Skill、SQLite v7→v8 与备份 v2（schema v8） | 真实 `ima` 测试库问答和引用闭环、凭据与撤权验证、Provider 合同测试。结果见 [Android 真机验收](../repo/learn-pace-mobile/apps/mobile/README.md) | ✅ 已归档 |
| **14b** | 待提案 | 用户显式触发上传文件或导入 URL 到可写 `ima` 库，独立 `KnowledgeWriteProvider` 供管理入口使用 | 补充 PRD 需求与验收编号后定义 | 待 14a 完成及 PRD 补齐 |
| **15** | `m2d-knowledge-mastery` | LF02 精通之路路径资料绑定、Outline/Study/Review 复用 | 资料证据与学习证据分离，原评分/复习/恢复门禁不退化 | ✅ 已由 V0.7 Stage 2B 同步归档 |

不引入 Skill 市场、脚本执行器、通用 HTTP、远程 MCP、云同步或本地重型 RAG。

---

## 五、V0.6 个人学习闭环与表达增强（已归档 · 5 个 Change）

在 `m2d-mobile-skill-marketplace`（SQLite v9 / 13 表备份）归档基线上，按「零迁移优先、先统一有效证据与首页去重、再拆分偏好与 Persona 迁移」的顺序演进：

| 推荐顺序 | Change ID | 核心能力与协同边界 | SQLite / 备份影响 | 状态 |
| --- | --- | --- | --- | --- |
| **P1** | [add-recent-learning-status](changes/archive/2026-12-03-add-recent-learning-status/proposal.md) | 抽取 `packages/domain/src/evidence.ts` 统一有效评估查询；学习首页「近期需补练」（与「待办」「继续上次」去重）；`startObjectivePractice` 待处理题卡优先保护与路径页证据抽屉深链 | 无（沿用 v9 / 13 表） | Android 模拟器验收通过 |
| **P2** | [add-mastery-teaching-strategies](changes/archive/2026-12-03-add-mastery-teaching-strategies/proposal.md) | `packages/domain/src/teaching-strategy.ts` 教学策略纯函数（未知直接先修短探查 + 基于最新有效评估选活动）；定向练习聚焦透传与改判/作废工具状态回流；路径页「下一步」依据展示与点击复核 | 无（沿用 v9 / 13 表） | Android 真机验收通过 |
| **P3** | [add-learning-continuation](changes/archive/2026-12-03-add-learning-continuation/proposal.md) | 学习首页顶部「继续上次」并与「待办」「近期需补练」三区严格去重；普通问答可选只读「接续最近学习」引用（存 `messages.metadata`，零小老师/后续轮泄漏，发送与重发前来源复核） | 无（沿用 v9 / 13 表） | Android 模拟器验收通过 |
| **P4a** | [add-learner-preferences](changes/archive/2026-12-03-add-learner-preferences/proposal.md) | 本机三项讲解偏好（语言/详略/示例，存 `settings` 表）+ 三层表达优先级注入；路径页学习档案卡直编/单字段清除/CAS 冲突保留草稿；`mastery_profile` 空白保护与本轮原话确定性核验清除；v9 备份预览与旧备份回退提示 | 无（复用 `settings` 表，沿用 v9 / 13 表） | Android 真机验收通过 |
| **P4b** | [add-response-personas](changes/archive/2026-12-03-add-response-personas/proposal.md) | 从原偏好提案拆分：本机共享 Persona 风格库（3 内置只读 + 自定义增删改）、普通问答与精通双输入框「偏好 → 回答风格」选择器、会话级持久化、重发沿用原轮 `persona_id`、五层优先级与 DeepSeek Flash 实测门禁 | **SQLite v9→v10**（新增 `personas` 表 + `sessions.persona_id`）、备份 `format_version: 2` / `schema_version: 10`（14 表，兼容 v5–v9） | Android 真机验收通过 |

> 统一学习首页区块顺序与去重约定：**继续上次** → **待办**（扣除「继续上次」占据的同会话待处理题卡） → **近期需补练**（扣除「继续上次」及「待办」待处理题卡占据的同路径同知识点后顺延补齐最多 3 项） → **学习工具** → **精通目标**。

---

## 六、V0.7 · 记忆闭环与 DeepTutor 全流程对齐（4 个 Change 已归档）

基于双端实测对比报告 [deeptutor-learn-pace-memory-flow-review.md](../docs/evaluation/deeptutor-learn-pace-memory-flow-review.md) 与实现审查回归方案 [memory-system-review-and-regression-plan.md](../docs/evaluation/memory-system-review-and-regression-plan.md)，在 V0.6（SQLite v10 / 14 表备份）归档基线上，按 **Stage 1 收口加固 → Stage 2A 精通对话入记忆与长会话延续 → Stage 2B 6 字段档案与精通知识库绑定 → Stage 3 L3 主动消费与运行选模型** 的顺序推进：

| 阶段 | Change ID | 核心能力与协同边界 | SQLite / 备份影响 | 状态 |
| --- | --- | --- | --- | --- |
| **Stage 1** | [add-memory-system](changes/archive/2026-12-03-add-memory-system/proposal.md) | 本地 L1/L2/L3 三层记忆、Consolidator（`update`/`audit`/`dedup`/`merge`/`undo`/`reset`）、LF01 `read_memory`/`write_memory`/四槽位记忆附加、移动端单栏工作台与双区图谱（同心三环 + 纯文字分层树）；**第 7 节收口全部 25 项实测缺陷、4 层回归单测、`smoke:memory` 真实模型门禁与 Android 真机 6 场景验收** | **SQLite v10→v11**（新增 5 张记忆表）、备份 `format_version: 2` / `schema_version: 11`（19 表，兼容 v5–v10） | ✅ 已归档，Android 真机 A–F 与真实模型门禁通过 |
| **Stage 2A** | [align-mastery-memory-and-continuity](changes/archive/2026-12-03-align-mastery-memory-and-continuity/proposal.md) | 精通辅导对话（清洗题卡 JSON 噪音并保留撤权脱敏）纳入 L1 `chat` → L2/L3 记忆与溯源跳转；大纲定稿后在同会话无缝切入 `study`；移植精简版 `MasteryContextBuilder` 有界摘要压缩（`compressed_summary` + `summary_up_to_msg_id` + `read_source("hs-tutor-*")` 原文回查与失败退避） | **SQLite v11→v12**（`sessions` 新增 2 个可空摘要列，维持 19 表）、备份 `schema_version: 12`（兼容 v5–v11） | ✅ 已归档，同会话学习、长课压缩与 v12 真机备份恢复通过 |
| **Stage 2B** | [add-learner-profile-and-mastery-kb](changes/archive/2026-12-03-add-learner-profile-and-mastery-kb/proposal.md) | 「我的 → 学习偏好」融合 6 字段学习者基础档案（年龄 3–120/年级/课程体系/语言/阅读水平/讲解风格，草稿与应用、不可信数据安全注入）；补齐原 Change 15：精通之路新建目标绑定只读 IMA 知识库、大纲/学习/复习受控只读检索、资料证据与学习评估隔离及撤权脱敏 | 无（复用 `settings` 与 `learning_progress.progress` JSON，沿用 v12 / 19 表） | ✅ 已归档，六字段档案、IMA 引用及撤权通过真机验收 |
| **Stage 3** | [add-memory-driven-suggestions](changes/archive/2026-12-03-add-memory-driven-suggestions/proposal.md) | 消费有效 L3（`preferences → scope → profile → recent` 6,000 字符预算顺延）与 30 天 `recall` 生成个性化起手建议（6h TTL + 60s 节流 + 指纹缓存 + 撤权清理 + 离线回退），赋能空白问答与学习首页紧凑「探索建议」卡（不改三区去重）；记忆运行抽屉展示/按次选择可用模型并记录 `model_id` | 无（临时建议缓存存 `settings` 且备份时剥离，沿用 v12 / 19 表） | ✅ 已归档，[Android 真机、SQLite 与模型请求验收](changes/archive/2026-12-03-add-memory-driven-suggestions/acceptance.md)通过 |

### 依赖顺序

```text
Stage 1 (add-memory-system 第 7 节修复与归档, SQLite v11)
  |
  +--> Stage 2A (align-mastery-memory-and-continuity, SQLite v12) --+
  |                                                                 +--> Stage 3 (add-memory-driven-suggestions)
  +--> Stage 2B (add-learner-profile-and-mastery-kb, 零迁移) -------+
```

> 显式边界：单设备本地优先下不引入多账号/管理员 403 权限体系，也不硬造上游 `book`、`partner`、`cowriter` 空壳模块（L1/L2 架构保持枚举预留）。
