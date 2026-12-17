# GlassNews Mobile Stage A1 — Brief

- **分支与工作树**：`D:\GlassNews-mobile`（分支 `mobile`，基于 Stage R22 `dd19aa2`）
- **定位**：Zero-AI First · 100% 手机端独立 Local-First · Capacitor 9 Android 编辑大报实时热点与精读闭环。
- **核心目标**：
  1. 抽离零 `electron` / 零 `node:*` / 零 `linkedom` 的纯 TS 共享核心（`src/core/`），复用于全部 27 国内 / 56 全球适配器、11 套双轨可选专业源包、99 条精选报刊目录、RSS 解析、Readability 正文抽取、聚题、`domain-guard`/`url-safety`/`time-provenance` 与免 Key 免费直译。
  2. 构建显式 `CapacitorHttp.request` 逐跳 SSRF 护栏桥接、Chrome Custom Tabs 原文隔离浏览、5 纸面联动状态栏、异步 SQLite (`@capacitor-community/sqlite`) / IndexedDB 双驱动持久层（对齐 R17 `time_basis` 与 R21 `mobile_sync_tombstones`，内置 14 天留存保护清理）。
  3. 废弃旧 M1.5 Mock 壳，交付 4 Tab 真实阅读闭环（热点 / 频道 / 收藏 / 设置）与全屏纯净精读器；移动端严格 0 WebGL2 液态玻璃，全量四语词典覆盖，并解除 `verify:i18n` 与 `react-doctor` 对 `src/mobile/` 的豁免。
  4. 桌面端 R1–R22 零退化（`electron/main.ts` 0 行增长、同步 SQLite v21 零破坏、`electron-builder.yml` 排除 `@capacitor/**` 与 `@capacitor-community/**`）。
