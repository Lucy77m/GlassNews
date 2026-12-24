# GlassNews 当前状态 · `rust` 分支 · Rust v2

- **分支与锚点**：`rust`（分叉自 `v0.1.1` / `533579b`）
- **当前阶段**：**W2 全部门禁通过（27/27 纯国内源实网 + CLI 闭环 + Kani K1/K4）**
- **文档**：[SPEC.md](SPEC.md) · [M0+M1 执行计划](../docs/design/rust-v2/m0-m1-execution-plan.md)

## M0 → M5 里程碑

| 阶段 | 目标 | 状态 |
| --- | --- | --- |
| 蓝图 | Tauri v2 + Rust Core 施工图与瘦身 | 完成（`d83d542`） |
| M0/W0 | 工具链/真窗/`tauri-specta`/Child WV2 PoC | 通过 |
| M1/W1 | `gn-domain`/`gn-vault`/`gn-db`/`gn-net` + K1/K4 | 通过 |
| M1/W2 | `gn-ingest` 27 国内源/`dom_smoothie`/直译/`gn-cli` | 通过 |
| M1/W3 | `tauri-adapter.ts` + M1 命令 + 每日自用真窗闭环 | 未开始 |
| M2–M5 | 全球源/情报/深读/导出/同步/AI/MCP/打包 | 未开始 |

## W0–W1 摘要

- **W0**：Rust `1.100.1`（D 盘）+ `cargo-deny`/`tauri-cli`/WSL2 Kani `0.68.0`；真窗冷启 `1.02–2.56s`（`WARN_NOT_MET`）、内存 `36–37MB`/WV2 `373MB`、`[data-glass-host]=5`、静止绘制 `0`、Child WV2 显隐通过。
- **W1**：`gn-domain`（Newtype/K4）、`gn-vault`（DPAPI）、`gn-db`（61 表 `STRICT` v1 + FTS5 + `query_only`）、`gn-net`（解析后 SSRF/K1 + 单源路由 + 图片代理）。

## W2 实测

- **`gn-net`/`gn-db` 扩展**：`RequestOptions`（GET/POST/头）、`gzip/deflate`、ADR R27 §2.2 域名解析 `198.18.0.0/15` Fake-IP TUN 兼容（字面 IP 与 K1 零放松）、无 `Content-Length` 源（`kr36`）TLS 尾包兼容；`upsert_source`/`source_adapters_state`/`current_board`/`upsert_topic` 与外层事务复用。
- **`gn-ingest` + `gn-cli`**：`#![forbid(unsafe_code)]`，27 国内源（5 `observation-only` + 17 原生 + 5 RSS）、`dom_smoothie`（`SanitizedArticleBlock` + `gnimg` + 登录墙/WAF 降级）、免 Key 多路直译、M1 8 档分类/轻聚合；CLI `probe-cn`/`sync`/`list`/`read`/`search`。
- **实网与门禁**：`probe-cn` **27/27**（765 条，2.37s，5 榜单 `published_at_ms` 全 `NULL`，0 漂移）；隔离库 `sync` **27/27**（765 条/752 聚题，1.78s，二次幂等）；FTS5 `search` `0.55–0.76ms`；`read` 验证 IT之家正文+Edge 直译+缓存、微博登录墙降级、爱范儿 `gnimg` 重写。Workspace **84 测试**通过、`clippy -D warnings` 0 警告、`cargo deny check`/红线/冻结目录全绿；WSL2 Kani K4（0/66）与 K1（0/106）通过。

## 边界与下一步

- **保持冻结**：`electron/`、`android/`、`src/components/liquid-glass/`、`tests/fixtures/`、`release/`、`docs/assets/social-preview.miora`、`main`、`v0.1.1`、`origin/shalong`；`plans/` 顶层仅 2 份。
- **下一步**：待指令进入 **W3**（本轮未启动）。
