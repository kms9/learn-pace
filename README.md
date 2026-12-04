# Learn Pace

> 本地优先的个性化学习 Agent 项目。以 [DeepTutor](https://github.com/HKUDS/DeepTutor) 的学习业务为参考，借鉴 [DeepTutor Lite](https://github.com/leonyvon/deeptutor-lite) 的轻量化 Agent 实现与 [Cherry Studio Mobile](https://github.com/CherryHQ/cherry-studio-app) 的移动端本地 Agent 架构。

## 当前阶段与下一步

**Learn Pace 已发布可安装的 Android 版本。** 当前安装包为 **0.1.0 r2**，适用于 Android 7.0 及以上的 ARM64 设备。可直接在手机上使用自由问答和「精通之路」，学习记录保存在本机，模型功能需配置外部模型 API。[下载 APK（38.9 MiB）](https://github.com/kms9/learn-pace/releases/download/android-v0.1.0-r2/Learn-Pace-0.1.0-r2-android-arm64-v8a.apk) · [GitHub Release 与 SHA-256](https://github.com/kms9/learn-pace/releases/tag/android-v0.1.0-r2)

### 本次发版

- **继续上次学习。** 学习首页区分「继续上次」「待办」和「近期需补练」，同一道待答题只出现一次。在「精通之路」确认大纲后，可以留在同一会话开始学习。长课会生成摘要，导师需要核对细节时可以回读原文。
- **查看学习记忆的依据。** 记忆页把学习活动、分模块摘要和长期记忆分成三层。可以从画像中的一条判断逐层点回原对话或测验，查看依据。空白问答和学习首页会结合已有记忆给出建议，点选后填入草稿，由学习者决定何时发送。
- **按个人情况和资料学习。** 在「我的 → 学习偏好」填写年级、阅读水平和讲解风格等档案信息。创建精通目标时可绑定已授权的 ima 知识库，大纲、学习和复习均可只读引用资料。
- **Android 桌面图标已换为 DeepTutor 图标。** 发布包已在小米 15（Android 17）验证安装、点按图标启动以及问答、精通之路和记忆页面。另在 Redmi K20 Pro（Android 11）使用真实模型验证了记忆溯源和长对话原文回读。[小米 15 发布验证](https://github.com/kms9/learn-pace/releases/tag/android-v0.1.0-r2) · [记忆与长课验收记录](openspec/changes/archive/2026-12-03-add-memory-driven-suggestions/acceptance.md)

V0.7 是本次完成的功能里程碑。4 个 OpenSpec 变更均已同步主规格并归档。合入主干时，431 个自动化测试、5 个工作区的类型检查和 40 份主规格的严格校验全部通过。[OpenSpec 实施路线图](openspec/ROADMAP.md)

### 下一步待办

- [ ] **为 ima 写入能力起草提案（Change 14b）。** 补齐文件上传、URL 导入的产品需求和验收用例，明确由用户选择可写知识库并主动发起导入。[ima 接口验证记录](docs/evaluation/ima-openapi-poc-report-v0.5.md)
- [ ] **确定 DeepTutor 移动端下一项适配能力。** 从 Learn Pace 已验收的功能中选一项，记录用户操作、预期结果和恢复后的状态，作为移植到 DeepTutor 移动端的验收用例。[DeepTutor Web 与 Learn Pace Android 的学习流程对照](docs/evaluation/deeptutor-learn-pace-memory-flow-review.md)
- [ ] **调研 PDF、图片和网页作为学习输入的可行性。** 按来源核对手机端能取得的内容、所需权限和失败时的处理方式，再决定哪些输入进入后续规格。[多源资料范围决策](openspec/ROADMAP.md)

## 双应用开发

| 根目录 | 开发入口 | 用途 |
| --- | --- | --- |
| [`repo/learn-pace-mobile/`](repo/learn-pace-mobile/) | [Expo 客户端与构建指南](repo/learn-pace-mobile/apps/mobile/README.md) | 自有 Learn Pace 应用，也是新学习能力的验证入口。应用界面在 `apps/mobile/`，领域逻辑、应用服务、运行时和存储适配在 `packages/`。 |
| [`repo/deeptutor-mobile/`](repo/deeptutor-mobile/) | [DeepTutor 移动端构建指南](repo/deeptutor-mobile/apps/mobile/README.md) | 自有 fork [kms9/DeepTutor](https://github.com/kms9/DeepTutor) 的 `mobile-app` 子模块。移动端在 `apps/mobile/`，依赖同仓库的共享协议与 DeepTutor API。 |

1. 两个应用并行开发。计划在两边交付的能力先在 Learn Pace 实现并验证，记录用户行为、数据约定和验收用例。
2. 验证通过后，从子模块的 `mobile-app` 基线建立开发分支，按 DeepTutor 的 API、会话和存储架构适配，再在 DeepTutor 移动端独立验收。
3. 两个应用都可以有自己的能力。按能力记录交付范围和各端验收状态，Learn Pace 可以继续维护 DeepTutor 移动端尚未提供的逻辑。

Learn Pace 使用自己的 pnpm 工作区。从仓库根目录执行：

```bash
cd repo/learn-pace-mobile
corepack pnpm install --frozen-lockfile
corepack pnpm test
corepack pnpm typecheck
```

DeepTutor 移动端在 `repo/deeptutor-mobile/apps/mobile/` 使用自己的 npm 依赖和构建命令。迁移代码在子模块仓库中提交，提交可从团队使用的远端获取后，再在主仓库更新子模块指针。

## 项目定位

Learn Pace 的目标是在移动设备上独立运行 **Agent 调度与学习业务逻辑**，不要求用户额外在服务器、NAS、电脑或局域网内安装和维护 DeepTutor 的 Python/FastAPI 业务后端。

- **本地执行**：学习流程、教学状态、会话及学习记录、工具编排与必要的数据持久化由客户端负责。
- **外部模型**：允许直接调用云端或局域网中的大语言模型 API；「独立客户端」不等于「模型离线推理」。
- **可选增强**：素材解析、RAG、网络检索等后续通过可替换的外部服务接口接入，不作为首期学习业务闭环的强制部署前提。
- **先梳理再迁移**：以 DeepTutor 当前业务语义为依据，先界定流程、状态、事件、数据与依赖，再决定具体移动端实现。

## P0：已确认的两条学习流程

LF01 和 LF02 是移动端的两条核心学习流程。学习首页、记忆、偏好与知识库为这两条流程提供支持。

| ID | 学习流程 | DeepTutor 当前的具体流程 | 优先级 |
| --- | --- | --- | --- |
| **LF01** | **自由问答与概念辅导** | 提问 → Agent 探索/工具 → 解释或追问 → 保存会话；包含选中文本后发起的 Little Tutor 上下文辅导 | **P0** |
| **LF02** | **Mastery Path 掌握学习** | 学习目标 → 知识点路径 → 诊断 → 讲解 → 费曼检查 → 练习 → 错因诊断 → 复习与进阶 | **P0** |

### LF01 · 自由问答与概念辅导

**用户场景**：学习者自由提问、讨论概念或追问已有解释；必要时 Agent 使用已授权工具、资料或上下文辅助回答。

**业务边界**：
1. 建立或继续一个学习会话，保留消息、选定的模型与上下文。
2. Agent 在允许的能力范围内完成探索、工具调用、解释或交互追问。
3. 支持从已有内容发起上下文关联的细化辅导（Little Tutor 行为作为参考）。
4. 保存会话与学习产出，保证重新打开后可继续学习。

**验收方向**：无需独立业务服务器，客户端可直接使用外部模型 API 完成连续多轮会话、授权工具调用、保存与恢复；工具失败或取消时保留准确的会话状态。

**上游入口**：[Chat capability](https://github.com/HKUDS/DeepTutor/blob/1284116f92368480aef3a47f91b8df9e9b105062/deeptutor/agents/chat/capability.py) · [Agentic chat pipeline](https://github.com/HKUDS/DeepTutor/blob/1284116f92368480aef3a47f91b8df9e9b105062/deeptutor/agents/chat/agentic_pipeline.py) · [核心模块声明](https://github.com/HKUDS/DeepTutor/blob/1284116f92368480aef3a47f91b8df9e9b105062/deeptutor/modules/manifests/core.json)。

### LF02 · Mastery Path 掌握学习

**用户场景**：学习者设定主题/目标，获得知识点学习路径，通过测评、教学、练习与复习逐步掌握知识。

**业务边界**：
1. 创建学习目标与知识点路径，记录知识点、依赖及学习进度。
2. 执行诊断、讲解、费曼式理解检查、练习和错因诊断等教学活动。
3. 记录作答、提示、错误及评价等**学习证据**，由明确的掌握策略确定是否达标。
4. 根据掌握结果决定下一知识点、补救学习或间隔复习；持久化学习状态。

> **实现注意**：上述箭头表达产品学习历程，不代表每个知识点都按固定线性顺序走完全部阶段。DeepTutor 的阶段枚举与知识点推进规则是两层不同机制；是否进阶由学习证据和掌握门槛决定，不能仅依赖 Agent 宣称「学会了」。

**验收方向**：客户端能够独立保存并恢复学习路径、学习证据与复习任务；使用外部模型提供讲解与定性判断，但掌握度更新、进阶决策和数据一致性仍由本地学习业务规则管理。

**上游入口**：[Mastery Path capability](https://github.com/HKUDS/DeepTutor/blob/1284116f92368480aef3a47f91b8df9e9b105062/deeptutor/capabilities/mastery/capability.py) · [学习模型与阶段](https://github.com/HKUDS/DeepTutor/blob/1284116f92368480aef3a47f91b8df9e9b105062/deeptutor/learning/models.py) · [路径/掌握决策](https://github.com/HKUDS/DeepTutor/blob/1284116f92368480aef3a47f91b8df9e9b105062/deeptutor/learning/policy.py) · [掌握度计算](https://github.com/HKUDS/DeepTutor/blob/1284116f92368480aef3a47f91b8df9e9b105062/deeptutor/learning/mastery.py) · [复习调度](https://github.com/HKUDS/DeepTutor/blob/1284116f92368480aef3a47f91b8df9e9b105062/deeptutor/learning/scheduler.py)。

## 架构方向与当前技术决策

```text
Mobile UI
   │
   └── Local Application / Agent Host
         ├── LF01 Chat / Concept Tutoring
         ├── LF02 Mastery Path / Learning Domain
         ├── Agent Runtime (Pi Durable) + Authorized Tools
         ├── Local SQLite / Files
         └── Model Provider Adapter ───► 外部模型 API（首期 DeepSeek Flash）
```

Learn Pace 使用 **React Native / Expo + TypeScript + SQLite**，以 **Pi Durable**（`@earendil-works/pi-durable`）作为 Agent Runtime，并接入 **DeepSeek Flash**。LF01 与 LF02 已有可运行的客户端实现。设备构建和历次真机验收见 [Learn Pace 移动端指南](repo/learn-pace-mobile/apps/mobile/README.md)。

## 上游项目与参考关系

| 项目 | 仓库 | 参考重点 |
| --- | --- | --- |
| DeepTutor | [HKUDS/DeepTutor](https://github.com/HKUDS/DeepTutor) | LF01 / LF02 的业务行为、学习状态模型、Agent / Tool 接口 |
| DeepTutor Lite | [leonyvon/deeptutor-lite](https://github.com/leonyvon/deeptutor-lite) | Pi Harness 轻量化装配、Skills / Prompts 与 Tools 封装、LF01 对话交互及 LF02 最小实现 |
| Cherry Studio Mobile | [CherryHQ/cherry-studio-app](https://github.com/CherryHQ/cherry-studio-app) | React Native / Expo、移动端进程内 Pi Agent Runtime、SQLite、原生工具 |
| Cherry Studio Desktop | [CherryHQ/cherry-studio](https://github.com/CherryHQ/cherry-studio) | 跨平台架构与桌面端实现参考 |

本仓库是**独立开源项目**，不是上述仓库的 Fork。DeepTutor、DeepTutor Lite 与 Cherry Studio Mobile 作为 **Git Submodule** 固定到指定上游提交（DeepTutor `1284116`、DeepTutor Lite `5082b93`、Cherry Studio Mobile `14a0224`），Cherry Studio Desktop 保留链接参考。Learn Pace 已与 Cherry Studio App 作者沟通获得明确授权，可直接复用和参考 Cherry Studio Mobile 中可用的代码与设计；复用各上游内容时保留相应的许可证与归属声明。

DeepTutor Lite 仅作为轻量化提取参考，不是 Learn Pace 的运行时依赖，也不作为学习业务的权威基线：LF01 可参考其 [Harness](https://github.com/leonyvon/deeptutor-lite/blob/5082b93f9317b8ec8264f3261b86af2b8b280683/src/agent/harness.ts)、[Skills / Prompts](https://github.com/leonyvon/deeptutor-lite/blob/5082b93f9317b8ec8264f3261b86af2b8b280683/src/agent/resources.ts) 与交互式提问/恢复机制；LF02 可参考其 [Mastery Tools](https://github.com/leonyvon/deeptutor-lite/blob/5082b93f9317b8ec8264f3261b86af2b8b280683/src/tools/mastery.ts) 的封装方式，但学习证据、掌握门槛、状态推进及复习规则仍以官方 DeepTutor 的 Learning Domain 和测试为业务基线。移动端运行时与原生适配以 Cherry Studio Mobile 为直接复用与工程参考基础，并升级适配至 Pi 最新版本。

### 上游源码 Submodule

| 本地路径 | 上游 | 用途 |
| --- | --- | --- |
| `upstream/deeptutor` | [HKUDS/DeepTutor](https://github.com/HKUDS/DeepTutor) | LF01/LF02 学习流程、领域模型、Agent 与工具源码 |
| `repo/deeptutor-mobile` | [kms9/DeepTutor · mobile-app](https://github.com/kms9/DeepTutor/tree/mobile-app) | DeepTutor 移动端。远程为自有 fork，`mobile-app` 与官方同名分支对齐。 |
| `upstream/deeptutor-lite` | [leonyvon/deeptutor-lite](https://github.com/leonyvon/deeptutor-lite) | Pi Agent Core / Pi AI、轻量 Harness、Skills / Tools、LF01 / LF02 提取参考 |
| `upstream/cherry-studio-mobile` | [CherryHQ/cherry-studio-app](https://github.com/CherryHQ/cherry-studio-app) | React Native / Expo、Pi Durable、本地数据和移动构建参考 |

首次克隆（包含子模块）：

```bash
git clone --recurse-submodules https://github.com/kms9/learn-pace.git
```

已有克隆初始化子模块：

```bash
git submodule update --init --recursive
```

需要评估上游更新时手动推进引用并审阅差异：

```bash
git submodule update --remote -- upstream/deeptutor repo/deeptutor-mobile upstream/deeptutor-lite upstream/cherry-studio-mobile
git status
# 确认上游变化后，另行提交子模块指针更新。
```

子模块是 **gitlink（mode 160000）**，主仓库记录的是上游 Commit SHA，并不把各上游项目的全部源码复制到主仓库。首次克隆会下载对应源码，体积和耗时取决于上游仓库及其历史；不需要源码时可以先普通 `git clone`，再按需初始化子模块。

## 移动端文档

以仓库中的 Markdown 为准。更新正文或配图后，同步到对应的飞书文档。

- [产品说明](docs/mobile-product.md) · [飞书产品说明](https://kms9.feishu.cn/wiki/Kwdzwxg8zi4YYDkaQoccUvmFn4d)
- [使用指南](docs/mobile-guide.md) · [飞书使用指南](https://kms9.feishu.cn/wiki/SwSFwT13niivxGkedY9cAqhonIg)

## 历史产品设计文档（V0.2）

- [产品需求文档与索引](docs/prd/README.md)：P0、LF01/LF02、页面、领域模型、运行时、数据流、持久化及验收。
- [原型设计](docs/design/README.md)：V0.1 原型校验、V0.2 12 组 / 41 状态的自包含 HTML。
- [V0.2 学习闭环复评与当时记录的验收缺口](docs/evaluation/learning-loop-review-v0.2.md)
- [实施路线与 Gate](docs/roadmap.md)。
- [可行性评估与实施方案](docs/evaluation/feasibility-and-plan-v0.2.md)：上游许可证/Runtime 核对、风险与 M0–M3 实施计划。

设计阶段留存了 65 张原始 PNG，包括 V0.1 的 12 张原型和 V0.2 的 12 张组图、41 张状态图。[设计资源校验清单](docs/design/assets.sha256)

---

> 业务参考归属上游项目；Learn Pace 的范围、设计与实现以本仓库后续提交为准。
