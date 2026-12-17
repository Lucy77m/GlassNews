# Stage R22 验收留证（Acceptance Report）

> 状态：**全部门禁 100% 通过（Phase 0 – Wave W8 完结，严格零发布）**。
> 基线：提交 `34007a9`（Stage R21 收官，SQLite v20，Backup v4，43 MCP Tools / 7 Resources / 6 Prompts）；当前 SQLite **v21**，**46 MCP Tools / 8 Resources / 6 Prompts**，应用版本 `0.1.1` 开发态，Backup 保持 v4（不导出 `external_comment_cache`）。
> 冻结契约见 [spec-handoff.md](spec-handoff.md)、[brief.md](brief.md)、[implementation-plan.md](implementation-plan.md)，架构决策见 [R22 外部评论 ADR](../../adr/r22-external-discussions.md) 与 [R22 导航与源包 ADR](../../adr/r22-navigation-and-sources.md)。

## 1. 本地提交账本（`main`，严格零发布）

- `54b9d80` — Wave W0 基线 SHA-256 锁（`artifacts/r22/baseline-sha256.txt`）、R22 规格/brief/实施计划、2 篇 ADR、术语表扩展
- `7c41130` — Wave W1 SQLite v21 迁移（`external_item_id` / `comment_rss_url` / `external_comment_cache`）、`<wfw:commentRss>` 解析、`dongqiudi` `externalId`、存储体检与全部 `20→21` 断言同步
- `d9ef3e9` — Wave W2 全站统一回顶 `ScrollToTopButton`（含撤销胶囊与进度环）、`RailColumn` 内置回顶、原貌网页隔离世界 `scrollToTop`、`useEditorialNavigationKeys` 键盘速览流与重复盲点条清理
- `18dc07b` — Wave W3 `SourcePackDefinition` 双轨 `cn-direct`/`global`、6 套默认关闭新专业源包、`zhihu_daily` 适配器、99 条精选报刊目录、报摊 `feed_groups` 文件夹树与能力微标、实网探针 100% 后锁表
- `0c52230` — Wave W4 外部真实评论后端引擎（12 路 Provider、L2 聚合与 HN URL 反查、L3 登录墙诚实降级、SSRF/XSS 净化、SQLite TTL 缓存、单域限流、singleflight、可选 AI 观点提炼）与 R22 IPC
- `706ef35` — Wave W5 评论前端组件接入 `ArticleReaderPane` 与 `PulseView`（免 Key 直译 + 摘录至 R19 选题单）与四语 `r22.ts`
- `aa0892d` — Wave W6 MCP 扩至 46 Tools / 8 Resources / 6 Prompts、CLI 与 Agent Skill 同步
- `b3be43f` — Wave W7 R22 性能基准（4 项新增 + R18–R21 15 项零回归）、`verify:r22` / `benchmark:r22` 与 R22 E2E 规格
- Wave W8 最终提交（独立自审修复、全量门禁、串行实窗、视觉矩阵、`release/r22/` 隔离打包与验收留证）见 `git log --oneline -1`。

## 2. 自动化门禁实测矩阵

