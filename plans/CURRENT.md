# Stage R12 · 桌面发版前收尾、Windows 图标根治与全仓大扫除（已收口）

2026-12-15。基线 `0290011`，版本保持 `0.1.0`，`src/mobile/` 冻结，未推远端、未建 Tag、未发布。R11 的低优 P3 项（大模块拆分、剩余 React Doctor 非错误风格告警、30/90 天容量压测、四纸面全键盘焦点矩阵、正式签名与升级卸载矩阵）正式延后至 v0.1.x；R11 临时过程文档已吸收进 [R0–R11 历史总归档](archive/HISTORY_R0_R11.md)，`plans/` 顶层严格仅 `SPEC.md` 与 `CURRENT.md`。

## R12 完成摘要

- **Wave 0 · 账本先行**：切入 Stage R12，登记 R11 闭环边界与 v0.1.x 延后项（commit `5b6462f`）。
- **Wave 1A · Windows 任务栏图标根治与便携壳层**：新建 `electron/windows-shell.ts`，实现三态 AUMID（安装版 `com.glassnews.app` / 便携版 `com.glassnews.app.portable` / 开发态 `com.glassnews.app.dev`）、`applyWindowsWindowAppDetails` 与 `cleanupStaleTempStartMenuShortcut`；主窗/快捕窗绑定 AppDetails 与图标；便携版拒绝写入开机自启并从运行时能力中禁用；本机失效 `Start Menu\Programs\GlassNews.lnk`（目标 `%LOCALAPPDATA%\Temp\3NSzIWHeoGn7JF3n7JDbD7Mjo2z\GlassNews.exe`，目标不存在）已确认并清理（commit `d15b8b2`）。
- **Wave 1B · R11 高感知缺口与真实隐患**：`saveSource` 逐项语义比对返回诚实 `changed`，同步引擎按 `inserted/changed` 统计且仅变化写快照；跨专题研判状态隔离（`useEffect` 依赖修正）；访谈取消 `aborted` 与 `interview_failed_usage` 回读（复用 SQLite v13 表，不升 schema）；独立快捕窗先落盘、失败保留输入可重试、成功才通知主窗并清空；移除冷启动首批 200 后无上限全量预取与关注页全量变化读取，新增按需分页与 `ensureBackendCluster` 定向补载；`DualForkChart` 嵌套交互告警归零、`ArticleToolbar` 悬空 Promise 补 `.catch`（commit `3fbdeb8`）。
- **Wave 2 · 仓库清理与目录瘦身**：清理本地 `artifacts/`、`release/`、`.gn-backup/`、`.playwright-mcp/`、`dist-mobile/`（保留 `.workbuddy/` 与 `tests/` 全部既有/新增测试）；删除 `docs/acceptance/`、`docs/frontend-improvement-plan.md`、`docs/m1.5-workbench-plan.md`、`docs/design/r11-quality/`、零引用脚本与根目录孤立文件；`GLOSSARY` 与 R11 ADR 要点吸收进 `docs/system-architecture.md` 与总归档；信源锁表迁至 `tests/fixtures/sources-probe.json`；移除 `artifacts/r11/` 硬编码并让 `artifacts/` 成为纯本地忽略目录；16 份历史归档压缩为唯一 `plans/archive/HISTORY_R0_R11.md`（commit `b40a09d`）。顺带删除的 `vitest.verify.config.ts` 仅被同批删除的旧 verify 脚本引用，已无引用方。实测工作区体积由约 3.7 GB 降至约 1.2 GB（清理约 2.5 GB 本地积压）。
- **Wave 3 · 文档整合与 R13 铺轨**：`AGENTS.md` 与 `plans/SPEC.md` 整合为 v0.1.0 现行基线；刷新 `docs/DESIGN.md`、`docs/roadmap.md`、`docs/product-spec.md`、`docs/system-architecture.md` 等；双语 README 刷新并嵌入 3 张 1440×900 当前实窗截图（`docs/assets/screenshot-{realtime,channels,reader}.png`）；新增 `CHANGELOG.md`、`SECURITY.md`，补齐 `package.json` description/license/author/keywords；全仓 Markdown 相对链接 0 死链（commit `167798b`）。
- **Wave 4 · 门禁中暴露并修复的两个分页收敛配套问题**：`Ctrl+K` 命中首屏 200 条之外专题时按需拉取详情补入列表（`5902822`）；手工快捕专题优先排入首个专题分页，保证新采集议题立即可见（`a4a39d9`）；`DualForkChart` 交互告警最终归零（`e34c92e`）。后经 Phase 2 审查，`a4a39d9` 的「manual 全局置顶」已回退，改为 `ensureBackendCluster` 定向补入，保留 `heat_index` 原始排序。

