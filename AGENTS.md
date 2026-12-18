# GlassNews — Agent Instructions（v0.1.1 开发版 · Stage R23 现行基线）

## 1. 冷启动最小读入

新窗口接手本项目时，**只先读以下 3 个文件**：

1. 本文件（`AGENTS.md`）
2. [plans/SPEC.md](plans/SPEC.md)（冻结规范、验收底线与硬禁忌）
3. [plans/CURRENT.md](plans/CURRENT.md)（当前阶段状态、冻结范围与续接任务）

## 2. 目录边界与文档索引

- `plans/` 根目录**只允许存在 2 份文件**：`SPEC.md` 与 `CURRENT.md`。
- `plans/archive/` 为只读历史归档，**默认不读取**；全部 R0–R11 里程碑收敛于唯一文件 [plans/archive/HISTORY_R0_R11.md](plans/archive/HISTORY_R0_R11.md)（保留 `.gitkeep`）。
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
  - R23 体验收口 × 闭环打通 × 工程拆弹（设置搜索/`Ctrl+K` 高级语法/场景快配条、`glassnews://` 深链与浏览器剪藏、`QuickCapture` Zero-AI 与本地文档导入、阅读历史/听读队列/单篇导出、实体 30 天档案与合并拆分、12 路评论探针、自动备份与脱敏诊断包、首包拆包、SQLite v22）→ [docs/design/r23/spec-handoff.md](docs/design/r23/spec-handoff.md) · [brief](docs/design/r23/brief.md) · [implementation-plan](docs/design/r23/implementation-plan.md) · [R23 深链与采集 ADR](docs/adr/r23-deeplink-capture-and-reading.md) · [R23 实体纠偏与拆弹 ADR](docs/adr/r23-entity-curation-and-hardening.md) · [R23 验收](docs/design/r23/acceptance.md)
  - 术语表（要闻、报道差异、相似转载、一手出处线索、风声与传闻、传闻待证/已实锤/已辟谣；自托管同步、本地跨设备同步、端到端口令加密、播客附件、本地周报、语义向量重排；回到顶部/回到原位、键盘速览流、双轨专业源包、精选报刊目录、能力微标、外部真实网友评论、登录墙诚实降级、评论观点提炼、评论缓存）→ [GLOSSARY.md](GLOSSARY.md)

## 3. 项目硬红线（不可违背）