| 门禁 | 命令 | 状态 | 实测数据 |
|---|---|---|---|
| TypeScript 检查 | `pnpm typecheck` | `PASS` | web + node 双工程 0 errors |
| 四语 i18n 覆盖 | `pnpm verify:i18n` | `PASS` | 300 活跃桌面文件，0 hardcoded warnings；`zh-CN/en-US/ja-JP/ko-KR` 键集等价 |
| Agent Skill 同步 | `pnpm verify:skill-sync` | `PASS` | `skill docs in sync (46 tools / 8 resources / 6 prompts)` |
| 桌面 + CLI 构建 | `pnpm build` | `PASS` | main / preload / renderer / `out/cli/glassnews.mjs` 构建成功 |
| React Doctor | `npx --yes react-doctor@0.9.23 . --yes` | `PASS` | **0 errors · 0 security warnings · 0 accessibility warnings**，99 warnings（90 Maintainability / 3 Bugs / 6 Performance），**Score 86/100（Great）** |
| 全量单测 | `pnpm test` | `PASS` | 116 passed / 3 skipped（119 files），855 passed / 20 skipped（875 tests），0 failed |
| R17 回归 | `pnpm verify:r17` | `PASS` | 6 files / 33 tests |
| R18 回归 | `pnpm verify:r18` | `PASS` | 6 files / 19 tests |
| R18 质量门禁 | `pnpm verify:r18:quality` | `PASS` | 冻结 600 对验证集 SHA-256 完好；changes 315 对 P=100% / R=100% PASS；聚合如实 `WARN_NOT_MET`（详见 §4） |
| R19 回归 | `pnpm verify:r19` | `PASS` | 5 files / 15 tests |
| R20 回归 | `pnpm verify:r20` | `PASS` | 6 files / 31 passed + 1 skipped |
| R21 回归 | `pnpm verify:r21` | `PASS` | 6 files / 32 passed + 1 skipped |
| R22 套件 | `pnpm verify:r22` | `PASS` | 7 files / 70 passed + 1 skipped（覆盖 v21 迁移、回顶与键盘流、双轨源包与目录、评论引擎与安全、MCP/Skill、性能冒烟） |
| R22 性能压测 | `pnpm benchmark:r22` | `PASS` | 19 项预算全部达标（R22 新增 4 项 + R18–R21 既有 15 项零回归），详见 §3；落盘 `artifacts/r22/benchmark-r22.json` |
| 信源实网探针 | `pnpm probe:sources --json` | `PASS` | **244/244** 通过，0 失败（`cn-direct` 73 / `global` 171）；落盘 `artifacts/r22/probe-sources.json` |
| R6/R20 桌面验收 | `pnpm verify:desktop` | `PASS` | 26/26 checks ok，失败 0 项 |
| R7 桌面实窗 | `pnpm verify:r7` | `PASS` | 8/8 passed（idle=0, mouse=0, hosts=4, errors=0） |
| R9 桌面实窗 | `pnpm verify:r9` | `PASS` | 8/8 passed（exit 0, errors=0） |
| R10 桌面实窗 | `pnpm verify:r10` | `PASS` | 14/14 passed（exit 0, errors=0） |
| 5 纸面 × 4 语 × 双尺寸视觉矩阵 | `node scripts/verify-r21-visual-matrix.mjs` | `PASS` | **40/40** 组合通过：0 横向溢出、0 控制台/页面错误、`[data-glass-host]=4 ≤ 8`、静止与非玻璃区移鼠 WebGL2 绘制均为 0；结果复制留证 `artifacts/r22/visual-matrix.json`（R21 原留证文件已还原） |
| 全量 Playwright E2E | `pnpm test:e2e` | `PASS` | **8/8 passed**（1.0m，含新增 `e2e/r22-navigation-sources-comments.spec.ts` 12.5s：回顶/键盘流、源包与报刊目录、缓存评论、原貌网页回顶） |
| Skill 隔离打包 | `GLASSNEWS_SKILL_OUTPUT_DIR=release/r22 pnpm package:skill` | `PASS` | `release/r22/glassnews-skill-0.1.1.zip`（14,788 bytes，2 files） |
| Windows 隔离打包 | `npx electron-builder --win nsis portable --publish never --config.directories.output=release/r22` | `PASS` | NSIS + Portable 仅输出至 `release/r22/`；无签名证书跳过签名 |
| 资源与许可证审计 | `node scripts/report-r11-resources.mjs release/r22` | `PASS` | direct 24 / packed 47 / unknown **0**；fonts 306 / cjkFonts 101；licenses OFL-1.1, Apache-2.0, Python-2.0, ISC, MIT, BSD-2-Clause, BlueOak-1.0.0 |
| 打包态实窗 | `GLASSNEWS_TEST_EXE=release/r22/win-unpacked/GlassNews.exe node scripts/verify-r9-desktop.mjs --packaged` | `PASS` | 3/3 passed（渲染器加载、SQLite v21、errors=0） |
| 便携版双轮实窗 | `pwsh.exe -NoProfile -File scripts/verify-r11-portable.ps1 -Package release/r22/GlassNews-Portable-0.1.1-x64.exe` | `PASS` | Round 1: SQLite 21, sources 240, exit 0；Round 2: SQLite 21, sources 360, exit 0 |

## 3. R22 性能基准明细（`artifacts/r22/benchmark-r22.json`）

环境：AMD Ryzen 7 9700X 8-Core；数据集：10,000 topics / 100,000 sources / 1,000,000 observations / 500 rumor / 50 dossiers / 40 源监测议题 / 80 条列表 / 2,000 同步实体 + 200 墓碑 / 100 目录条目 / 120 脏评论 / 120 缓存评论 / 30 文件夹 + 200 成员。

