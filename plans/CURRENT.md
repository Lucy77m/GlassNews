# Stage R12 · 桌面发版前收尾、Windows 图标根治与全仓大扫除

2026-12-15。R11 核心修复已落地（SQLite v13、关联证据备份 v4、快捕身份统一、增量 FTS、渲染分包与 Windows 隔离打包；418 项单测全绿、89/89 信源通过、React Doctor 0 错误），但 R11 的低优 P3 项（大模块拆分、180+ 风格告警、30/90 天容量压测、四纸面全键盘焦点矩阵）正式转入 v0.1.x 跟踪。当前基线 `0290011`，版本保持 `0.1.0`，`src/mobile/` 冻结，不推远端、不建 Tag、不发布。

## R12 Wave 目标与门禁

- **Wave 0 · 账本先行**：切入 Stage R12，写清 R11 最终闭环边界与 v0.1.x 延后项。
- **Wave 1A · Windows 图标根治与便携壳层**：`electron/windows-shell.ts` 三态 AUMID（安装版 `com.glassnews.app` / 便携版 `com.glassnews.app.portable` / 开发态 `com.glassnews.app.dev`）、`applyWindowsWindowAppDetails`、`cleanupStaleTempStartMenuShortcut`；便携版禁用开机自启；快捕窗图标与 AppDetails；清理本机失效 `%TEMP%` 快捷方式。
- **Wave 1B · R11 高感知缺口**：`saveSource` 诚实 `changed` 统计与同步计数；跨专题后台研判隔离；访谈取消（`aborted`）与失败用量回读（复用 `interview_failed_usage`，不升 schema）；快捕独立窗失败可重试不丢输入；移除大库全量预取与关注页全量变化读取；`DualForkChart` 嵌套交互与 `ArticleToolbar` 悬空 Promise 修复。
- **Wave 2 · 仓库清理**：清空 `artifacts/`、`release/`、`.gn-backup/`、`.playwright-mcp/`、`dist-mobile/`（保留 `.workbuddy/` 与 `tests/` 全部 52 个单测文件）；删除历史遗留文档/零引用脚本；信源锁表迁至 `tests/fixtures/sources-probe.json`；去 `artifacts/r11/` 硬编码；`plans/archive/` 压缩为唯一 `HISTORY_R0_R11.md`。
- **Wave 3 · 文档整合与 R13 铺轨**：整合 `AGENTS.md` / `plans/SPEC.md` 为 v0.1.0 现行基线；刷新核心文档、双语 README 与实窗截图；新增 `CHANGELOG.md`、`SECURITY.md` 与 `package.json` 开源元数据（远端 URL 留待 R13）。
- **Wave 4 · 全量门禁复验与最终出包**：顺序执行 `typecheck` / `test` / `build` / `verify:r11` / `verify:desktop` / `verify:r7` / `verify:r9` / `verify:r10` / React Doctor / `probe:sources` / `package:win` / `report-r11-resources` / 打包态隔离验收 / Portable 验收 / 工作台巡检 / `src/mobile/` 零 diff；最终产物仅保留于 `release/`。

## 冻结红线

Zero-AI First、MIT 协议防火墙、亮色编辑大报（不做暗黑模式）、Tailwind v4 `@layer` 隔离、`[data-glass-host] ≤ 8` 且静止与非玻璃区移鼠 WebGL2 绘制 = 0（不放宽既有断言）、SQLite v13、备份 v4、应用版本 `0.1.0`、原 IPC 兼容、不扩默认源池、不调用真实付费模型、`electron/release-config.ts` 保持 `unconfigured`、`git diff -- src/mobile/` 为空、核心文件行数上限（`electron/main.ts ≤ 350` 等）。

R11 临时过程文档与归档将在 Wave 2 吸收进 `plans/archive/HISTORY_R0_R11.md` 后删除。
