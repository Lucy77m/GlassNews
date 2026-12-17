# Stage R21 验收留证（Acceptance Report）

> 状态：**全部门禁 100% 通过（Phase 0 – Wave W8 完结，严格零发布）**。
> 基线：提交 `ea8060a`（Stage R20 收官，SQLite v19，Backup v4，38 MCP Tools / 6 Resources / 5 Prompts）；当前 SQLite **v20**，**43 MCP Tools / 7 Resources / 6 Prompts**，应用版本 `0.1.1` 开发态，Backup 保持 v4（可选 `data.r21`）。

## 1. 本地提交账本（`main`，严格零发布）

- `05ab9f8` — Wave W0 基线 SHA-256 锁（`artifacts/r21/baseline-sha256.txt`）、R21 规格/brief/实施计划、2 篇 ADR、术语表扩展
- `ae3d52f` — Wave W1 SQLite v20 schema、4 类受保护保险库键、Backup v4 `data.r21`、SettingsV1 可选扩展与迁移测试
- `4152e4d` — Wave W2 OPML 2.0 嵌套文件夹树、FreshRSS（Google Reader API）/ Miniflux v1 双向同步与 outbox 重放
- `3cb16b7` — Wave W3 Local-First 跨设备同步引擎（scrypt + AES-256-GCM、字段级 LWW + 墓碑、分设备文件夹同步、纯 TS WebDAV 乐观锁）
- `ee5ac51` — Wave W4 7 天周报、大报 HTML/PDF、纯 TS SMTP、24h 时段调度、播客附件白名单、本地阅读统计、批量整理、SQLite 体检与 R21 IPC
- `fdfc21c` — Wave W5 播客直通听读条、单文/晨报/周报导出动作、批量整理与阅读统计 UI、24h 时间轴/SMTP/同步/体检设置面板与四语 `r21.ts`
- `95ea10a` — Wave W6 Zero-AI 聚类通用特征升级、辟谣语境修复、可选 Embedding 重排层、MCP 43 Tools / 7 Resources / 6 Prompts 与 Skill 同步
- `475f65d` — Wave W7 9 个超长非玻璃核心文件拆分、React Doctor 安全/无障碍告警清零（Score 86/100）
- Wave W8 最终提交（性能压测、E2E、5×4 视觉矩阵、自审修复、`release/r21/` 隔离打包与验收留证）见 `git log --oneline -1`。

## 2. 自动化门禁实测矩阵

