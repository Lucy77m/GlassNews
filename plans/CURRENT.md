# 当前阶段状态 · Stage R7 施工中

> 2026-12-14 · Stage R7：Windows 正式桌面化、NSIS/Portable 打包、应用内检查更新与长期耐用性。
> 上一阶段 Stage R6 已收口并归档至 [R6 归档](archive/CURRENT_20261214-r6-accepted.md)。

## 阶段目标与冻结范围

- **核心目标**：在不破坏 Zero-AI First、亮色编辑大报、单视口 `[data-glass-host] ≤ 8` 与零 WebGL2 空闲绘制的前提下，将 GlassNews 从开发期桌面工程推进至 Windows 正式可分发、可长期日常耐用使用的桌面应用。
- **继续冻结**：`Swarm`（趋势推演）后端与 `src/mobile/` 继续冻结，严禁顺带重构；`src/app/App.tsx` 仅做最小接线，所有 R7 新增状态与逻辑抽离至独立模块/hooks。
- **MIT 协议防火墙**：本阶段仅允许新增 `electron-updater`（MIT），严禁混入 GPL/AGPL；严禁执行 `git push` 或删除 `.gn-backup/`。

## Wave 进度登记

- **Wave 0（Git 基线整理、账本同步与开源合规声明）**：已完成（本地基线提交 `5b92dc5`）。
- **Wave 1（Windows 桌面体验底盘、安全加固与设置契约扩展）**：已完成（`desktop`/`updates`/`storage` 设置契约扩展、2 MiB 脱敏轮转日志 `electron/logger.ts`、原子窗口几何记忆 `electron/window-state.ts`、单实例锁/托盘/关闭拦截 `electron/tray-service.ts`、打包态开机自启、主进程后台定时同步、渲染窗 CSP、Electron 45 剪贴板图片读取修复及桌面 IPC 接线；`pnpm typecheck`、`pnpm test`、`pnpm build` 均已通过）。
- **Wave 2（应用内「检查更新」引擎、代理穿透与 UI）**：已完成（接入 MIT 协议 `electron-updater@6.8.11`，新增 `electron/release-config.ts`、`electron/updater-service.ts`、`src/lib/use-app-updater.ts` 与 `tests/r7-updater.test.ts`，实现 10 态更新状态机、代理穿透 `autoUpdater.netSession.setProxy`、15s 启动静默检查、便携版仅查版本与安装前安全收口；在设置面板新增「桌面行为与启动」「版本与检查更新」分区并在侧栏设置按钮添加 6px 纯 CSS 轻提示点，0 新增 WebGL 宿主；`pnpm typecheck` 与 `pnpm test` 全绿）。
- **Wave 3（耐用性 A：SQLite v9 迁移、保留期清理与存储运维）**：已完成（在 `electron/backend/database.ts` 增加幂等事务迁移 v8 → v9 创建 `read_items` 表与 `idx_read_items_read_at` 索引，新增 `electron/backend/storage-maintenance.ts` 实现受保护实体自动收集、过期数据清理与手动 `PRAGMA wal_checkpoint(TRUNCATE); VACUUM;`、磁盘占用与表行数统计，接线 `storage:stats` / `storage:prune-now` IPC 及启动延迟/后台同步后轻量清理，在设置页新增「本地存储与保留期」区块（0 WebGL 宿主），补齐 `tests/r7-storage-retention.test.ts`；`pnpm typecheck`、`pnpm test`、`pnpm build` 全绿）。
- **Wave 4（耐用性 B：跨视图已读状态与 `J/K/O/S` 键盘刷流）**：已完成（新增 `src/lib/read-state-keys.ts`、`electron/backend/read-state.ts`、`src/lib/use-read-state.ts` 与 `src/lib/use-list-keyboard-nav.ts`，实现 URL 规范化（小写 host、去 hash 与追踪参数、去末尾斜杠）、SQLite `read_items` 持久化与 `read-state:*` IPC/跨平台适配、实时热点与平台频道双向已读联动、冷启动首条防误标、「仅看未读」防瞬移、`J/K/O/S` 键盘刷流与输入/IME/浮层守卫；在 `LiveWireRail.tsx`、`PulseView.tsx`、`ChannelsView.tsx` 与 `@layer gn-components` 落地柔和降墨已读态及「仅看未读 / 全部标已读 / 单条切换」（0 新增 WebGL 宿主），同步修正 `HelpGlossaryModal.tsx` 五视图与快捷键说明，补齐 `tests/r7-read-state-and-keys.test.ts`；`pnpm typecheck`、`pnpm test`、`pnpm build` 全绿）。
- **Wave 5（耐用性 C：本地全量工作台备份与 `.bak` 回滚恢复）**：待执行。
- **Wave 6（Windows NSIS + Portable 正式打包、文档同步与全量验收）**：待执行。
