# memory-run-model-selection Specification

## Purpose

定义学习者在记忆整理抽屉中查看本机已配置模型、为单次运行选择模型的行为。运行开始时确定使用的配置，每轮日志记录实际发送给网关的模型标识，以便学习者核对整理结果。

## Requirements

### Requirement: Per-run model visibility and selection in Memory Run Sheet
记忆整理运行抽屉 SHALL 展示本次整理将使用的本地可用模型；当设备配置了多个可用模型时，用户 SHALL 可为本次运行单独选择目标模型而不改写全局默认模型配置；当仅配置单一模型时 SHALL 清晰展示当前模型名称并提供前往模型设置的入口。每次整理运行的流式事件与可折叠 LLM 轮次日志 SHALL 记录并展示实际执行的 `model_id`。

#### Scenario: Viewing active model and per-turn model attribution during consolidation
- **WHEN** 用户在 L2 工作台打开记忆整理抽屉并运行「更新」
- **THEN** 抽屉顶部清晰展示本次运行使用的模型标识，展开运行日志中的 LLM 轮次卡片时可见该轮实际执行的 `model_id`