| 指标 | P95 实测 | 预算 |
|---|---|---|
| `filterSourceDirectory`（R22 新增） | 0.07 ms | ≤ 5 ms |
| `sanitizeExternalComments`（R22 新增） | 1.29 ms | ≤ 15 ms |
| `readCachedTopicDiscussions`（R22 新增） | 0.17 ms | ≤ 25 ms |
| `listFeedGroupsWithCounts`（R22 新增） | 0.34 ms | ≤ 20 ms |
| `generateWeeklyReview`（R21 零回归） | 51.92 ms | ≤ 180 ms |
| `computeLocalReadingStats`（R21 零回归） | 47.69 ms | ≤ 80 ms |
| `mergeLocalSyncEnvelope`（R21 零回归） | 2.09 ms | ≤ 60 ms |
| `renderStandaloneBroadsheetHtml`（R21 零回归） | 0.15 ms | ≤ 40 ms |
| `askLocalLibrary`（R20 零回归） | 0.37 ms | ≤ 120 ms |
| `computeTopicCoverage`（R20 零回归） | 0.28 ms | ≤ 15 ms |
| `inferWebWatchSelectors`（R20 零回归） | 9.07 ms | ≤ 30 ms |
| `listDossiers`（R19 零回归） | 0.53 ms | ≤ 100 ms |
| `buildDossierPacket`（R19 零回归） | 2.06 ms | ≤ 120 ms |
| `buildCreatorBrief + citations`（R19 零回归） | 1.10 ms | ≤ 50 ms |
| `buildFrontPageOverview`（R18 零回归） | 113.52 ms | ≤ 150 ms |
| `listRumorTopics`（R18 零回归） | 13.56 ms | ≤ 150 ms |
| `buildTopicProvenancePacket`（R18 零回归） | 0.33 ms | ≤ 100 ms |
| `getReportDifferenceById`（R18 零回归） | 0.11 ms | ≤ 100 ms |
| 30 天 `getTrendSeries`（R18 零回归） | 0.63 ms | ≤ 300 ms |

`passed: true`。15 项零回归全部沿用既有预算，未放宽任何阈值。

## 4. 聚类双轨如实账本（零作弊）

- 冻结验证集 `tests/fixtures/r17-corpus/aggregation-pairs.json` 当前 SHA-256 = `8c67c6b7e0a7ac5374aa06bd361d661f739381b466364d20b38613a88677ba27`，与 W0 基线锁一致，**只读未改动**（`clustering-golden.json` 与 `change-pairs.json` 亦与基线一致）。
- **Zero-AI 词法聚类（默认，免 Key）**：如实标记 `WARN_NOT_MET`（97% P / 90% R 门槛未放宽）。
  - `tuning`（128 对）：P=93.55% / R=96.67% / F1=95.08%（TP 29, FP 2, FN 1, TN 96）。
  - 冻结 `validation`（600 对）：P=88.24% / R=78.57% / F1=83.12%（TP 165, FP 22, FN 45, TN 368）。
- **变化验证集（315 对）**：`PASS`，P=100% / R=100%（TP 115, FP 0, FN 0, TN 200）；`rumor_to_debunked` 25/25、`hard_neg_dual_status` 45 对 TN=45 / FP=0，`hard_neg_reprint` 60/60、`hard_neg_model_year` 50/50、`hard_neg_marketing` 45/45 均无 FP。
- **可选语义向量重排层**：沿用 R21 结论默认关闭，**真实外部 Embedding 提供方实测评测：`NOT_RUN`**（仅 Mock 端点单测覆盖缓存/超时/回退）。
- 完整报告：`artifacts/r22/quality-report.json`（`pnpm verify:r18:quality` 最新实测生成）。

## 5. 信源扩容与实网探针

- 探针共 **244** 条（`cn-direct` 73 / `global` 171）全部通过，0 失败；分布：默认池 151、既有 5 套可选包 18（`ai-research` 4 / `macro-markets` 4 / `dev-security` 3 / `east-asia-jp-kr` 3 / `rumors-signals` 4）、R22 新增 6 套可选包 75（`cn-tech-indie` 10 / `cn-business-macro` 10 / `cn-culture-community` 9 / `global-tech-engineering` 14 / `global-security-infra` 16 / `global-world-design-gaming` 16）。
- 6 套新源包全部默认关闭，未改变默认 27 源（纯国内）/ 56 源（全球）开箱集；`zhihu_daily` 为零登录 JSON 适配器（`expectedDomains: ['zhihu.com']`）；精选报刊目录 **99** 条实测 HTTPS 源，支持搜索/过滤/一键订阅与加入本地文件夹。
- 探针在代理网络下曾出现单源偶发超时/404（curl 直连正常），重试后最终留证轮次 244/244 全绿；W3 已按探针结果 `--write-lock` 更新 `tests/fixtures/sources-probe.json`。

