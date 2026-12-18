# GlassNews 当前开发状态（`mobile` 分支 · Mobile Stage A1 已收官 · 严格零发布）

- **当前阶段**：**Mobile Stage A1 已完成**（基于 Stage R22 `dd19aa2`；`v0.1.1` 开发态；桌面端 R1–R22 零退化；`mobile` 分支严格零发布）
- **基线提交**：`dd19aa2`（Stage R22 收官，SQLite v21，46 MCP Tools / 8 Resources / 6 Prompts）
- **当前数据库版本**：桌面端 SQLite **v21**（零破坏）；移动端 SQLite / IndexedDB **schema v1**（13 表，对齐 R17 `time_basis` 与 R21 `mobile_sync_tombstones`）
- **Mobile Stage A1 波次进度**：
  - [x] Wave W0（`c6aa316`：工作树初始化、Capacitor 9 MIT 依赖与 `electron-builder.yml` 排除、A1 设计文档与 2 篇 ADR、分支账本）
  - [x] Wave W1（`e35a04b`：零 Electron / 零 Node / 零 linkedom 纯 TS 共享核心 `src/core/` 抽离与移植门禁）
  - [x] Wave W2（`1b229dd`：`CapacitorHttp` 逐跳 SSRF 桥接、设备桥接、仅 dev 期回环代理、异步 SQLite/IndexedDB 持久层与 14 天留存保护）
  - [x] Wave W3（`d414678`：移动端核心业务引擎：并发 ≤4 同步、聚题、头版概览、精读器与登录墙降级、免费直译缓存、收藏/墓碑、OPML 2.0 & Backup v4 互通）
  - [x] Wave W4（`ccb23a8`：四语移动端词典、`verify:i18n` 与 `react-doctor` 解除 `src/mobile/` 豁免、5 纸面联动、移动编辑大报壳层与旧 M1.5 Mock 清理）
  - [x] Wave W5（`ea9b0f4`：4 Tab 业务视图 + 99 条目录 + 诊断 + 全屏纯净精读器）
  - [x] Wave W6（`95ad8e4`：Capacitor 9 Android 原生工程初始化、安全加固与可复现构建脚本/CI）
  - [x] Wave W7（`d180603`：移动端 Playwright E2E 套件、桌面 R22 零退化全量验证、`react-doctor` 86/100 与验收报告留证）
  - [x] 审查修复 Fix-1 ~ Fix-3（`0d5c05b`、`8cb7096` 与本次收官：Backup v4 桌面互通与脱敏、SQLite 原子事务与分块删除、原生导出、生产包零代理残留、HTTPS/图片/频道/下拉刷新/返回键/深色跟随与全量门禁复核）
- **移动端 Stage A1 验收报告**：[docs/design/mobile-a1/acceptance.md](../docs/design/mobile-a1/acceptance.md)（Gradle APK 与真机验证标注 `NOT_RUN`）
- **桌面端基线验收**：[docs/design/r22/acceptance.md](../docs/design/r22/acceptance.md)
- **发布状态**：仅本地 `mobile` 分支按波次提交，严格零 `git push` / 零 `git tag` / 零 GitHub Release。
