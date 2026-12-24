---
name: glassnews-release
description: GlassNews Rust v2 发行准备、包体积/清单审计、许可合规或历史产物校验时使用（M5 起适用）。无关任务跳过。
---
先读 AGENTS.md、plans/SPEC.md、plans/CURRENT.md 与 docs/design/rust-v2/roadmap.md，按当前阶段约束执行。

只读审查 Cargo.toml、deny.toml、apps/desktop-tauri/tauri.conf.json、THIRD_PARTY_NOTICES.md 与 scripts/pack-skill.mjs；核对 `cargo deny check`（0 GPL/AGPL/LGPL/未知许可）、零凭据泄漏、开发与测试文件未打入安装包、便携版禁写注册表与 glassnews:// 只读深链边界。

严禁未经明确授权执行 git tag、建 Release、签名、推送远端或删除历史产物；比较 SHA256SUMS 并用临时损坏样本验证拒绝，旧包不代表当前版本。

只报告可复核的命令、包体积/哈希/许可结果及未验证项；失败保留现场，不降标。