1. **Zero-AI First（免费实时热点第一原则）**：零注册、零登录、零 API Key 开箱免费获取并阅读全网实时热点与新闻永远是第一主价值。严禁将基础新闻拉取、同题聚合、8 档分类（含独立「AI 圈」跨板块聚合与独立体育）、三层应用内阅读、应用内免 Key 免费直译、`Ctrl+K` 搜索与关键词过滤绑定到任何付费或 BYOK AI 模型；所有 AI 能力（多方研判、趋势推演、模拟群体访谈、AI 精译/摘要）严格退回按需触发的可选增强层。
2. **双网络模式与真数据诚实红线**：必须先打稳「纯国内直连」默认源包 100% 可用，再叠加可显式切换的「全球全源」模式；采集器必须单源隔离容错并暴露真实健康状态。严禁在界面渲染后端未接通的空壳平台开关；严禁生产路径静默回退写死 Mock 假新闻冒充热点或保留伪刷新按钮；离线无缓存必须展示诚实空态与重试入口。
3. **MIT 协议防火墙与合规采集红线**：GlassNews 采用 MIT License。只允许集成或魔改 MIT / Apache-2.0 / ISC / BSD 等宽松协议底座（含 `@mozilla/readability` [Apache-2.0] 与 `linkedom` [ISC]）；**严禁向本仓库拷入任何 GPL / AGPL 上游源码**（如 `MiroFish`、`BettaFish`、`TrendRadar`、`Folo`、`RSSHub`），严禁引入 `NanmiCoder/MediaCrawler` 或绕过微博、X (Twitter) 登录墙/反爬风控的侵入式爬虫（微博仅采公开热榜与公开导语；X 仅支持用户自填外部 RSSHub 或快捷导入）。应用内「原貌网页模式」（`WebContentsView`）必须绑定独立沙箱分区 `persist:reader-web`（`sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`、`webSecurity: true`），仅限用户交互浏览，严禁将分区 Cookie 用于后台爬虫。
4. **编辑大报、暖炭黑墨与 65/35 精读红线**：坚持现代编辑大报（4 套亮色矿石纸面 + 第 5 套出版级可选夜间纸面 **「暖炭黑墨（`charcoal-ink`）」** + `220/56px` 侧栏 + `44px` 无边框融合顶栏 + 方案 B `4+1` 双栏视图统一 `65% / 35%` 纵向细线中轴 + 内置干净本地正文阅读器）；默认纸面仍为 `studio-white`，`charcoal-ink` 仅在用户主动选择或开启默认关闭的「跟随系统深浅色」时生效；**永远严禁黑底霓虹赛博风、发光边框与纯 `#000000` 暗黑**。
5. **WebGL2 与 CORS 防护**：`liquid-glass` 仅用于悬浮导航胶囊、主动作按钮、滑动解锁与精选浮窗；同视口活跃 `[data-glass-host]` 严格 `≤ 8` 个，降级探针使用真实属性 `data-glass-host` / `data-glass-ready` / `data-glass-fallback`；所有外部图片与头像必须经本地 `backend:proxy-image` 转发，禁止跨域图片污染 WebGL2 DOM 折射画布。1440×900 与 1180×760 稳定后静止与非玻璃区移鼠 WebGL2 绘制必须为 0，不得放宽断言。
6. **Tailwind v4 `@layer` 隔离与前端模块化边界**：严禁在 `globals.css` 顶层编写未分层的 `* { box-sizing: border-box; }` 或 `button { border: 0; }`（会覆盖 `@layer utilities` 中的 `box-content` 导致 `GlassActionButton` 中文裁字）；新增样式全部落入 `@layer gn-components`；严禁将全站多视图堆入单个 `App.tsx` 或编写压缩单行 CSS。
7. **100% Local-First + 单栈隐私边界**：锁定 **Electron 主进程单栈（TypeScript + `node:sqlite` + Electron `net.fetch`）**，零 Python/uv 运行时依赖，零注册、零官方云端服务器、零遥测、不上传 API Key 或本地浏览记录；可选 AI 研判/推演的事实论断必须严格回溯至真实 `SourceItem` ID 与原帖链接；合成模拟内容必须显式标记「模拟推演 · 非真实发言」。
8. **真实信源先于 AI 扩张门禁**：方案 B 为 `4+1`（信息阅读 `实时热点` / `平台与频道` / `GitHub 开源` / `关注与收藏`，可选增强 `AI 研判台` 含 `多方研判` / `趋势推演` / `预测复盘`）。GitHub 专栏仅在具备真实 Electron 桥接的桌面环境显示；`src/mobile/` 移动端迭代持续冻结。
9. **持久层与发版基线**：SQLite 采用增量 **schema v21**，兼容 v13–v20 迁移，工作台备份保持 **v4**（兼容读取 v1–v4，可选 `data.r21`，绝不导出凭据、Webhook URL/Token/Secret、思源 Token、TTS/Search/同步/SMTP/口令凭据、离线正文、会话、图片或 `external_comment_cache` 评论缓存），应用版本处于 **`0.1.1` 开发态（Stage R22，暂不发布：不 push、不打 tag、不建 Release）**。纯国内默认 27 源，全球默认共 56 源，共 11 套默认全部关闭的可选专业源包（既有 `ai-research` / `macro-markets` / `dev-security` / `east-asia-jp-kr` / `rumors-signals` + R22 新增 `cn-tech-indie` / `cn-business-macro` / `cn-culture-community` / `global-tech-engineering` / `global-security-infra` / `global-world-design-gaming`，严格先实网探针后锁表）；内置 99 条精选报刊目录（静态只读验证 HTTPS 源，不改变开箱源集）；保留全部既有 IPC 通道兼容，不调用真实付费模型；`electron/release-config.ts` 已绑定 GitHub 更新通道 `https://github.com/Lucy77m/GlassNews`（`electron-builder.yml` publish 指向 `Lucy77m/GlassNews`，保留最高优先级 `GLASSNEWS_UPDATE_FEED_URL` 且打包态仅放行 loopback，支持 `GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 显式关闭，开发态停在 `dev` 不请求 GitHub API）。`src/mobile/` 严格冻结，`git diff -- src/mobile/` 必须为空。既有新配置（`SettingsV1.network.sourceProxyModes`、`SettingsV1.appearance.language`、`SettingsV1.appearance.followSystemDark`、`SettingsV1.appearance.splitRailPercent`、`SettingsV1.reading.spotlightKeywords`、`SettingsV1.reading.tts`、`SettingsV1.sources.searchProviders`、`SettingsV1.byok.copilotTokenBudget`、`SettingsV1.byok.embeddingRerank`、`SettingsV1.byok.commentSynthesisTokenBudget`、`SettingsV1.shortcuts.keymap`、`SettingsV1.agentApi`、`SettingsV1.automation`、`SettingsV1.briefing.scheduleSlots`、`SettingsV1.briefing.smtp`、`SettingsV1.sync`、`SettingsV1.sources.enabledSourcePacks`）均以**带默认值的可选字段**扩展，旧 `settings.json` 与备份 v4 必须继续可读。
10. **核心文件行数上限**：`electron/main.ts ≤ 350` 行、后端兼容门面 `electron/backend-service.ts ≤ 250` 行、应用壳 `src/app/App.tsx ≤ 450` 行、正文阅读器 `src/components/reader/ArticleReaderPane.tsx ≤ 500` 行、信源设置容器 `src/components/settings/sections/SourcesSection.tsx ≤ 420` 行、`src/views/swarm/SwarmView.tsx ≤ 380` 行；活跃桌面代码通过 React Doctor 的 0 错误门禁。新增主进程服务必须独立成模块并通过 `electron/ipc/` 或初始化协调器挂载，不得把业务堆入 `main.ts`。
11. **Stage R14 红线（跨平台 × 四语 × 原貌双语 × 本地 Agent 底座，继续生效）**：
    - **单源网络路由与域名防劫持**：本机回环与私网/局域网目标恒直连且无 fallback；公网源仅在传输层故障（timeout / network / TLS / 连接重置 / DNS）允许单次切另一通路，HTTP 401/403/404/429/5xx 与 `parse_empty` 严禁切换；诊断与容错过程绝不改写用户已保存的代理模式；公开热榜适配器必须经 `expectedDomains` 白名单校验协议（仅 `http:`/`https:`）与主机，丢弃并计数异常外链。
    - **原貌网页双语翻译与静音**：`persist:reader-web` 沙箱参数不得放宽；双语脚本只能通过 `executeJavaScriptInIsolatedWorld` 注入，严禁向外部网页暴露 IPC / Node / 密钥，写入译文只能用 `createElement` + `textContent`（严禁 `innerHTML`），一键还原必须彻底移除注入节点；默认复用免 Key 多路免费直译，AI 精译仅作为手动切换的可选引擎；媒体静音只作用于该 `WebContentsView`。
    - **i18n 与韩语直译**：`zh-CN / en-US / ja-JP / ko-KR` 四语词典键集必须 100% 等价、无空串、`{placeholder}` 一致；非中文界面处于「纯国内直连」时只能以可关闭引导条提示一键切换「全球全源」，严禁静默修改用户网络模式；韩语 `ko` 免费直译走免 Key 通路。
    - **本地 MCP / CLI / Agent Skill 安全边界**：双通道实现必须零新增重型依赖、纯 TypeScript；回环 HTTP 服务默认关闭、强制仅监听 `127.0.0.1`、拒绝带 `Origin` 头的跨域请求、Bearer Token 使用常量时间比较并由 `safeStorage` 加密存入 `credentials.enc`（键 `local-agent-token`），**绝不写入 `settings.json`、日志或备份 v4**；写操作与触发已配置 AI 分别受 `agentApi.allowWrites` / `agentApi.allowAiExecution`（默认关闭）门控；一切输出必须经硬脱敏，绝不泄露 API Key、`credentials.enc`、`github-pat`、Bearer Token 或 `persist:reader-web` Cookie；`SKILL.md` 强制要求任何写操作或付费 AI 调用前先取得用户确认。
    - **零发布保护**：Stage R14 仅在本地 `main` 开发与验收，严禁 `git push`、`git tag`、`gh release create` 或修改远端仓库；工作区未跟踪文件 `docs/assets/social-preview.miora` 保持原样（不提交、不删除）；`plans/` 顶层严格仅 `SPEC.md` 与 `CURRENT.md`；所有新增提交作者/提交者统一为 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`；文档与代码严禁写入本机私密目录或个人隐私字符串。