| 门禁 | 命令 | 状态 | 实测数据 |
|---|---|---|---|
| TypeScript 检查 | `pnpm typecheck` | `PASS` | web + node 双工程 0 errors |
| 四语 i18n 覆盖 | `pnpm verify:i18n` | `PASS` | 292 活跃桌面文件，0 hardcoded warnings；`zh-CN/en-US/ja-JP/ko-KR` 键集等价 |
| Agent Skill 同步 | `pnpm verify:skill-sync` | `PASS` | `skill docs in sync (43 tools / 7 resources / 6 prompts)` |
| 桌面 + CLI 构建 | `pnpm build` | `PASS` | main / preload / renderer / `out/cli/glassnews.mjs` 构建成功 |
| React Doctor | `npx --yes react-doctor@0.9.23 . --yes` | `PASS` | **0 errors · 0 security warnings · 0 accessibility warnings**，97 warnings（均为非阻塞风格/复杂度告警，详见 §5），**Score 86/100（Great）** |
| 全量单测 | `pnpm test` | `PASS` | 109 passed / 3 skipped（112 files），785 passed / 19 skipped（804 tests），0 failed |
| R17 回归 | `pnpm verify:r17` | `PASS` | 6 files / 33 tests |
| R18 回归 | `pnpm verify:r18` | `PASS` | 6 files / 19 tests |
| R18 质量门禁 | `pnpm verify:r18:quality` | `PASS` | 冻结 600 对验证集 SHA-256 完好；changes 315 对 P=100% / R=100% PASS；聚合如实 `WARN_NOT_MET`（详见 §4） |
| R19 回归 | `pnpm verify:r19` | `PASS` | 5 files / 15 tests |
| R20 回归 | `pnpm verify:r20` | `PASS` | 6 files / 31 passed + 1 skipped |
| R21 套件 | `pnpm verify:r21` | `PASS` | 6 files / 32 passed + 1 skipped（覆盖 v20 迁移、OPML/双向同步、Local-First 同步、周报/SMTP/音频/整理/统计/体检、聚类与 MCP、性能冒烟） |
| R21 性能压测 | `pnpm benchmark:r21` | `PASS` | 15 项预算全部达标（R18/R19/R20 既有 11 项零回归 + 新增 4 项），详见 §3；落盘 `artifacts/r21/benchmark-r21.json` |
| 信源实网探针 | `pnpm probe:sources --json` | `PASS` | **107/107** 源通过，0 失败；落盘 `artifacts/r21/probe-sources.json` |
| R6/R20 桌面验收 | `pnpm verify:desktop` | `PASS` | 26/26 checks ok（双尺寸 5 视图光学 + 暖炭纸面抽检 + README 双语 + Console/Page 0 错误） |
| R7 桌面实窗 | `pnpm verify:r7` | `PASS` | 8/8 passed（idle=0, mouse=0, hosts=4, errors=0） |
| R9 桌面实窗 | `pnpm verify:r9` | `PASS` | 8/8 passed（exit 0, errors=0） |
| R10 桌面实窗 | `pnpm verify:r10` | `PASS` | 14/14 passed（exit 0, errors=0） |
| 5 纸面 × 4 语 × 双尺寸视觉矩阵 | `node scripts/verify-r21-visual-matrix.mjs` | `PASS` | **40/40** 组合通过：0 横向溢出、0 控制台/页面错误、`[data-glass-host]=4 ≤ 8`、静止与非玻璃区移鼠 WebGL2 绘制均为 0；落盘 `artifacts/r21/visual-matrix.json` |
| 全量 Playwright E2E | `pnpm test:e2e` | `PASS` | **7/7 passed**（49.5s，含新增 `e2e/r21-ecosystem-and-polish.spec.ts`：OPML 嵌套导入、播客条与断点、批量标已读、阅读统计、周报与大报 HTML、文件夹同步往返、SQLite 体检、宿主 ≤ 8） |
| Skill 隔离打包 | `GLASSNEWS_SKILL_OUTPUT_DIR=release/r21 pnpm package:skill` | `PASS` | `release/r21/glassnews-skill-0.1.1.zip`（13,605 bytes） |
| Windows 隔离打包 | `npx electron-builder --win nsis portable --publish never --config.directories.output=release/r21` | `PASS` | NSIS + Portable 仅输出至 `release/r21/` |
| 资源与许可证审计 | `node scripts/report-r11-resources.mjs release/r21` | `PASS` | direct 24 / packed 47 / unknown **0**；fonts 306 / cjkFonts 101；licenses OFL-1.1, Apache-2.0, Python-2.0, ISC, MIT, BSD-2-Clause, BlueOak-1.0.0 |
| 打包态实窗 | `GLASSNEWS_TEST_EXE=release/r21/win-unpacked/GlassNews.exe node scripts/verify-r9-desktop.mjs --packaged` | `PASS` | 3/3 passed（SQLite v20，errors=0） |
| 便携版双轮实窗 | `pwsh.exe -NoProfile -File scripts/verify-r11-portable.ps1 -Package release/r21/GlassNews-Portable-0.1.1-x64.exe` | `PASS` | Round 1: SQLite 20, sources 160, integrity `ok`, retained `true`, exit 0；Round 2: SQLite 20, sources 190, integrity `ok`, retained `true`, exit 0 |

## 3. R21 性能基准明细（`artifacts/r21/benchmark-r21.json`）

环境：AMD Ryzen 7 9700X 8-Core；数据集：10,000 topics / 100,000 sources / 1,000,000 observations / 500 rumor / 50 dossiers / 40 源监测议题 / 80 条列表 / 2,000 同步实体 + 200 墓碑。

