# memory-driven-suggestions Specification

## Purpose

定义基于有效 L3 长期记忆与近期 `recall` 活动生成个性化学习起手建议的行为契约，包含预算裁剪、指纹缓存与节流、撤权清理以及离线安全回退。

## Requirements

### Requirement: Personalized starter suggestions derived from L3 memory and recent recall
系统 SHALL 按 `preferences → scope → profile → recent` 优先级在 6,000 字符预算内裁剪当前有效 L3 记忆（去除脚注与锚点，未用预算向后顺延）并结合最近 30 天经撤权过滤后的 `recall` 活动与查询（`kb:query` Trace 记录 `binding_id` 并排除已撤权/不可用知识库的旧查询），按需生成 1–3 条具体的下一步学习起手建议。结果 SHALL 连同输入指纹与时间戳缓存于本地，并执行 6 小时 TTL 与 60 秒失败节流；支持用户手动触发刷新。当设备离线、未配置模型或素材全空时，界面 MUST 统一回退到默认静态起手示例（学习首页隐藏探索建议卡），不展示过期缓存。在记忆重置、外部知识库撤权或备份恢复后，系统 MUST 立即清空缓存并拦截任何在途生成请求的迟到写回。

#### Scenario: Generating and caching personalized starters from populated L3 memory
- **WHEN** 设备在线且存在有效 L3 `profile`/`scope` 与近期活动，用户打开空白问答并触发建议生成，随后在记忆未变化且仍在线时再次打开空白问答
- **THEN** 首次生成 1–3 条与当前薄弱点相关的具体起手建议并缓存；再次打开在 TTL 内直接复用缓存而不重复请求模型

#### Scenario: In-flight revocation blocks late write-back and excludes revoked KB queries on next generation
- **WHEN** 建议生成请求正在等待模型返回途中用户撤权/断开一个外部 IMA 知识库（该库此前有 `kb:query` 历史记录），随后该在途请求迟到返回；之后用户在线再次触发建议生成
- **THEN** 迟到的在途结果被代际号拦截丢弃且不写回本地缓存；下一次建议生成发往模型的提示词中不包含已撤权知识库的旧查询记录

#### Scenario: Graceful fallback to static starters when offline or without memory
- **WHEN** 设备已缓存过旧建议但当前处于离线状态，或尚未产生任何 L3 记忆与近期活动
- **THEN** 页面不报错、不阻塞，普通问答空态统一展示默认静态起手示例且学习首页隐藏探索建议卡

### Requirement: End-to-end tri-evidence acceptance on the fraction-addition learning scenario
全流程收口验收 SHALL 以两阶段方式复用「异分母分数加法」学习样本：阶段 A 执行标准短闭环（本机偏好与 6 字段基础档案草稿/应用 → 精通定大纲并同会话切入学习 → 正式题卡误选 `1/6` 触发第二张待答题 → 普通问答报告独立练习 `2/5` 并要求长期英文公式偏好 → L1/L2/L3 整理与检查 → 回到聊天单槽位附加、`read_memory` 与探索建议）；阶段 B 在同一分数主题追加足够长的已完成轮次（或使用并明确记录测试压缩预算阈值）触发首次长会话压缩并抓取压缩后的出站 Pi 请求。关键节点 MUST 同步核对**手机页面状态、SQLite 快照与实际出站模型请求**三类证据。

#### Scenario: Auditing synchronized UI, SQLite, and outbound Pi requests across short loop and long-session compression
- **WHEN** 在 Android 实机经本地代理连接真实 DeepSeek Flash 依次完成阶段 A 短样本闭环与阶段 B 同主题长课压缩触发，并采集页面、SQLite 与出站模型请求三类证据
- **THEN** 证据一致证实：① L3 画像可经 L2 逐级追溯至精通辅导、普通问答与正式题卡原证据（`1/6` 与 `2/5` 归属不混淆）；② 英文公式显式偏好落库 `L3/preferences` 与 `chat:preference_stated` Trace，未改写本机三项开关与 6 字段档案；③ 阶段 A 出站 Pi 请求精确携带 6 字段档案、单槽位 `memory_refs` 或 `read_memory` 回包，阶段 B 首次压缩后的实际出站 Pi 请求真实携带 `compressed_summary`＋近期完整轮次；④ 探索建议随 L3 更新生成且仅填草稿，正式待答题卡、掌握度与复习队列严格保持原规则不受影响
