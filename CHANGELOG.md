# Changelog

All notable changes to GlassNews are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased] · 0.1.1-dev (Stage R14 + R15 · 暂不发布)

> 开发态说明：`package.json` 版本为 `0.1.1`，仅在本地 `main` 开发与验收，**不推送远端、不创建标签、不发布 Release**，无正式发布日期。SQLite 纯增量升级至 schema **v14**（旧 v13 幂等迁移），工作台备份保持 **v4**（兼容 v1–v4），`src/mobile/` 冻结；公开 `v0.1.0` 资产仍只含 Windows x64。

### Added

- **R15 · 热点生命周期与 24h 爆发热力榜**：SQLite v14 新增 `sources` 生命周期列与 `source_rank_history / rule_matches / webhook_deliveries`；连榜去重、离榜重置、`rank_delta`、`best_rank`、确定性徽章（`new / surging / evergreen`）；跨平台扩散路径时间线、中外时差与单源排名微折线；实时热点顶栏「头版精读 65/35 ↔ 24h 爆发热力榜」双态（24 格热力条带 + 飙升 / 新上榜 / 跨平台 / 中外时差 4 榜），实时流新增状态筛选；全部零 API Key 可用。
- **R15 · If-Then 规则引擎与 9 通道 Webhook 推送**：多条件 `all/any`、7 动作、4 套内置模板与 `rule_matches` 幂等；动态智能频道复用自定义主题侧栏槽位；飞书 / 钉钉 / 企业微信 / Telegram / Bark / ntfy / Discord / Slack / 通用 Webhook 零新增依赖原生负载（HMAC/签名/HTML 转义/UTF-8 截断）、SSRF 协议与主机护栏、合批摘要、持久化去重、静默时段、冷却与投递审计；设置页新增「规则与推送」。
- **R15 · 4 套可选专业情报源包**：`ai-research`（arXiv + Hugging Face Daily Papers）、`macro-markets`（Polymarket + 美联储/SEC/ECB）、`dev-security`（Lobsters/Cloudflare/CISA）、`east-asia-jp-kr`（Hatena/NHK/GeekNews），默认全部关闭，默认 56 源开箱集不变；新增 `hf_papers` / `polymarket` 适配器并登记 `expectedDomains`；先实网探针 100% 通过后 `--write-lock`。
- **R15 · 第 5 套暖炭黑墨纸面与跟随系统深浅色**：`charcoal-ink` 出版级夜间纸面（暖炭底 / 象牙墨字 / 古铜金强调，无纯黑无霓虹，WCAG AA ≥ 4.5:1）、烟熏矿石玻璃光学参数、`--inset-highlight` / `--inset-shadow` 主题 token、`desktop:sync-window-theme` 与 `prefers-color-scheme` 热切（默认关闭「跟随系统深浅色」，默认纸面仍为 `studio-white`）。
- **R15 · 全视图四语收口与静态门禁**：四语词典按 `common / pulse / channels / watchlist / github / aiDesk / settings / modals` 分域模块化（`zh-CN` 单一事实源，各域强类型等价）；全部活跃桌面视图、阅读器、弹窗、8 个设置分节与主进程托盘/菜单/通知迁移四语；`scripts/check-i18n-coverage.mjs`（`pnpm verify:i18n`）静态扫描 0 漏译；四语测试补齐 en-US 0 CJK、ko-KR 0 汉字、ja-JP 无简体特征与长句逐字相同。
- **R15 · MCP / CLI / Agent Skill 扩展**：25 Tools / 4 Resources（17 只读 / 5 写 / 1 Webhook 推送 / 2 AI）；新增 `get_topic_timeline`、`get_burst_radar`、`list_rules`、`list_source_packs`、`list_webhook_channels` 与 `send_webhook_digest`（`agentApi.allowWebhookPush` 默认 `false`，禁止 URL/Secret 参数，仅限已配置启用 `channelId`，15s 速率限制，`webhook_deliveries` 审计）；CLI 新增 `timeline / burst / rules / packs / webhooks / push`；设置页新增独立开关与警示；`SKILL.md` 强制确认流程。
- **R14 · Linux x64 发行支持合入主线**：AppImage + deb 目标（`publish: null`、保留 Chromium 沙箱的 `build/linux/AppRun`、deb 依赖建议）、离线简体中文回退字体 `@fontsource-variable/noto-sans-sc`（OFL-1.1 许可随包）、Linux 登录自启/外链打开/发布发现与 `verify-linux-*` 验收脚本。
- **单源智能路由与连通性体检**：`SettingsV1.sources.sourceProxyModes`（`auto/direct/proxy`，可选字段）与双会话 `glassnews-net` / `glassnews-direct`；仅传输层故障单次切换通路，HTTP 401/403/404/429/5xx 与空解析结果不切换；本机回环/私网恒直连；设置页新增「连通性体检与单源路由」弹窗支持单项与全量（含已停用源）只读诊断、耗时/条数/实际路径/「自动切换」标记与单源路由编辑。
- **热榜域名防劫持**：公开适配器 `expectedDomains` 白名单（HTTP/HTTPS 协议校验、拒绝本机私网主机、Hacker News 显式标记合法外链聚合源），被丢弃条目计入 `blockedDomainCount`。
- **原貌网页双语对照与媒体静音**：在 `persist:reader-web` 沙箱中通过 `executeJavaScriptInIsolatedWorld` 注入零特权运行时，视口优先、滚屏增量收集块级正文，`createElement + textContent` 纯文本插入克制大报译文，一键还原原文；默认复用免 Key 多路免费直译，可切换已配置 AI 精译 / DeepL，按 `(engine, model, targetLang, textHash)` 复用缓存并去重、以 generation token 取消在途批次；工具栏新增静音/取消静音按钮。
- **中 / 英 / 日 / 韩四语界面与韩语直译**：新增零重型依赖的 `src/i18n/` 四语词典（键集一致、占位符一致）、热切换设置、`html lang` 同步、相对时间本地化、韩/日字体回退栈；非中文界面处于「纯国内直连」时显示可关闭引导条，一键切「全球全源」而不静默改设置；免费直译目标语言补齐 `ko`（Microsoft/Google 映射）。
- **双通道本地零 Key MCP + `glassnews` CLI + 官方 Agent Skill**：纯 TypeScript MCP 2025-03-26 JSON-RPC 2.0（Stdio / Streamable HTTP）、4 Resources + 起步 19 工具（R15 已扩展至 25 工具：17 只读 / 5 写门控 / 1 Webhook 推送门控 / 2 AI 门控）、本机回环 HTTP 服务（默认关闭、仅 `127.0.0.1`、常量时间 Bearer 鉴权、拒绝 `Origin` 跨域、safeStorage 存 Token）、硬脱敏出口、`out/cli/glassnews.mjs`（`bin.glassnews`）及 `skills/glassnews-assistant/` 自动同步文档与打包脚本 `pnpm package:skill`；设置页新增「Agent 与 MCP」区块。
- **三端跨平台与分发准备**：`electron/app-menu.ts` macOS 原生菜单、`electron-builder.yml` macOS dmg（arm64/x64，`publish: null`）、Windows+Linux+macOS 三端 CI 矩阵、`docs/CODE_SIGNING.md`、SignPath 草稿工作流与 Scoop/Homebrew/Winget 模板。

