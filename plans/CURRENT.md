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
- **Wave 2（应用内「检查更新」引擎、代理穿透与 UI）**：待执行。
- **Wave 3（耐用性 A：SQLite v9 迁移、保留期清理与存储运维）**：待执行。
- **Wave 4（耐用性 B：跨视图已读状态与 `J/K/O/S` 键盘刷流）**：待执行。
- **Wave 5（耐用性 C：本地全量工作台备份与 `.bak` 回滚恢复）**：待执行。
- **Wave 6（Windows NSIS + Portable 正式打包、文档同步与全量验收）**：待执行。
