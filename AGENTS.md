# GlassNews — Agent Instructions（v0.1.1 · 当前 Stage R28 / 移动 A1–A5）

## 1. 冷启动最小读入

新窗口接手本项目时，**只先读以下 3 个文件**：

1. 本文件（`AGENTS.md`）
2. [plans/SPEC.md](plans/SPEC.md)（冻结规范、验收底线与硬禁忌）
3. [plans/CURRENT.md](plans/CURRENT.md)（当前阶段状态、冻结范围与续接任务）

当前为 R28。R24–R27 各节的「严格零发布」是历史阶段记录；本轮唯一例外与停点按 [R28 交接契约](docs/design/r28/spec-handoff.md)，不放宽其他任何红线。

## 2. 目录边界与文档索引

- `plans/` 根目录**只允许存在 2 份文件**：`SPEC.md` 与 `CURRENT.md`。
- `plans/archive/` 存放历史里程碑，**默认不读取**；按 [R0–R11](plans/archive/HISTORY_R0_R11.md) 和 [R12–R27 / 移动 A1–A5](plans/archive/HISTORY_R12_R27.md) 收拢（保留 `.gitkeep`）。
- `docs/` 为深度设计文档库，按当前任务定向翻查：
  - 项目总设计（定位、方案 B 架构、路线与协议台账）→ [docs/DESIGN.md](docs/DESIGN.md)
  - 产品需求与 `4+1` 视图交互、本地正文阅读、功能边界 → [docs/product-spec.md](docs/product-spec.md)
  - 亮色编辑大报视觉规范、本地正文排版、`liquid-glass` 使用矩阵与 CORS/掉帧护栏 → [docs/ui-design-system.md](docs/ui-design-system.md)
  - Electron TS 单栈架构、SQLite v16 契约、双网络模式与可选 BYOK 路由 → [docs/system-architecture.md](docs/system-architecture.md)
  - 上游开源清单与 MIT 协议防火墙 → [docs/upstream-ecosystem.md](docs/upstream-ecosystem.md)
  - R0–R12 里程碑路线与门禁 → [docs/roadmap.md](docs/roadmap.md)
  - R1–R5 免费实时热点引擎原始施工蓝图（历史参考，已被现行实现吸收）→ [docs/realtime-news-reset-plan.md](docs/realtime-news-reset-plan.md)
  - R11 备份 v4 / 主题身份 ADR → [docs/adr/r11-backup.md](docs/adr/r11-backup.md) · [docs/adr/r11-identity.md](docs/adr/r11-identity.md)
  - Linux x64 适配与验收（已合入主线，发行目标与实测边界）→ [docs/linux-release.md](docs/linux-release.md) · [docs/linux-parity-r2.md](docs/linux-parity-r2.md) · [docs/linux-windows-parity.md](docs/linux-windows-parity.md) · [docs/linux-distribution-parity.md](docs/linux-distribution-parity.md) · [docs/linux-reading.md](docs/linux-reading.md) · [docs/windows-parity-harness.md](docs/windows-parity-harness.md)
  - R14 代码签名与分发准备（SignPath / macOS 未签名说明 / Scoop·Homebrew·Winget 模板）→ [docs/CODE_SIGNING.md](docs/CODE_SIGNING.md)
  - R14 官方 Agent Skill 与 Agent/MCP 使用规范 → [skills/glassnews-assistant/SKILL.md](skills/glassnews-assistant/SKILL.md) · [references/tools-and-cli.md](skills/glassnews-assistant/references/tools-and-cli.md)
  - R16 回访 / R17 每日头版与重要变化 → [docs/design/r16/spec-handoff.md](docs/design/r16/spec-handoff.md) · [docs/design/r17/spec-handoff.md](docs/design/r17/spec-handoff.md) · [R17 报告历史 ADR](docs/adr/r17-report-history.md) · [R17 头版 ADR](docs/adr/r17-front-page.md) · [R17 验收](docs/design/r17/acceptance.md)
  - R18 信息溯源与风声传闻观察室 → [docs/design/r18/spec-handoff.md](docs/design/r18/spec-handoff.md) · [docs/design/r18/brief.md](docs/design/r18/brief.md) · [docs/design/r18/implementation-plan.md](docs/design/r18/implementation-plan.md) · [R18 溯源与传闻 ADR](docs/adr/r18-provenance-and-rumors.md) · [R18 质量门禁 ADR](docs/adr/r18-quality-gate.md) · [R18 验收](docs/design/r18/acceptance.md)
  - R19 创作者与研究者工作台 → [docs/design/r19/spec-handoff.md](docs/design/r19/spec-handoff.md) · [docs/design/r19/brief.md](docs/design/r19/brief.md) · [docs/design/r19/implementation-plan.md](docs/design/r19/implementation-plan.md) · [R19 选题单与导出 ADR](docs/adr/r19-dossiers-and-exports.md) · [R19 MCP Prompts 与证据绑定 AI ADR](docs/adr/r19-mcp-prompts-and-grounded-ai.md) · [R19 验收](docs/design/r19/acceptance.md)
  - R20 精读舱 / 听读 / 副驾驶 / 网页监测与搜索源 → [docs/design/r20/spec-handoff.md](docs/design/r20/spec-handoff.md) · [docs/design/r20/brief.md](docs/design/r20/brief.md) · [docs/design/r20/implementation-plan.md](docs/design/r20/implementation-plan.md) · [R20 精读/听读/副驾驶 ADR](docs/adr/r20-reader-tts-copilot.md) · [R20 网页监测与搜索源 ADR](docs/adr/r20-web-watch-and-search-feeds.md) · [R20 验收](docs/design/r20/acceptance.md)
  - R21 生态互联 / Local-First 同步 / 大报出版自动化 / 播客整理统计 / 聚类双轨 / 工程清债 → [docs/design/r21/spec-handoff.md](docs/design/r21/spec-handoff.md) · [docs/design/r21/brief.md](docs/design/r21/brief.md) · [docs/design/r21/implementation-plan.md](docs/design/r21/implementation-plan.md) · [R21 生态与本地同步 ADR](docs/adr/r21-ecosystem-and-local-sync.md) · [R21 出版/聚类/清债 ADR](docs/adr/r21-briefing-clustering-and-hardening.md) · [R21 验收](docs/design/r21/acceptance.md)
  - R22 全站回顶与键盘速览流 / 双轨源包扩容与报刊目录 / 合规外部真实热议 / SQLite v21 → [docs/design/r22/spec-handoff.md](docs/design/r22/spec-handoff.md) · [docs/design/r22/brief.md](docs/design/r22/brief.md) · [docs/design/r22/implementation-plan.md](docs/design/r22/implementation-plan.md) · [R22 外部评论 ADR](docs/adr/r22-external-discussions.md) · [R22 导航与源包 ADR](docs/adr/r22-navigation-and-sources.md) · [R22 验收](docs/design/r22/acceptance.md)
  - R23 体验收口 × 闭环打通 × 工程拆弹 → [docs/design/r23/spec-handoff.md](docs/design/r23/spec-handoff.md) · [brief](docs/design/r23/brief.md) · [implementation-plan](docs/design/r23/implementation-plan.md) · [R23 深链与采集 ADR](docs/adr/r23-deeplink-capture-and-reading.md) · [R23 实体纠偏与拆弹 ADR](docs/adr/r23-entity-curation-and-hardening.md) · [R23 验收](docs/design/r23/acceptance.md)
  - R24 稳态自愈 × 跨语同题 × 无障碍 × 欠账清零 → [docs/design/r24/spec-handoff.md](docs/design/r24/spec-handoff.md) · [brief](docs/design/r24/brief.md) · [implementation-plan](docs/design/r24/implementation-plan.md) · [R24 稳定性与恢复 ADR](docs/adr/r24-stability-and-recovery.md) · [R24 跨语聚合 ADR](docs/adr/r24-xlingual-clustering.md) · [R24 无障碍与动效 ADR](docs/adr/r24-a11y-and-motion.md) · [R24 验收](docs/design/r24/acceptance.md) · [实窗回填清单](docs/design/r24/manual-checklist.md)
  - R26 架构瘦身 × 信源体检 × 聚类精度调优 → [docs/design/r26/brief.md](docs/design/r26/brief.md) · [spec-handoff.md](docs/design/r26/spec-handoff.md) · [implementation-plan.md](docs/design/r26/implementation-plan.md) · [acceptance.md](docs/design/r26/acceptance.md) · [核心合拢与瘦身 ADR](docs/adr/r26-core-unification-and-slimming.md) · [信源体检与聚类调优 ADR](docs/adr/r26-source-health-and-clustering-tuning.md)
  - R27 彻底审阅修复（5 轨补审台账 · P0/P1/P2 清零 · 严格零发布）→ [docs/design/r27/brief.md](docs/design/r27/brief.md) · [spec-handoff.md](docs/design/r27/spec-handoff.md) · [implementation-plan.md](docs/design/r27/implementation-plan.md) · [acceptance.md](docs/design/r27/acceptance.md) · [R27 解析后 SSRF 与会话策略 ADR](docs/adr/r27-dns-guard-and-session-policy.md)
  - R28 发版前审阅、清理、公开门面与分阶段验收 → [简报](docs/design/r28/brief.md) · [交接](docs/design/r28/spec-handoff.md) · [实施计划](docs/design/r28/implementation-plan.md) · [验收账本](docs/design/r28/acceptance.md)
  - R14–R23 红线原句（逐字归档，供审计）→ [覆盖对照](docs/redlines/COVERAGE.md) · [R14](docs/redlines/r14.md) · [R15](docs/redlines/r15.md) · [R16](docs/redlines/r16.md) · [R17](docs/redlines/r17.md) · [R18](docs/redlines/r18.md) · [R19](docs/redlines/r19.md) · [R20](docs/redlines/r20.md) · [R21](docs/redlines/r21.md) · [R22](docs/redlines/r22.md) · [R23](docs/redlines/r23.md)
  - 术语表（要闻、报道差异、相似转载、一手出处线索、风声与传闻、传闻待证/已实锤/已辟谣；自托管同步、本地跨设备同步、端到端口令加密、播客附件、本地周报、语义向量重排；回到顶部/回到原位、键盘速览流、双轨专业源包、精选报刊目录、能力微标、外部真实网友评论、登录墙诚实降级、评论观点提炼、评论缓存；安全模式、崩溃循环断路器、哨兵文件、迁移前快照、跨语同题、双语实体词典、留存预览、界面缩放）→ [GLOSSARY.md](GLOSSARY.md)
  - Mobile Stage A1（仅 `mobile` 分支解冻 `src/mobile/`：零 Node/Electron 纯 TS 核心 + Capacitor 9 Android + 4 Tab 真实阅读闭环）→ [docs/design/mobile-a1/brief.md](docs/design/mobile-a1/brief.md) · [docs/design/mobile-a1/spec-handoff.md](docs/design/mobile-a1/spec-handoff.md) · [docs/design/mobile-a1/implementation-plan.md](docs/design/mobile-a1/implementation-plan.md) · [共享核心与存储 ADR](docs/adr/mobile-a1-shared-core-and-storage.md) · [Capacitor Android 与安全 ADR](docs/adr/mobile-a1-capacitor-android-and-security.md) · [A1 验收](docs/design/mobile-a1/acceptance.md)
  - Mobile Stage A2（Zero-AI First 四大支柱：R22 合规外部热议 + R21 WebDAV 端到端加密跨设备同步与硬件保险箱 + 原生 TTS/播客听读 + 轻量去噪与 Android 原生质感四件套）→ [docs/design/mobile-a2/brief.md](docs/design/mobile-a2/brief.md) · [docs/design/mobile-a2/spec-handoff.md](docs/design/mobile-a2/spec-handoff.md) · [docs/design/mobile-a2/implementation-plan.md](docs/design/mobile-a2/implementation-plan.md) · [WebDAV 同步与保险箱 ADR](docs/adr/mobile-a2-sync-and-vault.md) · [评论听读与原生融入 ADR](docs/adr/mobile-a2-comments-audio-and-native.md)
  - Mobile Stage A3（全能力收口与生产就绪：R17 头版差异 + R18 风声观察室 + R21 晨报周报统计 + R19 跨端选题单与图卡 + 严格可选 BYOK AI 四件套 + FreshRSS/Miniflux 与 Search/Web Watch 生态订阅 + 平板/折叠屏 65/35 自适应 + Android 锁屏听读/零权限快捷方式 + R8/Release 加固 + SQLite v3）→ [docs/design/mobile-a3/brief.md](docs/design/mobile-a3/brief.md) · [docs/design/mobile-a3/spec-handoff.md](docs/design/mobile-a3/spec-handoff.md) · [docs/design/mobile-a3/implementation-plan.md](docs/design/mobile-a3/implementation-plan.md) · [BYOK/选题单与情报 ADR](docs/adr/mobile-a3-byok-dossiers-and-intelligence.md) · [生态/平板/Android 生产 ADR](docs/adr/mobile-a3-ecosystem-tablet-and-android-production.md)
  - Mobile Stage A4（A3 清债闭环 × 业务深水扩张 × 性能瘦身与生产候选版：智能频道与本地 If-Then 规则 + 原生 JobScheduler 后台摘要 + 局域网临时 HTTPS 证书 Pinning 直传与 `.gnxfer` 加密迁移包 + 零权限头版小组件 + 离线图片 LRU/播客连播/睡眠定时 + 冷启瘦身与严格 CSP + 严格 Android 6 权限 + SQLite v4）→ [docs/design/mobile-a4/brief.md](docs/design/mobile-a4/brief.md) · [docs/design/mobile-a4/spec-handoff.md](docs/design/mobile-a4/spec-handoff.md) · [docs/design/mobile-a4/implementation-plan.md](docs/design/mobile-a4/implementation-plan.md) · [智能频道/规则与后台同步 ADR](docs/adr/mobile-a4-smart-channels-rules-and-bg-sync.md) · [局域网直传与迁移加密 ADR](docs/adr/mobile-a4-lan-transfer-and-migration-crypto.md) · [性能/原生体验与验收 ADR](docs/adr/mobile-a4-performance-native-ux-and-verification.md)
  - Mobile Stage A5（本地并入准备：双端兼容、缺陷台账、Android 验收、严格零发布）→ [A5 简报](docs/design/mobile-a5/brief.md) · [A5 交接](docs/design/mobile-a5/spec-handoff.md) · [A5 实施计划](docs/design/mobile-a5/implementation-plan.md) · [并入策略与双端红线 ADR](docs/adr/mobile-a5-merge-and-dual-platform-guardrails.md) · [A5 验收](docs/design/mobile-a5/acceptance.md)

