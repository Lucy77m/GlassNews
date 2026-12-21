# 冻结规范与验收底线（SPEC · v0.1.1 / Stage R29 开发态）

> 更新日期：2026-12-21（R29 W0 文档瘦身 / W1 SQLite v24 与判定引擎）。只写现行规范、核心验收样板、硬禁忌与验收底线，不记阶段流水账。R28 的 v0.1.1 发布属历史；R29 只做 Windows 桌面、严格零发布。历史里程碑见 [R0–R11](archive/HISTORY_R0_R11.md) 与 [R12–R27 / 移动 A1–A5](archive/HISTORY_R12_R27.md)，当前状态见 [CURRENT.md](CURRENT.md)。
> 版本边界：`package.json` `0.1.1`；桌面 SQLite **v24**（W1 已实施，兼容 v13–v23 幂等迁移并触发迁移前 pre-v24 快照），备份 **v4**（兼容 v1–v4），移动 SQLite **v4**；保留 266 个既有 IPC 通道名；MCP **51 Tools / 9 Resources / 7 Prompts**；`src/components/liquid-glass/` 冻结。

## 目标受众与产品第一原则

- **受众**：中文及全球用户（中英双语 README），服务希望零门槛免费刷实时热点、精读脉络与正文、按需借 AI 深挖的读者、开发者、创作者与研究者。
- **Zero-AI First**：零注册/登录/Key 开箱即用。免 Key 完成热点拉取、同题聚合（含离线双语词典跨语同题）、8 档分类（含 AI 圈与独立体育）、三层站内阅读（纯净增强/富媒体卡片与全文/受控 `WebContentsView` 原貌网页）+ 外链、应用内免费直译、`Ctrl+K` 检索与屏蔽/关心词置顶、晨报与离线精读、多标签精读舱（≤6）与 65/35 分栏、系统语音听读、本地证据副驾驶、盲点条、关心词轻标、24h 微折线、原生 `Ctrl+F`、零 JS 网页监测/搜索源、全站回顶与键盘速览、双轨源包与 99 条报刊目录、合规外部评论（12 路公开只读、登录墙降级）、稳态自愈/迁移前快照/健康面板、无障碍与 90–130% 缩放。AI 研判、推演、模拟访谈、精译/摘要、副驾驶自备模型追问与评论观点提炼严格按需可选。
- **诚实与隐私**：先稳「纯国内直连」默认源包 100% 可用，再显式切「全球全源」；失败/空态/无缓存如实展示并给重试与原因；刷新公开新闻、免费直译等会联网，可选同步与自备 AI 遵循 [SECURITY.md](../SECURITY.md)；零强制登录、零官方云端、零遥测。

## 锁定技术基线

