# GlassNews 当前状态 · `rust` 分支 · Rust v2

- **分支与锚点**：`rust`（分叉自 `v0.1.1` / `533579b`）
- **当前阶段**：**W1 全部门禁通过（Windows + WSL2 Kani K1/K4）**
- **文档**：[SPEC.md](SPEC.md) · [M0+M1 执行计划](../docs/design/rust-v2/m0-m1-execution-plan.md)

## M0 → M5 里程碑

| 阶段 | 目标 | 状态 |
| --- | --- | --- |
| 蓝图 | Tauri v2 + Rust Core 施工图与瘦身 | 完成（`d83d542`） |
| M0/W0 | 工具链/真窗/`tauri-specta`/Child WV2 PoC | 通过 |
| M1/W1 | `gn-domain`/`gn-vault`/`gn-db`/`gn-net` + K1/K4 | 通过 |
| M1/W2–W3 | 27 源、CLI、`tauri-adapter.ts`、真窗闭环 | 未开始 |
| M2–M5 | 全球源/情报/深读/导出/同步/AI/MCP/打包 | 未开始 |

## W0 摘要

- Rust `1.100.1`（D 盘）+ `cargo-deny`/`tauri-cli`/WSL2 Kani `0.68.0`；`tauri-bindings.ts`/`app_ping` 通过。
- 真窗：冷启 `1.02–2.56s`（`WARN_NOT_MET`）；内存 `36–37MB`/WV2 `373MB`（开原貌页超标）；`[data-glass-host]=5`；1440×900/1180×760 WebGL2 绘制 `0`；Child WV2 显隐通过。

## W1 实测

- `gn-domain`：`TrustedTimestamp`/`TimePolicy`（K4）、`classify_ip`/`VerifiedPublicUrl`、`VaultSecretRef`/`SecretString`（零化+`[REDACTED]`）、`SanitizedArticleBlock`/`RumorBadgeState`/`BackupExportPayloadV4`、`GnError` + `proptest`。
- `gn-vault`：Windows DPAPI（应用熵+`UI_FORBIDDEN`）落盘 `%APPDATA%\GlassNews-Rust\vault\`（`GLASSNEWS_RUST_DATA_DIR` 可覆盖），逐块 `// SAFETY:`；不读 `credentials.enc`。
- `gn-db`：九域 `STRICT` v1（61 张 STRICT 表 + FTS5 + `time_trust`/JSON CHECK + 裁剪触发器）；WAL/外键/`NORMAL`/`autocheckpoint=1000`/`journal_size_limit=64MiB`；只读 `query_only` 不改 WAL；错误码 `DB_BUSY`/`DB_UNAVAILABLE`/`SCHEMA_NEWER_THAN_SUPPORTED`；M1 仓库全量。
- `gn-net`：`PublicOnlyResolver` + 逐跳 ≤3 重定向 + 上限 2/4/10MB；`auto/direct/proxy` 仅传输故障单次换路（401/403/404/429/5xx/空解析不换）；图片 MIME 白名单 + SHA-256 token + LRU 缓存。
- 验证：4 crate 测试 **67 通过**（22/4/20/21）；clippy 全目标 0 警告；`cargo check --workspace`、`cargo deny check` 通过（`webpki-root-certs` 纯 CA 数据窄例外 `CDLA-Permissive-2.0`）。
- WSL2 Kani：K4 `prove_time_provenance_no_escalation` **0/66 failed**；K1 `prove_ssrf_ip_never_public` **0/106 failed**。

## 边界与下一步

- **保持冻结**：`electron/`、`android/`、`src/components/liquid-glass/`、`tests/fixtures/`、`release/`、`docs/assets/social-preview.miora`、`main`、`v0.1.1` 与 `origin/shalong`；`plans/` 顶层仅 2 份。
- **下一步**：进入 **W2**（`gn-ingest` 国内 27 源 + `dom_smoothie` + 免费直译 + `gn-cli`）。