## 3. 项目硬红线（不可违背）

1. **Zero-AI First（免费实时热点第一原则）**：零注册、零登录、零 API Key 开箱免费获取并阅读全网实时热点与新闻永远是第一主价值。严禁将基础新闻拉取、同题聚合、8 档分类（含独立「AI 圈」跨板块聚合与独立体育）、三层应用内阅读、应用内免 Key 免费直译、`Ctrl+K` 搜索与关键词过滤绑定到任何付费或 BYOK AI 模型；所有 AI 能力（多方研判、趋势推演、模拟群体访谈、AI 精译/摘要）严格退回按需触发的可选增强层。
2. **双网络模式与真数据诚实红线**：必须先打稳「纯国内直连」默认源包 100% 可用，再叠加可显式切换的「全球全源」模式；采集器必须单源隔离容错并暴露真实健康状态。严禁在界面渲染后端未接通的空壳平台开关；严禁生产路径静默回退写死 Mock 假新闻冒充热点或保留伪刷新按钮；离线无缓存必须展示诚实空态与重试入口。
3. **MIT 协议防火墙与合规采集红线**：GlassNews 采用 MIT License。只允许集成或魔改 MIT / Apache-2.0 / ISC / BSD 等宽松协议底座（含 `@mozilla/readability` [Apache-2.0] 与 `linkedom` [ISC]）；**严禁向本仓库拷入任何 GPL / AGPL 上游源码**（如 `MiroFish`、`BettaFish`、`TrendRadar`、`Folo`、`RSSHub`），严禁引入 `NanmiCoder/MediaCrawler` 或绕过微博、X (Twitter) 登录墙/反爬风控的侵入式爬虫（微博仅采公开热榜与公开导语；X 仅支持用户自填外部 RSSHub 或快捷导入）。应用内「原貌网页模式」（`WebContentsView`）必须绑定独立沙箱分区 `persist:reader-web`（`sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`、`webSecurity: true`），仅限用户交互浏览，严禁将分区 Cookie 用于后台爬虫。
4. **编辑大报、暖炭黑墨与 65/35 精读红线**：坚持现代编辑大报（4 套亮色矿石纸面 + 第 5 套出版级可选夜间纸面 **「暖炭黑墨（`charcoal-ink`）」** + `220/56px` 侧栏 + `44px` 无边框融合顶栏 + 方案 B `4+1` 双栏视图统一 `65% / 35%` 纵向细线中轴 + 内置干净本地正文阅读器）；默认纸面仍为 `studio-white`，`charcoal-ink` 仅在用户主动选择或开启默认关闭的「跟随系统深浅色」时生效；**永远严禁黑底霓虹赛博风、发光边框与纯 `#000000` 暗黑**。
5. **WebGL2 与 CORS 防护**：`liquid-glass` 仅用于悬浮导航胶囊、主动作按钮、滑动解锁与精选浮窗；同视口活跃 `[data-glass-host]` 严格 `≤ 8` 个，降级探针使用真实属性 `data-glass-host` / `data-glass-ready` / `data-glass-fallback`；所有外部图片与头像必须经本地 `backend:proxy-image` 转发，禁止跨域图片污染 WebGL2 DOM 折射画布。1440×900 与 1180×760 稳定后静止与非玻璃区移鼠 WebGL2 绘制必须为 0，不得放宽断言。
6. **Tailwind v4 `@layer` 隔离与前端模块化边界**：严禁在 `globals.css` 顶层编写未分层的 `* { box-sizing: border-box; }` 或 `button { border: 0; }`（会覆盖 `@layer utilities` 中的 `box-content` 导致 `GlassActionButton` 中文裁字）；新增样式全部落入 `@layer gn-components`；严禁将全站多视图堆入单个 `App.tsx` 或编写压缩单行 CSS。
7. **100% Local-First + 单栈隐私边界**：锁定 **Electron 主进程单栈（TypeScript + `node:sqlite` + Electron `net.fetch`）**，零 Python/uv 运行时依赖，零注册、零官方云端服务器、零遥测、不上传 API Key 或本地浏览记录；可选 AI 研判/推演的事实论断必须严格回溯至真实 `SourceItem` ID 与原帖链接；合成模拟内容必须显式标记「模拟推演 · 非真实发言」。
8. **真实信源先于 AI 扩张门禁**：方案 B 为 `4+1`（信息阅读 `实时热点` / `平台与频道` / `GitHub 开源` / `关注与收藏`，可选增强 `AI 研判台` 含 `多方研判` / `趋势推演` / `预测复盘`）。GitHub 专栏仅在具备真实 Electron 桥接的桌面环境显示；移动开发遵守下方 A1–A5 红线。
9. **持久层与发版基线**：SQLite 采用增量 **schema v23**，兼容 v13–v22 迁移，工作台备份保持 **v4**（兼容读取 v1–v4，可选 `data.r21` / `data.r23`，绝不导出凭据、Webhook URL/Token/Secret、思源 Token、TTS/Search/同步/SMTP/口令凭据、离线正文、会话、图片、`external_comment_cache`、`text_embeddings_cache`、`reading_history`、`stability_events` 或 `health_snapshots`），应用版本处于 **`0.1.1` 开发态（Stage R26，暂不发布：不 push、不打 tag、不建 Release）**。纯国内默认 27 源，全球默认共 56 源，共 11 套默认全部关闭的可选专业源包（严格先实网探针后锁表）；内置 99 条精选报刊目录（静态只读验证 HTTPS 源，不改变开箱源集）；保留全部既有 IPC 通道兼容，不调用真实付费模型；MCP 保持 **51 Tools / 9 Resources / 7 Prompts**；`electron/release-config.ts` 已绑定 GitHub 更新通道 `https://github.com/Lucy77m/GlassNews`（`electron-builder.yml` publish 指向 `Lucy77m/GlassNews`，保留最高优先级 `GLASSNEWS_UPDATE_FEED_URL` 且打包态仅放行 loopback，支持 `GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 显式关闭，开发态停在 `dev` 不请求 GitHub API）。`src/components/liquid-glass/` 严格冻结，`git diff -- src/components/liquid-glass/` 必须为空。既有新配置（`SettingsV1.network.sourceProxyModes`、`SettingsV1.appearance.language`、`SettingsV1.appearance.followSystemDark`、`SettingsV1.appearance.splitRailPercent`、`SettingsV1.appearance.motion`、`SettingsV1.appearance.uiScale`、`SettingsV1.reading.spotlightKeywords`、`SettingsV1.reading.tts`、`SettingsV1.sources.searchProviders`、`SettingsV1.byok.copilotTokenBudget`、`SettingsV1.byok.embeddingRerank`、`SettingsV1.byok.commentSynthesisTokenBudget`、`SettingsV1.shortcuts.keymap`、`SettingsV1.agentApi`、`SettingsV1.automation`、`SettingsV1.briefing.scheduleSlots`、`SettingsV1.briefing.smtp`、`SettingsV1.sync`、`SettingsV1.sources.enabledSourcePacks`、`SettingsV1.maintenance.autoRetention`、`SettingsV1.stability.crashRecovery`）均以**带默认值的可选字段**扩展，旧 `settings.json` 与备份 v4 必须继续可读。
10. **核心文件行数上限**：`electron/main.ts ≤ 350` 行、后端兼容门面 `electron/backend-service.ts ≤ 250` 行、应用壳 `src/app/App.tsx ≤ 450` 行、正文阅读器 `src/components/reader/ArticleReaderPane.tsx ≤ 500` 行、信源设置容器 `src/components/settings/sections/SourcesSection.tsx ≤ 420` 行、`src/views/swarm/SwarmView.tsx ≤ 380` 行；活跃桌面代码通过 React Doctor 的 0 错误门禁。新增主进程服务必须独立成模块并通过 `electron/ipc/` 或初始化协调器挂载，不得把业务堆入 `main.ts`。
### 移动 A1–A5 硬红线

- 免费热点、聚合、搜索与阅读保持免登录、免 Key。AI 仅按需启用。失败显示真实状态，无缓存可重试。移动端不移植桌面 R23–R25 新体验。
- `src/mobile/` 与 `src/core/` 禁止 Node/Electron 依赖。保持 Capacitor 9、8 个自有桥插件、三种存储驱动 schema v4。不得引入玻璃宿主、危险 HTML、可执行 localStorage 或生产假数据。四语键与占位符等价，首屏 JS ≤ 819,200 B，MobileApp.tsx ≤ 350 行，MobileReaderView.tsx ≤ 450 行。
- Android 精确七项权限（统一省略 `android.permission.`）：`INTERNET`、`ACCESS_NETWORK_STATE`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`、`RECEIVE_BOOT_COMPLETED`、`ACCESS_LOCAL_NETWORK`。最后一项只在用户主动发起 LAN 配对或私有 WebDAV 连接时按需申请，启动及后台不弹窗，拒绝后提示并停止。合并清单与最终 APK 双核对，AAB 独立检查。
- 禁止系统备份与明文流量。严格 CSP 保持 default/script/connect 仅 self、object/frame 为 none，脚本禁内联及 eval。LAN 直传核对临时 HTTPS 证书指纹。保险箱仅接受 `webdav-sync-secret:`、`sync-passphrase:`、`byok-api-key:`、`feed-sync-secret:`，后缀仅 1–80 个 ASCII 字母、数字、点、下划线或连字符。密钥、口令、令牌、Cookie 和会话不得进普通备份、同步明文、日志或诊断。离线正文、图片、评论缓存及阅读历史不进工作台备份。加密迁移独立执行白名单和防重放校验。

