# mastery-knowledge-sources Specification

## Purpose

定义精通之路与只读外部 IMA 知识库的资料绑定与受控检索契约（原规划 Change 15），使外部资料能够安全参与大纲规划与课堂辅导，同时保持资料证据与学习评估证据严格分离并在撤权后彻底隔离。

## Requirements

### Requirement: Read-only external knowledge binding for Mastery Paths
精通之路 SHALL 允许在新建目标时绑定一个或多个当前已授权且启用的只读外部 IMA 知识库作为主题资料（`topic_sources` 中 `kind = "knowledge_base"`，仅保存 `binding_id` 与只读名称/简介摘要，MUST NOT 保存凭据或临时下载 URL）。在精通会话（`outline`、`study`、`review`）中，仅当路径绑定了当前仍处于有效授权状态的知识库时，系统 SHALL 挂载受限于该路径已授权绑定集合的只读知识工具（`knowledge_list`、`knowledge_search`、`knowledge_read`），并在助手消息元数据中持久化本轮实际读取或引用过的全部外部知识库绑定集合（多库溯源数组，向后兼容既有单库字段）。

#### Scenario: Building an outline and studying with a bound IMA knowledge base
- **WHEN** 用户已连接并启用只读 IMA 知识库，在新建精通目标时勾选该库并进入编辑大纲与学习会话
- **THEN** 导师可调用只读知识工具检索并引用该库资料制定大纲和讲解概念，但不会注册任何上传/写入工具

### Requirement: Strict separation between material evidence and mastery assessment
来自外部知识库的检索内容与引用 SHALL 仅作为教学与资料参考，MUST NOT 直接生成学习评估证据、改变掌握度计算或修改 FSRS 复习调度。当用户断开或撤权任一已绑定的 IMA 知识库后，后续精通回合 MUST 立即停止挂载已撤权库工具；凡记录到已撤权绑定的历史回复（包括同时综合多个知识库的单条混合回复，无法可靠拆分时整条脱敏），在模型上下文重放、已存压缩摘要、`read_source` 原文回查与 L1/L2/L3 记忆采集时 MUST 全部脱敏隔离，而路径原有大纲、已掌握进度及未撤权知识库的单独检索 MUST 保持完整可用。

#### Scenario: Revoking IMA access isolates material without damaging mastery progress
- **WHEN** 某精通主题绑定了 IMA 知识库并已完成若干道评估题卡，随后用户断开或撤权该 IMA 连接并重新打开该路径与记忆工作台
- **THEN** 路径大纲、已掌握数与错题记录保持完整离线可读，知识库资料标签提示需重新连接，后续精通回合不再携带知识工具且历史外部正文不再外发给模型或进入记忆整理

#### Scenario: Revoking only library A isolates both A-only and A+B mixed replies across all four paths while keeping B usable
- **WHEN** 某精通主题同时绑定了知识库 A 与 B，长会话中既存在分别引用 A、B 的回复，也存在**单条同时综合引用 A 与 B 的混合回复**（记录全部实际用到的绑定），且早期轮次已折叠入 `compressed_summary` 并生成依赖 A 的 L3 记忆；随后用户仅撤权/停用库 A（保留库 B 有效授权，且数据库中的历史消息原文未改动）
- **THEN** 无法可靠拆分的 A+B 混合回复按整条脱敏隔离；后续精通与问答请求中，① 正常历史消息、② 已存 `compressed_summary`（因过滤后内容指纹漂移自动失效重建）、③ `read_source("hs-tutor-*")` 原文回查、④ L3 记忆（`read_memory` 与聊天附件）四条路径均不再将库 A 的任何内容送往模型，同时在该会话中单独查询与引用知识库 B 仍正常成功
