# GlassNews — Agent Instructions（v0.2.0 桌面 / Stage R44 · 移动 A1–A5 沿用 v0.1.1 冻结）

**R44 桌面 0.2.0 · W0–W8 已完成，[v0.2.0](https://github.com/Lucy77m/GlassNews/releases/tag/v0.2.0) 已公开发布。** 起点 main@c03ea3f，标签指向 `35d9e91`（SQLite v25、Backup v4、MCP 51/9/7）。主 CI 6/6、三端构建 3/3、12 个附件回读一致，v0.1.0 与 v0.1.2 的资料库都能升级。Android 沿用 v0.1.1。标签不移动，后续推送与发布仍需用户放行。下文旧阶段冲突处以本轮为准。[简报](docs/design/r44/brief.md) · [交接](docs/design/r44/spec-handoff.md) · [计划](docs/design/r44/implementation-plan.md) · [验收](docs/design/r44/acceptance.md) · [ADR](docs/adr/r44-v020-rebrand-cleanup-and-release.md)

**桌面 W2 起默认 30/59、11 包、95 目录，移动沿用旧表。**

**R43 缺陷修复与代码精修 · W0–W8 已完成并本地收口。** 起点 `main@e697c74`，仅桌面，零发布。38 项审查结论修好 36 项，收藏同步到 FreshRSS / Miniflux（20）经用户决定不做，移动出站队列（36）因冻结只登记。放开桌面主进程、现有 IPC 与 MCP 处理逻辑、v25 内数据操作、备份恢复、扩展源文件与四语文案；冻结移动、核心、玻璃库、主题与依赖。下文旧阶段冲突处以 R43 为准。[brief](docs/design/r43/brief.md) · [spec-handoff](docs/design/r43/spec-handoff.md) · [implementation-plan](docs/design/r43/implementation-plan.md) · [acceptance](docs/design/r43/acceptance.md) · [ADR](docs/adr/r43-data-safety-and-honest-results.md)

**R42 桌面前端整屋精装 · W0–W6 已完成并本地收口。** 起点 `main@4668479`，仅桌面界面、桌面样式与四语文案，冻结移动、核心、主进程、玻璃库、主题与依赖，零发布。补齐精读页、GitHub、关注与收藏、AI 研判台、设置表单，并收净全站细节。每波只跑轻检查加截图自看，全量在 W6 跑一次。下文旧阶段冲突处以 R42 为准。[brief](docs/design/r42/brief.md) · [spec-handoff](docs/design/r42/spec-handoff.md) · [implementation-plan](docs/design/r42/implementation-plan.md) · [acceptance](docs/design/r42/acceptance.md) · [ADR](docs/adr/r42-desktop-whole-house-polish.md)

**R41 瘦身、入口收拢与信源质量 · W0–W7 已完成并本地收口。** 起点 `main@7d69253`，仅桌面，冻结移动与核心，零发布。设置 8 栏并为 5 栏，关注与收藏 6 项并为 4 组，信源按本机数据评 A/B/C，样例数据移出生产包，单阶段脚本归档到 `scripts/archive/`。下文旧阶段冲突处以 R41 为准。[brief](docs/design/r41/brief.md) · [spec-handoff](docs/design/r41/spec-handoff.md) · [implementation-plan](docs/design/r41/implementation-plan.md) · [acceptance](docs/design/r41/acceptance.md) · [ADR](docs/adr/r41-slimming-entry-consolidation-and-source-quality.md)

**R40 有颜色，有手感 · W0–W6 已完成并本地收口。** 起点 `main@f5e27d4`，仅桌面前端，零发布。九项：来源字标、专题刊头与竖向传播路线、热力大图、报摊、头版、按钮质感、搜索、空页面、动效，外加五套新配色。[简报](docs/design/r40/brief.md) · [设计交接](docs/design/r40/spec-handoff.md) · [实施计划](docs/design/r40/implementation-plan.md) · [验收表](docs/design/r40/acceptance.md) · [ADR](docs/adr/r40-desktop-papers-and-texture.md)。 **用户要求测试与验收从简**：每波只跑类型检查、设计变量检查和相关单测，再截图自看；全量与双构建只在收口跑一次。本轮口径以 R40 验收表为准，优先于下文“每波必跑”和 R38、R39 的像素门槛。

**上一阶段 R39 新闻优先 · W0–W6 已完成并本地收口（零发布），G1–G4 均已确认。** 起点 `main@f18904b`，仅桌面前端，零发布。方针是留特色、去重复、排主次。[简报](docs/design/r39/brief.md) · [设计交接](docs/design/r39/spec-handoff.md) · [实施计划](docs/design/r39/implementation-plan.md) · [验收表](docs/design/r39/acceptance.md)。取舍见 [ADR](docs/adr/r39-news-first-desktop.md)。 默认保留已有功能与视觉特色，想删、藏或挪清单外的内容先问用户；R38 的冻结范围、预算与玻璃上限继续有效。

**上一阶段 R38 看得清 · W0–W6 已完成并本地收口（零发布）。** 起点 main@9ff062e。仅桌面界面，冻结后端、IPC、依赖、移动、核心、主题、玻璃库与语料，零发布。玻璃硬上限 5。按[分波计划](docs/design/r38/implementation-plan.md)与[验收记录](docs/design/r38/acceptance.md)执行。下列 R37 记录为历史基线。

## 1. 冷启动最小读入

先读本页、[规范](plans/SPEC.md)、[当前进度](plans/CURRENT.md)。

**上一阶段 R37（纯桌面，收得进）** 从 `main@ff70999` 接续，R36 已本地收口，R32 `v0.1.2` 已发布，Android 沿用 `v0.1.1`。[简报](docs/design/r37/brief.md) · [交接](docs/design/r37/spec-handoff.md) · [计划](docs/design/r37/implementation-plan.md) · [验收](docs/design/r37/acceptance.md) · [ADR](docs/adr/r37-browser-clipper-and-batch-capture.md) · [R36 验收](docs/design/r36/acceptance.md)。**移动端绝对冻结**（`src/mobile/`、`android/`、`src/core/` 0 diff，禁 Gradle/APK/模拟器，仅 `pnpm build:mobile` 守共享核心与首屏预算）。**严格零发布**（禁 push/tag/Release/上游 PR，`signpath-release.yml` 保持 `.example`）。SQLite v25 / Backup v4 / MCP 51·9·7 与既有 IPC 名保持不变，仅新增 `r37:clipper-bridge` 与 `r37:local-docs-query`，不加依赖，不改聚类词典。外部传入只预填确认面板，回环桥默认关闭且口令仅存 `safeStorage`。先核对 CURRENT 进度。

## 2. 项目硬红线（不可违背）

1. **Zero-AI First**：零注册/登录/Key 开箱免费拉取全网实时热点、同题聚合、8 档分类（含 AI 圈与独立体育）、三层站内阅读、免 Key 直译、`Ctrl+K` 搜索与关键词过滤永远第一；禁绑付费/BYOK；AI 研判、推演、模拟访谈、精译/摘要仅按需可选。
2. **双网络与真数据诚实**：先稳「纯国内直连」默认 30 源，再显式切「全球全源」默认 59 源（移动沿用 27/56）；单源隔离容错并暴露健康；禁空壳开关、Mock 假新闻、伪刷新；无缓存诚实空态与重试并透传失败原因。
3. **MIT 与合规采集**：只收 MIT/Apache-2.0/ISC/BSD 底座（readability、linkedom 等），禁 GPL/AGPL 源码（`MiroFish`/`BettaFish`/`TrendRadar`/`Folo`/`RSSHub`）与 `MediaCrawler` 或绕微博/X 登录墙爬虫；`persist:reader-web` 必须 `sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`、`webSecurity: true`，分区 Cookie 禁后台使用。
4. **编辑大报与暖炭黑墨**：4 亮色纸面 + 可选夜间 `charcoal-ink`（默认 `studio-white`，`followSystemDark` 默认关），R40 起桌面另有 4 亮 1 暗五套新配色，存可选字段、旧字段留回退值；`220/56px` 侧栏、`44px` 融合顶栏、`4+1` 双栏 `65/35`；严禁黑底霓虹、发光边框、纯 `#000000`。
5. **WebGL2 与 CORS**：`liquid-glass` 仅悬浮导航/主动作/解锁/精选浮窗；同视口 `[data-glass-host] ≤ 5`，真实属性 `data-glass-host`/`data-glass-ready`/`data-glass-fallback`；外图经 `backend:proxy-image`；1440×900 与 1180×760 稳定后静止/非玻璃区移鼠绘制 = 0，不放宽。
6. **Tailwind v4 与工程护栏**：`globals.css` 顶层禁未分层 `*`/`button` 重置；新样式全入 `@layer gn-components`；禁单文件堆全站视图或压缩 CSS；React Doctor 干净受跟踪源码 0 errors/security/a11y、桌面≤10/总≤17，原仓单列、不改配置或加抑制，一律 `--no-telemetry --no-supply-chain --no-score --no-cache`，官方分 `NOT_RUN`。
7. **Local-First 隐私**：Electron 主进程单栈（TS + `node:sqlite` WAL + `net.fetch`），零 Python/uv、零注册/云/遥测；事实论断回溯真实 `SourceItem` ID 与原链，模拟标「模拟推演 · 非真实发言」；密钥/Token 仅存 `safeStorage`，禁入 settings/SQLite/日志/备份/MCP。
8. **`4+1` 与真实信源**：实时热点/平台与频道/GitHub 开源/关注与收藏 + 可选 AI 研判台；GitHub 仅桌面桥接显示；新源先实网探针 100% 通过后锁表（`tests/fixtures/sources-probe.json`）；桌面默认 30/59 源、11 套默认全关源包、95 条精选报刊目录、12 路评论源不擅改（移动沿用 27/56 与 99 条）。
9. **持久层与发版基线**：SQLite **v25**（R34 升级：v13–v24→v25 幂等迁移 + 迁移前 pre-v25 快照，兼容列出 pre-v23/24/25）；Backup **v4**（v1–v4 可读，可选 `data.r21`/`data.r23`，绝不导出凭据/隐私/离线正文/各类缓存/阅读历史/稳定性与健康表）；桌面版本 `0.2.0`（Android 沿用 `0.1.1`），保留既有 IPC 名零删改（含 R34 的 5 个 `r34:*` 与 R35 的 `r35:rule-backtest`）；MCP **51 Tools / 9 Resources / 7 Prompts**（`core-service.ts` `SUPPORTED_SCHEMA_VERSION=25`）；`SettingsV1` 仅带默认值可选扩展；更新通道 `Lucy77m/GlassNews`（`GLASSNEWS_UPDATE_FEED_URL` 最高且打包仅 loopback、`GLASSNEWS_DISABLE_UPDATE_CHANNEL=1`，开发态 `dev`）；`src/components/liquid-glass/` 零 diff；正式发布须走 R32 打包、跨平台 CI 与校验清单复核。
10. **核心行数上限**：`electron/main.ts ≤ 350`（脚本上限，日常按 315 看守）、`backend-service.ts ≤ 250`、`App.tsx ≤ 450`、`ArticleReaderPane.tsx ≤ 500`、`SourcesSection.tsx ≤ 320`、`SettingsInspector.tsx ≤ 220`、`SwarmView.tsx ≤ 380`、移动 `MobileApp.tsx ≤ 350`、`MobileReaderView.tsx ≤ 450`；W3 拆后锁 `DossierWorkspace.tsx ≤ 380`；新主进程服务独立模块经 `electron/ipc/` 或初始化协调器挂载。

R31 另冻结 `artifacts/r28/`、`docs/assets/social-preview.miora` 和 R17/R24/R25/R26 语料。Ollama 免密、不探端口；拖放只导允许文件或预填公开链接。共享变量既有值不改，桌面新样式入 `src/styles/desktop/`。R33/R34 主进程解析（含桌面专属 `unpdf` MIT + `postal-mime` MIT-0）只入 `electron/backend/`，不入 `src/core/` 或 `src/mobile/`；`main.ts` 守 ≤315 行；Windows 实窗统一大写 `D:\GlassNews` 严格串行、禁改旧脚本，各波本地提交不发布。

### 移动 A1–A5 冻结摘要

- 免费热点/聚合/搜索/阅读免登录免 Key，失败显真实状态、无缓存可重试；不移植桌面 R23–R25 新体验。`src/mobile/` 与 `src/core/` 禁 Node/Electron 依赖；保持 `src/mobile/` 与 `android/` 0 diff、Capacitor 9、8 桥插件、三驱动 schema v4；禁玻璃宿主、危险 HTML、可执行 localStorage、生产假数据；四语键与占位符等价；移动首屏 JS ≤ 819,200 B。
- Android 精确 7 权限（省略 `android.permission.`）：`INTERNET`、`ACCESS_NETWORK_STATE`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`、`RECEIVE_BOOT_COMPLETED`、`ACCESS_LOCAL_NETWORK`；末项仅用户主动 LAN 配对/私有 WebDAV 按需申请，启动与后台不弹窗，拒绝后提示停止，清单与 APK/AAB 双核对。
- 禁系统备份与明文流量；严格 CSP 仅 self、object/frame none、禁内联/eval；LAN 核对临时 HTTPS 指纹；保险箱仅接受 `webdav-sync-secret:`/`sync-passphrase:`/`byok-api-key:`/`feed-sync-secret:`（后缀 1–80 ASCII 字母数字点下划线连字符）；密钥/口令/令牌/Cookie/会话禁入备份、同步明文、日志、诊断；离线正文/图片/评论缓存/阅读历史不进工作台备份；加密迁移独立白名单与防重放。
- A5：[简报](docs/design/mobile-a5/brief.md) [交接](docs/design/mobile-a5/spec-handoff.md) [计划](docs/design/mobile-a5/implementation-plan.md) [验收](docs/design/mobile-a5/acceptance.md) [ADR](docs/adr/mobile-a5-merge-and-dual-platform-guardrails.md)。

### R14–R23 红线归档索引

原句逐字归档（不含原文）：[覆盖对照](docs/redlines/COVERAGE.md) · [R14](docs/redlines/r14.md) · [R15](docs/redlines/r15.md) · [R16](docs/redlines/r16.md) · [R17](docs/redlines/r17.md) · [R18](docs/redlines/r18.md) · [R19](docs/redlines/r19.md) · [R20](docs/redlines/r20.md) · [R21](docs/redlines/r21.md) · [R22](docs/redlines/r22.md) · [R23](docs/redlines/r23.md)。校验：`node scripts/check-redline-coverage.mjs`。

## 3. 高频命令表

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` / `pnpm build` | 开发窗口 / 构建（含 `out/cli/glassnews.mjs`） |
| `pnpm typecheck` / `pnpm test --maxWorkers=2` | 双工程类型检查 / 受控并发单测 |
| `pnpm verify:i18n` / `pnpm verify:skill-sync` | 四语等价与漏译 / MCP Skill 51/9/7 同步 |
| `node scripts/check-redline-coverage.mjs` · `check-markdown-links.mjs` · `check-core-line-limits.mjs` | 红线守恒 / 全仓链接 / 核心行数 |
| `pwsh.exe -NoProfile -File sweep-workbench.ps1` | 工作台与冻结边界巡检 |
| `node scripts/check-design-tokens.mjs` | 设计变量与 `gn-` 样式类定义、桌面样式隔离（R31 W2 起每波必跑） |
| `pnpm build:mobile` | 移动构建（每波必跑，R40 只在收口跑，守 7 权限/首包预算） |
| `pnpm probe:sources --json` | 信源实网只读探针 |
| `npx --yes react-doctor@0.9.23 . --yes --no-telemetry --no-supply-chain --no-score --no-cache` | 本地诊断（官方分 `NOT_RUN`） |
| `pnpm test:e2e` / `pnpm verify:r7` / `verify:r9` / `verify:r10` / `node scripts/verify-r21-visual-matrix.mjs` | 桌面实窗/视觉矩阵（**严格串行**） |

## 4. 目录边界与导航

- `plans/` 顶层**仅 2 份**：`SPEC.md`、`CURRENT.md`；历史归档 [R0–R11](plans/archive/HISTORY_R0_R11.md)、[R12–R27 / 移动 A1–A5](plans/archive/HISTORY_R12_R27.md) 默认不读。
- 深度设计/阶段/ADR/红线/工具索引 → [docs/INDEX.md](docs/INDEX.md)；R14–R24 历史验收样板 → [stage-acceptance-r14-r24.md](docs/archive/stage-acceptance-r14-r24.md)；术语 → [GLOSSARY.md](GLOSSARY.md)。
- 开工三自检：Zero-AI 拷问、先探针后锁表、先改账本（`AGENTS`/`SPEC`/`CURRENT`/`docs`）再改代码；收口刷新 `CURRENT.md`；未实测记 `NOT_RUN`，未达标 `WARN_NOT_MET`，归档不作现行规范。
