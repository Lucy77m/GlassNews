# GlassNews 当前状态 · `rust` 分支 · Rust v2

- **分支与锚点**：`rust`（分叉自已发布的 [v0.1.1 Release](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.1) / `533579b`）
- **当前阶段**：**蓝图与文档瘦身完成（Docs-Only，待拍板启动 M0）**
- **现行规范**：[SPEC.md](SPEC.md)（六项锁定决策、硬禁忌与 `v0.1.1` 1:1 总表）
- **按需施工图**：[architecture.md](../docs/design/rust-v2/architecture.md) · [schema-and-migration.md](../docs/design/rust-v2/schema-and-migration.md) · [verification-and-rattle-guardrails.md](../docs/design/rust-v2/verification-and-rattle-guardrails.md) · [roadmap.md](../docs/design/rust-v2/roadmap.md) · [M0+M1 执行计划](../docs/design/rust-v2/m0-m1-execution-plan.md)

## M0 → M5 里程碑快照

| 阶段 | 核心目标 | 状态 |
| --- | --- | --- |
| 蓝图阶段 | Tauri v2 + Rust Core 四份按需施工图 + 冷启动瘦身（119 KB → <15 KB） | 已完成（待审） |
| M0 | 装 Rust/MSVC/`lld`/`cargo-deny`/Tauri CLI + 既有大报 UI 跑进 WebView2 + `tauri-specta` + Child WebView2 避让 PoC | 待拍板 |
| M1 | Zero-AI 最小真实闭环（国内 27 源、`STRICT` v1、DPAPI、SSRF、CLI、`tauri-adapter.ts`） | 未开始 |
| M2 | 全源池（全球 56 / 11 源包 / 99 目录）+ `gn-intel` 与 600/300/244 黄金基准 | 未开始 |
| M3 | 深读舱、12 评论、TTS/播客、65% Child WebView2 双语、Typst PDF、3:4 图卡与界面精修 | 未开始 |
| M4 | R19 创作、R20 监测、R21 生态同步、可选 `gn-ai`、MCP 51/9/7、`v0.1.1` 无损导入器 | 未开始 |
| M5 | 稳态自愈、四语无障碍、Kani 证明（WSL2/CI）、Windows NSIS/Portable 打包与退役 `electron/` | 未开始 |

## 当前边界与下一步

- **当前禁止**：拍板前不装 Rust 工具链、不建 Cargo 代码、不改 `electron/`、`src/`、`android/`、`tests/fixtures/`。
- **保持冻结**：Linux / macOS / Android、`src/components/liquid-glass/`、冻结聚类语料、`docs/assets/social-preview.miora`、`main`、`v0.1.1` 标签与 `origin/shalong`；`plans/` 顶层仅 2 份。
- **下一步**：确认后启动 **M0**（安装工具链 → 搭 Workspace → 跑通 Tauri v2 WebView2 光学与 Child WebView2 PoC）。
