---
name: glassnews-sqlite-migration
description: GlassNews 桌面 SQLite、备份恢复或迁移变更时使用。无关任务跳过。
---
先读 AGENTS.md、plans/SPEC.md 和 plans/CURRENT.md，按当前阶段约束执行。

核对 docs/node-sqlite-conventions.md 和 electron/backend/migrations/。仅用临时库与合成数据，保留 node:sqlite 单一入口。禁止接正式库、新增驱动或改版本。

检查旧版迁移至 v23、重复打开、事务异常回滚、integrity_check、Backup v1–v4 读取及隐私字段排除。

只报告可复核的命令、结果、脱敏证据及未验证项。失败保留现场，不降标。