- **100% Local-First 单栈**：Electron 主进程 TypeScript + `node:sqlite`（WAL）+ `net.fetch`，零 Python/uv、缓存/历史/密钥（`safeStorage`）落本机、兼容系统代理。更新通道绑定 `https://github.com/Lucy77m/GlassNews`（最高优先级 `GLASSNEWS_UPDATE_FEED_URL` 且打包态仅放行 loopback，`GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 可关，开发态 `dev` 不请求 GitHub API）。
- **方案 B `4+1`**：`220/56px` 左侧导航为信息主区（实时热点·默认首页 / 平台与频道 / GitHub 开源 / 关注与收藏）＋细线分隔可选增强区（AI 研判台：多方研判 / 趋势推演 / 预测复盘）；底栏展示网络模式与信源健康。
- **双网络与源包**：默认「纯国内直连」27 源，显式「全球全源」共 56 源；`cn-direct` / `global` 双轨，11 套**默认全关**源包（`ai-research`/`macro-markets`/`dev-security`/`east-asia-jp-kr`/`rumors-signals`/`cn-tech-indie`/`cn-business-macro`/`cn-culture-community`/`global-tech-engineering`/`global-security-infra`/`global-world-design-gaming`），内置 99 条静态只读报刊目录；新增/调整源须两轮实网探针 100% 通过后锁 `tests/fixtures/sources-probe.json`。
- **编辑大报与液态玻璃**：4 亮色矿石纸面 + 可选夜间 `charcoal-ink`（默认 `studio-white`、`followSystemDark` 关；禁霓虹纯黑）、`44px` 融合顶栏、双栏 `65/35` 细线中轴。`liquid-glass` 仅焦点控件：同视口 `[data-glass-host] ≤ 8`，1440×900 与 1180×760 稳定后静止/非玻璃区移鼠绘制 = 0；外图经 `backend:proxy-image`。
- **MIT 开源保洁**：只收 MIT/Apache-2.0/ISC/BSD（`@mozilla/readability`、`linkedom` 等），隔离 GPL/AGPL 与登录墙爬虫；字体 OFL（Android MPL-2.0 仅原样 PSL 数据），见 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)；原貌网页隔离 `persist:reader-web`。
- **持久层**：SQLite **v24**（含 `ai_circle_tier` 列与 `fts_rowid` 映射索引，v13–v23 幂等迁移并快照）。Backup **v4**（读 v1–v4，可选 `data.r21`/`data.r23`，绝不导出凭据、Webhook/思源/TTS/Search/同步/SMTP/口令凭据、离线正文、会话、图片、`external_comment_cache`、`text_embeddings_cache`、`reading_history`、`stability_events`、`health_snapshots`）。保留 266 个 IPC 名；MCP 51/9/7（`core-service.ts` `SUPPORTED_SCHEMA_VERSION=24`）。
- **设置兼容**：`SettingsV1` 仅带默认值可选扩展（`network`/`appearance`/`reading`/`sources`/`byok`/`shortcuts`/`agentApi`/`automation`/`briefing`/`sync`/`maintenance`/`stability` 各域；R29 W1 新增 `reading.aiCircleIncludeBroadMentions?: boolean` 默认 `false`），旧 `settings.json` 与备份 v4 可读。

## 移动 A1–A5 冻结摘要

- 免费热点/聚合/搜索/阅读免登录免 Key；AI 按需；失败显真实状态、无缓存可重试；不移植桌面 R23–R25 新体验。`src/mobile/` 与 `src/core/` 禁 Node/Electron 依赖；保 Capacitor 9、8 桥插件、三驱动 schema v4；禁玻璃宿主、危险 HTML、可执行 localStorage、生产假数据；四语键与占位符等价；首屏 JS ≤ 819,200 B；`MobileApp.tsx ≤ 350`、`MobileReaderView.tsx ≤ 450` 行。
- Android 精确 7 项权限（省略 `android.permission.`）：`INTERNET`、`ACCESS_NETWORK_STATE`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`、`RECEIVE_BOOT_COMPLETED`、`ACCESS_LOCAL_NETWORK`；末项仅用户主动 LAN 配对/私有 WebDAV 按需申请，启动与后台不弹窗，拒绝后提示停止；清单与 APK/AAB 双核对。
- 禁系统备份与明文流量；严格 CSP（default/script/connect 仅 self，object/frame none，禁内联/eval）；LAN 直传核对临时 HTTPS 指纹；保险箱仅接受 `webdav-sync-secret:`/`sync-passphrase:`/`byok-api-key:`/`feed-sync-secret:`（后缀 1–80 ASCII 字母数字点下划线连字符）；密钥/口令/令牌/Cookie/会话禁入普通备份、同步明文、日志、诊断；离线正文/图片/评论缓存/阅读历史不进工作台备份；加密迁移独立白名单与防重放。详见 [A5 验收](../docs/design/mobile-a5/acceptance.md)。

## Stage R29 现行门槛（Windows 桌面 · 严格零发布）

