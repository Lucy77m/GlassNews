# Stage R20 验收留证（Acceptance Report）

> 状态：**全部门禁 100% 通过（Phase 0 – Wave W7 完结，严格零发布）**。
> 基线：提交 `858498c`（Stage R19 收官，SQLite v18，33 MCP Tools / 5 Resources / 4 Prompts）；当前 SQLite v19，38 MCP Tools / 6 Resources / 5 Prompts。

## 1. 本地提交账本（`main`，严格零发布）

- `dea57c2` — Wave W0 基线 SHA-256 锁、R20 规格/brief/实施计划、2 篇 ADR、术语表与搜索源探针
- `1014869` — Wave W1 SQLite v19 schema、TTS/Search 凭据保险库隔离、Backup v4 `data.r20`、SettingsV1 扩展开关与迁移测试
- `285f3ed` — Wave W2 覆盖盲点引擎、Spotlight 视觉层、Zero-AI 本地证据引擎与可选证据绑定副驾驶后端
- `7041acb` — Wave W3 Selector 推导、声明式无脚本网页监测引擎、零 Key/BYOK 主题搜索源与同步/存储保护集成
- `0802751` — Wave W4 TTS 服务、大报语音调度、原貌网页内查找、R20 IPC/Preload 桥与可自定义热键
- `e1f0f2e` — Wave W5 多标签精读舱、听读条、副驾驶抽屉、覆盖盲点条、网页监测与搜索追踪设置 UI、四语 r20 i18n
- `c01916c` — Wave W6 MCP 38 Tools / 6 Resources / 5 Prompts、CLI 命令与 Skill 同步
- `2025a9a` — Wave W7 自审修复（P1/P2 闭环）与 R20 性能基准、E2E 套件
- 验收留证与入口文档刷新提交见 `git log --oneline -1`（`docs(r20): add acceptance report and refresh SPEC/CURRENT/AGENTS to Stage R20 baseline`）

## 2. 自动化门禁实测矩阵

| 门禁 | 命令 | 状态 | 实测数据 |
|---|---|---|---|
| TypeScript 检查 | `pnpm typecheck` | `PASS` | 0 errors |
| 四语 i18n 覆盖 | `pnpm verify:i18n` | `PASS` | 245 桌面活跃文件 0 hardcoded warnings |
| Agent Skill 同步 | `pnpm verify:skill-sync` | `PASS` | 38 tools / 6 resources / 5 prompts |
| 桌面 + CLI 构建 | `pnpm build` | `PASS` | main / preload / renderer / cli 全部通过 |
| React Doctor | `npx --yes react-doctor@0.9.23 . --yes` | `PASS` | exit 0, 0 errors, 122 warnings, Score 62/100 |
| 全量单测 | `pnpm test -- --maxWorkers=4` | `PASS` | 103 passed / 3 skipped (106 files), 753 passed / 18 skipped (771 tests), 0 failed |
| R17 回归 | `pnpm verify:r17` | `PASS` | 6 files, 33 tests |
| R18 回归 | `pnpm verify:r18` | `PASS` | 6 files, 19 tests |
| R19 回归 | `pnpm verify:r19` | `PASS` | 5 files, 15 tests |
| R20 套件 | `pnpm verify:r20` | `PASS` | 6 files, 31 passed / 1 skipped (32 tests) |
| R20 性能压测 | `pnpm benchmark:r20` | `PASS` | 10k topics / 100k sources / 1M obs / 500 rumors / 50 dossiers + 40 源监测议题 + 80 条列表：P95 `askLocalLibrary` 0.53ms(≤120) / `getTopicCoverage` 0.30ms(≤15) / `inferWebWatchSelectors` 5.44ms(≤30)；R18/R19 八项零回归（`listDossiers` 0.32ms / `buildDossierPacket` 2.33ms / `brief+citations` 1.46ms / `frontPage` 130.15ms / `rumors` 33.26ms / `provenance` 0.32ms / `difference` 0.11ms / `trends30d` 0.63ms），落盘 `artifacts/r20/benchmark-r20.json` |
| 信源实网探针 | `pnpm probe:sources --json` | `PASS` | 107/107 sources passed |
| R7 桌面实窗 | `pnpm verify:r7` | `PASS` | 8/8 passed (idle=0, mouse=0, hosts=4, errors=0) |
| R9 桌面实窗 | `pnpm verify:r9` | `PASS` | 8/8 passed (exit 0, errors=0) |
| R10 桌面实窗 | `pnpm verify:r10` | `PASS` | 14/14 passed (exit 0, errors=0) |
| Playwright E2E | `pnpm test:e2e` | `PASS` | 6/6 passed (39.4s, 含 `e2e/r20-experience-and-watches.spec.ts`) |
| Skill 隔离打包 | `GLASSNEWS_SKILL_OUTPUT_DIR=release/r20 pnpm package:skill` | `PASS` | `release/r20/glassnews-skill-0.1.1.zip` (12,372 bytes) |
| Windows 隔离打包 | `npx electron-builder --win nsis portable --publish never --config.directories.output=release/r20` | `PASS` | NSIS + Portable 输出至 `release/r20/` |
| 资源与许可证审计 | `node scripts/report-r11-resources.mjs release/r20` | `PASS` | direct 24 / packed 47 / unknown 0（0 未知）/ fonts 306 / cjkFonts 101 / licenses OFL-1.1, Apache-2.0, Python-2.0, ISC, MIT, BSD-2-Clause, BlueOak-1.0.0 |
| 打包态桌面实窗 | `GLASSNEWS_TEST_EXE=release/r20/win-unpacked/GlassNews.exe node scripts/verify-r9-desktop.mjs --packaged` | `PASS` | 3/3 passed (exit 0, SQLite v19, errors=0) |
| 便携版双轮实窗 | `pwsh.exe -NoProfile -File scripts/verify-r11-portable.ps1 -Package release/r20/GlassNews-Portable-0.1.1-x64.exe` | `PASS` | Round 1: SQLite 19, 289 sources, exit 0; Round 2: SQLite 19, 389 sources, exit 0; 两轮 `integrity:"ok"`, `retained:true` |

