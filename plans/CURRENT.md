# GlassNews 当前状态 · `rust` 分支 · Rust v2

- **分支与锚点**：`rust`（分叉自 `v0.1.1` / `533579b`）
- **当前阶段**：**W0 全部门禁通过（Windows + WSL2 Kani `0.68.0` / CBMC `6.11.0`）**
- **规范与施工图**：[SPEC.md](SPEC.md) · [architecture.md](../docs/design/rust-v2/architecture.md) · [schema-and-migration.md](../docs/design/rust-v2/schema-and-migration.md) · [verification-and-rattle-guardrails.md](../docs/design/rust-v2/verification-and-rattle-guardrails.md) · [roadmap.md](../docs/design/rust-v2/roadmap.md) · [M0+M1 执行计划](../docs/design/rust-v2/m0-m1-execution-plan.md)

## M0 → M5 里程碑

| 阶段 | 目标 | 状态 |
| --- | --- | --- |
| 蓝图 | Tauri v2 + Rust Core 施工图与冷启动瘦身 | 完成（`d83d542`） |
| M0/W0 | 工具链/Workspace/Tauri 真窗/`tauri-specta`/Child WebView2 PoC | 通过（Rust `1.100.1` / Kani `0.68.0`） |
| M1/W1–W3 | 国内 27 源、`STRICT` v1、DPAPI、SSRF、CLI、`tauri-adapter.ts` | 未开始 |
| M2 | 全球 56/11 源包/99 目录 + `gn-intel` + 黄金基准 | 未开始 |
| M3 | 深读舱、12 评论、TTS、Child 双语、Typst PDF、图卡与精修 | 未开始 |
| M4 | R19/R20/R21、可选 `gn-ai`、MCP 51/9/7、v23 导入器 | 未开始 |
| M5 | 稳态自愈、四语、Kani、Windows 打包与退役 `electron/` | 未开始 |

## W0 实测（Windows x64 release）

- 工具链：Rust `1.100.1`（`D:\dev\rustup` / `D:\dev\cargo`，C 盘无 `.cargo/.rustup`）、`cargo-deny 0.22.3`、`tauri-cli 2.13.1`；`cargo check/clippy/deny`、`cargo tauri build --no-bundle`、`pnpm typecheck/build:tauri`、`pnpm dev:tauri` 全绿；`tauri-bindings.ts` 自动生成并跑通 `app_ping`。
- 真窗：冷启 `1.02–2.56s`（目标 `<500ms`，`WARN_NOT_MET`）；空闲内存主进程 `36–37MB` / WebView2 树 `373MB`（开原貌页 `464MB`；超标）；`[data-glass-host]=5 ≤ 8`；1440×900 与 1180×760 稳定后静止/非玻璃区移鼠 WebGL2 绘制 `0`；`http://gnimg.localhost/<token>` 占位 404+CORS 可取。
- Child WebView2（65% 栏）按需挂载，独立 profile `WV2Profile_676e2d7265616465722d6f726967696e`；`set_reader_webview_visible` 实测 `hide(false)→show→hide→show`。
- **WSL2 工具链**：Ubuntu 已装 Rust `1.100.1` + Kani `0.68.0`（CBMC `6.11.0`），`cargo kani --version` 验证通过，W1 可直接跑 K1/K4。

## 当前边界与下一步

- **保持冻结**：`electron/`、`android/`、`src/components/liquid-glass/`、`tests/fixtures/`、`release/`、冻结语料、`docs/assets/social-preview.miora`、`main`、`v0.1.1` 与 `origin/shalong`；`plans/` 顶层仅 2 份。
- **下一步**：进入 **W1**（`gn-domain`/`gn-vault`/`gn-db`/`gn-net` + K1/K4）。