## R12 后 Phase 1–3 审查修复（已实施，commit `cc69bf6`）

- **Phase 1 · P1 功能与数据正确性**：① 分页闭环——`useBackendSync` 用 `hasMore = items.length === limit && limit < BACKEND_CLUSTER_MAX_WINDOW` 与 `loadMoreBackendClusters` 增长判定，新增 `clustersRevision`/`commitClusters`，首屏不再因设置对象变化重置窗口；`ActiveViewRouter → PulseView / LiveWireRail` 与 `WatchlistView` 挂「加载更多专题」按钮；新增 `ensureBackendCluster(topicId)` 返回 `added/already/filtered/missing`，关注页对窗口外已跟踪专题自动补载，新建/写入专题后定向补入；② 关注页变化读取——`listBackendChanges(topicId?: string | string[])` 用 SQLite `json_each` 单次批量查询，`useTopicHistory(id, watchlist, watchedTopicIds, syncRevision)` 以 `clustersRevision` 为刷新信号，与关注页展示谓词（含 pinned/paused/resolved/closed 与过期暂停）对齐，空集合清空。
- **Phase 2 · P2 逻辑正确性与测试补齐**：访谈超时与用户取消分流（`provider_timeout` / `aborted`，`askSwarmInterview` 支持 `timeoutMs`）；`ensureBackendCluster` 状态枚举与命令面板 await；移除 `listBackendClusters` 的 manual 全局置顶；便携版启动清理旧自启项；`useDebateRunner` 复用 `mergeDebateRunsForTopic` 并补 hook/组件回归、快捕失败保留输入、`InterviewDrawer` 取消态与用量、`DualForkChart` 交互等测试，修正 Windows 路径字面量。新增 `tests/r12-phase2-regressions.test.ts`。
- **Phase 3 · P3 打磨、文档一致性与最终回归**：`capture:submit` 无可用主窗返回 `false` 且不隐藏快捕窗；`submitStandaloneCapture` 落盘后通知失败返回 `{ saved, notified:false }` 而不抛错，避免用户重试造成重复写入，快捕面板以独立 `role="status"` 提示「已保存但未通知」、清空输入，并在重新聚焦/关闭时清理残留错误；应用内快捕失败仅内联提示（`{ suppressToast: true }`），不再 toast + 内联双提示；`InterviewDrawer` 的 `canceling` 保持到提问 Promise settle（Phase 2 已改并由测试锁定）。同步 `docs/roadmap.md` / `docs/DESIGN.md` 的 R12 状态，补外部巡检豁免说明。新增 `tests/r12-phase3-capture-ipc.test.ts`、`tests/r12-phase3-polish.test.ts`。

## 顺序验收结果（最终代码）

