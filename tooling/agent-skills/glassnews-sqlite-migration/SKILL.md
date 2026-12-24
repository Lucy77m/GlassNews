---
name: glassnews-sqlite-migration
description: GlassNews Rust SQLite STRICT v1（gn-db）、Windows DPAPI 保险箱（gn-vault）、Backup v4 或 v0.1.1 无损导入变更时使用。无关任务跳过。
---
先读 AGENTS.md、plans/SPEC.md、plans/CURRENT.md 与 docs/design/rust-v2/schema-and-migration.md，按当前阶段约束执行。

核对 crates/gn-db/ 与 crates/gn-vault/。仅用临时目录与 GLASSNEWS_RUST_DATA_DIR 覆盖的合成数据，严禁触碰正式 %APPDATA%\GlassNews 或生产库，严禁读取旧 Electron credentials.enc。

核验 STRICT Schema v1 九域 61 表 + search_index_fts FTS5、time_trust 与 published_at_ms IS NULL SQL CHECK、json_valid(...) 与 schema_meta 锁定；写连接强设 foreign_keys=ON、WAL、NORMAL、wal_autocheckpoint=1000、journal_size_limit=64MiB；只读 query_only 不改 WAL，遇锁或新版返回 DB_BUSY / DB_UNAVAILABLE / SCHEMA_NEWER_THAN_SUPPORTED。

凭据仅存 gn-vault Windows DPAPI，严禁进入 SQLite、settings、日志、诊断包、MCP 或 Backup v4；验证 Backup v4 白名单 DTO 零泄漏、v0.1.1 v23 只读导入无损与留存保护资产不被自动清理。

必跑 `cargo test -p gn-domain -p gn-vault -p gn-db` 与 `cargo clippy -p gn-vault -p gn-db --all-targets`。只报告可复核的命令、结果、脱敏证据及未验证项；失败保留现场，不降标。