### Changed

- 版本基线切换为 `0.1.1` 开发态；`SettingsV1` 仅以带默认值的可选字段扩展（`sources.sourceProxyModes`、`appearance.language`、`appearance.followSystemDark`、`agentApi.allowWebhookPush`、`automation`、`sources.enabledSourcePacks/disabledPackSources`），保持旧设置与备份 v4 兼容。
- R15 新增脚本 `verify:i18n`（静态漏译门禁）；`verify:skill-sync` 与 `package:skill` 同步扩展至 25 工具 / 4 Resources。
- `pnpm build` 同时产出 `out/cli/glassnews.mjs`；脚本新增 `build:cli`、`verify:skill-sync`、`package:skill`、`package:linux`、`package:mac`、`package:mac:dir` 等。
- 桌面通用修复并入：缓存正文离线直开、GitHub Releases 即时刷新、原貌清会话恢复、凭据/密钥环同步、小窗与托盘适配、关闭/恢复生命周期栅栏等。

### Security

- MCP Bearer Token 仅经 `safeStorage` 加密存入 `credentials.enc`（键 `local-agent-token`），不写入 `settings.json`、日志或备份 v4，且不出现在凭据摘要列表。
- `SKILL.md` 强制要求任何写操作或触发已配置 AI 前先取得用户明确确认；回环 HTTP 拒绝全部带 `Origin` 头请求防跨站访问本机端点。
- 双语运行时严禁 HTML 注入（只用 `textContent`）、不放宽 `persist:reader-web` 沙箱、不向外部网页暴露任何 IPC/Node/密钥。
- R15 Webhook 凭据（URL / Token / HMAC Secret / Auth Header）仅经 `safeStorage` 存为 `credentials.enc` 键 `webhook-secret:<channelId>`，绝不写入 `settings.json`、SQLite、日志、备份 v4 或 MCP 输出；`list_webhook_channels` 只返回掩码与安全元数据，`send_webhook_digest` 仅接受已配置启用渠道 ID 与摘要正文且强制用户确认、15 秒限流与审计。

## [0.1.0] - 2026-12-15

> GlassNews 首个公开正式版本（Windows x64 本地构建，未签名；HTTPS + `latest.yml` SHA-512 校验）。公开仓库：<https://github.com/Lucy77m/GlassNews>。

### Added