- **范围与发布**：只打磨 Windows 桌面；Linux/macOS/Android 冻结新适配，但 `src/core/` 保持 0 Node/Electron 导入、每波与终检必须 `pnpm build:mobile` 通过并守 Android 7 权限。严格零发布：不 push、不打 tag、不建 Release、不打包 `release/r29/`；不提前扩 R30。
- **冻结与护栏**：`src/components/liquid-glass/` 0 diff；`[data-glass-host] ≤ 8`、双尺寸静止/移鼠 WebGL2 绘制 = 0；新 CSS 全入 `@layer gn-components`；冻结聚类语料（R17 600/R24 70/R25 留出）哈希零变动、不偷看不调参不退化；`docs/assets/social-preview.miora` 原样不动；Backup v4 边界不变；MCP 51/9/7（W1 schema 24）；266 IPC 名兼容；行数上限 `main.ts 350`/`backend-service.ts 250`/`App.tsx 450`/`ArticleReaderPane.tsx 500`/`SourcesSection.tsx 420`/`SwarmView.tsx 380`/`MobileApp.tsx 350`/`MobileReaderView.tsx 450`；React Doctor 加 `--no-telemetry --no-supply-chain --no-score --no-cache`，0 errors/security/a11y、不新增警告（官方分 `NOT_RUN`）。
- **W0 文档瘦身**：`AGENTS.md ≤ 10 KB`（目标 6–8 KB）、`plans/SPEC.md ≤ 18 KB`（目标 10–14 KB）；`plans/` 顶层仅 2 份；`sweep-workbench.ps1`、`check-redline-coverage.mjs`、`check-markdown-links.mjs` 全绿。
- **W1 已完成能力**：SQLite v24 与 B-06 根治；AI 圈三层与泛 AI 开关（默认关）；热度饱和；传闻口径归一；真实体提取与「刚刚」。
- **W2–W4 能力**：状态诚实（飙升/跨平台置灰、今天要闻按筛选重算、同步进度、海外失败归因、错误码人话、无声线预检、AI 密钥预检、模型 5 槽位口径、Ollama 不探端口）；减法与顺手度（互斥迎新条与隐身、蓄水态引导卡、去黑话/去重/统一量纲、关注时间线去重与「标为已读」、今日速览上下文/唯一计数/导出收敛、高频交互收口、设置搜索定位/语言上提、右栏上下文卡、`ja-JP` 布局、原貌快捷键、帮助搜索）。
- **纪律**：先改账本再动代码，W0 → W5 分波本地提交；每波先 `pnpm typecheck` 与定向测试；未实测记 `NOT_RUN`，未达标如实 `WARN_NOT_MET`。详见 [R29 简报](../docs/design/r29/brief.md)、[交接](../docs/design/r29/spec-handoff.md)、[计划](../docs/design/r29/implementation-plan.md)、[验收](../docs/design/r29/acceptance.md)、[ADR](../docs/adr/r29-sqlite-v24-and-signal-precision.md)。

## 核心验收样板（零配置桌面闭环）

不配置 API Key、不手填 RSS 时，冷启动桌面端从「纯国内直连」默认公开源拉取实时热点落盘 SQLite，跑通：实时热点（65% 头版精读 + 多源对照 + 35% 实时流与真刷新）；平台与频道（报摊总览 → 单源列表 + 本地正文阅读器与外链）；GitHub 开源（零登录榜单/搜索/README/Releases）；关注与收藏（追踪变化、晨报、高亮批注、离线快照、笔记库）；`Ctrl+K` 检索、屏蔽/关心词置顶、骨架屏与离线诚实空态；按需进「AI 研判台」用真实入库信源发起可选 BYOK/Ollama 研判、推演与复盘（未配密钥明确引导，不阻塞看新闻）。

## 硬禁忌与反例清单