### Stage R14–R23 红线索引

> 下表只保留导航与一句话硬规则；各阶段详情按原文逐字存放，迁移前后逐句对照见 [COVERAGE.md](docs/redlines/COVERAGE.md)，自动校验命令为 `node scripts/check-redline-coverage.mjs`。

| 编号 | 主题 | 一句话硬规则 | 详情链接 |
| --- | --- | --- | --- |
| R14 | 跨平台 × 四语 × 原貌双语 × 本地 Agent 底座 | 仅传输故障可单次换路，原貌沙箱与本地 Agent 凭据边界不得放宽。 | [R14 红线全文](docs/redlines/r14.md) |
| R15 | 生命周期 × 规则推送 × 源包 × 暖炭纸面 × 四语收口 | 守住 `4+1` 导航、Webhook 凭据隔离、源包先测后锁与暖炭光学/四语门禁。 | [R15 红线全文](docs/redlines/r15.md) |
| R16 | 桌面回访与个人主线 | 仅限桌面回访、证据核对、可撤销排除与本地趋势；移动端、云同步和协作冻结。 | [R16 红线全文](docs/redlines/r16.md) |
| R17 | 每日头版 × 重要变化 × 时间可信 | 头版与差异必须 Zero-AI 确定性、时间诚实且证据可回溯。 | [R17 红线全文](docs/redlines/r17.md) |
| R18 | 信息溯源 × 转载去噪 × 风声传闻 | 溯源与传闻须中性可核验、按需发现，冻结质量门禁不得作弊。 | [R18 红线全文](docs/redlines/r18.md) |
| R19 | 创作者与研究者工作台 | 选题单与创作导出须保护用户资产、安全 HTML、时间诚实与凭据隔离。 | [R19 红线全文](docs/redlines/r19.md) |
| R20 | 精读舱 × 听读 × 本地情报副驾驶 × 第三数据源 | 精读、听读和本地证据问答免 Key，第三数据源严守无脚本与 SSRF。 | [R20 红线全文](docs/redlines/r20.md) |
| R21 | 生态互联 × 本地同步 × 出版自动化 × 工程清债 | 自托管同步与出版自动化须隔离凭据、守 SSRF/TLS，聚类零作弊。 | [R21 红线全文](docs/redlines/r21.md) |
| R22 | 全站回顶 × 双轨源包 × 合规外部热议 | 回顶、源包与公开评论不得新增玻璃或越权抓取，SSRF 与备份边界不变。 | [R22 红线全文](docs/redlines/r22.md) |
| R23 | 体验收口 × 闭环打通 × 工程拆弹 | 体验闭环全部免 Key，深链、导入、备份安全与首包/光学/行数门禁不退化。 | [R23 红线全文](docs/redlines/r23.md) |