12. **Stage R15 红线（生命周期 × 规则推送 × 源包 × 暖炭纸面 × 四语收口 × MCP 扩展，继续零发布）**：
    - **热点双态与 `4+1` 导航**：实时热点内仅以顶栏双态切换 `头版精读 65/35` ↔ `24h 爆发热力榜`，严禁在左侧新增一级导航条目；动态智能频道复用既有自定义主题侧栏槽位；所有新增视图与内联 SVG 折线/热力格零重型图表库、零新增 WebGL 绘制。
    - **If-Then 规则与 9 通道 Webhook 凭据隔离**：Webhook 完整 URL（含 Bot Token / Key）、HMAC Signing Secret、Auth Header 只能经 `safeStorage` 存入 `credentials.enc`（键 `webhook-secret:<channelId>`），绝不写入 `settings.json`、SQLite、备份 v4、日志或 MCP 返回值；`listCredentialSummaries()` 跳过 `local-agent-token` 与 `webhook-secret:*`；`clearAllCredentials()` 不得误删这两类键；备份 v4 导出剥离 Webhook 密钥并把 `hasSecretConfigured` 强制置 `false`。
    - **Webhook SSRF 护栏**：仅允许 `https://` 与显式本机 loopback（`http://127.0.0.1` / `http://localhost` / `http://[::1]`），硬拒绝 `file:`、`javascript:`、`data:`、`169.254.169.254`、`0.0.0.0` 及其他私网/元数据地址；单次同步同渠道合批摘要防刷屏，`webhook_deliveries` 持久化去重（重启不重推）、静默时段与速率限制；MCP `send_webhook_digest` 严格禁止 URL 字段，仅允许已配置且启用的 `channelId`，受独立开关 `agentApi.allowWebhookPush`（默认 `false`）门控；`SKILL.md` 强制外发前向用户展示渠道名与正文并获确认。
    - **可选专业源包先测后锁**：4 套源包默认全部关闭、绝不改变默认 56 源开箱集；新增适配器必须登记 `expectedDomains` 白名单；任何新源必须经实网 `pnpm probe:sources --json` 100% 全绿后再 `--write-lock`；处于「纯国内直连」时只能以非阻塞引导提示切换全球全源，严禁静默改网络模式。
    - **暖炭黑墨与光学护栏**：`charcoal-ink` 为第 5 套且唯一夜间纸面（默认仍 `studio-white`，WCAG AA ≥ 4.5:1，无纯黑无霓虹）；`followSystemDark` 默认关闭；`globals.css` 硬编码浅色 inset 阴影迁移为 `--inset-highlight` / `--inset-shadow` token；1440×900 与 1180×760 在亮色与暖炭纸面下宿主 `≤ 8` 且静止/移鼠 WebGL2 绘制严格为 0。
    - **四语全视图与静态门禁**：`zh-CN / en-US / ja-JP / ko-KR` 四语词典键集 100% 等价、无空串、`{placeholder}` 一致、非中文词典无漏译简体中文；活跃桌面视图/阅读器/弹窗/设置分节/主进程托盘菜单通知全部四语，`pnpm verify:i18n` 静态扫描核心 UI 0 漏译告警（中文抓取新闻原文与中文媒体名白名单除外）。
    - **零发布保护（同 R14）**：严禁 `git push`、`git tag`、`gh release create` 或修改远端仓库；`docs/assets/social-preview.miora` 保持原样；`plans/` 顶层严格仅 `SPEC.md` 与 `CURRENT.md`；作者/提交者统一 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`；严禁写入本机私密目录或真实密钥。
13. **R16 范围**：桌面回访、证据核对、可撤销排除、7/30 天本地趋势与个人主线。移动端、云同步和多用户协作继续冻结。交接见 [R16](docs/design/r16/spec-handoff.md)。
14. **Stage R17 红线（每日头版 × 重要变化 × 时间可信 × SQLite v16，继续零发布）**：
    - **首屏与导航**：实时热点内默认「头版概览」（最多三要闻 + 两变化、空位互补、同一事件不重复占位），可经 `SettingsV1.reading.frontPageDefault`（`overview` 默认 / `article`）切回直接精读；不新增一级导航或第三个顶栏主模式；点击条目仍在 65% 主栏进入精读或差异证据；返回概览保持选择与滚动位置。
    - **Zero-AI 确定性**：头版排序、要闻理由、变化识别、差异证据全部本地确定性实现，不调用任何 AI/付费模型、不新增网络外发；排序权重固定为去重报道覆盖 35% / 当前榜单位置 30% / 新鲜度 20% / 近期排名上升 15%，同分按最近有效观测时间与事件 ID 稳定排序。
    - **时间语义**：观测时间、来源发布时间、来源更新时间、本机首次发现分开存储；`baidu / weibo / toutiao / douyin / hupu / github / googletrends / reddit / manual` 等观察型适配器一律 `unknown`，缺失/非法/超 24h 未来时间按未知处理；`publishedAt` 仅为兼容列，未知时界面不得显示“报道于”。
    - **报道版本与差异**：SQLite v16 新增 `report_revisions` 与 `report_revision_stats`（触发器维护，清理同步）；仅标题、公开导语或可信时间变化时追加版本，旧记录按未知处理、不补造历史；差异仅限数字+单位（需上下文对象与单位一致）、明确日期（单日期）、有限状态词（需共享对象词）；不同型号/年份、纯转载、标点变化、同文本双状态与语义模糊一律不自动判定；每条差异必须可回溯前后侧版本与原文句子，排除任一侧来源后立即失效、撤销后恢复。
    - **头版覆盖与诚实状态**：候选来自主进程 SQLite 完整窗口查询（不依赖渲染层前 200 条），覆盖网络模式、分类、个人主线、屏蔽词、规则与证据排除；部分失败/过期/无历史/空态/失败均如实展示并可重试；主进程桥接 `getFrontPageOverview` / `getReportDifference` 只读，沿用 `acknowledgeProgress` / `setEvidenceExclusion` 写接口；旧请求迟到不得覆盖新结果。
    - **门禁与零发布**：`pnpm verify:r17`、`pnpm benchmark:r17` 与 `e2e/r17-front-page.spec.ts` 保留；`src/mobile/` 零改动、`plans/` 顶层仅两份文件、不新增重型依赖、不调用真实付费模型、不发布不上推；独立真实新闻样本门禁、真人体验与竞品对照未完成前必须标记 `NOT_RUN`，不得宣称 30 秒目标已达成。
15. **Stage R18 红线（信息溯源 × 转载去噪 × 风声传闻观察室 × SQLite v17 × 28 MCP Tools，继续零发布）**：
    - **入口与头版隔离**：传闻观察室作为「实时热点」顶栏右侧独立工作区按钮「风声与传闻」切入 65/35 `RumorDeskWorkspace`，不新增一级导航与玻璃宿主；R17 头版要闻默认排除纯未证实传闻（`unverified`），仅允许 24h 内发生 `传闻→已实锤/已辟谣` 且双向原句未被排除的事件竞争「重要变化」位；35% 实时流保留条目但挂 `传闻待证` 角标并提供一键隐藏开关；观察室常驻「公开线索汇总 · 未经本应用独立核实」并支持本地手动覆写状态。
    - **溯源诚实与按需发现**：SQLite v17 新增 `source_provenance` 与 `topic_rumor_state`（兼容 v13–v16 迁移，备份保持 v4）；多源列表默认折叠相似转载且头版/传闻佐证数扣除转载重复；仅展示中性溯源标签（`一手出处线索 / 最早观测 / 二级转述 / 相似转载`）；站内 RSS/Atom/JSON 嗅探仅按需点击触发、严禁后台静默扫描、严格执行 SSRF 防护与 2 MB / 8s 上限；新增可选源包 `rumors-signals` 默认关闭且先探针 100% 通过后锁表。
    - **零作弊质量门禁与只读 MCP 扩展**：冻结 600 对聚合集只读且哈希锁定，严禁特化规则或放宽 97%/90% 阈值，未达标须如实交账；补齐 ≥300 对真实公开变化验证集（目标 P≥95% / R≥75%）；新增 3 个零 Key 只读 MCP/CLI 工具（`list_rumors` / `get_topic_provenance` / `get_source_quality`，共 28 Tools / 4 Resources）经硬脱敏并过 `verify:skill-sync`；所有新 IPC 通过 `electron/ipc/r18-provenance-ipc.ts` 挂载，`electron/main.ts` 严禁超 350 行。
16. **Stage R19 红线（创作者与研究者工作台 × SQLite v18 × 33 MCP Tools / 5 Resources / 4 Prompts，继续零发布）**：
    - **入口与光学红线**：在「关注与收藏（`watchlist`）」新增第 4 个 `ContextTab`「选题单（`dossiers`）」渲染 65/35 `DossierWorkspace`，全站提供无玻璃 `<AddToDossierButton />`；严守 `4+1` 导航、`[data-glass-host] ≤ 8` 与静止/移鼠 0 WebGL2 绘制，`electron/main.ts` 保持 0 行增长（新 IPC 全走 `electron/ipc/r19-dossier-ipc.ts`）。
    - **持久层与保护**：SQLite v18 新增 `topic_dossiers` / `dossier_items` / `dossier_drafts`（幂等兼容 v13–v17，启动自愈残留 `running` → `aborted`），纳入 `storage-maintenance.ts` 与 `recluster.ts` 保护；Backup 保持 v4 并以可选 `data.dossiers` 向后兼容，导出剥离思源 Token 并置 `hasTokenConfigured = false`。
    - **Zero-AI 创作流、安全 HTML 与时间诚实**：公众号安全 HTML 严禁 `<a>` 外链且 React DOM 严禁 `dangerouslySetInnerHTML`；含 `unverified`/`debunked` 议题的所有导出/图卡/引用/Prompt 强制带中性风险/辟谣标注；学术引用（CSL-JSON / BibTeX / RIS / GB/T 7714 / APA 7）严守 R17 时间诚实，未知时间绝不伪造出版年份；3:4 Canvas 图卡纯 2D Canvas 零新依赖。
    - **思源回环隔离、MCP Prompts 与可选 AI**：思源笔记直推默认关闭且仅放行本机回环（`127.0.0.1` / `localhost` / `[::1]`，`http:`，`redirect: 'error'`，8s），Token 存 `safeStorage` `siyuan-api-token` 并加入 `isProtectedVaultKey()` 与 `redaction.ts`；MCP 扩展至 33 Tools / 5 Resources / 4 Prompts（`prompts/list` & `prompts/get`），写工具禁任意路径；零 AI 确定性自检开箱可用，可选 BYOK/Ollama 仅按需触发且强制白名单引用校验与 Mock 单测；R19 打包产物全部隔离输出至 `release/r19/`，严守零发布。
17. **Stage R20 红线（精读舱 × 听读 × 本地情报副驾驶 × 网页监测与主题搜索源 × SQLite v19 × 38 MCP Tools，继续零发布）**：
    - **Zero-Key Default 与可插拔增强**：多标签精读舱（≤6 标签）、65/35 可拖拽/双击复位/折叠分栏（默认严格 `minmax(0,35%)`、1180×760 rail 336px、折叠 `[data-workspace-rail]` 0px）、系统语音听读、Zero-AI 本地证据副驾驶、覆盖盲点条、Spotlight 关心词轻标、24h 排名微折线与原生 `Ctrl+F` 查找（含原貌网页）一律免 Key 开箱可用；严禁把任何基础精读/听读/本地证据问答能力绑定付费 Key 或 BYOK 模型。
    - **凭据隔离与备份**：`tts-api-key:<scope>` 与 `search-api-key:<provider>` 仅经 `safeStorage` 存入 `credentials.enc`，全部纳入 `isProtectedVaultKey()`、`redaction.ts` 脱敏与 Backup v4 导出剥离（并将 Key 状态标志置 false），绝不写入 `settings.json`、SQLite、日志或 MCP 输出；Backup 仍为 v4，可选 `data.r20` 向后兼容，导入把残留 `running` 归一化为 `aborted`。
    - **第三数据源安全护栏**：网页监测源必须声明式无脚本（`linkedom` 静态解析，剥离 `script/iframe/object/embed/form/meta-refresh`、`on*`、`javascript:`，输出 `SanitizedPreviewNode[]`，严禁 `dangerouslySetInnerHTML`），不执行目标网页 JS、不读取 `persist:reader-web` Cookie，严守 SSRF 护栏（回环/私网默认拒绝）、`redirect:'manual'` ≤3 跳、≤2 MB、≤8s，仅 `dateSelector` 解析出合法日期才写 `source-published` 否则按 R17 记 `unknown`；主题搜索源自定义模板必须含 `{query}` 且过协议与公网校验，BYOK 提供方（`tavily` / `brave` / `custom-search-api`）默认关闭、强制 `https://` 公网、单日配额硬上限且按自然日复位，配额超限不得改写已用计数；MCP `save_search_watch` 拒绝任何 Key/Token 字段与私网/回环/元数据 URL。
    - **副驾驶与持久层**：SQLite v19（`web_watch_sources` / `search_watch_feeds` / `copilot_sessions` / `copilot_messages`）幂等兼容 v13–v18 迁移，启动自愈残留 `running`；副驾驶默认 Zero-AI `askLocalLibrary` 本地证据合成（FTS5 + 报道版本 + 溯源/传闻 + 划词摘录，输出 `[S1]..[Sn]` 可回溯引用与时间诚实提示），BYOK/Ollama 追问仅按需触发且必须有 `copilotTokenBudget` 硬预算（默认 6000）、引用 ID 白名单与 `AbortSignal`，异常终态落库。
    - **体验、行数与光学**：新增 `[data-glass-host]` 严格 0（同视口总 ≤8），双尺寸双纸面静止/非玻璃区移鼠 WebGL2 绘制 0；`ArticleReaderPane.tsx ≤ 500`、`electron/main.ts` 保持 0 增长（347/350，新 IPC 全走 `electron/ipc/r20-experience-ipc.ts`）；新增设置全部为带默认值的可选字段，旧 `settings.json` 与备份 v4 继续可读；MCP 38 Tools / 6 Resources / 5 Prompts 与 CLI/Skill 经 `pnpm verify:skill-sync` 同步；R20 产物仅隔离输出至 `release/r20/`，严守零发布保护（不 push/tag/Release、`docs/assets/social-preview.miora` 原样、`plans/` 顶层仅两份、作者统一 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`）。

18. **Stage R21 红线（生态互联 × Local-First 同步 × 大报出版自动化 × 播客/整理/统计 × 聚类双轨 × 工程清债，继续零发布）**：
    - **持久层与凭据隔离**：SQLite v20（`feed_groups`/`feed_group_members`/`feed_sync_accounts`/`feed_sync_item_map`/`feed_sync_outbox`/`audio_playback_state`/`weekly_reviews`/`local_sync_tombstones`/`local_sync_runs`/`text_embeddings_cache`；`sources` 追加音频列），幂等兼容 v13–v19 并自愈残留 `running`；Backup 保持 v4 并以可选 `data.r21` 向后兼容，导出剥离密钥/口令状态、`text_embeddings_cache` 与 `feed_sync_outbox`；4 类新保险库键 `feed-sync-secret:<accountId>`、`webdav-sync-secret:<profileId>`、`smtp-secret:default`、`sync-passphrase:default` 全部纳入 `isProtectedVaultKey()`、`listCredentialSummaries()` 跳过、`clearAllCredentials()` 保护、`redaction.ts` 脱敏与备份剥离，绝不写入 `settings.json`、SQLite、日志、备份或 MCP 输出。
    - **自托管同步与 SSRF/TLS 护栏**：FreshRSS / Miniflux / WebDAV / Embedding URL 仅允许 `https://` 公网 + 显式本机 loopback，仅显式 `allowLanSelfHosted` 放行 RFC1918；硬拒 `169.254.169.254`/`0.0.0.0`/`fe80::`/`file:`/`javascript:`/`data:`/`gopher:` 且 `redirect: 'error'`；SMTP 纯 TS 强制 TLS/STARTTLS（465/587，`rejectUnauthorized: true`）、防 CRLF 头注入、单封 ≤2 MB、静默时段与限流；播客音频仅允许 `https://` 与合法 `audio/*` MIME/扩展名；大报 HTML 100% 转义、零 `<script>`/`on*`/外部远程资源，PDF 隐藏离屏沙箱窗口 `javascript: false`；所有协议客户端纯 TS 自研，零新增重型依赖、零 GPL/AGPL 源码。
    - **本地跨设备同步与聚类零作弊**：同步文件夹与 WebDAV 仅同步个人知识资产，排除密钥/口令/Cookie/离线正文/缓存；字段级 LWW + 墓碑合并删除不可复活；AES-256-GCM 错误口令/篡改硬拒；冻结 600 对聚合验证集哈希只读不改、阈值不放宽，Zero-AI 改进仅限 tuning 集与通用 IR/语言学原理并如实报告 `WARN_NOT_MET`；可选 Embedding 重排默认关闭、仅边界对触发、超时回退；R21 产物仅隔离输出至 `release/r21/`；`electron/main.ts` 保持 0 增长（新 IPC 全走 `electron/ipc/r21-ecosystem-ipc.ts`），严禁修改 `src/components/liquid-glass/`，React Doctor 必须 0 errors / 0 security / 0 accessibility 且 Score ≥85/100。
