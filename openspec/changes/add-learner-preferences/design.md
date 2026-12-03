# Design

## Context

详见 `proposal.md` 的背景动机。本变更从原合并提案拆分而来，聚焦轻量级本机教学偏好（语言、详略、示例）与精通主题学习档案直编/防误清；重型的 Persona 风格库、双输入框回答风格选择器及 SQLite v10 升级已拆至独立变更 `add-response-personas`。

当前 `repo/learn-pace-mobile` 已有 `settings` 键值表（`AppStore.readSetting` / `writeSetting`）与 `backup-format.ts` 的 `validSetting` 校验逻辑；主题档案已持久化于 `LearningProgress.learner_profile` 并受 `saveWithCas` 版本号保护；路径页 `LearnerProfileCard`（`apps/mobile/src/components/mastery/ObjectiveEvidence.tsx`）目前为纯只读展示；`mastery_profile` 工具（`packages/app-host/src/mastery/tools/index.ts`）目前直接对象展开合并，既未过滤空白字符串，也没有显式清除和防误删机制。

## Goals / Non-Goals

**Goals:**
- 将本机三项讲解偏好存入既有 `settings` 表，在 **零 SQLite Schema 升级、零备份表数变化（沿用 v9 / 13 表）** 的前提下完整支持离线编辑、回合注入与备份恢复预览。
- 建立可由后续 `add-response-personas` 无缝叠加的表达优先级提示词装配接口。
- 补齐路径页学习档案直编（含单字段清除、恢复默认教学顺序、CAS 冲突保留草稿）以及 `mastery_profile` 的确定性原话核验清除机制。

**Non-Goals:**
- 不引入内置或自定义 Persona、不在输入框新增回答风格选择器、不修改 `sessions` 表结构（全部归属 `add-response-personas`）。
- 不允许任何偏好或档案字段影响工具授权、题卡评分、掌握门槛或复习调度。

## Decisions

1. **本机教学偏好存储于 `settings` 表（零 Schema 迁移）**
   - 在 `packages/app-host/src/learner-preferences.ts` 定义常量键 `learner_teaching_preferences` 及严格类型：
     `{ language?: "zh" | "en" | "bilingual"; detail?: "concise" | "balanced" | "detailed"; prefer_examples?: boolean; updated_at: number }`（仅保存用户显式设置的字段，未设置字段省略，恢复默认即删除或写空对象）。
   - **替代方案**：新建独立表并升 SQLite v10。被否决，因为三项可选设置与现有的 `assistant_name`、复习提醒配置同类，复用 `settings` 表即可天然进入现有 13 表快照，无需承担 5 个历史版本的备份迁移成本。

2. **统一表达上下文装配器与优先级**
   - 在 `packages/app-host/src/learner-preferences.ts` 提供 `buildTeachingPreferencesInstruction(scene: "lf01" | "little_tutor" | "mastery", devicePrefs, topicProfile?)`：
     - 仅在对应场景存在至少一项已设置偏好时输出独立的「讲解表达背景（仅数据）」区块；全默认时省略该区块，保持旧/新安装原行为不变。
     - 明确书写优先级规则：**本轮用户明确要求 > 当前精通主题学习档案偏好（仅 `mastery` 场景） > 本机学习偏好默认值 > 场景默认行为**（后续 `add-response-personas` 只需在「本机偏好」与「场景默认」之间插入单一 Persona 区块即可兼容五层优先级）。
     - `lf01` 与 `little_tutor` 严禁读取或携带任何精通主题的 `learner_profile`；所有场景明确声明偏好不得改变工具权限、判分或复习。
   - 在 `Lf01ChatService.prepare()` 与 `MasterySessionService.prepare()` 发起每次模型请求（含手动重试和重新生成）时实时读取已保存偏好快照，确保流式生成中途改设置不影响当前请求、下一次请求读取最新值。

3. **主题档案卡直编与 CAS 冲突保护**
   - `MasterySessionService` 新增 `updateLearnerProfile(pathId, patch, expectedVersion)`：
     - 使用 `saveWithCas(nextProgress, expectedVersion, derivePathStatus(nextProgress))` 原子写入；支持更新任意字段、显式将单个字段清空为 `""` 以及将 `teaching_strategy` 恢复默认 `"probe_first"`；空档案时也可直接新建保存。
     - 若发生 `VersionConflictError`，不覆盖数据，返回冲突错误并由页面重新拉取最新已提交档案与版本号，同时保留 UI 表单中的用户草稿供核对后再提交。
   - 路径页 `apps/mobile/app/mastery/[pathId]/index.tsx` 始终渲染「学习档案」入口（即便当前 `learnerProfile` 为空也允许新增），在 `LearnerProfileCard` 内提供「编辑 / 保存 / 取消 / 清除单个字段 / 恢复默认教学顺序」离线交互。

4. **`mastery_profile` 增量合并与确定性清除校验**
   - 改造 `packages/app-host/src/mastery/tools/index.ts` 中的 `mastery_profile`：
     - 更新参数保留既有字段，但对省略或 `trim() === ""` 的文本字段直接忽略，严禁静默清空已有值。
     - 新增可选清除参数：`clear_fields?: Array<"prior_knowledge" | "target_level" | "time_budget" | "preferences" | "teaching_strategy" | "notes">`、`clear_request_quote?: string`、`expected_revision?: number`。
     - 当传入 `clear_fields` 时执行三项确定性校验：(a) `expected_revision` 必须等于当前 `progress.version`（否则抛出 `VersionConflictError`）；(b) `clear_request_quote` 非空且必须逐字出现在本轮 `turn.user.content` 中（通过 `ToolContext` 注入当前轮用户原文，参照 `mastery_note_explained` 的引文验证机制，未通过直接拒绝）；(c) 清除 `teaching_strategy` 时重置为 `"probe_first"`。
     - 保存后返回真实落盘后的 `learner_profile`、`path_revision` 与实际变更字段列表；保存失败或版本冲突时返回 `{ ok: false, code, message }`，导师提示词要求据实反馈未保存。

5. **现有 v9 本地备份校验与预览扩展**
   - 在 `packages/app-host/src/backup-format.ts` 的 `validSetting` 中对 `name === "learner_teaching_preferences"` 增加严格 JSON 结构校验（拒绝未知字段、非法枚举值或超长文本）。
   - 在 `backup-restore.ts` 的导出说明与恢复预览结果中增加 `hasTeachingPreferences: boolean`；当合法备份（含历史 v5–v9 旧备份）不含该键时，预览明确提示「恢复后将使用默认讲解偏好」，取消保留当前设置，确认恢复后由于 `replaceSnapshot` 替换了 `settings` 表自然生效为默认值。

## Risks / Trade-offs

- **模型在未收到明确清除意图时虚构 `clear_request_quote`** → 通过与 `turn.user.content` 做逐字子串校验（忽略首尾空白）在 Host 层硬拦截；即便模型尝试摘录无关句子，字段清除仍受 `expected_revision` 与路径页直编兜底。
- **与后续 `add-response-personas` 的接口演进** → 在 `learner-preferences.ts` 中将提示词装配抽象为独立模块，并在「我的 → 学习偏好」页面预留清晰分组结构，使后续 `add-response-personas` 可直接挂接风格库区块而不返工。
