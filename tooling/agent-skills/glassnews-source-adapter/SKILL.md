---
name: glassnews-source-adapter
description: GlassNews Rust 采集器（gn-ingest/gn-net）、信源适配器、正文清洗、免费直译或采集故障排查时使用。无关任务跳过。
---
先读 AGENTS.md、plans/SPEC.md、plans/CURRENT.md 与 docs/design/rust-v2/m0-m1-execution-plan.md，按当前阶段约束执行。

在 crates/gn-ingest/src/sources/ 与 crates/gn-net/src/ 定位适配器；仅只读对照 electron/backend/sources/ 与 tests/fixtures/sources-probe.json 的真实端点、expectedDomains 与 timePolicy，严禁修改 electron/ 或 tests/fixtures/。

强制遵守网络与时间红线：抓取与逐跳重定向（≤3 跳）必经 gn-net 解析后 SSRF；单源 auto/direct/proxy 仅传输故障单次换路（401/403/404/429/5xx 与空解析绝不换路）；observation-only 榜单源（如 weibo/baidu/toutiao/douyin/hupu）必须产出 TrustedTimestamp::ObservedOnly（published_at_ms IS NULL）；正文经 dom_smoothie 输出 SanitizedArticleBlock，外图重写为 gnimg token；禁止绕过登录墙或塞入生产 Mock 假新闻。

获准联网后运行 `cargo run -p gn-cli -- probe-cn`（不改锁表），逐源报告状态、耗时、条数与时间策略校验；多默认源环境性超时立即停止，不删源。

必跑 `cargo test -p gn-net -p gn-ingest` 与 `cargo clippy -p gn-net -p gn-ingest --all-targets`。只报告可复核的命令、结果、脱敏证据及未验证项；失败保留现场，不降标。
