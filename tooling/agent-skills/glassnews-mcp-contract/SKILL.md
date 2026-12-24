---
name: glassnews-mcp-contract
description: GlassNews MCP（gn-mcp）、CLI（gn-cli）、官方助手技能文档或调用权限变更时使用（M4 起适用）。无关任务跳过。
---
先读 AGENTS.md、plans/SPEC.md、plans/CURRENT.md 与 skills/glassnews-assistant/SKILL.md，按当前阶段约束执行。

核对 crates/gn-mcp 与 apps/gn-cli：外部协议必须保持精确 51 Tools（37 读 / 11 写 / 1 推送 / 2 AI）、9 Resources 与 7 Prompts；本地 HTTP 默认关闭且仅绑 127.0.0.1，强校验常量时间 Bearer、Host/Origin、429 限速与凭据硬脱敏；只读打开绝不改 WAL。

用隔离 GLASSNEWS_RUST_DATA_DIR 复核默认 WRITE_DISABLED、未生成空主库与全量枚举一致；聚类纠偏逐项确认，禁止真实外部推送与付费 AI 调用。

同步核对 skills/glassnews-assistant/ 与 `pnpm verify:skill-sync`（或 Rust 对应契约测试）。只报告可复核的命令、按组核对结果、脱敏证据及未验证项；失败保留现场，不降标。