| 指标 | P95 实测 | 预算 |
|---|---|---|
| `generateWeeklyReview`（新增） | 42.74 ms | ≤ 180 ms |
| `computeLocalReadingStats`（新增） | 40.00 ms | ≤ 80 ms |
| `mergeLocalSyncEnvelope`（新增，2000 实体 + 200 墓碑） | 1.27 ms | ≤ 60 ms |
| `renderStandaloneBroadsheetHtml`（新增） | 0.15 ms | ≤ 40 ms |
| `askLocalLibrary`（R20） | 0.53 ms | ≤ 120 ms |
| `getTopicCoverage`（R20） | 0.20 ms | ≤ 15 ms |
| `inferWebWatchSelectors`（R20） | 4.31 ms | ≤ 30 ms |
| `listDossiers`（R19 零回归） | 0.32 ms | ≤ 100 ms |
| `buildDossierPacket`（R19 零回归） | 2.60 ms | ≤ 120 ms |
| `buildCreatorBrief + citations`（R19 零回归） | 1.14 ms | ≤ 50 ms |
| `buildFrontPageOverview`（R18 零回归） | 145.72 ms | ≤ 150 ms |
| `listRumorTopics`（R18 零回归） | 26.20 ms | ≤ 150 ms |
| `buildTopicProvenancePacket`（R18 零回归） | 0.41 ms | ≤ 100 ms |
| `getReportDifferenceById`（R18 零回归） | 0.16 ms | ≤ 100 ms |
| 30 天 `getTrendSeries`（R18 零回归） | 0.63 ms | ≤ 300 ms |

`passed: true`。

## 4. 聚类双轨如实账本（零作弊）

- 冻结验证集 `tests/fixtures/r17-corpus/aggregation-pairs.json` 当前 SHA-256 = `8c67c6b7e0a7ac5374aa06bd361d661f739381b466364d20b38613a88677ba27`，与 W0 基线锁一致，**只读未改动**。
- **Zero-AI 词法聚类（默认，免 Key）**：如实标记 `WARN_NOT_MET`（97% P / 90% R 门槛未放宽）。
  - `tuning`（128 对）：P=93.55% / R=96.67% / F1=95.08%（TP 29, FP 2, FN 1, TN 96）。
  - 冻结 `validation`（600 对）：P=88.24% / R=78.57% / F1=83.12%（TP 165, FP 22, FN 45, TN 368）。
  - 调参仅基于 `tuning` 集与通用 IR/语言学特征（IDF 先验、通用事件动作谓词规范化、跨语种实体/机构别名扩充、泛实体低特征收紧），未接触或特化冻结验证集。
- **变化验证集（315 对）**：`PASS`，P=100% / R=100%（TP 115, FP 0, FN 0, TN 200）；其中 `rumor_to_debunked` 25/25（召回 100%，满足 ≥92%），`hard_neg_dual_status` 45 对 TN=45 / FP=0，`hard_neg_reprint` 60/60、`hard_neg_model_year` 50/50、`hard_neg_marketing` 45/45 均无 FP。
- **可选语义向量重排层**：默认关闭（`byok.embeddingRerank.enabled=false`）；仅对 `0.14 ≤ lexical < 0.36` 边界对触发；支持 Ollama `/api/embed` 与 OpenAI `/v1/embeddings`，结果按文本哈希缓存 `text_embeddings_cache`，8s 超时自动回退词法分；**真实外部 Embedding 提供方实测评测：`NOT_RUN`**（验收未配置真实模型，仅通过 Mock 端点单测覆盖缓存/超时/回退）。
- 完整报告：`artifacts/r21/quality-report.json`（含 `zeroAiHonesty` 与 `optionalEmbeddingRerank` 状态）。

## 5. React Doctor 前后对比与 9 文件拆分

### 5.1 React Doctor

| 阶段 | Errors | Security | Accessibility | Warnings | Score |
|---|---|---|---|---|---|
| R21 开工基线（`react-doctor-before`） | 0 | 2 | 27 | 275（合计 304 issues） | 63 / 100 |
| W7 拆分与清偿后（最终 `react-doctor-final.json`） | **0** | **0** | **0** | 97（88 Maintainability / 3 Bugs / 6 Performance） | **86 / 100（Great）** |

