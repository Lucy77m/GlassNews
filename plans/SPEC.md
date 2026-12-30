# 冻结规范与验收底线（SPEC · v0.2.0 桌面 / Stage R44）

**R44 桌面 0.2.0 · W0–W8 已完成，[v0.2.0](https://github.com/Lucy77m/GlassNews/releases/tag/v0.2.0) 已公开发布。** 起点 main@c03ea3f，标签指向 `35d9e91`（SQLite v25、Backup v4、MCP 51/9/7）。主 CI 6/6、三端构建 3/3、12 个附件回读一致，v0.1.0 与 v0.1.2 的资料库都能升级。Android 沿用 v0.1.1。标签不移动，后续推送与发布仍需用户放行。下文旧阶段冲突处以本轮为准。[简报](../docs/design/r44/brief.md) · [交接](../docs/design/r44/spec-handoff.md) · [计划](../docs/design/r44/implementation-plan.md) · [验收](../docs/design/r44/acceptance.md) · [ADR](../docs/adr/r44-v020-rebrand-cleanup-and-release.md)

**桌面 W2 起默认 30/59、11 包、95 目录，移动沿用旧表。**

**R43 缺陷修复与代码精修 · W0–W8 已完成并本地收口。** 起点 `main@e697c74`，仅桌面，零发布。38 项审查结论修好 36 项，收藏同步到 FreshRSS / Miniflux（20）经用户决定不做，移动出站队列（36）因冻结只登记。放开桌面主进程、现有 IPC 与 MCP 处理逻辑、v25 内数据操作、备份恢复、扩展源文件与四语文案；冻结移动、核心、玻璃库、主题与依赖。下文旧阶段冲突处以 R43 为准。[brief](../docs/design/r43/brief.md) · [spec-handoff](../docs/design/r43/spec-handoff.md) · [implementation-plan](../docs/design/r43/implementation-plan.md) · [acceptance](../docs/design/r43/acceptance.md) · [ADR](../docs/adr/r43-data-safety-and-honest-results.md)

**R42 桌面前端整屋精装 · W0–W6 已完成并本地收口。** 起点 `main@4668479`，仅桌面界面、桌面样式与四语文案，冻结移动、核心、主进程、玻璃库、主题与依赖，零发布。补齐精读页、GitHub、关注与收藏、AI 研判台、设置表单，并收净全站细节。每波只跑轻检查加截图自看，全量在 W6 跑一次。下文旧阶段冲突处以 R42 为准。[brief](../docs/design/r42/brief.md) · [spec-handoff](../docs/design/r42/spec-handoff.md) · [implementation-plan](../docs/design/r42/implementation-plan.md) · [acceptance](../docs/design/r42/acceptance.md) · [ADR](../docs/adr/r42-desktop-whole-house-polish.md)

**R41 瘦身、入口收拢与信源质量 · W0–W7 已完成并本地收口。** 起点 `main@7d69253`，仅桌面，冻结移动与核心，零发布。设置 8 栏并为 5 栏，关注与收藏 6 项并为 4 组，信源按本机数据评 A/B/C，样例数据移出生产包，单阶段脚本归档到 `scripts/archive/`。下文旧阶段冲突处以 R41 为准。[brief](../docs/design/r41/brief.md) · [spec-handoff](../docs/design/r41/spec-handoff.md) · [implementation-plan](../docs/design/r41/implementation-plan.md) · [acceptance](../docs/design/r41/acceptance.md) · [ADR](../docs/adr/r41-slimming-entry-consolidation-and-source-quality.md)

**R40 有颜色，有手感 · W0–W6 已完成并本地收口。** 起点 `main@f5e27d4`，仅桌面前端，零发布。九项：来源字标、专题刊头与竖向传播路线、热力大图、报摊、头版、按钮质感、搜索、空页面、动效，外加五套新配色。[简报](../docs/design/r40/brief.md) · [设计交接](../docs/design/r40/spec-handoff.md) · [实施计划](../docs/design/r40/implementation-plan.md) · [验收表](../docs/design/r40/acceptance.md) · [ADR](../docs/adr/r40-desktop-papers-and-texture.md)。 **用户要求测试与验收从简**：每波只跑类型检查、设计变量检查和相关单测，再截图自看；全量与双构建只在收口跑一次。本轮口径以 R40 验收表为准，优先于下文“每波必跑”和 R38、R39 的像素门槛。

**上一阶段 R39 新闻优先 · W0–W6 已完成并本地收口（零发布），G1–G4 均已确认。** 起点 `main@f18904b`，仅桌面前端，零发布。方针是留特色、去重复、排主次。[简报](../docs/design/r39/brief.md) · [设计交接](../docs/design/r39/spec-handoff.md) · [实施计划](../docs/design/r39/implementation-plan.md) · [验收表](../docs/design/r39/acceptance.md)。取舍见 [ADR](../docs/adr/r39-news-first-desktop.md)。

**上一阶段 R38 看得清 · W0–W6 已完成并本地收口（零发布）。** 起点 main@9ff062e。仅桌面界面，冻结后端、IPC、依赖、移动、核心、主题、玻璃库与语料，零发布。玻璃硬上限 5。按[分波计划](../docs/design/r38/implementation-plan.md)与[验收记录](../docs/design/r38/acceptance.md)执行。下列 R37 记录为历史基线。

> 2026-12-29。R32 已发布 `v0.1.2` 桌面版（Android 沿用 `v0.1.1`），R33–R36 已本地收口。上一阶段 **Stage R37** 为纯桌面端「收得进：外部网页到本机资料库采集闭环」，起点 `main@ff70999`，**移动端绝对冻结**、**严格零发布**。[当前状态](CURRENT.md)，[R37 验收](../docs/design/r37/acceptance.md)，[R36 验收](../docs/design/r36/acceptance.md)，[R35 验收](../docs/design/r35/acceptance.md)，[R34 验收](../docs/design/r34/acceptance.md)，历史见 [R0–R11](archive/HISTORY_R0_R11.md)、[R12–R27 / 移动 A1–A5](archive/HISTORY_R12_R27.md)。
> 版本：桌面 `0.2.0` / Android `0.1.1`；桌面 SQLite **v25**（迁移前留 pre-v25 快照）；移动 SQLite **v4**、Backup **v4**。兼容边界见下。

## 目标受众与产品第一原则

- **受众**：要免费读热点、精读并按需用 AI 深挖的读者、开发者、创作者及研究者；README 中英双语。
- **Zero-AI First**：零注册/登录/Key 开箱即用。免 Key 完成热点拉取、同题聚合（含离线双语词典跨语同题）、8 档分类（含 AI 圈与独立体育）、三层站内阅读（纯净增强/富媒体卡片与全文/受控 `WebContentsView` 原貌网页）+ 外链、应用内免费直译、`Ctrl+K` 检索与屏蔽/关心词置顶、晨报与离线精读、多标签精读舱（≤6）与 65/35 分栏、系统语音听读、本地证据副驾驶、盲点条、关心词轻标、24h 微折线、原生 `Ctrl+F`、零 JS 网页监测/搜索源、全站回顶与键盘速览、双轨源包与 95 条报刊目录、合规外部评论（12 路公开只读、登录墙降级）、稳态自愈/迁移前快照/健康面板、无障碍与 90–130% 缩放。AI 研判、推演、模拟访谈、精译/摘要、副驾驶自备模型追问与评论观点提炼严格按需可选。
- **诚实与隐私**：先稳「纯国内直连」默认源包 100% 可用，再显式切「全球全源」；失败/空态/无缓存如实展示并给重试与原因；刷新公开新闻、免费直译等会联网，可选同步与自备 AI 遵循 [SECURITY.md](../SECURITY.md)；零强制登录、零官方云端、零遥测。

## 锁定技术基线

- **100% Local-First 单栈**：Electron 主进程 TypeScript + `node:sqlite`（WAL）+ `net.fetch`，零 Python/uv、缓存/历史/密钥（`safeStorage`）落本机、兼容系统代理。更新通道绑定 `https://github.com/Lucy77m/GlassNews`（最高优先级 `GLASSNEWS_UPDATE_FEED_URL` 且打包态仅放行 loopback，`GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 可关，开发态 `dev` 不请求 GitHub API）。
- **方案 B `4+1`**：`220/56px` 左侧导航为信息主区（实时热点·默认首页 / 平台与频道 / GitHub 开源 / 关注与收藏）＋细线分隔可选增强区（AI 研判台：多方研判 / 趋势推演 / 预测复盘）；底栏展示网络模式与信源健康。
- **双网络与源包**：默认「纯国内直连」30 源，显式「全球全源」共 59 源（移动沿用 27/56）；`cn-direct` / `global` 双轨，11 套**默认全关**源包（`ai-research`/`macro-markets`/`dev-security`/`east-asia-jp-kr`/`rumors-signals`/`cn-tech-indie`/`cn-business-macro`/`cn-culture-community`/`global-tech-engineering`/`global-security-infra`/`global-world-design-gaming`），桌面内置 95 条静态只读报刊目录（移动 99 条）；新增/调整源须两轮实网探针 100% 通过后锁 `tests/fixtures/sources-probe.json`。
- **编辑大报与液态玻璃**：4 亮色矿石纸面 + 可选夜间 `charcoal-ink`（默认 `studio-white`、`followSystemDark` 关；禁霓虹纯黑），R40 起桌面另有 4 亮 1 暗五套新配色、`44px` 融合顶栏、双栏 `65/35` 细线中轴。`liquid-glass` 仅焦点控件：同视口 `[data-glass-host] ≤ 5`，1440×900 与 1180×760 稳定后静止/非玻璃区移鼠绘制 = 0；外图经 `backend:proxy-image`。
- **MIT 开源保洁**：只收 MIT/Apache-2.0/ISC/BSD（`@mozilla/readability`、`linkedom` 等），隔离 GPL/AGPL 与登录墙爬虫；字体 OFL（Android MPL-2.0 仅原样 PSL 数据），见 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)；原貌网页隔离 `persist:reader-web`。
- **持久层**：SQLite **v25**（R34 升级：v13–v24 幂等迁移 + 迁移前 pre-v25 快照，兼容列 pre-v23/24/25）。Backup **v4**（读 v1–v4，可选 `data.r21`/`data.r23`，绝不导出凭据、Webhook/思源/TTS/Search/同步/SMTP/口令凭据、离线正文、会话、图片、`external_comment_cache`、`text_embeddings_cache`、`reading_history`、`stability_events`、`health_snapshots`）。保留既有 IPC 名零删改，含 R34 的 5 个受控 `r34:*` 桌面通道与 R35 的 `r35:rule-backtest`；MCP 51/9/7（`core-service.ts` `SUPPORTED_SCHEMA_VERSION=25`）。
- **设置兼容**：`SettingsV1` 仅带默认值可选扩展（含 R29 `reading.aiCircleIncludeBroadMentions`、R33 `reading.customSiteSelectors`/`desktop.lowLoadMode`/`reading.calmMode`、R34 `reading.showDailyReviewInBriefing` 默认 `true`、R37 `desktop.clipperBridge` 默认 `{ enabled: false, port: 47621 }`），旧 `settings.json` 与备份 v4 可读。

## 移动 A1–A5 冻结摘要

- 免费热点/聚合/搜索/阅读免登录免 Key；AI 按需；失败显真实状态、无缓存可重试；不移植桌面 R23–R25 新体验。`src/mobile/` 与 `src/core/` 禁 Node/Electron 依赖；保 Capacitor 9、8 桥插件、三驱动 schema v4；禁玻璃宿主、危险 HTML、可执行 localStorage、生产假数据；四语键与占位符等价；首屏 JS ≤ 819,200 B；`MobileApp.tsx ≤ 350`、`MobileReaderView.tsx ≤ 450` 行。
- Android 精确 7 项权限（省略 `android.permission.`）：`INTERNET`、`ACCESS_NETWORK_STATE`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`、`RECEIVE_BOOT_COMPLETED`、`ACCESS_LOCAL_NETWORK`；末项仅用户主动 LAN 配对/私有 WebDAV 按需申请，启动与后台不弹窗，拒绝后提示停止；清单与 APK/AAB 双核对。
- 禁系统备份与明文流量；严格 CSP（default/script/connect 仅 self，object/frame none，禁内联/eval）；LAN 直传核对临时 HTTPS 指纹；保险箱仅接受 `webdav-sync-secret:`/`sync-passphrase:`/`byok-api-key:`/`feed-sync-secret:`（后缀 1–80 ASCII 字母数字点下划线连字符）；密钥/口令/令牌/Cookie/会话禁入普通备份、同步明文、日志、诊断；离线正文/图片/评论缓存/阅读历史不进工作台备份；加密迁移独立白名单与防重放。详见 [A5 验收](../docs/design/mobile-a5/acceptance.md)。

## Stage R40 门槛（从 `f5e27d4` 接续，W0–W6 已完成并本地收口）

- **范围**：仅桌面界面，零发布。移动端、`src/core/`、玻璃库、`palette.ts`、`themes.css`、依赖、SQLite v25、Backup v4、MCP 51/9/7、IPC 名不变。
- **允许的例外**：`src/settings/` 加三个可选字段；主进程只改窗口底色与明暗判断两处。
- **取舍**：现有功能全部保留，删除、隐藏或挪动只限[设计交接](../docs/design/r40/spec-handoff.md)写明的内容。
- **首屏**：头版要闻仍最多五条且不重复。分类速览另算，先剔除已出现的专题。
- **验收**：三次看图为主，机器只守[验收表](../docs/design/r40/acceptance.md)的七条底线。因设计改变的旧测试可以直接改，登记一行。

## Stage R39 已收口门槛（从 `f18904b` 接续，继续有效）

- **范围**：仅桌面界面，冻结范围与 R38 相同。移动端也会打包的共享组件、工具函数和 `src/styles/global/` 不改，清单见[设计交接](../docs/design/r39/spec-handoff.md)。
- **取舍**：功能与视觉特色默认保留。删除、隐藏或挪动只限设计交接列明的项目。
- **结果**：1440×900 多来源专题首条报道标题上沿 ≤440px；首屏完整话题 1180 宽 ≥7、1440 宽 ≥9；1180–2560 宽横向溢出为 0。完整门槛见[验收表](../docs/design/r39/acceptance.md)。
- **旧测试**：R38 口径不变，只调整选择器与路径，不削弱断言，逐条登记。

## Stage R38 已收口门槛（从 `9ff062e` 接续，继续有效）

- **范围**：仅桌面界面。后端、IPC、依赖、移动端、共享核心、玻璃库、主题与语料 0 diff，零发布。
- **阅读预算**：主栏工具 ≤2 行，中栏 ≤3 行。热点首段上沿 1180×760 ≤300px、1440×900 ≤260px，收藏首项 ≤240px，横向溢出为 0。
- **玻璃**：同视口宿主常规 ≤4、硬上限 5，每组至少两个动作，正文 0 宿主。
- **静态门禁**：`check-design-tokens.mjs` 除长类名原生按钮上限 40 外，其余欠账均为 0。实窗预算由 `e2e/r38-chrome-budget.spec.ts` 守护。
- **旧测试**：只允许随 R38 布局调整选择器与路径，不削弱断言，逐条登记在 [R38 验收](../docs/design/r38/acceptance.md)。

## Stage R37 已收口门槛（从 `ff70999` 接续，契约与采集边界继续有效）

- **范围与冻结**：纯桌面 W0–W5 分波本地提交。**移动端绝对冻结**（`src/mobile/`、`android/`、`src/core/` 0 diff，禁 Gradle/APK/模拟器，仅 `pnpm build:mobile` 守 0 Node/Electron/新依赖与首屏 ≤819,200 B）。**严格零发布**（禁 push/tag/Release/上游 PR，`.example` 不激活）。冻结资产（`liquid-glass/`、`themes.css`、`palette.ts`、`sources-probe.json`、`artifacts/r28/`、R17/R24/R25/R26 语料、默认 27/56 源 / 11 源包 / 99 目录 / 12 评论源、`package.json`、`pnpm-lock.yaml`）0 改动；旧脚本与旧断言禁改。
- **契约**：SQLite **v25**、Backup **v4**、MCP **51/9/7** 不变；桌面 `0.1.2`，本地文档 5 格式不变；既有 IPC 名零删改，仅新增 `r37:clipper-bridge` 与 `r37:local-docs-query`；`main.ts` 0 行新增（≤315）；不新增 npm 包。
- **采集边界**：`glassnews://clip` 上限 4,096 字符，`quote` ≤1,200 禁控制字符，`intent` 白名单，`url`/`feed` 公网 SSRF 校验。外部传入只预填 `QuickCaptureModal`，点击确认前 SQLite 写入与外网请求为 0。回环桥默认关闭、仅绑 `127.0.0.1`、全端点强校 Token（`timingSafeEqual`）/Host/Origin，失败无指纹并 `Connection: close`；配对 Token 仅存 `safeStorage`（`clipper-bridge-token:default`），受保护键、MCP 脱敏、Backup v4 剥离并强制关闭。扩展仅申请 `activeTab`/`scripting`/`contextMenus`/`storage`，无后台访问与 Cookie 读取，纯 Node 构建。
- **本地文档库**：`listLocalDocs()` 原接口不变，新增分页筛选查询（3,000 篇 P95 ≤40ms）；批量导入单批 ≤20、顺序可取消、逐条如实报结果；全窗拖拽仍守单文件断言；0 新增玻璃宿主，新样式仅入 `src/styles/desktop/r37-capture.css`（`@layer gn-components` ≤380 行）。
- **验收**：单测 `--maxWorkers=1`、`test:perf` 单跑；实窗统一大写 `D:\GlassNews` 严格串行，100% 缩放口径，150% 结果单列 `WARN_NOT_MET`；R36 已知基线为 100% 缩放 R36 5/5、R9 8/8、R10 14/14、R21 40/40。详见 [R37 计划](../docs/design/r37/implementation-plan.md) 与 [交接](../docs/design/r37/spec-handoff.md)。

## Stage R31 / R33–R36 已收口基线摘要

- **R36（`ff70999` 收口）** 离线中英名字匹配、Ctrl+K 我的知识库、副驾驶与历史回流、命中段落直达与超 200 篇本地文档打开；369 项冻结 0 diff。见 [R36 验收](../docs/design/r36/acceptance.md)。

- **R35（`0d36011` 收口）** 真实来源降权、中文 PDF 进程隔离、可解释的过滤与排序、只读试跑和三档偏好。见 [R35 验收](../docs/design/r35/acceptance.md)。

- **R34（`44df128` 收口）**：SQLite v25、五维中性多视角对照（`unknown` 时间不伪造、转载折叠、禁政治标签）与按需 AI 分歧简报（真实 `[S#]`）、PDF（≤20 MB，禁云端 OCR）/`.eml`（≤5 MB）入 `local-doc://` 精读舱、历史回流（0 命中不占位）、高亮回顾 `[1,3,7,14,30]` 天、副驾驶四档范围；5 个 `r34:*` 通道；`unpdf`（MIT）与 `postal-mime`（MIT-0）仅桌面主进程。明细见 [R34 验收](../docs/design/r34/acceptance.md) 与 [ADR](../docs/adr/r34-framing-multiformat-and-knowledge-loop.md)。
- **R33（`f8a755e` 收口）**：正文多候选打分与单域名选择器、5 项默认性能优化（桌面入口 -42.3%）、轻负载与冷静阅读模式、包清单 `v0.1.2` 同步脚本与日语精校，均守 SQLite v24 / 266 IPC / 移动端 0 diff；明细见 [R33 验收](../docs/design/r33/acceptance.md) 与 [R33 ADR](../docs/adr/r33-reading-extraction-and-desktop-performance.md)。
- **R31（桌面前端整理）**：桌面新样式入 `src/styles/desktop/` 与 `@layer gn-components`、`check-design-tokens.mjs` 全 0、核心行数上限（`main.ts 350/315`、`backend-service.ts 250`、`App.tsx 450`、`ArticleReaderPane.tsx 500`、`SourcesSection.tsx 420`、`SwarmView.tsx 380`、`DossierWorkspace.tsx 380`、`MobileApp.tsx 350`、`MobileReaderView.tsx 450`）、热点首屏密度与 Doctor 离线门禁；明细见 [R31 验收](../docs/design/r31/acceptance.md) · [R30](../docs/design/r30/acceptance.md) · [R29](../docs/design/r29/acceptance.md)。

## 核心验收样板（零配置桌面闭环）

不配置 API Key、不手填 RSS 时，冷启动桌面端从「纯国内直连」默认公开源拉取实时热点落盘 SQLite，跑通：实时热点（65% 头版精读 + 多源对照 + 35% 实时流与真刷新）；平台与频道（报摊总览 → 单源列表 + 本地正文阅读器与外链）；GitHub 开源（零登录榜单/搜索/README/Releases）；关注与收藏（追踪变化、晨报、高亮批注、离线快照、笔记库）；`Ctrl+K` 检索、屏蔽/关心词置顶、骨架屏与离线诚实空态；按需进「AI 研判台」用真实入库信源发起可选 BYOK/Ollama 研判、推演与复盘（未配密钥明确引导，不阻塞看新闻）。

## 硬禁忌与反例清单

1. **禁 AI 凌驾免费热点**：不得要求填 Key 或装 Ollama 才能拉热点/分类/聚题/阅读；不得把侧栏或主操作做成 AI 为主。
2. **禁假开关/假数据/伪刷新**：UI 不得展示后端未实现的平台开关；首启或失败不得静默以 Mock 假新闻冒充热点，不保留「模拟拉取更新」。
3. **禁协议污染与沙箱串用**：禁拷 `MiroFish`/`BettaFish`/`TrendRadar`/`Folo`/`RSSHub` 及 `MediaCrawler`/绕登录墙爬虫；`WebContentsView` 必须 `sandbox`/`contextIsolation`/`webSecurity` 为 true、`nodeIntegration` 为 false 且绑 `persist:reader-web`，Cookie 禁后台使用。
4. **禁暗黑赛博风与纯黑**：默认亮色大报；夜间纸面只有 `charcoal-ink` 和 R40 的茄紫黄油，克制出版级（默认关、不发光、不霓虹、无纯 `#000000`），再加须用户同意。
5. **禁滥用 WebGL 与不安全注入**：滚动卡/列表不堆玻璃；外图必经本地代理；正文只渲染受控 `ArticleBlock[]`，禁未清洗 HTML 注入与 `dangerouslySetInnerHTML` 渲染评论/译文。
6. **禁无出处 AI 与隐私外传**：事实论断绑定真实 `SourceItem` ID 与原文链接；合成内容标「模拟推演 · 非真实发言」；禁强制登录、云端托管、遥测或未触发外传密钥/本地数据；备份 v4 不含密钥、口令、Cookie、离线正文或图片。
7. **禁放宽门禁**：`[data-glass-host] ≤ 5`、双尺寸静止/移鼠 0 绘制、行数上限、MCP 51/9/7、`plans/` 顶层 2 份、四语等价不得删减或放宽；不改未跟踪 `docs/assets/social-preview.miora`。
8. **时间、差异与聚类诚实**：榜单采集时刻不得伪装为发布时间，未知不显示“报道于”；转载/跨型号年份地区的相似数字不算确认变化；AI 不参与头版排序/变化判定/证据生成；首屏最多五条且同事件不重复占位；部分失败/离线/无缓存如实标覆盖与空态；冻结语料只读、不偷看留出集，未达 97%/90% 记 `WARN_NOT_MET`。
9. **凭据隔离**：Webhook/思源/TTS/Search/WebDAV/SMTP/同步/加密迁移凭据仅经 `safeStorage`（`credentials.enc`），不入 `settings.json`、SQLite、日志、备份 v4、同步明文或 MCP 输出；SMTP/WebDAV/评论/网页监测严守 SSRF 逐跳、TLS、大小/超时与零 JS 护栏。
10. **零 Key 能力与双端边界**：精读舱、听读、本地副驾驶、盲点条、网页监测、零 Key 搜索源、回顶/键盘速览、源包目录与公开评论不得绑付费 Key；`src/mobile/` 与 `src/core/` 保持 0 Node/Electron 导入，新配置仅可选带默认值。

## 验收底线与通用门禁

- **文档与卫生**：`node scripts/check-redline-coverage.mjs`（10 阶段/58 条/60 句，基线 `51229c8`）、`check-markdown-links.mjs`、`check-core-line-limits.mjs`、`pwsh.exe -NoProfile -File sweep-workbench.ps1` 全绿；`plans/` 顶层严格 2 份。
- **静态与构建**：`pnpm typecheck`、`pnpm exec vitest run --maxWorkers=2`、`pnpm verify:i18n`、`pnpm verify:skill-sync`、`pnpm build`、`pnpm build:mobile`；新增行为须有回归。
- **探针与实窗**：`pnpm probe:sources --json`（R27 实测 240/244、239/244 为超时/外部 HTML）、`probe:comments`（12/12）；`pnpm test:e2e`、`verify:r7`/`r9`/`r10`、`verify-r21-visual-matrix.mjs` **严格串行**；静止/非玻璃区移鼠绘制 0、无控制台/页面错误与溢出；移动首屏 ≤ 819,200 B。
- **代码健康与如实记账**：`npx --yes react-doctor@0.9.23 . --yes --no-telemetry --no-supply-chain --no-score --no-cache` 干净源码 0 errors/security/a11y、桌面≤10/总≤17，历史产物单列，官方分 `NOT_RUN`；`pnpm audit:prod` 如实记录；独立样本、真实付费模型与未执行平台/签名/真机项记 `NOT_RUN`；无 Key 不可用、空壳开关、假新闻、霓虹/纯黑、不安全注入、GPL/AGPL、顶层第 3 份计划、削弱断言、凭据入备份/日志/MCP 均不算通过。

## 历史文档索引

- R14–R24 验收样板归档 → [stage-acceptance-r14-r24.md](../docs/archive/stage-acceptance-r14-r24.md)
- R25–R28 边界与实测 → [R25](../docs/design/r25/acceptance.md) · [R26](../docs/design/r26/acceptance.md) · [R27](../docs/design/r27/acceptance.md) · [R28](../docs/design/r28/acceptance.md)
- 完整文档/ADR/红线/工具目录 → [docs/INDEX.md](../docs/INDEX.md) · 术语 → [GLOSSARY.md](../GLOSSARY.md) · 签名 → [CODE_SIGNING.md](../docs/CODE_SIGNING.md)