- **免费实时热点引擎（Zero-AI First）**：零注册、零登录、零 API Key 开箱拉取国内直连公开热榜/RSS；支持「纯国内直连 ↔ 全球全源」双网络模式、单源超时/冷却/熔断与真实健康遥测、89 源实网锁定表。
- **8 档分类与零 AI 聚类**：同题跨平台聚合、独立「AI 圈」跨板块聚合与顶部主题筛选、独立「体育」与文娱细分；重算保护用户关联议题并事务维护 FTS5 检索索引。
- **方案 B `4+1` 亮色编辑大报界面**：`实时热点`（65% 头版专题精读 + 35% 实时流）/ `平台与频道`（报摊总览卡片墙 ↔ 单源精读）/ `GitHub 开源`（零登录榜单、搜索、README 与 Releases）/ `关注与收藏` / 可选 `AI 研判台`；4 套矿石纸面、`220/56px` 侧栏、`44px` 融合顶栏与统一 `65/35` 中轴。
- **三层应用内阅读与翻译**：`@mozilla/readability` + `linkedom` 受控正文块、富媒体卡片与热搜关联全文、受控 `WebContentsView` 原貌网页模式（`persist:reader-web` 独立沙箱）；默认免 Key 多路免费直译并可一键切换 AI 精译/DeepL。
- **桌面个人工作台**：关注生命周期与变化日志、今日晨报与四类提醒、三色高亮批注、离线快照、本地笔记库直写、`Ctrl+K` FTS5 全库检索、`J/K/O/S` 键盘刷流、`Ctrl/Cmd+Shift+G` 独立快捕窗、2×/3× DPI 海报与 Markdown 导出。
- **按需可选 AI 增强**：多方研判（5 视角 `[S#]` 证据引用）、趋势推演 Swarm（三档深度、真实阶段进度与 Token 用量、真实中止、反事实分叉、模拟群体访谈与失败用量回读）、预测复盘 45° 校准曲线；所有模拟内容永久标记「模拟推演 · 非真实发言」。
- **本地持久层与备份**：Electron 主进程单栈（TypeScript + `node:sqlite` WAL + Electron `net.fetch`），SQLite schema **v13**；单文件工作台备份 **v4**（兼容读取 v1–v3，不含密钥/离线正文/图片，恢复前保留回滚副本）；OS `safeStorage` 凭据加密；零遥测。
- **Windows 桌面化与打包**：非提权每用户 NSIS 安装包与 Portable 便携版；单实例锁、窗口几何记忆、系统托盘与关闭策略、打包态开机自启、2 MiB 脱敏轮转日志、渲染窗 CSP、应用内检查更新（便携版只查不覆写）；三态 AUMID 隔离（安装版/便携版/开发态）与失效临时目录开始菜单快捷方式自愈。

### Changed

- **R13 开源公开与更新通道**：绑定 GitHub 仓库 `Lucy77m/GlassNews` 与 `electron-builder` GitHub publish 通道；应用内更新默认指向 GitHub Releases（`GLASSNEWS_UPDATE_FEED_URL` 保留最高优先级，打包态仅放行 loopback；`GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 可显式关闭）；新增 GitHub Actions CI、Issue/PR 模板与 `CONTRIBUTING.md`；双主题 SVG Banner、5 张 1440×900 实窗截图、`1280×640` 社交分享封面与双语 README 重构；`SECURITY.md` / `CHANGELOG.md` 转正。
- **R12 发版前收尾**：整合 `AGENTS.md` 与 `plans/SPEC.md` 为 v0.1.0 现行基线；刷新核心文档、双语 README 与 1440×900 实窗截图；新增本变更日志与 `SECURITY.md`；补齐 `package.json` 开源元数据。
- **仓库瘦身**：清理本地试包/截图/日志构建积压，删除历史遗留过程文档与零引用脚本；信源锁表迁移至 `tests/fixtures/sources-probe.json`；压缩 `plans/archive/` 为唯一里程碑总归档 `HISTORY_R0_R11.md`。
- **同步计数诚实化**：`saveSource` 逐项比对语义字段给出真实 `changed`，同步引擎不再把未变化条目计为 `updated`，仅在新增或真实变化时写快照。
- **交互与可靠性**：跨专题研判后台完成状态隔离、访谈可取消并回显失败用量、独立快捕窗先落盘失败可重试不丢输入、移除大库冷启动无上限全量预取与关注页全量变化读取、修复 `DualForkChart` 嵌套交互与 `ArticleToolbar` 悬空 Promise。

### Fixed

- 修复便携版触发系统通知后因错误 AUMID 指向已删除 `%TEMP%` 快捷方式导致 Windows 11 任务栏全部窗口图标变白纸的问题；便携版不再写入开机自启，快捕窗补齐图标。
- 修复访谈取消与解析失败场景下的错误码与 Token 用量透明度。
- 修复 R11 审阅发现的备份关联证据缺失、手动快照保护、强刷正文回退、同域 RSS 归属、索引待更新队列与频道排序一致性等问题。

### Security

- 强制 MIT 协议防火墙，不集成 GPL/AGPL 源码或绕过登录墙/反爬的侵入式爬虫。
- 原貌网页模式运行于独立 `persist:reader-web` 沙箱分区，分区 Cookie 不与后台采集共享。
- 备份文件与导出 Markdown 脱敏，不包含任何 API Key、Cookie、离线正文或图片；详情见 [SECURITY.md](SECURITY.md)。

[0.1.0]: https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.0