## 4. 历史教训与防偏航守则（2026-12-14 复位复盘）

### 4.1 为什么此前发生了「本末倒置」

1. **精装 Mock 样板制造了“信源已就绪”的幻觉**：M1 用 4 条静态假新闻撑起 4 个大视图的杂志质感。
2. **未接通真实数据源就过早堆砌重度研究流**：M1.5 在 0 条实时热榜流入前做完了关注生命周期、手动快照与变化日志。
3. **跳过多平台免费热榜并抢跑 AI**：M2 仅落了一个默认列表为空的 34 行 RSS 解析器（UI 8 个平台开关全是空壳），随后直接去接 M3 AI 研判接口。
4. **导航权重与代码体量倒挂**：旧版 4 个主视图有 3 个围着 AI 与预测打分转（7,000+ 行），真实新闻获取不足 80 行。

### 4.2 开工前三条强制自检

1. **Zero-AI 灵魂拷问**：每次立项、排期或加功能前先问：**「如果用户不填任何 API Key、不手动贴一条 RSS，这次改动是否能让他每天免费获取和阅读实时热点更好用？」** 若答案是否定的且基础热点链路尚未打穿，一律让路。
2. **严禁空壳开关与先测后锁**：UI 上出现的所有信源开关必须对应真实后端适配器；新增或调整默认源前，**必须先跑实网只读探针**验证可达性、字段完整度与响应耗时（锁表 `tests/fixtures/sources-probe.json`），绝不凭印象写配置。
3. **先改账本再动代码**：任何方向或优先级调整，必须在动手改业务源码前先同步更新 `AGENTS.md`、`plans/SPEC.md`、`plans/CURRENT.md` 与 `docs/`，清理自相矛盾旧指令后再施工。