| 门禁 | 结果 |
|---|---|
| `pnpm typecheck` | 通过（web + node 双工程 0 错） |
| `pnpm test` | 53 测试文件 / 428 用例全部通过（约 3.7–4.6 s） |
| `pnpm build` | 通过（main / preload / renderer 构建成功） |
| `pnpm verify:r11` | r11 专项 2 文件 35 用例通过 + Playwright 独立桌面 E2E 1 passed（约 5.7 s） |
| `pnpm verify:desktop` | 合计 23 项 / 失败 0 项（五视图双尺寸光学：宿主最多 5、静止/移鼠 0 绘制；滑轨/报摊/GitHub/免费直译/追踪/诊断/控制台 0 错误） |
| `pnpm verify:r7` | 8/8 PASS（单实例重复进程 `dupExitCode=0`；注：本机终端继承 `ELECTRON_RUN_AS_NODE=1`，需在子进程环境清除后再跑该脚本） |
| `pnpm verify:r9` | 8/8 PASS（隔离桌面、双尺寸光学、信源体检、重算、`Ctrl+K` 检索离线样文、目录与划词高亮、晨报快捷键、控制台 0 错误/退出码 0） |
| `pnpm verify:r10` | 14/14 PASS（流式基准、双尺寸推演零绘制、回测叠画、分叉、中止保留、预算截断、访谈持久化、Markdown 导出、模型提示、控制台 0 错误） |
| React Doctor 0.9.23 | **0 错误**，196 条告警（较 R11 的 199 条减少 3 条；`DualForkChart` 嵌套交互与 `ArticleToolbar` 悬空 Promise 告警均已归零；剩余非错误风格告警按红线延后 v0.1.x） |
| `node scripts/probe-sources.mjs --json` | 89/89 通过（启用源 56/56 通过，无失败源，约 2 min 内） |
| `pnpm package:win` | 通过，唯一最终产物落在 `release/`：`GlassNews-Setup-0.1.0-x64.exe`（127 MB）、`GlassNews-Portable-0.1.0-x64.exe`（114 MB）、`GlassNews-Setup-0.1.0-x64.exe.blockmap`、`builder-debug.yml`、`win-unpacked/` |
| `node scripts/report-r11-resources.mjs release` | 通过：直接依赖 23、打包清单 47、未知许可证 0、woff2 字体 208；许可集合 OFL-1.1 / Apache-2.0 / Python-2.0 / ISC / MIT / BSD-2-Clause / BlueOak-1.0.0；报告写入 `artifacts/reports/dependency-notices-report.json` |
| 打包态 R9 + E2E | `verify-r9-desktop.mjs --packaged` 3/3 PASS（SQLite v13、渲染器加载、控制台 0 错误/退出码 0）；`pnpm test:e2e` 1 passed（9.0 s，打包态 `GLASSNEWS_TEST_EXE` 隔离运行） |
| Portable 验收 | `verify-r11-portable.ps1 -Package release/GlassNews-Portable-0.1.0-x64.exe` 两轮 PASS：SQLite v13，运行源 161 / 395 条，完整性 `ok`，正常退出码 0，首轮记录二轮保留；报告写入 `artifacts/reports/packaged-report.json` |
| 工作台巡检 | GlassNews：`plans` 顶层文件数 2（OK），自身 0 告警；GlassNews Website：OK。全工作台脚本文本另对非本仓库的「外部独立仓库」报 1 条历史 `PLANS_OVERFLOW`（4 个规划文件），属外部项目告警，已由维护者知悉并另行处理，不计入 GlassNews 门禁；未触碰该外部目录 |
| 仓库卫生 | `git diff --stat 0290011 -- src/mobile/` 为空；`plans/` 顶层仅 2 份、`plans/archive/` 仅 `.gitkeep` + `HISTORY_R0_R11.md`；`tests/*.test.ts` 53 份全部保留；`.workbuddy/` 完整保留；`artifacts/` 仅 7.8 MB 测试报告/日志，无重型试包副本；全仓 Markdown 相对链接 0 死链 |

### R12 后 Phase 3 最终顺序门禁（当前工作区代码，新包）