## 6. React Doctor 最终状态

| 阶段 | Errors | Security | Accessibility | Warnings | Score |
|---|---|---|---|---|---|
| R22 最终（`artifacts/r22/react-doctor-final.json`） | **0** | **0** | **0** | 99（90 Maintainability / 3 Bugs / 6 Performance） | **86 / 100（Great）** |

W8 自审修复期间 `ScrollToTopButton` 曾新增 1 条 `no-adjust-state-on-prop-change` 警告使 Score 短暂降至 84；改为渲染期状态复位 + effect 清理引用后告警清零并恢复 99 warnings / 86 分。剩余 99 条均为非阻塞风格/复杂度告警（58 条组件复杂度 + 26 条大组件 + 6 条 only-export-components + 9 条其他样式/性能提示），无 error、无 security、无 accessibility。`src/components/liquid-glass/` 全程 0 行改动。

## 7. `release/r22/` 隔离产物与 SHA-256

| 产物 | 体积 | SHA-256 |
|---|---|---|
| `release/r22/GlassNews-Setup-0.1.1-x64.exe` | 138,747,932 bytes（132.32 MB） | `4745b6b6c8068ca7fc6bd8b4d0fb8eca1aead9e08421d203cf68576edcd4c699` |
| `release/r22/GlassNews-Portable-0.1.1-x64.exe` | 124,546,960 bytes（118.78 MB） | `8bbd40ceaeca1ea470d208a0a047e33302f63f8f2adc9308584f7c7cc9847ede` |
| `release/r22/glassnews-skill-0.1.1.zip` | 14,788 bytes（0.01 MB） | `31ced5619edc95daa43ee8cfbcd398fa3e92f4e01290244864d59824bc9c0b1c` |
| `release/r22/GlassNews-Setup-0.1.1-x64.exe.blockmap` | 146,343 bytes（0.14 MB） | `0bd0ca8faeae7e4beffc937e2be5f7a6eff15e29308c02a01f1c6166c68ab696` |
| `release/r22/builder-debug.yml` | 6,566 bytes（0.01 MB） | `0ca77529e9c428781379b3cae2f2e2a5be0575f88d938a61dca09bca2cce19de` |
| `release/r22/latest.yml` | 355 bytes | `3559a1a1f36e10fdd7b12b0bb1139056cd80f5986ca9d803346bf21c7db242cd` |
| `release/r22/win-unpacked/GlassNews.exe` | 251,112,960 bytes（239.48 MB） | `bd0c4e677a98b45ddae17287cf293b72bbad82b8825453f0b94978ef7db51de0` |
| `release/r22/win-unpacked/resources/app.asar` | 51,319,132 bytes（48.94 MB） | `4db84f53e9c0f39e12ed2cfcfc312575c322f62ccfe74f0f41116d762b45a08d` |

另含 `win-unpacked/` 完整目录（合计 91 个文件，691,181,525 bytes）。`release/r16..r21/` 既有产物 547 项基线哈希全部零变动。

## 8. 核心文件行数、基线校验与仓库卫生

- 核心文件行数（全部 ≤ 上限）：
  - `electron/main.ts`: **347 / 350**（相较 R21 基线 0 行增长）
  - `electron/backend-service.ts`: **60 / 250**
  - `src/app/App.tsx`: **292 / 450**
  - `src/components/reader/ArticleReaderPane.tsx`: **495 / 500**
  - `src/components/settings/sections/SourcesSection.tsx`: **303 / 420**
  - `src/views/swarm/SwarmView.tsx`: **379 / 380**