## 5. 常用命令与验收方式

- `pnpm dev`：启动 Electron + Vite 开发窗口
- `pnpm typecheck`：TypeScript 类型检查（web + node 双工程）
- `pnpm build`：`electron-vite` 主进程、Preload 与渲染进程构建
- `pnpm test`：Vitest 单元测试（`tests/**/*.test.ts`）
- `pnpm test:e2e`：Playwright 隔离打包态/源码桌面 E2E
- `pnpm verify:r11`：R11 数据/性能/迁移单测与独立桌面 E2E（先 `pnpm build`）
- `pnpm verify:desktop` / `verify:r7` / `verify:r9` / `verify:r10`：顺序执行的真实 Electron 窗口回归（禁止并发开窗抢焦点）
- `pnpm probe:sources`：信源实网只读探针（`--json` 输出）
- `pnpm package:win`：构建 Windows NSIS 安装包与 Portable 便携版，产物落在 `release/`
- `pnpm verify:r11:portable`：便携版隔离运行验收（默认读取 `release/GlassNews-Portable-0.1.1-x64.exe`；若另有历史包，用 `pwsh.exe -NoProfile -File scripts/verify-r11-portable.ps1 -Package <历史包路径>`）。
- `npx --yes react-doctor@0.9.23 . --yes --no-telemetry --no-supply-chain`：本地 React Doctor 静态诊断。官方分数需要向外部服务发送诊断，未经授权不启用，只记本地结果，官方分数记 NOT_RUN。
- Stage R14 新增门禁：`pnpm verify:skill-sync`（Agent Skill 文档同步）、`pnpm package:skill`（产出 `release/glassnews-skill-0.1.1.zip`）、`pnpm package:linux`（Linux AppImage/deb，需 Linux）、`pnpm package:mac` / `package:mac:dir`（macOS dmg，需 macOS，未发布）；`pnpm build` 同时产出 `out/cli/glassnews.mjs`（`bin.glassnews`）
- Stage R15 新增门禁：`pnpm verify:i18n`（四语词典等价 + 活跃桌面视图静态漏译扫描）、`pnpm verify:desktop` 扩展暖炭黑墨纸面零绘制抽检；实窗回归仍须严格串行
- Stage R17–R24 新增门禁：`pnpm verify:r17` / `verify:r18` / `verify:r19` / `verify:r20` / `verify:r21` / `verify:r22` / `verify:r23` / `verify:r24`、`pnpm benchmark:r17` / `benchmark:r18` / `benchmark:r19` / `benchmark:r20` / `benchmark:r21` / `benchmark:r22` / `benchmark:r23` / `benchmark:r24`（压测结果落盘 `artifacts/r17..r24/`）、`pnpm verify:r18:quality` / `pnpm verify:r24:quality`、`node scripts/verify-r21-visual-matrix.mjs`（5 纸面 × 4 语 × 双尺寸 40 组合）、`pnpm probe:sources --json`、`pnpm verify:r24:manual`（顺序实窗 + 便携双轮）；文档门禁 `node scripts/check-redline-coverage.mjs` / `node scripts/check-markdown-links.mjs` / `pwsh.exe -NoProfile -File sweep-workbench.ps1`；隔离打包输出目录用 `--config.directories.output=release/r24`、`GLASSNEWS_SKILL_OUTPUT_DIR=release/r24 pnpm package:skill`；便携版验收前须清除 `ELECTRON_RUN_AS_NODE` 环境变量

