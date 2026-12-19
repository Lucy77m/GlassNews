# ADR: Mobile Stage A1 — 共享纯 TS 核心与异步双驱动持久层

- **状态**：Accepted（Mobile Stage A1）
- **背景**：桌面端基于 Electron 主进程 + `node:sqlite` + `linkedom`。实测 `linkedom@0.18.15` 内部引用了 `canvas.cjs`（Node 原生 addon），不可打入移动端 WebView 产物；`cls.ts` 依赖了 `node:crypto`。
- **决策**：
  1. 在 `src/core/` 抽离零 `electron` / 零 `node:*` / 零 `linkedom` 的纯 TS 共享核心：`crypto-hash.ts`（纯 TS SHA-1/MD5/SHA-256）、`dom-parser.ts`（WebView 原生 `DOMParser` + Node 侧通过 `electron/backend/dom-parser-node.ts` 注册 `linkedom`）、`http-fetch.ts`、`article-extractor-pure.ts`、`free-translation-core.ts` 与 `sources-bridge.ts`。
  2. 桌面端 `electron/backend/` 保留原导出路径与同步 SQLite v21，实现零破坏。
  3. 移动端在 `src/mobile/storage/` 构建异步 `MobileRepository` 契约：Android 走 `@capacitor-community/sqlite`，PC 浏览器预览与 Playwright E2E 走等价 IndexedDB 驱动；对齐 R17 `time_basis` 与 R21 `mobile_sync_tombstones`，默认 14 天留存清理并严格保护收藏/追踪/离线固定条目。
- **后果**：桌面端与移动端共享同一套 56 源适配器、11 套双轨源包、99 条报刊目录、聚题、Readability 与免 Key 直译，且 `dist-mobile/` 保持 0 Node/Electron/linkedom 污染。
