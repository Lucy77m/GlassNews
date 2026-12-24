---
name: glassnews-formal-verification
description: GlassNews 编写或运行 proptest 属性测试、Kani 形式化证明（K1–K4）或核验三层验证护栏时使用。纯界面布局或文案任务跳过。
---
先读 AGENTS.md、plans/SPEC.md、plans/CURRENT.md 与 docs/design/rust-v2/verification-and-rattle-guardrails.md，按当前阶段约束执行。

Tier 2 proptest 覆盖六大不变量：gn-net::ssrf（全私网/回环/元数据/IPv4-mapped/非 80·443/userinfo/>3 跳）、gn-domain::time（ObservationOnly 与超未来 24h 不升格）、gn-sync::merge（LWW+墓碑幂等/交换/结合）、gn-db::backup（哨兵串与排除表零泄漏）、gn-intel::report_diff（零误报）、gn-export::wechat_html（零 script/on*/a/glassnews://）。

Tier 3 Kani（`#[cfg(kani)]`）在 WSL2 Ubuntu 或 Linux CI 执行：`wsl.exe -d Ubuntu -- bash -lc 'source "$HOME/.cargo/env" && cd /mnt/d/GlassNews-Rust && cargo kani -p <crate> --harness <name>'`。四核覆盖 K1（SSRF IP）、K2（保护键/脱敏）、K3（LWW+墓碑）、K4（时间不升格）。

严禁删减断言、缩小输入空间或放宽前置条件换取通过。若环境无法运行 WSL2/Kani，如实记 `NOT_RUN (requires WSL2/CI)`，绝不伪造结果。

只报告可复核的命令、Harness 结果（failed/total）、反例或未验证项；失败保留现场，不降标。