- Mobile Stage A5：当前仅使用 `mobile` 合并已确认的桌面基线，合并与后续波次门禁见 [A5 交接与门禁](docs/design/mobile-a5/implementation-plan.md) 与 [W1 审计](docs/design/mobile-a5/merge-audit.md)。
- Stage R25：Electron 固定 45.8.2；`pnpm verify:r25`、R24 生产质量门禁和 R25 语料完整性检查可验证；原 `verify:r25:quality` 为已封存的历史审计，稳定版不运行，不重新计分。`verify:r25:shell`、`verify:r25:drill` 和既有实窗序列禁止并发，隔离输出 `release/r25/`。
- Stage R26：先读 [R26 实施计划](docs/design/r26/implementation-plan.md) 与 [R26 验收账本](docs/design/r26/acceptance.md)；本地 `main` 分波 W0–W6 提交，严格零发布，不生成 `release/r26/`；React Doctor 本地检查一律加 `--no-telemetry --no-supply-chain --no-score`（官方分记 `NOT_RUN`）；聚类调优严守防过拟合防火墙，仅使用 r17 tuning / r24 dev / r25 dev 迭代。
- Stage R27：先读 [R27 实施计划](docs/design/r27/implementation-plan.md) 与 [R27 验收账本](docs/design/r27/acceptance.md)（含 W0 五轨补审台账）；本地 `main` 分波 W0–W6 提交，严格零发布，不生成 `release/r27/`；新增 `pnpm test:perf` 与 `pnpm audit:prod` 门禁见计划；React Doctor 一律 `--no-telemetry --no-supply-chain --no-score`。

## 6. 阶段收口与归档

阶段完成或方案被替换时，先刷新 `plans/CURRENT.md` 与相关文档；`plans/archive/` 只保留 `.gitkeep` 与现有两份连续历史索引，不堆积碎片 `CURRENT_*.md`。详细证据回溯原验收或 Git，不把历史归档当现行规范。

## R24 延续约束（SQLite v23，Backup v4）

1. **自愈不静默改数据**：任何从快照/备份恢复必须经用户确认并先留当前库副本；安全模式只关停功能、不删任何数据。
2. **稳定性数据隔离**：`stability_events` / `health_snapshots` 不进 Backup v4、不进 MCP 输出；诊断包经硬脱敏，不含路径、Token、Cookie。
3. **跨语零作弊**：冻结 600 对集只读；holdout 不参与调参；词典静态离线、运行时零外发标题；未达标如实 `WARN_NOT_MET`；`zh-zh`/`en-en` 路径不得退化。
4. **a11y 与光学护栏**：检查器零新增依赖；`liquid-glass/` 零改动；`[data-glass-host] ≤ 8`、静止/移鼠 WebGL2 绘制 = 0；新样式全入 `@layer gn-components`；不引入纯黑/霓虹/发光边框。
5. **429 不换通路**：沿用 R14；退避只影响频率，不改路由、不改用户已保存代理模式。
6. **门面行数与零发布**：`main.ts ≤350`；零 push/tag/Release；`plans/` 顶层 2 份；MCP 保持 **51 Tools / 9 Resources / 7 Prompts**（本阶段不新增 MCP 工具，避免 skill-sync 抖动）。

## R25 开发态补充（Windows 桌面精修，严格零发布）

1. 开工读[锁定计划](docs/design/r25/implementation-plan.md)、[D1–D13 与波次](docs/design/r25/spec-handoff.md)及[用户确认的稳定版范围](docs/adr/r25-windows-stability-scope.md)。先记账后改代码；只在本地 main 分波提交。
2. R14–R23 归档和 COVERAGE 对应既有行逐字保持不变，守恒门禁以基线 51229c8 校验；R24 的自愈、备份、光学、离线跨语与数据边界继续适用。
3. Windows 快捷方式只操作确属本应用的目标，自动测试隔离；所有实窗验证串行。故障演练不改真实用户库，不用物理满盘或系统断网冒充受控注入。
4. R25 生产沿用 R24 跨语逻辑和原门禁，保留冻结集、R24 数据和测试断言。仅实验可用开发集调参；已审计留出集永远不作为调参输入或重跑对象。实验对稳定版生产门禁为 NOT_APPLICABLE；未实测记 NOT_RUN，不能记 PASS。
5. 保留 SQLite v23、Backup v4、MCP 51/9/7；主入口不超过 350 行。签名、发布、改远端、改设置结构和新增 MCP 工具均不在本轮范围。