剩余 97 条均为非阻塞风格/复杂度告警（56 条组件控制流复杂度 + 26 条大组件 + 6 条 only-export-components + 9 条位于严禁修改的 `src/components/liquid-glass/` 的样式/性能提示）；无 error、无 security、无 accessibility。`src/components/liquid-glass/` 在整个 R21 期间 0 行改动。

### 5.2 9 个核心文件拆分前后行数

| 文件 | 拆分前 | 拆分后门面 | 抽出门控模块 |
|---|---|---|---|
| `electron/backup-service.ts` | 2266 | **138** | `backup-{types,sanitize,export,import}.ts` |
| `electron/mcp/core-service.ts` | 1597 | **288** | `electron/mcp/handlers/{shared,topics,watches,dossiers,automation,sync}.ts` |
| `electron/backend/article-reader.ts` | 1301 | **345** | `article-{extractor,blocks,cache-store}.ts` |
| `src/views/ledger/LedgerView.tsx` | 1012 | **354** | `Ledger{Model,ListPane,DetailRail,Parts,StatsHeader,VerifyForm}.tsx` |
| `src/components/settings/sections/ByokSection.tsx` | 989 | **37** | `byok/{useProviderListController,ProviderListSection,ProviderRowCard,ProviderAddForm,SlotSettingsSection,TranslationEngineSection}.tsx` |
| `src/components/settings/sections/ReadingExportSection.tsx` | 942 | **18** | `reading-export/{ReadingDefaults,Translation,Vault,BriefingReminders,ExportDefaults}Section.tsx` |
| `src/views/watchlist/WatchlistView.tsx` | 922 | **311** | `WatchlistRail/TrackedTopicDetail/SavedArticlePane/useWatchlistController/watchlist-*` |
| `src/components/settings/sections/OpticsDiagnosticsSection.tsx` | 839 | **67** | `optics/{DiagnosticsInfo,StorageMaintenance,BackupRestore,Motion,Updates,DangerZone}Section.tsx` |
| `src/components/modals/CommandPaletteModal.tsx` | 838 | **364** | `PaletteResultsList.tsx`、`usePaletteCommandItems.ts` |

## 6. `release/r21/` 隔离产物与 SHA-256

| 产物 | 体积 | SHA-256 |
|---|---|---|
| `release/r21/GlassNews-Setup-0.1.1-x64.exe` | 138,658,277 bytes（132.23 MB） | `f6f28aedb54da7ed2612cd3fa8edd933fc358bce3067789063ff866c518c2958` |
| `release/r21/GlassNews-Portable-0.1.1-x64.exe` | 124,502,183 bytes（118.73 MB） | `32209ecc8cc6f73f1c11a833228cd0a24e390ac99d22a24ed35c6ec7bb7d2496` |
| `release/r21/glassnews-skill-0.1.1.zip` | 13,605 bytes（0.01 MB） | `7ebc14ffebf2007aff0378812041ec23caef849731ab1c7d53228d53d5d60d8c` |
| `release/r21/GlassNews-Setup-0.1.1-x64.exe.blockmap` | 145,671 bytes | `40f65c80f81ea1be168598cec99f1c93fe448f0d45047d1cd5e635fb3712aa5c` |
| `release/r21/builder-debug.yml` | 6,566 bytes | `455bbfda19da4e4fd6356303146626b8d22e7be2514fa48b33638c6e30d7ee9` |
| `release/r21/latest.yml` | 355 bytes | `3e66d4b6f0911a88ad49f446b9b47e403709a2107ade708c0cbc18d98912128d` |
| `release/r21/win-unpacked/GlassNews.exe` | 251,112,960 bytes（239.48 MB） | `6ad42f2d8c91fb9b1e4de5c6408a7b365f3be9c7e790f6dcacdeef4e79efc9e6` |

另含 `win-unpacked/` 完整目录。`release/r16..r20/` 既有产物哈希在基线校验中全部未变动。

## 7. 核心文件行数、基线校验与仓库卫生

