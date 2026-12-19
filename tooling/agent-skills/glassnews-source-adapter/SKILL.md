---
name: glassnews-source-adapter
description: GlassNews 新闻源接入、字段变化或采集故障时使用。无关任务跳过。
---
先读 AGENTS.md、plans/SPEC.md 和 plans/CURRENT.md，按当前阶段约束执行。

从 electron/backend/sources/registry.ts 定位适配器。用样本核对标题、URL、来源时间、空列表、异常字段、超时、429 和单源降级。禁止模拟新闻进入生产。

获准联网后用 pnpm probe:sources --json，不写锁表。报告耗时、状态、可解析时间。多默认源环境性超时立即停止，不删源。

只报告可复核的命令、结果、脱敏证据及未验证项。失败保留现场，不降标。
