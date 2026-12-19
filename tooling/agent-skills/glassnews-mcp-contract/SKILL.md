---
name: glassnews-mcp-contract
description: GlassNews 调整 GlassNews MCP、CLI、助手文档或验证调用权限时使用。无关任务跳过。
---
先读 AGENTS.md、plans/SPEC.md 和 plans/CURRENT.md，按当前阶段约束执行。

从 electron/mcp/tools-registry.ts 聚合定义核对 37 读、11 写、1 推送、2 AI，9 资源及 7 提示。读操作另查联网开关。聚类纠偏逐项确认，禁止真实推送与付费调用。

pnpm verify:skill-sync 和 pnpm exec vitest run tests/agent-skill-contract.test.ts。用隔离目录复核 WRITE_DISABLED 和列表，按组报告遗漏。

只报告可复核的命令、结果、脱敏证据及未验证项。失败保留现场，不降标。