1. **禁 AI 凌驾免费热点**：不得要求填 Key 或装 Ollama 才能拉热点/分类/聚题/阅读；不得把侧栏或主操作做成 AI 为主。
2. **禁假开关/假数据/伪刷新**：UI 不得展示后端未实现的平台开关；首启或失败不得静默以 Mock 假新闻冒充热点，不保留「模拟拉取更新」。
3. **禁协议污染与沙箱串用**：禁拷 `MiroFish`/`BettaFish`/`TrendRadar`/`Folo`/`RSSHub` 及 `MediaCrawler`/绕登录墙爬虫；`WebContentsView` 必须 `sandbox`/`contextIsolation`/`webSecurity` 为 true、`nodeIntegration` 为 false 且绑 `persist:reader-web`，Cookie 禁后台使用。
4. **禁暗黑赛博风与纯黑**：默认亮色大报；唯一夜间纸面 `charcoal-ink` 克制出版级（默认关、不发光、不霓虹、无纯 `#000000`），不增额外暗黑主题。
5. **禁滥用 WebGL 与不安全注入**：滚动卡/列表不堆玻璃；外图必经本地代理；正文只渲染受控 `ArticleBlock[]`，禁未清洗 HTML 注入与 `dangerouslySetInnerHTML` 渲染评论/译文。
6. **禁无出处 AI 与隐私外传**：事实论断绑定真实 `SourceItem` ID 与原文链接；合成内容标「模拟推演 · 非真实发言」；禁强制登录、云端托管、遥测或未触发外传密钥/本地数据；备份 v4 不含密钥、口令、Cookie、离线正文或图片。
7. **禁放宽门禁**：`[data-glass-host] ≤ 8`、双尺寸静止/移鼠 0 绘制、行数上限、MCP 51/9/7、`plans/` 顶层 2 份、四语等价不得删减或放宽；R29 禁 push/tag/Release/`release/r29/`；不改未跟踪 `docs/assets/social-preview.miora`。
8. **时间、差异与聚类诚实**：榜单采集时刻不得伪装为发布时间，未知不显示“报道于”；转载/跨型号年份地区的相似数字不算确认变化；AI 不参与头版排序/变化判定/证据生成；首屏最多五条且同事件不重复占位；部分失败/离线/无缓存如实标覆盖与空态；冻结语料只读、不偷看留出集，未达 97%/90% 记 `WARN_NOT_MET`。
9. **凭据隔离**：Webhook/思源/TTS/Search/WebDAV/SMTP/同步/加密迁移凭据仅经 `safeStorage`（`credentials.enc`），不入 `settings.json`、SQLite、日志、备份 v4、同步明文或 MCP 输出；SMTP/WebDAV/评论/网页监测严守 SSRF 逐跳、TLS、大小/超时与零 JS 护栏。
10. **零 Key 能力与双端边界**：精读舱、听读、本地副驾驶、盲点条、网页监测、零 Key 搜索源、回顶/键盘速览、源包目录与公开评论不得绑付费 Key；`src/mobile/` 与 `src/core/` 保持 0 Node/Electron 导入，新配置仅可选带默认值。

## 验收底线与通用门禁

- **文档与卫生**：`node scripts/check-redline-coverage.mjs`（10 阶段/58 条/60 句，基线 `51229c8`）、`check-markdown-links.mjs`、`check-core-line-limits.mjs`、`pwsh.exe -NoProfile -File sweep-workbench.ps1` 全绿；`plans/` 顶层严格 2 份。
- **静态与构建**：`pnpm typecheck`、`pnpm exec vitest run --maxWorkers=2`、`pnpm verify:i18n`、`pnpm verify:skill-sync`、`pnpm build`、`pnpm build:mobile`；新增行为须有回归。
- **探针与实窗**：`pnpm probe:sources --json`（R27 实测 240/244、239/244 为超时/外部 HTML）、`probe:comments`（12/12）；`pnpm test:e2e`、`verify:r7`/`r9`/`r10`、`verify-r21-visual-matrix.mjs` **严格串行**；静止/非玻璃区移鼠绘制 0、无控制台/页面错误与溢出；移动首屏 ≤ 819,200 B。
- **代码健康与如实记账**：`npx --yes react-doctor@0.9.23 . --yes --no-telemetry --no-supply-chain --no-score --no-cache` 本地 0 errors/security/a11y、不新增警告，官方分 `NOT_RUN`；`pnpm audit:prod` 如实记录；独立样本、真实付费模型与未执行平台/签名/真机项记 `NOT_RUN`；无 Key 不可用、空壳开关、假新闻、霓虹/纯黑、不安全注入、GPL/AGPL、顶层第 3 份计划、削弱断言、凭据入备份/日志/MCP 均不算通过。

## 历史文档索引

- R14–R24 验收样板归档 → [stage-acceptance-r14-r24.md](../docs/archive/stage-acceptance-r14-r24.md)
- R25–R28 边界与实测 → [R25](../docs/design/r25/acceptance.md) · [R26](../docs/design/r26/acceptance.md) · [R27](../docs/design/r27/acceptance.md) · [R28](../docs/design/r28/acceptance.md)
- 完整文档/ADR/红线/工具目录 → [docs/INDEX.md](../docs/INDEX.md) · 术语 → [GLOSSARY.md](../GLOSSARY.md) · 签名 → [CODE_SIGNING.md](../docs/CODE_SIGNING.md)