- `artifacts/r22/baseline-sha256.txt` 全量校验：559 项中 553 项字节一致；未匹配 6 项均为 R22 计划内演进文件：`electron/backend/database.ts`（接入 v21 迁移）、`package.json`（新增 `verify:r22` / `benchmark:r22`）、`src/contracts/r21.ts`、`src/settings/{schema,defaults}.ts`（R22 带默认值可选字段）、`tests/fixtures/sources-probe.json`（W3 实网探针 244/244 后计划内重锁）。其余全部一致，含 `release/r16..r21/` 547 项既有产物、冻结验证集 `clustering-golden.json` / `aggregation-pairs.json` / `change-pairs.json`、`electron/main.ts`、`backend-service.ts`、`r21-schema.ts`。详见 `artifacts/r22/baseline-check.txt`。
- `git diff -- src/mobile/`：空；`git diff 34007a9 -- src/components/liquid-glass/`：0 行。
- `plans/` 顶层仅 `CURRENT.md` 与 `SPEC.md`；`plans/archive/` 未变。
- 未跟踪文件 `docs/assets/social-preview.miora` 保持原样（不提交、不删除）；新增 `[data-glass-host]` 为 0（视觉矩阵实测同视口恒为 4 ≤ 8）；评论组件与后端 0 处 `dangerouslySetInnerHTML`；未读取 `persist:reader-web` Cookie、未绕过登录墙、未后台静默拉取评论。
- 零重型新增依赖：`package.json` 依赖区与 `pnpm-lock.yaml` 未变（仅新增 R22 脚本）；零 GPL/AGPL 源码。
- 严格零发布：本地 `main` 分支提交，未执行 `git push` / `git tag` / `gh release create`，未修改远端仓库，未在本机执行系统级 NSIS 安装。

## 9. 独立自审与 W8 修复摘要

- **逐跳 SSRF 护栏（P1）**：`watch-net.ts` 的 `fetchWatchText` 重定向每一跳此前仅用较宽松的 `assertSafeWatchUrl`；新增 `validateUrl` 注入点，评论抓取经 `comments/fetcher.ts` 每一跳均执行严格 `assertSafePublicCommentUrl`（仅公网 http/https、禁凭据/IPv6 字面量/私网/回环/元数据、仅 80/443、≤3 跳）。`assertSafeWatchUrl` 自身同步收紧（禁 IPv6 字面量与非标准端口）。
- **IPv6 / IPv4-mapped 与域名误判（P1/P2）**：重写 `url-safety.ts` 主机判定：真实解析 IPv6 字节（含 `::` 压缩、zone、内嵌 IPv4），正确拦截 `::ffff:127.0.0.1` / `::ffff:a9fe:a9fe` / `fc00::1` / `fe80::1` / `100.64.0.0/10` 等；ULA/link-local 仅对真实 IPv6 生效，修复 `fc2.com` / `fda.gov` / `fdic.gov` 被 `fc`/`fd` 前缀误判；`image-proxy.ts` 改用共享 `isPrivateOrReservedHost`。
- **ScrollToTop 陈旧撤销胶囊（P2）**：`resetKey` 变化时此前只清 timer 未清 `undoMeta`，A→B→A 后旧撤销胶囊永久残留；改为渲染期状态复位 + effect 清理引用（不引入 prop 变化调整状态告警）。
- **commentRss 多源碰撞（P2）**：`COMMENT_RSS_PROVIDER.match` 的 `externalId` 改为 `commentrss:<sha1(feedUrl).slice(0,12)>`，解析条目 ID 加 feed key 前缀，防止同平台多评论 RSS 源互相吞并或同 `<guid>` 跨源合并。
- **文案与测试卫生（P2）**：四语 `r22.ts` 消除触发 `BANNED_COPY_TERMS` 的「BYOK 」文案；`scripts/verify-r9-desktop.mjs` 打包通过文案由「SQLite v20」修正为 v21（断言本已为 21）；补充 SSRF/mapped IPv6/重定向逐跳/commentRss 隔离/回顶复位回归测试。
- **性能测试观察**：全量并发下 `tests/r20-performance.test.ts` 的 `inferWebWatchSelectors` 曾偶发单次抖动（35.51ms > 30ms），单独与后续全量均通过；未修改任何阈值或放宽断言，最终全量 855 passed / 0 failed、`benchmark:r22` 该项 P95 9.07ms。

## 10. 未验证项与边界（如实声明）

- R17 独立真实新闻验证集、真人 30 秒任务与竞品对照：`NOT_RUN`（沿用既有门禁政策，未宣称达成）。
- 可选 Embedding 重排层真实外部提供方实测评测：`NOT_RUN`（默认关闭，仅 Mock 单测）。
- 12 路外部评论 Provider 未逐一做真实线上账号环境人工抽检：发布门禁由协议/净化/SSRF/缓存单测（`tests/r22-comments-*.test.ts`）与隔离桌面 E2E（预置 SQLite 缓存载荷）覆盖；实网探针只校验新闻源可达性与字段完整度，不等同于评论接口全量实网联调。
- Linux x64 / macOS 实机与代码签名流程：本阶段未重新实测（延后发行阶段）；Windows 打包未配置签名证书（electron-builder 跳过签名），打包态与便携版已实测通过。
- `src/mobile/`、云同步/协作与移动端继续冻结。
