# GlassNews 当前状态 · `rust` 分支 · Rust v2

- **分支**：`rust`（自 `v0.1.1` / `533579b`）· [SPEC.md](SPEC.md) · [M0+M1 计划](../docs/design/rust-v2/m0-m1-execution-plan.md)
- **阶段**：**M0 + M1（W0–W3）通过，Windows x64 Tauri v2 闭环就绪**

## M0 → M5 里程碑

| 阶段 | 目标 | 状态 |
| --- | --- | --- |
| 蓝图 | Tauri v2 + Rust Core 施工图与瘦身 | 完成（`d83d542`） |
| M0/W0 | 工具链/真窗/`tauri-specta`/Child WV2 PoC | 通过 |
| M1/W1 | `gn-domain`/`gn-vault`/`gn-db`/`gn-net` + K1/K4 | 通过 |
| M1/W2 | `gn-ingest` 27 国内源/`dom_smoothie`/直译/`gn-cli` | 通过 |
| M1/W3 | `tauri-adapter.ts` + M1 命令 + 每日自用真窗闭环 | 通过 |
| M2–M5 | 全球源/情报/深读/导出/同步/AI/MCP/打包 | 未开始 |

## W3 实测（M0 + M1 验收）

- **架构**：`desktop-tauri`（`#![forbid(unsafe_code)]`）36 `tauri-specta` 命令 + 2 事件（自动导出 `tauri-bindings.ts`）、`gnimg.localhost` 异步 SSRF 代理、65% 隔离 Child WV2（16B `profileIdentifier`，移出 `capabilities/default.json`，`get_window("main")`）、DPAPI 保险箱与 `settings.json` 禁明文；前端 `desktop-bridge.ts`/`tauri-adapter.ts` + 10 子桥接切换 `getDesktopBridge()`，M2–M4 诚实空态。
- **门禁**：Workspace 88 测试、`clippy -D warnings`、`cargo deny check`、WSL2 Kani K4（0/66）& K1（0/106）、`tsc`、`vite build:tauri`（962ms）、`verify:i18n`（0 硬编码中文）、红线与冻结目录全绿；`react-doctor` 0.9.23 未装（`NOT_RUN`）。
- **真窗（Release `glassnews-desktop.exe` `26.72 MB`，隔离 `GLASSNEWS_RUST_DATA_DIR`）**：
  - 冷启 `732–824ms`（`WARN_NOT_MET` vs `<500ms`）；内存主进程 `62.4–64.7 MB`（同步后 `72.1–73.4 MB`）、WebView2 `397.0–438.2 MB`（`WARN_NOT_MET`）；0 控制台/页面报错。
  - 零 Key 同步 **27/27**（757 条/749 聚题/1510 FTS5 文档，1.95s）；8 分类真数据；`Ctrl+K` & FTS5 `0.54ms`（LIKE `1.29ms`）；爱范儿 67 块正文 + `gnimg` 200（720×435，`canvasUntainted=true`）；Edge 直译 & DPAPI 往返通过；5 纸面（`charcoal-ink` `#171614`）通过；1440×900 & 1180×760 均 `[data-glass-host]=5`、静止/移鼠 WebGL2 绘制 `0`；Child WV2 挂载/隐藏/恢复/清会话通过。

## 边界与下一步

- **冻结**：`electron/`、`android/`、`src/components/liquid-glass/`、`tests/fixtures/`、`release/`、`docs/assets/social-preview.miora`、`main`、`v0.1.1`、`origin/shalong`；`plans/` 顶层 2 份。
- **下一步**：待指令启动 **M2**（全球源 + `gn-intel`）。