| 门禁 | 结果 |
|---|---|
| `pnpm typecheck` | 通过（web + node 双工程 0 错） |
| `pnpm test` | 56 测试文件 / 447 用例全部通过（新增 Phase 2/3 回归 12 用例） |
| `pnpm build` | 通过（main / preload / renderer 构建成功） |
| `pnpm verify:r11` | 专项 2 文件 35 用例 + Playwright 独立桌面 E2E 1 passed |
| `pnpm verify:desktop` | 合计 23 项 / 失败 0 项；首轮曾因 GitHub 榜单真实请求 10 秒超时中断，原样重跑通过，未改断言 |
| `pnpm verify:r7` | 8/8 PASS |
| `pnpm verify:r9` | 8/8 PASS |
| `pnpm verify:r10` | 14/14 PASS（脚本改为通过真实快捕 UI 写入新专题；重载后先走关注页触发定向补载，以适配已移除的 manual 全局置顶排序） |
| React Doctor 0.9.23 | **0 错误**，197 条告警（Score 61；较 R12 多 1 条非错误级 `no-giant-component` 告警，按红线延后 v0.1.x） |
| `pnpm probe:sources --json` | 89/89 通过（启用源 56/56 通过） |
| `pnpm package:win` | 通过，`release/` 双包重新出包（未签名、`--publish never`） |
| `node scripts/report-r11-resources.mjs release` | 直接依赖 23、打包清单 47、未知许可证 0、woff2 208 |
| 打包态 `verify-r9-desktop.mjs --packaged` | 3/3 PASS（SQLite v13、渲染器加载、控制台 0 错误/退出码 0） |
| 打包态 `pnpm test:e2e` | 1 passed（`GLASSNEWS_TEST_EXE` 指向 `release/win-unpacked/GlassNews.exe`） |
| `verify-r11-portable.ps1` | 两轮 PASS：SQLite v13，运行源 71 / 211，完整性 `ok`，退出码 0；脚本须由 pwsh 7 执行（Windows PowerShell 5.1 会把 node 警告当终止错误） |
| 工作台巡检 | GlassNews 0 告警、`plans` 顶层 2 份；外部「外部独立仓库」1 条历史 `PLANS_OVERFLOW` 已按上方豁免说明处理 |
| 仓库卫生 | `git diff --stat -- src/mobile/` 为空；项目 Markdown 117 条相对链接 0 死链（`.agents/skills/` 内 3 条非项目文档链接不计入）；`electron/main.ts` 349 行 |

### 最终产物 SHA-256

| 产物 | 大小 | SHA-256 |
|---|---:|---|
| `release/GlassNews-Setup-0.1.0-x64.exe` | 127 MB | `1d4c5fcbfd8176c9a004ab4d2804072ca1dff2c449ade3eab6b02a9077ad3df2` |
| `release/GlassNews-Portable-0.1.0-x64.exe` | 114 MB | `1ab66d62069c3bf88865077c32df4abab8c8841d5cbed96688fd22bcf7234b62` |

## R13 发布前待办（R12 未填，留待 R13）

1. 在 `package.json` 填入 `repository` / `homepage` / `bugs`；在 `SECURITY.md` 填入真实安全反馈链接。
2. 在 `electron/release-config.ts`、`electron-builder.yml`（publish provider）与 README 绑定正式 GitHub 仓库 URL 与更新通道；保持本地未配置时仍为 `unconfigured`。
3. 按需配置代码签名证书并执行正式签名与 Release 上传；更新 `CHANGELOG.md` 正式版本号/日期。
4. 首次真实 GitHub Release 前由维护者复核 `THIRD_PARTY_NOTICES.md` 与 `release/` 校验值。

## 5 分钟手工点验清单（交由用户实机验收）

1. **确认坏快捷方式已清理**：检查 `%APPDATA%\Microsoft\Windows\Start Menu\Programs\GlassNews.lnk` 已不存在（本机验证时已删除）。
2. **便携版任务栏图标回归**：双击 `release\GlassNews-Portable-0.1.0-x64.exe`，确认任务栏与托盘图标为正常彩色 GlassNews 图标（非白纸）；点击右上角 `×` 观察最小化到托盘提示通知 → 右键托盘「退出 GlassNews」→ 第二次双击打开，确认任务栏图标仍正常且开始菜单未再生成指向 `%TEMP%` 的坏 `.lnk`。
3. **便携版设置边界**：进入「设置 → 外观与桌面行为」，确认「开机自启」被禁用并提示便携版不支持、请使用正式安装版。
4. **NSIS 安装/运行/卸载**：双击 `release\GlassNews-Setup-0.1.0-x64.exe` 完成每用户非提权安装；确认桌面/开始菜单快捷方式与任务栏、托盘图标正常清晰；打开应用测试实时热点真刷新、`Ctrl+Shift+G` 快捕窗（可故意断网测试失败保留输入重试）、`Ctrl+K` 搜索与正文阅读。
5. **卸载残留确认**：在 Windows「已安装的应用」卸载 GlassNews，确认程序与快捷方式清理干净，用户数据目录保留（`deleteAppDataOnUninstall: false`）。