## R26 开发态补充（架构瘦身 · 信源体检 · 聚类精度调优，严格零发布）

1. 开工先读[R26 简报](docs/design/r26/brief.md)、[交接](docs/design/r26/spec-handoff.md)、[实施计划](docs/design/r26/implementation-plan.md)、[验收账本](docs/design/r26/acceptance.md)与两篇 ADR（[核心合拢与瘦身](docs/adr/r26-core-unification-and-slimming.md)、[信源体检与聚类调优](docs/adr/r26-source-health-and-clustering-tuning.md)）。先改账本再动代码；按 W0 → W6 在本地 `main` 分波提交（Author `Lucy77m`），每波先通过 `pnpm typecheck` 与定向验收；严格零发布（不 push、不打 tag、不建 Release），不生成 `release/r26/` 桌面安装包。
2. 双端边界与瘦身：聚类内核合拢至 `src/core/clustering/`，`xlingual-engine.ts` 词典依赖注入、未注入返回 `null`；`electron/backend/clustering.ts` 与 `clustering-xlingual.ts` 仅作极薄桌面装配与兼容导出；删除 `src/core/clustering-r22/` 并更新 `src/core/sources-bridge.ts`；十大桌面巨文件拆瘦并保留原路径兼容导出；Schema 归并 `electron/backend/migrations/`、IPC 按域归并并拆瘦 `mcp-ipc.ts`，100% 既有 IPC 通道名不变；`src/components/liquid-glass/` 零改动；`release/r16..r25/`、本地 `backup/*` 分支、`D:/GlassNews-mobile` 及其残留 worktree、`docs/assets/social-preview.miora` 严禁改动或删除。
3. 本地 React Doctor 警告压至 ≤ 40（0 errors / 0 security / 0 accessibility），一律加 `--no-telemetry --no-supply-chain --no-score`，官方分记 `NOT_RUN`；扩展 `scripts/check-core-line-limits.mjs` 棘轮覆盖 10 个拆瘦文件与 2 个移动入口。
4. 信源体检与运行时健康：升级离线探针与真实 ID 评论探针；先修解析器（`nikkei-asia` / `meituan-tech` / `dir-kr-hani` 等 `parseableTime=0`）；两轮确认结构性坏源或 >90 天僵尸源只做 1:1 同层/同语/同分类公开源替换，守住默认纯国内 27 源 / 全球 56 源、11 套源包、99 条目录、12 路评论源，实网 100% 通过后再重锁 `tests/fixtures/sources-probe.json`；运行时修复 `source-quality.ts` 的 `error_kind` 列名与 `SourceHealthCheckupPanel.tsx` 的 `sources.networkMode === 'global'`，新增健康字段均为向后兼容可选字段，不升 SQLite v23，0 新增 `[data-glass-host]`，四语同步。
5. 聚类调优与防过拟合防火墙：严禁偷看、打印或分析冻结 600 对 validation（`tests/fixtures/r17-corpus/aggregation-pairs.json`）、R24 holdout 70 对（`tests/fixtures/r24-xlingual/`）及 R25 已封存 176/204 留出集的逐对错例；仅允许使用 r17 tuning（128 对）、r24 dev（163 对）、r25 dev（178 对）与通用 IR/NLP 原理迭代；硬不退化基线为冻结 600 对整体 ≥ P 0.8883 / R 0.7952（`zh-zh`、`en-zh` 均 1.00/1.00，`en-en ≥ 0.8844/0.7887`）、R24 70 留出 ≥ P 0.9000 / R 0.3000、R16 300 派生与 R18 315 变化对全绿，未达旧 97%/90% 门槛如实记 `WARN_NOT_MET`。Embedding 重排默认 `enabled: false`，仅显式启用时对灰区 [0.14, 0.36) 触发，读写 `text_embeddings_cache`，8s 超时或异常静默回退词法分，单次同步调用配额上限，单测全程 Mock，严守 Zero-AI First；新增独立 R26 端到端聚题基准（四向零重叠并 SHA256 锁）。
6. 保持 SQLite v23、Backup v4、MCP 51/9/7、`SettingsV1` 仅可选兼容扩展、Android 精确 7 权限、`src/core/` 与 `src/mobile/` 0 处 Node/Electron 导入、`src/components/liquid-glass/` 零 diff、同视口 `[data-glass-host] ≤ 8` 与静止/移鼠 WebGL2 绘制 0；新增 CSS 全部落入 `@layer gn-components`。
7. 硬停止条件（立即停止并汇报，禁止猜测或降标绕过）：实网双轮探针发现多个默认源（含全球源）因本机代理/网络环境大面积超时而无法判定真坏源；任何聚类改动导致 R24 70 留出或冻结 600 任一子项退化且 2 轮通用 IR 修正无法消解；移动端首包 JS 逼近或超出 550 KB 安全线，或 Android 权限清单出现第 8 项权限。

## R27 开发态补充（彻底审阅修复 · 严格零发布）

2026-12-20 W2.2 追加确认：修复默认拒绝下载影响的全部桌面导出。应用生成的文件走原生保存对话框，成功落盘后才报成功，取消不报成功，网页下载保持默认拒绝。保留既有 IPC 通道、浏览器与移动端行为。

2026-12-20 追加顺序为 W2 → W2.1（重做 W0，五轨只读补审与立账）→ W2.2（重走 W1 安全修复与验收）→ W2.3（重走 W2 数据层、MCP/CLI、设置与并发修复及验收）→ W3。每波单独验收与本地提交，原 W0–W2 记录保留。

