# 当前阶段状态 · Stage R8 已收口

> 2026-12-15 · Stage R8：个人情报沉淀、今日晨报与全库精读工作台（已完成，基线提交 `c7e8206`）。
> 上一阶段 Stage R7 已收口（Windows NSIS/Portable 打包、应用内检查更新与长期耐用性）。

## 阶段目标与冻结范围

- **核心目标**：在严守 Zero-AI First、亮色编辑大报、单视口 `[data-glass-host] ≤ 8`、零新增 WebGL 宿主与零空闲绘制的前提下，打通「今日晨报/规则轻提醒 → 长文精读舒适包与划词高亮批注 → 收藏/晨报真·离线快照 → 本地笔记库一键直写 → `Ctrl+K` FTS5 全库检索 → 备份 v2 与历史尾巴清零」完整个人情报沉淀工作台。
- **继续冻结**：`Swarm`（趋势推演）后端与 `src/mobile/` 继续冻结；`src/app/App.tsx` 仅做最小接线，所有 R8 新状态与逻辑抽离至独立模块/hooks。
- **协议与安全边界**：严禁新增 GPL/AGPL 依赖（优先零新增第三方依赖，复用 Node 24 内置 `node:sqlite` FTS5 `trigram`）；严禁 `git push`、严禁删除 `.gn-backup/`、严禁备份或日志触碰 `credentials.enc`、`persist:reader-web` Cookie 或 `offline-media` 二进制文件。

## Wave 进度登记

- **Wave 0（账本、契约与 SQLite v10 迁移底座）**：已完成（提交 `2423475`；刷新 `plans/CURRENT.md` 与 `docs/roadmap.md`，新增 `src/contracts/r8.ts`，扩展 `workspace.ts` / `settings` 契约与默认值，完成 SQLite v9 → v10 幂等迁移与单测）。
- **Wave 1（划词高亮与段落批注 + 长文精读舒适包）**：已完成（后端 `highlights.ts` / `reading-progress.ts`、保留期保护、IPC/Adapter 接线、纯 React `<mark>` 划词三色高亮与批注面板、2px 进度条与断点续读、TOC 目录抽屉、`Ctrl+F` 文内查找、图片灯箱及 GitHub README 同步接入，零新增 `[data-glass-host]`，`pnpm typecheck && pnpm test && pnpm build` 36 files / 288 tests 全绿）。
- **Wave 2（真·离线快照 + 「关注与收藏」三标签工作台升级）**：已完成（提交 `852e409`；新建 `electron/backend/offline-media.ts`，支持 `userData/offline-media` 原子落盘、单图 ≤ 2 MiB、单篇 ≤ 12 张、SSRF/MIME 校验与配额淘汰，图片代理优先读离线配图；`OpticsDiagnosticsSection` 接入配图上限、体积展示与一键清理；新建 `src/views/watchlist/HighlightsTab.tsx`，将「关注与收藏」升级为关注议题/收藏文章/高亮摘录三标签，收藏自动触发后台离线快照并支持标签/备注内联编辑、筛选、搜索、统一已读态与 `J/K/O/S` 键盘流，零新增 WebGL 宿主，`pnpm typecheck && pnpm test && pnpm build` 全绿）。
- **Wave 3（单篇/晨报/摘录 Markdown 引擎与本地笔记库一键直写）**：已完成（扩展 `src/lib/export-markdown.ts` 新增 `buildArticleMarkdown` / `buildBriefingMarkdown` / `buildHighlightsDigestMarkdown` 并为全部导出注入 YAML `glassnews_id`、个人备注、`> [!quote]` 高亮摘录及可选正文/译文；新建 `electron/vault-export-service.ts` 实现目录选择、Windows 保留文件名清洗、`path.resolve` 路径穿越拦截、`update-owned` 同源原子覆盖与非同源 `-2/-3` 追加保护、零配置另存为 `.md`；完成 IPC/Preload/Adapter 接线及 `ReadingExportSection`、`ArticleReaderPane`、`ExportPreviewModal`、`HighlightsTab`、`WatchlistView` 入口集成，新增 `tests/r8-vault-export.test.ts`，零新增 `[data-glass-host]`，`pnpm typecheck && pnpm test && pnpm build` 全绿）。
- **Wave 4（今日晨报 / 速览与规则化轻提醒）**：已完成（提交 `a953c2d`；新建 `electron/backend/briefing.ts` 与 `electron/backend/alerts.ts`，实现纯本地零 AI 每日速览聚合/持久化与后台同步后多规则合并提醒、会话去重、免打扰时段与静音控制；完成 IPC/Preload/Adapter 接线，新建 `DailyBriefingModal.tsx`（含日期切换、Markdown 复制/另存/本地笔记库直写与提醒清空）及 `use-alerts.ts`，在 `PulseView` 与 `ReadingExportSection` 接入入口与配置，新增 `tests/r8-briefing-and-alerts.test.ts`，零新增 `[data-glass-host]`，`pnpm typecheck && pnpm test && pnpm build` 全绿）。
- **Wave 5（`Ctrl+K` SQLite FTS5 `trigram` 混合全库检索）**：已完成（提交 `b3570ae`；新建 `electron/backend/search-index.ts`，将热点/信源/正文缓存/收藏/高亮摘录/GitHub 仓库/观点碰撞 7 类本地数据统一索引至 `search_index_docs` 与 `search_index_fts`，支持 ≥3 字符 FTS5 `trigram` + `bm25` 排序与 1-2 字符自动 `LIKE` 降级、高亮增删改增量同步与同步后重建；完成 IPC/Preload/Adapter 接线，升级 `CommandPaletteModal` 支持 8 档范围过滤、时间范围筛选、FTS5/精准耗时徽章、命中译文标记与「打开今日速览」命令，在 `OpticsDiagnosticsSection` 新增检索索引统计与一键重建，新增 `tests/r8-fts-search.test.ts`，零新增 `[data-glass-host]`，`pnpm typecheck && pnpm test && pnpm build` 全绿）。
- **Wave 6（备份 v2 兼容、R7 小尾巴清零、全量实窗验收与重新打包）**：已完成（升级 `electron/backup-service.ts` 至 `schemaVersion: 2`（`GlassNewsBackupV2`），纳入 `article_highlights` / `reading_progress` / `daily_briefings` 并保持 v1 向后兼容导入、URL/密钥脱敏、严格隔离 `credentials.enc` / `persist:reader-web` / `offline-media` 且恢复后自动重建 FTS5 检索索引；清零弹窗关闭动画期 `useDialogFocus` 焦点管理小尾巴；新增 `tests/r8-backup-v2.test.ts`；`pnpm typecheck`、`pnpm test`、`pnpm build`、`pnpm verify:r7`（8/8 实窗全绿，5 视图双分辨率 `[data-glass-host] ≤ 8`、静止与移鼠 WebGL2 绘制 = 0、Console/Page Errors = 0）及 `pnpm package:win`（NSIS 安装包 + Portable 便携版）全部通过）。
