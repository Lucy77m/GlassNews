# 当前阶段状态 · Stage R7 已收口

> 2026-12-14 · Stage R7：Windows 正式桌面化、NSIS/Portable 打包、应用内检查更新与长期耐用性（全 6 Wave 已完成并通过实窗与打包冒烟验收）。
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
- **Wave 5（耐用性 C：本地全量工作台备份与 `.bak` 回滚恢复）**：已完成（新建 `electron/backup-service.ts`，定义不含密钥的单文件 JSON 格式 `GlassNewsBackupV1`（`format: 'glassnews-backup'`、`schemaVersion: 1`），递归剥离所有密钥字段与 Token 字符串且绝不读取 `credentials.enc` 或 `persist:reader-web` Cookie；打包导出 `settings`、`workspace`、`feeds`、`debate_runs`、`github_tracked_repos`、`github_repo_snapshots`、`read_items`；导入严格限制 `≤ 50 MiB` 与 schema 校验（不合法零写入），恢复前执行 `PRAGMA wal_checkpoint(TRUNCATE)` 并将当前 `settings.json` / `workspace.json` / `glassnews.db` 备份至 `userData/backups/pre-restore-<timestamp>/*.bak`，事务写库并原子写文件，中途失败自动从 `.bak` 快照回滚；接线原生文件对话框与 `backup:export-file` / `backup:import-file` IPC，在 `OpticsDiagnosticsSection.tsx` 升级「配置备份与恢复」区新增「全量工作台备份与恢复」（0 新增 WebGL 宿主，带不含密钥说明、二次确认与恢复后一键重载），补齐 `tests/r7-backup-restore.test.ts`；`pnpm typecheck`、`pnpm test`、`pnpm build` 全绿）。
- **Wave 6（Windows NSIS + Portable 正式打包、文档同步与全量验收）**：已完成。
  - 打包配置：`pnpm-workspace.yaml` 启用 `nodeLinker: hoisted` 并锁定 `electron-winstaller: false` 与 `@electron/get@^3.0.0 -> 3.1.0`；新增 `electron-builder.yml`（`appId: com.glassnews.app`、`productName: GlassNews`、`asar: true`、`extraResources` 携带 `build/icon.ico` 与 `build/icon.png`、非提权每用户 NSIS 安装包 + Portable 便携版）；`package.json` 新增 `verify:r7`、`package:win:dir`、`package:win`。
  - 测试与实窗验收：新增 `tests/r7-window-and-desktop.test.ts` 与 `scripts/verify-r7-desktop.mjs`；`pnpm typecheck`、`pnpm test`、`pnpm build` 全绿；`pnpm verify:r7` 8/8 全绿（覆盖隔离 `userData`、Loopback `v9.9.9` 更新发现与边栏提示点、SQLite v9 存储统计、冷启动首条未读、`J/K` 键盘刷流与「仅看未读」防瞬移、1440×900 & 1180×760 全五视图 `[data-glass-host] ≤ 8` 与 `idle=0 / mouse=0` 零空转、诊断日志落盘、窗口几何重启恢复与单实例锁拦截、0 Console/Page Error）；`pnpm verify:desktop` 22/23 通过（仅 `平台与频道 · 1440×900` 首次入页正文拉取完成瞬间出现 1 帧绘制，`mouseDraws=0`，`1180×760` 全部 `0/0`）。
  - 正式产物与解包冒烟：`release/win-unpacked/GlassNews.exe` 独立 `--user-data-dir` 冒烟通过（`isPackaged: true`、`glassnews.db` 与 `logs/main.log` 正常落盘、0 报错）；已产出 `release/GlassNews-Setup-0.1.0-x64.exe`（127 MB / 132,878,985 B）、`release/GlassNews-Setup-0.1.0-x64.exe.blockmap`（136 KB）与 `release/GlassNews-Portable-0.1.0-x64.exe`（114 MB / 119,376,949 B）。
  - 文档与巡检：同步 `README.md`、`README.en.md`、`docs/roadmap.md`、`plans/SPEC.md`、`AGENTS.md` 与 `plans/CURRENT.md`；`sweep-workbench.ps1` 确认 GlassNews `plans/` 顶层 2 份文件、`[OK]` 零告警。