## 3. `release/r20/` 隔离产物清单与 SHA-256

| 产物 | 体积 | SHA-256 |
|---|---|---|
| `release/r20/GlassNews-Setup-0.1.1-x64.exe` | 138575015 bytes (132.15 MB) | `2387cb4e7cc95b70d8db9021ebafb92f5f104ae4fcd3925b6611b755b91c88ed` |
| `release/r20/GlassNews-Portable-0.1.1-x64.exe` | 124429445 bytes (118.66 MB) | `e580427b0ea2e2bec0c200d7791accd50cb0ad62a443a0caf25edecdac1d698e` |
| `release/r20/glassnews-skill-0.1.1.zip` | 12372 bytes (0.01 MB) | `e04c6b243fe4f8d3a2af23ef0cf166b64f2264317bb65f513affab4cf30d7d7a` |

> 另含 `GlassNews-Setup-0.1.1-x64.exe.blockmap`、`builder-debug.yml`、`latest.yml` 与 `win-unpacked/`。`release/r16..r19/` 既有产物哈希未变动。

## 4. 核心文件行数与基线校验

- 核心文件行数：
  - `electron/main.ts`: 347 / 350（0 增长，与 R19 收官 `858498c` 差异 0 行）
  - `electron/backend-service.ts`: 60 / 250（0 增长）
  - `src/app/App.tsx`: 291 / 450
  - `src/components/reader/ArticleReaderPane.tsx`: 488 / 500
  - `src/components/settings/sections/SourcesSection.tsx`: 289 / 420
  - `src/views/swarm/SwarmView.tsx`: 371 / 380
- `artifacts/r20/baseline-sha256.txt` 一致性：`PASS (367/367 matched)`
- `git diff -- src/mobile/` 为空：`PASS (empty)`
- `docs/assets/social-preview.miora` 未触碰：`True`（仍未跟踪）
- `plans/` 顶层仅两份文件：`CURRENT.md, SPEC.md`（另含既有 `archive/` 目录）

## 5. 全面审查修复摘要（Phase 1–4）

- **P1 修复**：
  - 原貌网页模式内 `Ctrl+F` 不再隐藏 `WebContentsView`：新增 `ReaderFindLayer.tsx` 统一本地/网页查找（`readerWeb.findInPage/stopFind/onFindResult`，`requestId` 单调过滤过期结果），移除 `effectiveWebViewSuppressed` 的 `findOpen` 条件并解除 `useArticleReaderTools` 对查找栏的强制关闭。
  - 修复 1180×760 窄栏下表头横向挤压导致实时流 `scroll.clientHeight=36`、列表空白：`LiveWireRail` header 改为纵向 `flex-col` 布局，`VirtualList.getVisibleRange` 增加 `Math.max(0, top)` 容错。
  - `search-watch-engine` 配额超限分支删除误清零 `daily_requests_used` 的写入，仅返回 `quota_exceeded`（额度按自然日自动复位）。
  - `BroadsheetAudioBar` 通过 `audio.configure(settings.reading.tts)` 同步 TTS 设置；`SearchWatchPanel` 补齐自定义搜索端点输入与保存（写 `sources.searchProviders.customSearchEndpoint` 并同步 `customSearchEnabled`）及四语 3 键。
  - `LiveWireRail` / `ChannelsView` 补齐 `Ctrl/Cmd+Click`、中键与行尾外链按钮的新标签打开通路（`openClusterInNewTab` / `handleOpenItemInNewTab`）。
- **P2 修复**：
  - `CopilotDrawer` 增加 `pt-[var(--gn-titlebar-h)]` 避开右上窗口控制区遮挡，并将 `setOpen` updater 内副作用移出以消除 React Doctor 错误（0 errors）。
  - 四语 `r20.ts` 清理文案卫生违规词（6 键），`CoverageBlindspotStrip` 字号回落到 `text-[12px]` 以过 Design Token 门禁。
  - 同步更新 `tests/desktop-search-interaction.test.ts`（inWebMode 查找保持开启的新语义）与 `tests/reader-clear-session.test.ts` 的 `readerWeb` 桩；`scripts/verify-r9-desktop.mjs` 文案更新为 SQLite v19。
- **W6 遗留修复**：对外安全字段 `requiresApiKey` 统一改名 `requiresUserKey`（避免被脱敏正则命中为 `••••`）；纯 Node CLI 通过 `url-safety.ts` / `r20-watch-rows.ts` 拆分与 `scripts/build-cli.mjs` 的 electron 空壳插件在无 Electron 环境离线运行（bundle 0 处 `from "electron"`）。
