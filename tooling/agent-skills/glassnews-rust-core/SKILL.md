---
name: glassnews-rust-core
description: GlassNews Rust Workspace、crates 架构、Newtype 契约、unsafe 边界、Clippy 或 cargo-deny 变更时使用。纯前端样式或文档任务跳过。
---
先读 AGENTS.md、plans/SPEC.md、plans/CURRENT.md 与 docs/design/rust-v2/architecture.md，按当前阶段约束执行。

严守 10-crate 依赖 DAG：gn-domain 零 IO，gn-intel 物理禁止依赖 gn-ai。业务 crate 全员保持 `#![forbid(unsafe_code)]`，仅 gn-vault（DPAPI）与 apps/desktop-tauri（Win32 最小薄桥）允许局部 `#[allow(unsafe_code)]` 且逐块写明 `// SAFETY:`。

状态不变量通过 gn-domain Newtype 编译期锁定（TrustedTimestamp、VerifiedPublicUrl、VaultSecretRef/SecretString、SanitizedArticleBlock、RumorBadgeState、BackupExportPayloadV4）。生产路径禁止 unwrap()、panic!()、todo!()。

确认 RUSTUP_HOME=D:\dev\rustup 与 CARGO_HOME=D:\dev\cargo，禁止向 C 盘用户目录安装工具链。变更依赖必跑 `cargo deny check`，硬拒 GPL/AGPL/LGPL/未知许可；纯数据窄例外须写明理由并同步 THIRD_PARTY_NOTICES.md。

必跑 `cargo check --workspace`、`cargo test --workspace`、`cargo clippy --workspace --all-targets` 与 `cargo deny check`。只报告可复核的命令、结果、脱敏证据及未验证项；失败保留现场，不降标。
