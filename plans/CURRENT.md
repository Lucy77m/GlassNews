# GlassNews 当前开发状态（`mobile` 分支 · Mobile Stage A1 进行中 · 严格零发布）

- **当前阶段**：**Mobile Stage A1**（基于 Stage R22 `dd19aa2`；`v0.1.1` 开发态；桌面端 R1–R22 零退化；`mobile` 分支正式解冻 `src/mobile/`，**严格零发布**）
- **基线提交**：`dd19aa2`（Stage R22 收官，SQLite v21，46 MCP Tools / 8 Resources / 6 Prompts）
- **当前数据库版本**：桌面端 SQLite **v21**（零破坏）；移动端 SQLite / IndexedDB **schema v1**（13 表，对齐 R17 `time_basis` 与 R21 `mobile_sync_tombstones`）
- **Mobile Stage A1 波次进度**：
  - [x] Wave W0（工作树初始化、Capacitor 9 MIT 依赖与 `electron-builder.yml` 排除、A1 设计文档与 2 篇 ADR、分支账本）
  - [x] Wave W1（零 Electron / 零 Node / 零 linkedom 纯 TS 共享核心 `src/core/` 抽离与移植门禁）
  - [x] Wave W2（`CapacitorHttp` 逐跳 SSRF 桥接、设备桥接、仅 dev 期回环代理、异步 SQLite/IndexedDB 持久层与 14 天留存保护）
  - [x] Wave W3（移动端核心业务引擎：并发 ≤4 同步、聚题、头版概览、精读器与登录墙降级、免费直译缓存、收藏/墓碑、OPML 2.0 & Backup v4 互通）
  - [x] Wave W4（四语移动端词典、`verify:i18n` 与 `react-doctor` 解除 `src/mobile/` 豁免、5 纸面联动、移动编辑大报壳层与旧 M1.5 Mock 清理）
  - [ ] Wave W5（4 Tab 业务视图 + 99 条目录 + 诊断 + 全屏纯净精读器）
  - [ ] Wave W6（Capacitor 9 Android 原生工程初始化、安全加固与构建模板）
  - [ ] Wave W7（全量测试、移动 E2E、桌面零退化验收与 `docs/design/mobile-a1/acceptance.md` 留证）
- **桌面端基线验收**：[docs/design/r22/acceptance.md](../docs/design/r22/acceptance.md)
- **发布状态**：仅本地 `mobile` 分支按波次提交，严格零 `git push` / 零 `git tag` / 零 GitHub Release；未跟踪文件 `docs/assets/social-preview.miora` 保持原样。