- 核心文件行数（全部 ≤ 上限）：
  - `electron/main.ts`: **347 / 350**（相较 R20 基线 0 行增长）
  - `electron/backend-service.ts`: **60 / 250**
  - `src/app/App.tsx`: **291 / 450**
  - `src/components/reader/ArticleReaderPane.tsx`: **488 / 500**
  - `src/components/settings/sections/SourcesSection.tsx`: **300 / 420**
  - `src/views/swarm/SwarmView.tsx`: **375 / 380**
- `artifacts/r21/baseline-sha256.txt` 校验：`sha256sum -c` 464/468 matched；未匹配 4 项均为 R21 计划内演进文件：`electron/backend/database.ts`（接入 v20 迁移与自愈）、`package.json`（新增 `verify:r21` / `benchmark:r21` 等）、`src/settings/{schema,defaults}.ts`（R21 带默认值可选字段）。其余全部 464 项（含 `release/r16..r20/` 全部既有产物、冻结验证集 `clustering-golden.json` / `aggregation-pairs.json` / `change-pairs.json` / `sources-probe.json`、`electron/main.ts`、`backend-service.ts`、`r20-schema.ts`、`r20.ts`）均字节一致。
- `git diff -- src/mobile/`：空；`git diff ea8060a..HEAD -- src/components/liquid-glass/`：0 行。
- `plans/` 顶层仅 `CURRENT.md` 与 `SPEC.md`；`plans/archive/` 未变。
- 未跟踪文件 `docs/assets/social-preview.miora` 保持原样（不提交、不删除）；新增 `[data-glass-host]` 为 0。
- 严格零发布：本地 `main` 分支提交，未执行 `git push` / `git tag` / `gh release create`，未修改远端仓库，未在本机执行系统级 NSIS 安装。

## 8. 独立自审与 W8 修复摘要

- **性能预算修复（P1）**：`computeLocalReadingStats` 在 10k topics / 100k sources 基准下 P95 初始 515ms（预算 80ms），改为仅批量查询已读 URL 相关来源 + SQL 分组统计入库量、按需计算去重 URL，降至 40ms；`buildFrontPageOverview` 先聚合后 JOIN 元数据、预载 `current_board` 键、空排除表快路径，稳定在 145.72ms（预算 150ms）；`generateWeeklyReview` 降至 42.74ms。
- **SubfilterBar 回归（P1）**：W7 为清除 React Doctor 告警改为派生展开态后，切换分类再切回会复用旧展开状态；补充 `prevCategory` 渲染期复位逻辑，`verify:desktop` 与 `verify:r7/r9` 恢复全绿，React Doctor 保持 86 分。
- **测试与卫生修复（P2）**：`e2e/desktop.spec.ts` 同步 schema v20 断言；`WatchlistRail` props 类型抽至 `.ts` 消除 copy-hygiene 对泛型尖括号的误报；BYOK 源检查覆盖拆分模块；清理 4 个临时修复脚本；`tests/r21-performance.test.ts` 拆分为非阻塞冒烟 + `GLASSNEWS_R21_BENCHMARK=1` 重型基准，避免并发测试抖动。
- **安全/协议护栏复核**：4 类保险库键全部加入 `isProtectedVaultKey()`、`listCredentialSummaries()` 跳过、`clearAllCredentialsVault()` 保护与 `redaction.ts` 脱敏；Backup v4 导出剥离全部密钥/口令状态、`text_embeddings_cache` 与 `feed_sync_outbox`；SSRF/CRLF/播客白名单元测试全覆盖（`tests/r21-*.test.ts`）。

## 9. 未验证项与边界（如实声明）

- 可选 Embedding 重排层真实外部提供方实测评测：`NOT_RUN`（默认关闭，仅 Mock 单测）。
- R17 独立真实新闻验证集、真人 30 秒任务与竞品对照：`NOT_RUN`（沿用既有门禁政策，未宣称达成）。
- Linux x64 / macOS 实机与签名流程：本阶段未重新实测（延后发行阶段）；Windows 打包态与便携版已实测通过。
- `src/mobile/`、云同步/协作与移动端继续冻结。