19. **Stage R22 红线（全站回顶与键盘速览流 × 双轨源包扩容与报刊目录 × 合规外部真实热议 × SQLite v21，继续零发布）**：
    - **持久层与设置兼容**：SQLite v21（`sources` 幂等追加 `external_item_id` / `comment_rss_url`；新表 `external_comment_cache` 仅存按需拉取公开评论，TTL 20 分钟、LRU ≤ 1,500），幂等兼容 v13–v20；Backup 保持 v4 且绝不导出 `external_comment_cache`；新增设置均为带默认值的可选字段（`byok.commentSynthesisTokenBudget` 默认 `4000`、6 个新 `SourcePackId` 默认关闭、`shortcuts.keymap` 可选 `scrollToTop` / `toggleDiscussions`），旧 `settings.json` 与备份 v4 继续可读。
    - **全站回顶与键盘速览**：`ScrollToTopButton` 为纯 CSS 零玻璃（新增 `[data-glass-host]` 为 0）、绝不使用全局 `fixed`，锚定独立滚动容器 `relative` 外层；滞回阈值 360/220、rAF 节流、reduced-motion 降级、6 秒可取消「回到原位」撤销胶囊（切换条目立即清除）、纯 SVG 进度环；内置 `RailColumn` 并覆盖 20+ 长滚动容器与弹窗，移除 `LiveWireRail` 重复盲点条；`WebContentsView` 原貌网页 `scrollToTop` 仅经 `executeJavaScriptInIsolatedWorld` 执行受控只读 `window.scrollTo`；键盘速览 `Home` / `g g` / `G` / `J` / `K` / `M` / `C` 严格忽略输入框、可编辑元素与阻塞弹窗，不新增一级导航。
    - **双轨源包与报刊目录**：`SourcePackDefinition.networkMode` 支持 `cn-direct` 与 `global`（纯国内源包两种模式启用即生效，全球源包仅「全球全源」生效；严禁静默修改用户网络模式）；新增 6 套默认关闭可选源包（全部 `https://`）与零登录 `zhihu_daily`（`expectedDomains: ['zhihu.com']`），默认 27 / 56 开箱集不变；任何新源先实网 `pnpm probe:sources --json` 100% 通过后 `--write-lock`；99 条精选报刊目录静态只读、支持搜索/过滤/一键订阅与加入本地 `feed_groups` 文件夹；报摊文件夹树与能力微标（公开评论/播客音频/纯净全文/官方）零新增玻璃宿主。
    - **合规外部真实热议**：L1 12 路公开免登录只读 Provider（国内 6 + 全球/标准 6，含标准 RSS `<wfw:commentRss>`）、L2 同事件跨平台聚合 + 按需 HN Algolia URL 反查、L3 登录墙 `login_wall` 诚实降级；100% 按需触发，严禁后台静默批量拉取，严禁读取 `persist:reader-web` Cookie 或绕过任何登录墙/风控（严禁破解 WBI）；评论正文经纯文本净化且仅 React 文本节点渲染，评论组件零 `dangerouslySetInnerHTML`，嵌套 ≤3 层、单线程 ≤120 条、单条 ≤2000 字；全部评论请求与 `<wfw:commentRss>` 走逐跳 SSRF 护栏（仅公网 http/https、禁凭据/IPv6 字面量/私网/回环/元数据、`redirect: 'manual'` ≤3 跳、≤1.5 MB / ≤8s、单域 800ms 限流、同 key singleflight）；可选 AI 观点提炼仅手动触发、需已配置 BYOK/Ollama、硬 Token 预算（默认 4000）、`[C1]..[Cn]` 白名单与 `AbortSignal`，强制标注「基于真实公开评论提炼 · 非模拟推演」。
    - **门禁、行数与零发布**：`electron/main.ts` 不超 350 行（保持 347，新 IPC 全走 `electron/ipc/r22-discussions-ipc.ts`）；核心文件行数上限不变；React Doctor 0 errors / 0 security / 0 accessibility 且 Score ≥85/100；5 纸面 × 4 语 × 双尺寸视觉矩阵 40/40、`[data-glass-host]` 同视口 ≤8 且双尺寸静止/移鼠 WebGL2 绘制 0；MCP 扩至 46 Tools / 8 Resources / 6 Prompts 并经 `pnpm verify:skill-sync`；`release/r22/` 隔离打包（NSIS + Portable + Skill），打包态与双轮便携实窗 SQLite 21、许可证审计 unknown 0；`release/r16..r21/` 哈希零变动；严守零发布保护（不 push/tag/Release、`docs/assets/social-preview.miora` 原样、`plans/` 顶层仅两份、作者统一 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`）。

20. **Stage R23 红线（体验收口 × 闭环打通 × 工程拆弹，继续零发布）**：
    - **Zero-AI First 不可动摇**：设置检索/折叠、`Ctrl+K` 高级语法与已保存搜索、无弹窗场景快配条、`glassnews://` 深链、浏览器剪藏书签、`QuickCaptureModal`（主动作=干净精读/稍后读/选题单，AI 退居次级）、本地 `.md/.html/.txt` 导入、最近阅读历史、播客/听读队列与睡眠定时、单篇导出、批注分类导出、实体 30 天全景档案、人工合并/拆分纠偏、12 路评论探针与前端排序筛选、定时滚动自动备份与脱敏诊断包一律 100% 免 Key 开箱可用。
    - **零阻塞冷启动与场景快配条**：首次冷启动严禁居中/全屏阻塞模态；仅允许首页顶部可跳过/永久关闭的无玻璃轻量「场景快配条」，切「全球科技与 AI」须显式确认，严禁静默改网络模式。
    - **`glassnews://` 安全与便携边界**：只读路由 `topic|dossier|entity|rumors|radar|search|article|clip`；`article`/`clip` 的 `url` 必经严格公网 `http/https` SSRF 白名单；`clip` 严禁静默写库或抓网，仅拉起预填 `QuickCaptureModal`；便携版（`isPortableBuild()`）禁 `setAsDefaultProtocolClient` 与写注册表；Obsidian/思源/大报 HTML/Webhook 导出在 `reading.includeDeepLinkInExports !== false` 时可附回跳链，但公众号安全 HTML（`creator-briefs.ts`）绝对 0 个 `<a>`、0 处 `glassnews://`（须回归单测）。
    - **零 `dangerouslySetInnerHTML` 与零 Cookie 串用**：本地文档（≤5 MB）全部主进程清洗为受控 `ArticleBlock[]`；评论/批注/本地文档渲染 0 处 `dangerouslySetInnerHTML`；`probe:comments` 与全部抓取严禁读取 `persist:reader-web` Cookie 或绕过登录墙。
    - **持久层与备份边界**：SQLite 幂等迁移至 **v22**（新表 `reading_history` / `saved_searches` / `topic_curation_overrides` / `local_imported_docs`，`article_highlights.category`）；Backup 保持 **v4** 并可带可选 `data.r23`，**绝不导出 `reading_history` / `external_comment_cache` / `text_embeddings_cache` / 离线正文/媒体 / Cookie / 保险库密钥**；新增设置均为带默认值可选字段。
    - **聚类零作弊铁律（同 R18/R21）**：冻结 600 对验证集只读、97% P / 90% R 不放宽；仅基于 tuning 与通用原理改进，未达标如实记 `WARN_NOT_MET`。
    - **自动备份与诊断包安全**：自动滚动备份默认关闭（`backup.autoBackup.enabled=false`，便携版/测试态跳过），脱敏诊断包强制过 `redaction.ts` 并由单测验证 0 凭据/Token/私密路径泄露。
    - **首包与离线字体**：`React.lazy`+分包将 `index-*.js` 压至 ≤ 1.8 MB），**严禁删减 `@fontsource-variable/noto-sans-sc` 离线字体子集**，`report-r11-resources.mjs` 100% 通过。
    - **光学/导航/行数**：严守左侧 `4+1` 导航，严禁改 `src/components/liquid-glass/`，新增 `[data-glass-host]` 严格为 0（同视口 ≤8），双尺寸 × 5 纸面 × 4 语视觉矩阵 40/40 且静止/移鼠 WebGL2 绘制 0；拆弹后 `electron/main.ts ≤315`、`ArticleReaderPane ≤430`、`SwarmView ≤330`、`App ≤450`、`SourcesSection ≤420`、`backend-service ≤250`；新增 IPC 全走 `electron/ipc/r23-experience-ipc.ts`。
    - **门禁与零发布**：`pnpm verify:r23` / `benchmark:r23` / `e2e/r23-polish-deeplink-curation.spec.ts` 保留；`git diff -- src/mobile/` 为空；不引重型依赖、零 GPL/AGPL、AI 单测 100% Mock；严格零 `git push` / `git tag` / Release，产物仅隔离输出至 `release/r23/`，`release/r16..r22/` 哈希零变动，`docs/assets/social-preview.miora` 原样，`plans/` 顶层仅 2 份，作者统一 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`；未实测项（R17 真人 30 秒/竞品、外部 Embedding 真 API、Linux/macOS 实机与签名）如实记 `NOT_RUN`；**React Doctor 实测 82/100（0 errors/0 security/0 a11y）未达 ≥92，如实记为待跟进专项，不得虚报达标**。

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
- `pnpm verify:r11:portable`：便携版隔离运行验收（默认读取 `release/GlassNews-Portable-0.1.1-x64.exe`，需经 `pwsh.exe -NoProfile -File` 运行）
- `npx --yes react-doctor@0.9.23 . --yes`：活跃桌面端 React Doctor 静态健康检查（0 错误门禁）
- Stage R14 新增门禁：`pnpm verify:skill-sync`（Agent Skill 文档同步）、`pnpm package:skill`（产出 `release/glassnews-skill-0.1.1.zip`）、`pnpm package:linux`（Linux AppImage/deb，需 Linux）、`pnpm package:mac` / `package:mac:dir`（macOS dmg，需 macOS，未发布）；`pnpm build` 同时产出 `out/cli/glassnews.mjs`（`bin.glassnews`）
- Stage R15 新增门禁：`pnpm verify:i18n`（四语词典等价 + 活跃桌面视图静态漏译扫描）、`pnpm verify:desktop` 扩展暖炭黑墨纸面零绘制抽检；实窗回归仍须严格串行
- Stage R17–R22 新增门禁：`pnpm verify:r17` / `verify:r18` / `verify:r19` / `verify:r20` / `verify:r21` / `verify:r22`、`pnpm benchmark:r17` / `benchmark:r18` / `benchmark:r19` / `benchmark:r20` / `benchmark:r21` / `benchmark:r22`（压测结果落盘 `artifacts/r17..r22/`）、`pnpm verify:r18:quality`（写 `artifacts/r18/quality-report.json`，R22 留证副本 `artifacts/r22/quality-report.json`）、`node scripts/verify-r21-visual-matrix.mjs`（5 纸面 × 4 语 × 双尺寸 40 组合，写 `artifacts/r21/visual-matrix.json`，R22 留证副本 `artifacts/r22/visual-matrix.json`）、`pnpm probe:sources --json`（实网只读探针 244/244）；隔离打包输出目录用 `--config.directories.output=release/r22`、`GLASSNEWS_SKILL_OUTPUT_DIR=release/r22 pnpm package:skill`；便携版验收前须清除 `ELECTRON_RUN_AS_NODE` 环境变量

## 6. 阶段收口与归档

阶段完成或方案被替换时，先刷新 `plans/CURRENT.md` 与相关文档，必要时运行工作台归档脚本；`plans/archive/` 只保留 `.gitkeep` 与 `HISTORY_R0_R11.md`，不要重新堆积碎片 `CURRENT_*.md`。历史归档仅作回溯，不覆盖现行规范。

## R24 开发态补充（以此节为准，SQLite v23，Backup v4）

1. **自愈不静默改数据**：任何从快照/备份恢复必须经用户确认并先留当前库副本；安全模式只关停功能、不删任何数据。
2. **稳定性数据隔离**：`stability_events` / `health_snapshots` 不进 Backup v4、不进 MCP 输出；诊断包经硬脱敏，不含路径、Token、Cookie。
3. **跨语零作弊**：冻结 600 对集只读；holdout 不参与调参；词典静态离线、运行时零外发标题；未达标如实 `WARN_NOT_MET`；`zh-zh`/`en-en` 路径不得退化。
4. **a11y 与光学护栏**：检查器零新增依赖；`liquid-glass/` 零改动；`[data-glass-host] ≤ 8`、静止/移鼠 WebGL2 绘制 = 0；新样式全入 `@layer gn-components`；不引入纯黑/霓虹/发光边框。
5. **429 不换通路**：沿用 R14；退避只影响频率，不改路由、不改用户已保存代理模式。
6. **门面行数与零发布**：`main.ts ≤350`；零 push/tag/Release；`plans/` 顶层 2 份；`src/mobile/` 零改动；MCP 保持 **51 Tools / 9 Resources / 7 Prompts**（本阶段不新增 MCP 工具，避免 skill-sync 抖动）。
