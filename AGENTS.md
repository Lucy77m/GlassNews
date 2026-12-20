# GlassNews — Agent Instructions（`rust` 分支 · Rust v2）

## 1. 冷启动最小读入

新窗口接手本项目时，**只先读以下 3 个文件**（合计 < 15 KB）：

1. 本文件（`AGENTS.md`）
2. [plans/SPEC.md](plans/SPEC.md)（Rust v2 冻结规范、`v0.1.1` 1:1 功能对照表与硬禁忌）
3. [plans/CURRENT.md](plans/CURRENT.md)（当前阶段状态、M0–M5 快照与下一步）

当前主线：**Windows x64 优先 · Rust Core + Tauri v2（WebView2）**，分叉自 `v0.1.1`（`533579b`）。`src/` 为现役前端（`src/components/liquid-glass/` 严格冻结）；`electron/`、`android/`、`tests/fixtures/` 严格只读至 M5 退役；Linux、macOS 与 Android 显式冻结。

## 2. 文档索引（按需翻查，冷启动不读）

- **Rust v2 施工图**：[architecture.md](docs/design/rust-v2/architecture.md)（Workspace/DAG/`tauri-specta`/WebView2） · [schema-and-migration.md](docs/design/rust-v2/schema-and-migration.md)（`STRICT` v1/导入器/DPAPI） · [verification-and-rattle-guardrails.md](docs/design/rust-v2/verification-and-rattle-guardrails.md)（三层验证/Kani） · [roadmap.md](docs/design/rust-v2/roadmap.md)（M0–M5 门禁）
- **视觉与术语**：[docs/ui-design-system.md](docs/ui-design-system.md) · [GLOSSARY.md](GLOSSARY.md)
- **历史对照**：[SPEC_V011_LEGACY.md](plans/archive/SPEC_V011_LEGACY.md) · [HISTORY_R12_R27.md](plans/archive/HISTORY_R12_R27.md) · [HISTORY_R0_R11.md](plans/archive/HISTORY_R0_R11.md)
- R14–R23 红线原文审计 → [COVERAGE](docs/redlines/COVERAGE.md) · [R14](docs/redlines/r14.md) · [R15](docs/redlines/r15.md) · [R16](docs/redlines/r16.md) · [R17](docs/redlines/r17.md) · [R18](docs/redlines/r18.md) · [R19](docs/redlines/r19.md) · [R20](docs/redlines/r20.md) · [R21](docs/redlines/r21.md) · [R22](docs/redlines/r22.md) · [R23](docs/redlines/r23.md)

## 3. 核心硬红线（不可违背）

1. **Zero-AI First**：免费实时热点、聚题、分类、三层阅读、免费直译、`Ctrl+K` 检索与全部确定性情报能力零登录、零 Key 开箱可用；AI 严格退回按需可选层，`gn-intel` 禁依赖 `gn-ai`。
2. **真数据与双网络**：默认纯国内 27 源 100% 可用，可显式切换全球 56 源（含国内 27）、11 套默认全关源包、99 条报刊目录与 12 路公开只读评论；禁空壳开关、生产 Mock 假新闻或伪刷新。
3. **MIT 防火墙与合规**：GlassNews 为 MIT；`cargo-deny` 仅放行宽松协议（硬拒 GPL/AGPL/LGPL）；禁登录墙爬虫；原貌网页 Child WebView2 独立 `profileIdentifier`，禁复用 Cookie 给后台采集器。
4. **编辑大报与 WebGL2 光学**：4 套亮色矿石纸面 + 可选暖炭黑墨 `charcoal-ink`（禁纯 `#000000` 与赛博霓虹）；`src/components/liquid-glass/` 冻结零改动；同视口 `[data-glass-host] ≤ 8`，稳定后静止/移鼠 WebGL2 绘制 = 0；外部图片走本地代理防 CORS 污染；CSS 遵循 Tailwind v4 `@layer gn-components`。
5. **100% Local-First 与 DPAPI**：零官方云端、零遥测、零 Python/uv；凭据仅存 Windows DPAPI 保险箱，严禁进入 settings、SQLite、Backup v4、日志、诊断包或 MCP 输出；合成模拟显式标注「模拟推演 · 非真实发言」。
6. **时间诚实与零作弊**：榜单 `observed_only` 禁伪装为发布时间；冻结 `tests/fixtures/` 语料只读，禁偷看调参或放宽阈值，未达标如实记 `WARN_NOT_MET`。
7. **三层验证与强契约**：业务 crate 全员 `#![forbid(unsafe_code)]`，状态不变量用 Newtype 编译期锁定，Rust↔TS 用 `tauri-specta` 自动生成强类型绑定；高风险核由 Kani（WSL2/CI）验证。
8. **仓库卫生与边界**：`plans/` 顶层严格 2 份（`SPEC.md`、`CURRENT.md`）；不动 `docs/assets/social-preview.miora`、`main`、`v0.1.1` 标签与 `origin/shalong`。

## 4. 开工前三条自检

1. **Zero-AI 拷问**：不填任何 Key、不手贴 RSS，本次改动是否让免费看新闻更好用？
2. **先测后锁**：新增/调整源必须先跑实网只读探针验证通过再锁表。
3. **先改账本再动代码**：方向或范围调整先同步 `SPEC.md` / `CURRENT.md`。

## 5. 常用命令

- Rust（M0 起）：`cargo check --workspace` · `cargo test --workspace` · `cargo clippy --workspace --all-targets` · `cargo deny check` · `cargo kani`（WSL2/CI）
- 桌面与对照：`pnpm tauri dev`（M0 起） · `pnpm typecheck` · `pnpm verify:i18n` · `node scripts/check-redline-coverage.mjs`