1. 开工先读[R27 简报](docs/design/r27/brief.md)、[交接](docs/design/r27/spec-handoff.md)、[实施计划](docs/design/r27/implementation-plan.md)、[验收账本](docs/design/r27/acceptance.md)。先改账本再动代码；按 W0 → W6 在本地 `main` 分波提交（Author `Lucy77m`），每波先 `pnpm typecheck` 与该波定向测试通过；严格零发布（不 push、不打 tag、不建 Release），不生成 `release/r27/`。
2. W0 已完成：5 轨补审立账（预置 18 条实锤 + 新发现 51 条：0 P0 / 11 P1 / 32 P2 / 26 P3，未发现新 P0）；基线快照 `artifacts/r27/w0-baseline.json`（typecheck 退出 0；`pnpm test --maxWorkers=2` 229 文件 / 1485 用例通过 / 22 跳过；React Doctor 40 条警告 0 errors/security/a11y；官方源 audit 生产 0、全量 25 条；桌面入口 1,237,279 B；移动首屏 502,699 B；`release/r16..r25` 64 文件哈希全部 OK）。
3. 冻结契约：SQLite v23、Backup v4、MCP 51/9/7、既有 IPC 通道名不变、`SettingsV1` 仅带默认值可选扩展、Android 精确 7 权限、`src/core/` 与 `src/mobile/` 零 Node/Electron 导入、移动首屏 JS ≤ 819,200 B、`src/components/liquid-glass/` 零 diff、`[data-glass-host] ≤ 8` 与静止/移鼠 WebGL2 绘制 0；`release/r16..r25/` 哈希零变动、`plans/` 顶层 2 份、`docs/assets/social-preview.miora` 原样未跟踪、不改 `D:/GlassNews-mobile` 与本地 `backup/*` 分支；冻结 600 对 / R24 holdout 70 对 / R25 封存集不偷看不打印不调参。
4. 关键决策：SSRF 解析后只拦环回/链路本地/元数据/未指定地址及其 IPv4-mapped 形式，不拦 RFC1918/`100.64/10`/`198.18/15`，DNS 失败交给 fetch，代理路径不本地解析，loopback 显式豁免，TOCTOU 残余风险入 ADR；会话权限默认拒绝仅放行 `fullscreen` 与 `clipboard-sanitized-write`，下载默认取消（`defaultSession`、`persist:reader-web`、捕获窗口都装）；不引入代码签名，更新链加固并用测试锁定，无签名验证记 `WARN_NOT_MET`（风险接受）；读者代理失败 fail-closed；MCP/CLI 只读打开并返回 `DB_BUSY`/`DB_UNAVAILABLE`/`SCHEMA_NEWER_THAN_SUPPORTED`；计时测试阈值一字不改，`vitest` 默认 `maxWorkers=2` + 独立 `perf-serial` project。
5. 行数与验收护栏不放宽：`electron/main.ts ≤ 350`、`electron/backend-service.ts ≤ 250`、`src/app/App.tsx ≤ 450`、`ArticleReaderPane.tsx ≤ 500`、`SourcesSection.tsx ≤ 420`、`SwarmView.tsx ≤ 380`、移动 `MobileApp.tsx ≤ 350`、`MobileReaderView.tsx ≤ 450`；React Doctor 一律加 `--no-telemetry --no-supply-chain --no-score`，官方分 `NOT_RUN`；未实测项记 `NOT_RUN`，未达标如实 `WARN_NOT_MET`，不得写成已完成。
6. W0 由基准提交 `1fc25bf` 立账；W1 起按台账执行（A-01 与出站加固并入 W1；B-03/C-03/C-04 并入 W2；D-04 至 D-16 并入 W3；E-02/E-03/E-04 并入 W4；P3 只入账）。
7. W1 安全 P1 已完成（2026-12-20，本地提交）：`electron/session-permissions.ts` 默认拒绝权限/下载并接入 defaultSession、`persist:reader-web`、捕获窗口；`electron/backend/dns-guard.ts` 解析后窄口径 SSRF 复核接入 `net-client.ts` 咽喉与逐跳手动重定向；两处 PDF 导出忽略渲染层路径；Webhook/SMTP/BYOK 出站加固；更新链三端 `autoDownload=false`/`autoInstallOnAppQuit=false`/`allowDowngrade=false` 并以测试锁定，无签名验证记 `WARN_NOT_MET`（[CODE_SIGNING.md](docs/CODE_SIGNING.md) §7、[ADR](docs/adr/r27-dns-guard-and-session-policy.md)）。实测：新单测 29/29、全量受控 1514 通过、`verify:i18n`、`pnpm build`、`probe:comments` 12/12、`verify:r10` 14/14；`probe:sources` 240/244 与 239/244 未达 244（站点超时/外部 HTML，非守卫拦截）、`verify:r7` 3/4（慢网络同步时序）与人工核对 `NOT_RUN` 均如实登记于 R27 验收账本，W6 复跑。
8. W2 数据层/MCP/设置/并发已完成（2026-12-20，本地提交）：MCP 读工具只读打开并返回 `Result` 明确错误（`DB_BUSY`/`DB_UNAVAILABLE`/`SCHEMA_NEWER_THAN_SUPPORTED`，写工具开启外键级联，出口脱敏本机路径）；`database.ts` 单次版本读取、`topics` 仅更新不一致行（一致库零写入）与 WAL 安全 PRAGMA，`rumor-engine.ts`/`entity-profile.ts` 去 N+1（B-06 FTS `doc_id` 扫描按边界记 `WARN_NOT_MET` 转 W6）；设置损坏 5 份滚动备份 + `settings-corrupt` 事件 + 单次通知（`stability_events.kind` CHECK 幂等兼容扩展，schema 仍 v23）；阅读/后端/更新器代理成功后才写缓存并重试一次、读者失败 `proxy-failed` fail-closed；未捕获异常计入 5 分钟 ≥3 次安全模式断路器；`sync-coordinator.ts` 统一全量/本地/重聚类互斥，定时晨报/周报原子占位去重，`shutdown.ts`/`graceful-quit.ts` 等待 MCP 关闭并销毁捕获窗与离屏导出窗，空 catch/启动失败补诊断。实测：新单测 24 个全绿、全量受控 241 文件 1538 通过 / 22 跳过、`pnpm typecheck`、`pnpm build`、`verify:skill-sync` 51/9/7、`verify:i18n`、行数门禁、R24 备份往返 18 用例 PASS；实窗退出与 reader 提示 `NOT_RUN` 留 W6。详见 R27 验收账本 W2 节。
