> **历史归档**：本文件为 0.1.1（Electron/Mobile）完整规范原文，仅供 ust 分支按需回查 1:1 功能细节，**冷启动不读**。
> 现行 ust 分支主规范见 [../SPEC.md](../SPEC.md)。

# 冻结规范与验收底线（SPEC · v0.1.1 / 桌面 R1–R28、移动 A1–A5）

> 更新日期：2026-12-20（Stage R28 · `v0.1.1` 发布线）。
> 本文件只写目标受众、核心验收样板、硬禁忌与验收底线，不记录阶段流水账。里程碑见 [R0–R11](HISTORY_R0_R11.md) 与 [R12–R27 / 移动 A1–A5](HISTORY_R12_R27.md)；当前收口见 [CURRENT.md](CURRENT.md)。后文历史波次的开发态、当时阈值与零发布限制仅对应所标阶段，不是对 R28 的新授权或新实测。
> 版本边界：`package.json` 为 `0.1.1`，桌面 SQLite **v23**（旧 v13–v22 增量迁移），工作台备份 **v4**（兼容 v1–v4，可选 `data.r23`，不得导出隐私与诊断缓存），移动 SQLite **v4**。桌面保留 266 个既有 IPC 通道，MCP 保持 **51 Tools / 9 Resources / 7 Prompts**，`src/components/liquid-glass/` 继续冻结。已发布的 `v0.1.0` 只有 Windows x64 资产；R28 的多端目标不代表发行已完成。


## 移动 A1–A5 硬红线

- 免费热点、聚合、搜索与阅读保持免登录、免 Key。AI 仅按需启用。失败显示真实状态，无缓存可重试。移动端不移植桌面 R23–R25 新体验。
- `src/mobile/` 与 `src/core/` 禁止 Node/Electron 依赖。保持 Capacitor 9、8 个自有桥插件、三种存储驱动 schema v4。不得引入玻璃宿主、危险 HTML、可执行 localStorage 或生产假数据。四语键与占位符等价，首屏 JS ≤ 819,200 B，MobileApp.tsx ≤ 350 行，MobileReaderView.tsx ≤ 450 行。
- Android 精确七项权限（统一省略 `android.permission.`）：`INTERNET`、`ACCESS_NETWORK_STATE`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`、`RECEIVE_BOOT_COMPLETED`、`ACCESS_LOCAL_NETWORK`。最后一项只在用户主动发起 LAN 配对或私有 WebDAV 连接时按需申请，启动及后台不弹窗，拒绝后提示并停止。合并清单与最终 APK 双核对，AAB 独立检查。
- 禁止系统备份与明文流量。严格 CSP 保持 default/script/connect 仅 self、object/frame 为 none，脚本禁内联及 eval。LAN 直传核对临时 HTTPS 证书指纹。保险箱仅接受 `webdav-sync-secret:`、`sync-passphrase:`、`byok-api-key:`、`feed-sync-secret:`，后缀仅 1–80 个 ASCII 字母、数字、点、下划线或连字符。密钥、口令、令牌、Cookie 和会话不得进普通备份、同步明文、日志或诊断。离线正文、图片、评论缓存及阅读历史不进工作台备份。加密迁移独立执行白名单和防重放校验。

详见 [A5 验收](../../docs/design/mobile-a5/acceptance.md)。

## Linux x64 验收补充（已合入主线）

Linux x64 与 Windows 共享原有业务、持久化、安全和实窗门禁；新增 Linux 桌面集成（登录自启、托盘与外链打开）、干净用户启动、Linux 发行包（AppImage / deb、沙箱 AppRun、离线简体中文回退字体）、实际打包态回归与环境覆盖记录。Linux 版更新设置只在用户主动点击后查询官方 Release 记录并匹配本机发行格式（`amd64.deb` 或 `x86_64.AppImage`），不自动下载安装，也绝不误装 Windows 资产；未实测的发行版、GPU 与桌面环境明确列为限制。详见 [Linux 验收矩阵](../../docs/linux-release.md)。

## 目标受众与产品第一原则

- **给谁看 / 给谁用**：面向中文及全球受众（中英双语 README），服务希望**零门槛免费刷全网实时热点、清爽精读事件脉络与正文、并按需借助 AI 做多角度深挖**的日常资讯读者、开发者、创作者与研究者。
- **Zero-AI First**：零注册、零登录、零 API Key 开箱即用。不依赖任何大模型即可完成实时热点拉取、本地同题聚合（含 R24 静态离线双语实体词典的跨语同题）、**8 档分类（含独立「AI 圈」跨板块聚合 + 独立体育 + 顶部公司/主题快捷筛选）**、三层递进式站内阅读（纯净增强 / 富媒体卡片与热搜同事件关联全文报道 / 受控单实例 `WebContentsView` 原貌网页模式）+ 外部浏览器打开原文、**应用内免 Key 免费直译（多路降级）**、`Ctrl+K` 全库 FTS 检索与关键词屏蔽/关心词置顶、今日晨报与离线精读、**多标签精读舱（≤6 标签）与可拖拽/双击复位/折叠的 65/35 分栏、大报语音听读（系统语音开箱可用）、Zero-AI 本地证据副驾驶、信源覆盖盲点条、Spotlight 关心词轻标、24h 排名微折线、原生 `Ctrl+F` 查找（含原貌网页）、声明式无脚本网页监测源与零 Key 主题搜索源、全站统一回顶与键盘速览流、双轨专业源包与 99 条精选报刊目录、合规外部真实网友评论聚合（12 路公开只读，登录墙诚实降级）、稳态崩溃自愈/安全模式/迁移前快照/健康面板与留存预览、无障碍焦点/动效/高对比/90–130% 缩放**。AI 研判、趋势推演、模拟群体访谈、AI 精译/摘要、副驾驶自备模型证据绑定追问与外部评论观点提炼严格是按需触发的可选增强层。

## 锁定技术基线

- **100% Local-First + Electron 主进程单栈**：**TypeScript + `node:sqlite`（WAL）+ Electron `net.fetch`**，零 Python/uv 运行时依赖，零遥测，全量本地缓存与历史落盘本机，API Key 经 `safeStorage` 加密存储，兼容系统代理；`electron/release-config.ts` 已绑定 GitHub 更新通道 `https://github.com/Lucy77m/GlassNews`（默认 `Lucy77m/GlassNews` GitHub Releases，保留最高优先级 `GLASSNEWS_UPDATE_FEED_URL` 且打包态仅放行 loopback，支持 `GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 显式关闭，开发态停在 `dev` 不请求 GitHub API）。刷新公开新闻和免费直译等会联网，可选同步与自备 AI 遵循 [隐私边界](../../SECURITY.md)，不因 Local-First 声称所有请求离线。
- **方案 B `4+1` 信息架构**：左侧 `220/56px` 导航为信息主区（① **实时热点** · 默认首页、② **平台与频道** 报摊/精读双态、③ **GitHub 开源**、④ **关注与收藏**）＋细线分隔可选增强区（⑤ **AI 研判台**，含 `多方研判` / `趋势推演` / `预测复盘`）。底栏呈现实时网络模式与信源健康状态。
- **双网络模式与可选源包**：先打稳 **`纯国内直连`**（默认）开箱 100% 可用，再叠加显式切换的 **`全球全源`**（自动点亮中外温差/双语对照）。默认源以实网只读探针锁表 [tests/fixtures/sources-probe.json](../../tests/fixtures/sources-probe.json) 为准，不扩默认源池（纯国内 27 源 / 全球 56 源，全球包含国内 27）；源包定义支持 `cn-direct` / `global` 双轨，共 11 套**默认全部关闭**的可选专业源包（`ai-research` / `macro-markets` / `dev-security` / `east-asia-jp-kr` / `rumors-signals` + R22 新增 `cn-tech-indie` / `cn-business-macro` / `cn-culture-community` / `global-tech-engineering` / `global-security-infra` / `global-world-design-gaming`），并内置 99 条精选报刊目录（静态只读验证 HTTPS 源，不改变开箱源集）；任何新增源必须实网探针 100% 通过后再锁表。发布实况仍须逐轮记录，历史锁表不是实时可用回执。
- **编辑大报、暖炭黑墨 × 物理液态玻璃**：4 套亮色矿石纸面 + 第 5 套可选出版级夜间纸面 **「暖炭黑墨（`charcoal-ink`）」**（默认仍为 `studio-white`，`followSystemDark` 默认关闭；永远严禁赛博霓虹与纯黑）、`44px` 无边框融合顶栏、双栏视图统一 `65% / 35%` 纵向细线中轴；`liquid-glass` 仅作焦点控件，同视口活跃 `[data-glass-host] ≤ 8`，1440×900 与 1180×760 稳定后静止与非玻璃区移鼠 WebGL2 绘制 = 0（亮色与暖炭纸面均须成立）。
- **MIT 协议开源保洁**：只整合 MIT / Apache-2.0 / ISC / BSD 等宽松协议底座（`@mozilla/readability`、`linkedom` 等），隔离 GPL/AGPL 源码与登录墙违规爬虫；字体独立遵循 OFL，Android 的 MPL-2.0 例外仅限原样附带的 OkHttp Public Suffix List 数据文件，详见 [第三方说明](../../THIRD_PARTY_NOTICES.md)。原貌网页使用 `persist:reader-web` 独立沙箱分区。
- **持久层**：SQLite **schema v23**（含 R17 报道版本历史、R18 溯源与传闻状态、R19 多素材选题单、R20 网页监测/搜索源与副驾驶、R21 `feed_groups` / `feed_sync_accounts` / `feed_sync_outbox` / `audio_playback_state` / `weekly_reviews` / `local_sync_tombstones` / `local_sync_runs` / `text_embeddings_cache`、R22 `sources.external_item_id` / `sources.comment_rss_url` 与 `external_comment_cache`、R23 `reading_history` / `saved_searches` / `topic_curation_overrides` / `local_imported_docs`、R24 `stability_events` / `health_snapshots`），工作台备份 **v4**（兼容读取 v1–v4，可选 `data.r21` / `data.r23`，绝不导出凭据、Webhook URL/Token/Secret、思源 Token、TTS/Search/同步/SMTP/口令凭据、离线正文、会话、图片、`external_comment_cache`、`text_embeddings_cache`、`reading_history`、`stability_events` 或 `health_snapshots`），应用版本 **`0.1.1`**，保留全部 266 个既有 IPC 通道，MCP 保持 **51 Tools / 9 Resources / 7 Prompts**。`src/components/liquid-glass/` 持续冻结。

## Stage R28 现行发布门槛

- **先本地、再远端、最后发行**：W4 使用最新代码全新构建和实测；真实 Electron 各项严格串行。核对 `v0.1.0` 真 v13 夹具在打包应用升到 v23，迁移快照、完整性、外键、五类用户资产、退出均验证；未运行不写成无损升级实测。W5 由完整保留历史的 main 推送开始，先等 CI 全绿，再取得同一提交的 Linux/macOS 成品并复核架构、许可证与 SHA-256。W6 要等维护者确认已签 Android APK 就绪，不自动打标签或发布。
- **数字与范围不降标**：保留既有局部行数、冻结语料与性能门禁。React Doctor 使用 `--no-telemetry --no-supply-chain --no-score --no-cache`，本地 0 error / 0 security / 0 a11y、警告 ≤40，官方分 `NOT_RUN`。无额外 Android 权限，发行不可调试，N09 离线材料必须通过；Intel DMG 主程序精确 `x86_64`。未通过的门槛不以老凭证替代。
- **安全、归档及签名**：不接触 Android keystore、别名或口令；泄漏、无法守住冻结门槛或清理时发现未合入分支立即停。`plans/` 顶层仍只有本文件与 `CURRENT.md`，受保护预览原样未跟踪，不重写 Git 历史。Windows/macOS/Linux 不声称有开发者签名或公证；Android 的已签 APK 均须验证。见 [R28 方案](../../docs/design/r28/spec-handoff.md)、[R28 验收](../../docs/design/r28/acceptance.md) 与 [签名与分发](../../docs/CODE_SIGNING.md)。

## Stage R14 新增验收样板（`v0.1.1` 开发版）

在既有「零配置免费热点闭环」不退化的前提下，新增五条必须自动化可验证的能力底线：

1. **三端跨平台**：Windows NSIS/Portable 既有门禁全绿之外，Linux x64 提供 AppImage + deb（含沙箱 AppRun、离线简体中文回退字体与 OFL 许可），macOS 提供 dmg（`arm64` / `x64`）配置与原生应用菜单；CI 为 Windows + Linux + macOS 三端非发布态矩阵。
2. **单源智能路由与安全护栏**：每个信源可在 `auto / direct / proxy` 间选择（`SettingsV1.network.sourceProxyModes` 可选字段）；仅传输层故障单次容错切换，HTTP 401/403/404/429/5xx 与解析空结果不切换；回环与私网/局域网恒直连；诊断不改写已保存配置；公开热榜经 `expectedDomains` 白名单校验协议与主机并计数拦截。
3. **原貌网页滚屏双语对照翻译 + 静音**：`persist:reader-web` `WebContentsView` 内通过隔离世界脚本实现视口优先、滚屏增量、纯 `textContent` 插入、可一键还原的双语对照；默认复用免 Key 多路免费直译并支持切到已配置 AI 精译；按 `(engine, model, targetLang, textHash)` 复用缓存、在途去重、导航/还原以 generation 取消；媒体播放可一键静音。
4. **四语界面**：`zh-CN / en-US / ja-JP / ko-KR` 词典键集 100% 等价、`{placeholder}` 一致，可在设置热切并同步 `html lang`，全壳层/视图/设置/弹窗/通知/托盘/时间格式化均走四语；非中文界面处于「纯国内直连」仅展示可关闭切换引导条，不静默改网络模式；免费直译目标语言补全韩语 `ko`。
5. **双通道本地零 Key MCP + CLI + Agent Skill**：纯 TypeScript 零新增重型依赖；Stdio MCP 与 `glassnews` CLI 可离线直读本机 SQLite v13 与清洗正文/免费直译；桌面端可选回环 HTTP（默认关闭、仅 `127.0.0.1`、常量时间 Bearer Token、拒绝跨域 `Origin`）开放 4 Resources + 19 工具（12 只读 / 5 写门控 / 2 AI 门控）；Token 仅经 `safeStorage` 存 `credentials.enc`；出口硬脱敏；随仓 `skills/glassnews-assistant/` 文档与代码同步校验并打包。

## Stage R15 新增验收样板（`v0.1.1` 开发态完整版）

在 R14 全部能力不退化的前提下，新增六条必须自动化可验证的能力底线：

1. **热点生命周期与扩散雷达（SQLite v14）**：`sources` 生命周期列与 `source_rank_history` 落盘，连榜/离榜重置、`prev_rank` / `best_rank` / `rank_delta` 精准维护；零 AI 确定性徽章 `new / surging / evergreen`；跨平台扩散路径时间线（按平台首次出现排序、接力偏移、中外首发传导时差）与 24h 爆发热力榜（分时段矩阵 + 飙升/新上榜/跨平台/中外时差 4 榜）；实时热点内双态切换（`头版精读 65/35` ↔ `24h 爆发热力榜`）守住左侧 `4+1` 导航；内联 SVG 折线零重图库零 WebGL 绘制。
2. **If-Then 规则引擎 + 动态智能频道 + 9 通道纯 HTTP Webhook**：多条件（all/any）7 动作、4 套内置模板、`rule_matches` 幂等副作用；`feishu / dingtalk / wecom / telegram / bark / ntfy / discord / slack / generic` 9 通道零新增依赖原生格式（含签名）；SSRF 协议白名单；单次同步合批摘要、`webhook_deliveries` 重启不重推、静默时段、速率限制与审计日志；凭据仅存 `safeStorage` 的 `webhook-secret:<channelId>`。
3. **4 套可选专业源包**：`ai-research` / `macro-markets` / `dev-security` / `east-asia-jp-kr` 默认全部关闭，不改变纯国内默认 27 源与全球默认 56 源；`hf_papers` 与 `polymarket` 只读公开 API 适配器；全部登记 `expectedDomains`；新增源先经实网 `pnpm probe:sources --json` 100% 通过后锁表。
4. **暖炭黑墨第 5 套纸面**：`charcoal-ink` 出版级暖炭象牙墨古铜金（WCAG AA ≥ 4.5:1，无纯黑无霓虹）、烟熏矿石玻璃光学、窗口底色与 `prefers-color-scheme` 跟随系统热切（`followSystemDark` 默认关闭）；亮色 4 套零退化且双纸面 WebGL2 宿主 `≤ 8`、静止/移鼠绘制 0。
5. **四语全视图收口**：`zh-CN / en-US / ja-JP / ko-KR` 模块化强类型词典；活跃桌面视图/阅读器/弹窗/设置/主进程托盘菜单通知全量四语；`pnpm verify:i18n` 校验键集等价、无空串、`{placeholder}` 一致、非中文词典无漏译简体中文且静态扫描活跃桌面 TSX 核心 UI 0 漏译告警。
6. **MCP / CLI / Skill 扩展**：25 Tools / 4 Resources；5 个只读工具（`get_topic_timeline` / `get_burst_radar` / `list_rules` / `list_source_packs` / `list_webhook_channels`）+ 1 个独立门控外发工具 `send_webhook_digest`（`agentApi.allowWebhookPush` 默认 `false`、仅已配置启用 `channelId`、无 URL 字段、强制审计与出口脱敏）；`SKILL.md` 强制外发前向用户展示渠道名与正文并获确认。

## Stage R17 新增验收样板（`v0.1.1` 开发态）

在 R16 全部能力不退化的前提下，新增六条可自动化或明确区分状态的验收底线（未执行项必须标记 `NOT_RUN`）：

1. **头版概览（实时热点默认首屏）**：主进程 `getFrontPageOverview` 基于完整 24h 候选集确定性生成最多 5 件事（≤3 要闻 + ≤2 变化、空位互补、同一事件不重复占位、同分稳定排序）；候选覆盖网络模式/分类/主线/屏蔽词/规则/证据排除；不依赖渲染层前 200 条；`reading.frontPageDefault` 默认 `overview`、可切 `article` 且兼容旧设置；点击进入 65% 主栏精读或差异证据，返回恢复选择与滚动位置；阅读中后台刷新不替换当前内容。
2. **时间可信度**：适配器集中登记时间策略（`observation-only` 榜单源不得把采集时刻写成发布时间）；`resolveReportTime` 拒绝非法与超过 24h 的未来时间；`ReportRevision`/`ProgressEvidence` 仅在 `source-published` / `source-updated` 时暴露发布时间；未知时间显示“来源未提供发布时间”或仅展示观测时间；旧库记录统一按未知处理。
3. **报道版本历史（SQLite v16）**：v13/v14/v15 幂等迁移至 v16；`report_revisions` 仅在标题、公开导语或可信时间变化时追加版本，连续同内容同步不新增；不补造旧历史；清理/排除/重算与统计触发器保持一致；备份仍为 v4 且不含新历史。
4. **可核对报道差异**：`report-diff` 保守识别数字+单位、明确日期、有限状态词；要求统计对象上下文/单位一致、拒绝不同型号与年份、纯转载、标点与营销措辞变化、同文本双状态、否定与模糊语义；每条差异可经 `getReportDifference` 回溯前后版本、原句与来源链接；排除任一侧来源后失效、撤销后恢复；不调用任何生成式模型或 AI。
5. **变化入选与首屏交互**：24h 竞争窗口；优先用户关注/已读/主线命中；确认只提交所见版本且后台新版本不会被旧确认消除；部分失败/过期/无历史/空态/失败均有诚实界面与重试入口；首屏 1440×900 与 1180×760 下五条内容可用、无溢出裁字、新增玻璃宿主 ≤ 8 且不新增 WebGL 绘制；四语词典等价。
6. **性能基准（`pnpm benchmark:r17`）**：10 万来源 / 100 万观测内存基准下报告头版查询 P95 ≤ 150ms、单事件差异查询 P95 ≤ 100ms、原回访查询 P95 ≤ 150ms、已生成日汇总的 30 天趋势 P95 ≤ 300ms；冷启动与首次生成单独报告。独立真实样本（≥600 聚合 + ≥300 变化）与真人对照未完成前保持 `NOT_RUN`。

## Stage R18 新增验收样板（`v0.1.1` 开发态）

在 R17 全部能力不退化的前提下，新增五条可自动化验证的能力底线：

1. **信息溯源与转载折叠（SQLite v17）**：v13/v14/v15/v16 幂等迁移至 v17；确定性 4-gram Shingle + 64-bit SimHash 识别同事件相似转载并默认折叠（可一键展开），头版覆盖与传闻佐证数扣除转载重复；显式转述提取与一手出处线索仅用中性标签（`一手出处线索 / 最早观测 / 二级转述 / 相似转载`）。
2. **风声与传闻观察室与头版隔离**：实时热点顶栏右侧独立按钮「风声与传闻」切入 65/35 `RumorDeskWorkspace`（6 档领域分类 + 5 态筛选 + 常驻免责 + 双向原句证据卡 + 本地手动覆写且重算保留）；头版要闻默认排除纯未证实传闻，仅 24h 内 `传闻→已实锤/已辟谣` 且双向证据有效时进入变化位；实时流挂 `传闻待证` 角标并支持一键隐藏；新增默认关闭的可选源包 `rumors-signals`（先探针 100% 通过后锁表）并修复 `polymarket` 4MB 限制。
3. **按需站内订阅发现与信源体检**：仅由用户点击触发公网 HTML/Feed 嗅探（SSRF 硬防护、≤2 MB、≤8s、≤3 次探测），返回可一键订阅的 Feed 预览；本地 30 天信源信噪比体检（重复率、一手率、传闻实锤/辟谣、失败率与未订阅高频一手域名建议）及隐藏话题/降权信源管理。
4. **R17/R18 零作弊质量门禁**：冻结 600 对聚合集哈希锁定只读，严禁特化规则或放宽 97%/90% 阈值（未达标须如实记为 `FAIL/WARN`）；新增 ≥300 对真实公开变化验证集（含 `传闻→实锤/辟谣`），实测变化 P≥95% / R≥75%。
5. **MCP / CLI / Skill 只读扩展（28 Tools / 4 Resources）**：新增零 Key 只读工具 `list_rumors`、`get_topic_provenance`（按 Q8 优先级服务 R19 证据包）、`get_source_quality`，经硬脱敏并过 `pnpm verify:skill-sync`；`benchmark:r18` 满足头版 ≤150ms、传闻列表 ≤150ms、溯源包 ≤100ms、差异 ≤100ms、30 天趋势 ≤300ms。

## Stage R19 新增验收样板（`v0.1.1` 开发态）

在 R18 全部能力不退化的前提下，新增五条可自动化验证的能力底线：

1. **多素材选题单与持久保护（SQLite v18 + Backup v4）**：v13–v17 幂等迁移至 v18；「关注与收藏」新增第 4 个标签「选题单（`dossiers`）」渲染 65/35 `DossierWorkspace`，全站提供无玻璃 `<AddToDossierButton />`；选题单内素材受 `storage-maintenance.ts` 与 `recluster.ts` 保护；Backup v4 可选扩展 `data.dossiers` 并向后兼容旧 v1–v4 备份。
2. **Zero-AI 三平台创作流与 3:4 Canvas 图卡**：公众号大纲 + 安全内联 HTML（严禁 `<a>` 外链、外链转上标 `[n]` 与文末出处、React DOM 禁 `dangerouslySetInnerHTML`、经 `clipboard:write-rich` 复制）、B 站分镜与时间戳、小红书短文案与 3:4（`1080×1440`）5 纸面多页 PNG 图卡；含 `unverified`/`debunked` 议题必带中性风险/辟谣标注。
3. **学术引用、Vault 与思源回环直推**：CSL-JSON / BibTeX / RIS / GB/T 7714-2015 / APA 7 严守 R17 时间诚实（`unknown` 不伪造出版日期）；Vault 支持 `'dossier'` 落盘 `Dossiers/`；思源笔记直推默认关闭、仅本机回环、Token 经 `safeStorage` `siyuan-api-token` 独立隔离并受 `isProtectedVaultKey()` 与脱敏保护。
4. **零 AI 确定性自检 + 可选证据绑定 AI**：确定性自检校验引用标号、无依据数字/日期、传闻未标注与未知时间断言；可选 BYOK/Ollama 起纲与事实核查按需触发、支持 `AbortSignal` 与 `dossierTokenBudget` 硬上限、白名单校验引用 ID 并落库 `dossier_drafts`（单测全程 Mock）。
5. **MCP 33 Tools / 5 Resources / 4 Prompts + 性能与隔离打包**：新增 `list_dossiers` / `get_dossier_packet` / `build_creator_brief` / `save_dossier` / `export_dossier_to_vault`、`glassnews://dossiers` 与 4 个标准 MCP Prompts（`prompts/list` & `prompts/get`）；`pnpm verify:skill-sync` 通过；`benchmark:r19` 达标（`listDossiers` P95 ≤ 100ms、`buildDossierPacket` P95 ≤ 120ms、`buildCreatorBrief+citations` P95 ≤ 50ms）；R19 打包产物全部隔离输出至 `release/r19/` 并过双轮便携实窗验收。

## Stage R20 新增验收样板（`v0.1.1` 开发态）

在 R19 全部能力不退化的前提下，新增六条可自动化验证的能力底线（Zero-Key Default + 可插拔 BYOK/本地服务增强）：

1. **Zero-Key 精读体验（默认免 Key 免费可用）**：多标签精读舱 `ReaderTabDeck`（上限 6 标签，中键/`Ctrl+Click` 新标签、`Ctrl+W` 关闭、切换同步原貌网页视图 URL）；`SplitWorkspace` 可拖拽 65/35 分栏（持久化 `appearance.splitRailPercent` 26–45、默认 35 → `minmax(0,35%)`）、双击复位、折叠态 `[data-workspace-rail]` 宽 0px 与悬浮预览；`CoverageBlindspotStrip` 五维独立信源覆盖盲点条（`primary/cn_mainstream/cn_social/tech_dev/global_media`，中性提示、无立场标签）；`spotlight-match` 纯视觉关心词轻标（不改变划词偏移）；24h 排名微折线；原生 `Ctrl+F` 查找（`ReaderFindLayer` 统一本地与 `reader-web:find-result`）。
2. **多引擎大报语音听读**：`tts-service` 支持 `local-tts`（仅 loopback，显式 `allowLanLocalTts` 才放行私网，`redirect:'error'`，15s / 15 MB）、`openai-tts`（公网 https）、`edge-online`（默认关闭、纯 TS 客户端、失败明确降级）与系统 Web Speech 声线匹配；`broadsheet-audio` 统一调度逐段高亮、队列连播、0.8x–2.0x、跨视图不中断、无系统声线诚实提示；Key 仅存 `safeStorage` `tts-api-key:<scope>`。
3. **双层级本地情报副驾驶**：默认 Zero-AI `askLocalLibrary` 聚合 FTS5 搜索索引、报道版本、溯源与传闻状态、划词摘录并输出 `[S1]..[Sn]` 可回溯引用与时间诚实提示；可选 BYOK/Ollama `copilot-runner` 按需触发、严格锚定本地证据、`copilotTokenBudget`（默认 6000）硬预算、引用 ID 白名单、支持 `AbortSignal`、异常终态 `failed`/`aborted` 落库；`copilot_sessions` / `copilot_messages` 经 v19 幂等迁移并启动自愈残留 `running`。
4. **第三数据源（网页监测 + 主题搜索源）**：网页监测源（`web_watch_sources`）由纯 TS `selector-infer`（1 点推导 + 可选第 2 点 LCA 校准 + 覆盖率 + 配方校验）生成 CSS Selector，主进程 `linkedom` 静态解析 HTML，剥离 `script/iframe/object/embed/form/meta-refresh`、`on*` 与 `javascript:`，零 JS 执行面、不读取 `persist:reader-web` Cookie，SSRF 护栏 + `redirect:'manual'` ≤3 跳 + ≤2 MB / ≤8s，仅 `dateSelector` 解析出合法日期才写 `source-published` 否则 `unknown`；主题搜索源（`search_watch_feeds`）内置零 Key `bing-news-rss` / `google-news-rss` / `custom-rss-template`（含 `{query}` 且过 SSRF），可选 BYOK `tavily` / `brave` / `custom-search-api` 默认关闭、强制 `https://` 公网、Key 仅存 `safeStorage` `search-api-key:<provider>`、单日配额硬上限按自然日复位；启用中的两类源并入 `syncBackendAll` 与存储保护。
5. **持久层 v19、凭据隔离与设置兼容**：SQLite v13–v18 幂等迁移至 v19；Backup 保持 v4 并以可选 `data.r20` 向后兼容，导出剥离全部 TTS/Search Key 状态并清洗文本、导入将残留 `running` 归一化为 `aborted`；`tts-api-key:` / `search-api-key:` 纳入 `isProtectedVaultKey()`、脱敏规则与备份剥离；新增设置全部为带默认值的可选字段（`appearance.splitRailPercent`、`reading.spotlightKeywords`、`reading.tts`、`sources.searchProviders`、`byok.copilotTokenBudget`、`shortcuts.keymap`）。
6. **MCP 38 Tools / 6 Resources / 5 Prompts + 性能与隔离打包**：新增只读 `ask_local_library` / `get_topic_coverage` / `list_web_watches` / `list_search_watches`、写门控 `save_search_watch`（受 `agentApi.allowWrites` 门控、拒绝任何 Key 字段与私网/回环/元数据 URL）、Resource `glassnews://watches`、Prompt `blindspot_analysis`；`pnpm verify:skill-sync` 通过；`benchmark:r20` 达标（`askLocalLibrary` P95 ≤ 120ms、`getTopicCoverage` P95 ≤ 15ms、`inferWebWatchSelectors` P95 ≤ 30ms，且 R18/R19 八项零回归）；`e2e/r20-experience-and-watches.spec.ts` 覆盖多标签/分栏/听读/副驾驶/盲点条/监测源/搜索源；R20 产物全部隔离输出至 `release/r20/` 并过打包态与双轮便携实窗（SQLite 19）。

## Stage R21 新增验收样板（`v0.1.1` 开发态）

在 R20 全部能力不退化的前提下，新增七条可自动化验证的能力底线（Zero-Key Default + 可插拔自托管/BYOK 增强 + 严格零发布）：

1. **生态互联（FreshRSS / Miniflux + OPML 2.0）**：SQLite v20 新增 `feed_groups`/`feed_group_members`/`feed_sync_accounts`/`feed_sync_item_map`/`feed_sync_outbox`；`sources` 幂等追加 `audio_url`/`audio_mime`/`audio_duration_sec`；纯 TS 实现 FreshRSS Google Reader API 与 Miniflux v1 REST 双向同步（先 flush outbox 再拉远端、单账号隔离容错、启用账号并入 `syncBackendAll`）；OPML 2.0 保留任意深度嵌套文件夹树导入/导出；未配置账号全部既有功能零影响可用。
2. **Local-First 跨设备同步与凭据隔离**：本地同步文件夹（`glassnews-sync/manifest.json` + `devices/<deviceId>.json` 原子重命名）与纯 TS RFC 4918 WebDAV（`ETag`/`If-Match` 乐观锁，412 显式冲突）；字段级 LWW + `local_sync_tombstones` 删除墓碑确定性合并；可选 `scrypt` + AES-256-GCM（12B IV + 16B AuthTag）端到端口令加密；仅同步个人知识资产，严格排除密钥/口令/Cookie/离线正文/向量缓存；`feed-sync-secret:*`、`webdav-sync-secret:*`、`smtp-secret:default`、`sync-passphrase:default` 全部纳入 `isProtectedVaultKey()`、脱敏与 Backup v4 剥离；SSRF 仅允许 `https://` 公网 + 显式 loopback，仅 `allowLanSelfHosted` 放行 RFC1918，硬拒 `169.254.169.254`/`0.0.0.0`/`fe80::`/`file:`/`javascript:`/`data:`/`gopher:` 且 `redirect: 'error'`。
3. **大报出版自动化（24h 调度 × 7 天周报 × 零 JS 导出 × 纯 TS SMTP）**：24h 多时段档位按 `slotId+dateKey` 去重触发；Zero-AI 7 天本地周报落库 `weekly_reviews`（关联议题受留存保护）；单文件大报 HTML 100% `escapeHtml`、零 `<script>`/零 `on*`/零外部远程资源，PDF 使用隐藏离屏沙箱窗口（`javascript: false`）；SMTP 纯 TS `node:net`/`node:tls` 强制 TLS/STARTTLS（465/587，`rejectUnauthorized: true`）、UTF-8 主题、`multipart/alternative`、防 CRLF 头注入、单封 ≤2 MB、静默时段与限流。
4. **播客附件 / 批量整理 / 本地统计 / SQLite 体检**：RSS `<enclosure type="audio/*">` / `media:content` / `<itunes:duration>` 经 `https://` 与音频 MIME/扩展名白名单校验入库；播客直通听读条支持进度拖动、-15s/+30s、0.8x–2.0x 与断点落库续播；批量标已读（全部/24h 前/7 天前/频道/分类）与批量入选题单/离线缓存、死链源一键停用；7/30 天本地阅读统计、连续天数、领域/域名分布与高噪零点击源清单；SQLite 体检（`integrity_check`、表统计、`VACUUM`、FTS5 重建、同步队列状态）。
5. **聚类双轨如实门禁（零作弊）**：冻结 600 对验证集 SHA-256 锁定只读不放宽 97% P / 90% R；Zero-AI 仅基于 128 对 `tuning` 集与通用 IR/语言学原理改进并如实报告 `WARN_NOT_MET`；`report-diff` 修复辟谣方合法引用“网传/传闻/rumor/leak”语境且保持同文本自相矛盾拦截（`hard_neg_dual_status` 0 FP、`rumor_to_debunked` 召回 ≥92%）；可选 Embedding 重排层默认关闭、仅边界 `0.14 ≤ lexical < 0.36` 触发、缓存 `text_embeddings_cache`、8s 超时回退词法分。
6. **MCP 43 Tools / 7 Resources / 6 Prompts + 性能与隔离打包**：新增只读 `list_feed_sync_accounts` / `get_reading_stats` / `generate_weekly_review`，写门控 `export_briefing_html` / `trigger_local_sync`，Resource `glassnews://reading-stats`，Prompt `weekly_intelligence_review`；`pnpm verify:skill-sync` 通过；`benchmark:r21` 达标（weekly ≤180ms、reading stats ≤80ms、sync merge ≤60ms、broadsheet HTML ≤40ms，R18/R19/R20 既有 11 项零回归）；`verify:r21` 与 `e2e/r21-ecosystem-and-polish.spec.ts` 通过；5 纸面 × 4 语 × 双尺寸 `visual-matrix` 40/40 通过；R21 产物仅隔离输出至 `release/r21/` 并过打包态与双轮便携实窗（SQLite 20）。
7. **工程清债与行数/光学护栏**：9 个超长非玻璃核心文件拆分保留既有导出与测试兼容；`react-doctor@0.9.23` 0 errors / 0 security / 0 accessibility / Score ≥85/100；`electron/main.ts ≤ 350` 保持 0 增长（R21 IPC 全走 `electron/ipc/r21-ecosystem-ipc.ts`）；新增 `[data-glass-host]` 严格为 0（总 ≤8）；严禁修改 `src/components/liquid-glass/`；四语 `r21.ts` 键集 100% 等价；严格零发布（不 push/tag/Release，`docs/assets/social-preview.miora` 原样，`plans/` 顶层仅 2 份）。

## Stage R22 新增验收样板（`v0.1.1` 开发态）

在 R21 全部能力不退化的前提下，新增七条可自动化验证的能力底线（Zero-Key Default + 严格零发布）：

1. **SQLite v21 与持久层边界**：v13–v20 幂等迁移至 v21；`sources` 追加 `external_item_id` / `comment_rss_url`，`<wfw:commentRss>` 解析与 `dongqiudi` `externalId` 落库；新增 `external_comment_cache` TTL 缓存表；存储体检、重算与清理保护同步；Backup 保持 v4（可选 `data.r21`）且绝不导出评论缓存。
2. **全站统一回顶与键盘速览流**：全局 `ScrollToTopButton`（撤销胶囊 + 进度环）、`RailColumn` 内置回顶、原貌网页隔离世界 `scrollToTop` 与 `useEditorialNavigationKeys` 键盘速览流；移除重复盲点条；新增 `[data-glass-host]` 严格为 0，双尺寸静止/非玻璃区移鼠 WebGL2 绘制 = 0。
3. **双轨源包扩容与 99 条精选报刊目录**：`SourcePackDefinition` 支持 `cn-direct` / `global` 双轨；新增 6 套默认全部关闭的专业源包（`cn-tech-indie` / `cn-business-macro` / `cn-culture-community` / `global-tech-engineering` / `global-security-infra` / `global-world-design-gaming`）；`zhihu_daily` 为零登录 JSON 适配器（`expectedDomains: ['zhihu.com']`）；内置 99 条静态只读精选报刊目录、报摊 `feed_groups` 文件夹树与能力微标；实网探针 244/244 通过后锁表，默认 27 源（纯国内）/ 56 源（全球）不变。
4. **合规外部真实热议（三层公开只读）**：12 路公开只读评论 Provider、L2 聚合与 HN URL 反查、L3 登录墙诚实降级；严格禁止读取 `persist:reader-web` Cookie、绕过登录墙或后台静默拉取；每跳重定向 SSRF 严格校验（仅公网 http/https、禁凭据/IPv6 字面量/私网/回环/元数据、仅 80/443、≤3 跳）；评论内容经 XSS 净化，评论组件与后端 0 处 `dangerouslySetInnerHTML`；SQLite TTL 缓存、单域限流、singleflight 与可选 AI 观点提炼（默认关闭、按需触发）。
5. **前端评论工作区与四语**：`ExternalCommentsPanel` 等评论组件接入精读器与话题视图，支持免 Key 直译与摘录至 R19 选题单；四语 `r22.ts` 词典键集 100% 等价、无空串、`{placeholder}` 一致且通过静态漏译扫描。
6. **MCP / CLI / Skill 46 Tools / 8 Resources / 6 Prompts**：新增只读 `get_article_comments` / `get_topic_discussions` / `browse_source_directory` 与 Resource `glassnews://source-directory`，出口硬脱敏并过 `pnpm verify:skill-sync`；`pnpm verify:r22` 与 `pnpm benchmark:r22`（4 项新增 + R18–R21 15 项零回归）、`e2e/r22-navigation-sources-comments.spec.ts` 通过。
7. **工程护栏与隔离打包**：`react-doctor@0.9.23` 0 errors / 0 security / 0 accessibility / Score ≥85/100（实测 86/100）；核心文件行数 ≤ 上限且 `electron/main.ts` 0 增长（347/350）；5 纸面 × 4 语 × 双尺寸视觉矩阵 40/40、全量 E2E 8/8；React Doctor 最终状态以 `artifacts/r22/react-doctor-final.json` 为准；`release/r22/` 隔离打包（NSIS + Portable + Skill，资源未知许可证 0），打包态与双轮便携实窗 SQLite 21 通过；严格零发布。

## Stage R23 新增验收样板（`v0.1.1` 开发态）

在 R22 全部能力不退化的前提下，新增必须自动化可验证的能力底线（Zero-AI First + 严格零发布；未实测项标记 `NOT_RUN`）：

1. **发现性与冷启动**：设置中心跨 8 分节实时搜索 +「仅看已修改项」+ 信源手风琴折叠；`Ctrl+K` 确定性高级检索语法（`platform:`/`domain:`/`tag:`/`unread:true`/`since:24h|7d|30d`/`has:comment`/`entity:`）与 `saved_searches` 保存/置顶/调用；零阻塞、无玻璃首页「场景快配条」（切「全球科技与 AI」须显式确认、绝不静默改网络模式）；`?` 帮助速查表。
2. **外部闭环与安全**：`glassnews://` 只读路由（`topic|dossier|entity|rumors|radar|search|article|clip`），`article`/`clip` 严格公网 `http/https` SSRF 白名单，`clip` 绝不静默写库/抓网、仅预填 `QuickCaptureModal`；便携版禁 `setAsDefaultProtocolClient`/写注册表；`QuickCaptureModal` Zero-AI 主动作；本地 `.md/.html/.txt`（≤5 MB）主进程清洗为受控 `ArticleBlock[]`、零 `dangerouslySetInnerHTML`；公众号安全 HTML 0 个 `<a>`、0 处 `glassnews://`（回归单测）。
3. **每日精读闭环**：最近阅读历史（防抖去重、≤2000 条、暂停/清空，绝不进备份）；播客/听读队列与睡眠定时；单篇纯净 Markdown / 零 JS HTML / 离屏沙箱 PDF 导出与字体栏宽热切；4 类批注（`fact`/`insight`/`quote`/`verify`）筛选与 Markdown/JSON 导出。
4. **信号升维与零作弊**：实体 30 天全景档案（确定性、内联 SVG、传闻账本、差异汇总、盲区差值）；人工合并/拆分可撤销纠偏且 `recluster`/`sync-engine` 保真；冻结 600 对验证集只读、97%/90% 不放宽、未达标如实 `WARN_NOT_MET`；12 路公开只读评论实网探针（`pnpm probe:comments`）与客户端排序/过滤/高赞。
5. **持久层、备份与安全**：SQLite 幂等迁移 v13–v21 → **v22**（`reading_history`/`saved_searches`/`topic_curation_overrides`/`local_imported_docs` + `article_highlights.category`）；Backup 保持 v4、可选 `data.r23`，绝不导出 `reading_history`/`external_comment_cache`/`text_embeddings_cache`/离线正文/Cookie/密钥；自动备份默认关闭、脱敏诊断包 0 凭据/路径泄露。
6. **工程与门禁**：首包 `index-*.js` ≤ 1.8 MB（保留完整 Noto Sans SC 子集）；核心文件行数 `main.ts ≤315`/`ArticleReaderPane ≤430`/`SwarmView ≤330`/`App ≤450`/`SourcesSection ≤420`/`backend-service ≤250`；MCP 51 Tools / 9 Resources / 7 Prompts 经 `verify:skill-sync`；`benchmark:r23` 24 项（新增 5 + 既有 19 零回归）；`verify:r23` 与 `e2e/r23-polish-deeplink-curation.spec.ts`；**React Doctor 实测 82/100（0 errors/0 security/0 a11y），低于 ≥92 目标，如实记 `WARN_NOT_MET` 待跟进**；严格零发布、`release/r23/` 隔离打包、`release/r16..r22/` 哈希零变动。

## Stage R24 新增验收样板（`v0.1.1` 开发态）

在 R23 全部能力不退化的前提下，新增六条可自动化验证的能力底线（Zero-AI First + 严格零发布；未实测项标记 `NOT_RUN`）：

1. **稳态自愈与数据隔离（SQLite v23）**：新增 `stability_events`（≤500）与 `health_snapshots`（≤400）且绝不进入 Backup v4 或 MCP 输出；崩溃自动重载并恢复视图（≤3 秒），5 分钟内 ≥3 次崩溃进入安全模式（只关停功能、不删数据、可关闭横幅与正常重启）；异常退出哨兵提示与一键脱敏诊断包；`quick_check` 失败列出最近自动备份，用户确认并先保留当前损坏库副本后恢复并继续进入应用，绝不静默覆盖；迁移前快照滚动 2 份、可确认回退；视图级 ErrorBoundary；睡眠/唤醒错峰补刷、网络切换、I/O 异常分类降级；429/4xx/5xx 绝不切换直连/代理通路；健康面板内联 SVG 与留存预览（默认只建议、自动留存默认关闭，永久保护选题单/收藏/批注/实体纠偏/离线快照/本地导入文档）。
2. **备份恢复演练**：Backup v1–v4 与既有可选扩展（`data.r16`…`data.r23`）逐表行哈希往返；v13–v22 → v23 升级行保真；迁移失败注入可回退且原库可写；R21 本地同步与 R23 自动备份在 v23 回归；`reading_history` / `external_comment_cache` / `text_embeddings_cache` / `stability_events` / `health_snapshots` / 全部凭据与离线正文/Cookie 不得出现在备份或恢复配置中。
3. **Zero-AI 离线跨语同题**：静态双语实体词典（Wikidata CC0 + 项目实体抽取，3328 条 ≤400 KB）+ 事件动词表；仅中英跨语标题进入新特征分支，`zh-zh`/`en-en` 路径不退化；数字/型号/年份冲突强否决；独立 R24 跨语调优集与冻结 600 对零重叠并哈希锁定，运行时零网络/零外发标题/零 Key；不自动重算历史聚类。质量门禁如实记账：冻结 600 对整体 P 0.8883 / R 0.7952 不低于 R23 基线、en-zh R 1.0000（基线 0.20，+0.80），holdout P 0.9000 未达 0.95 与原 97%/90% 门槛如实 `WARN_NOT_MET`。
4. **无障碍与键盘**：零新增依赖自研检查器（不引入 MPL-2.0 axe-core）；5 纸面 × 双尺寸实时热点与关键浮层共 13 组合 critical/serious = 0、indeterminate = 0（完整 10 表面 × 5 × 2 未逐格覆盖记 `NOT_DONE`）；全局焦点环 token、弹窗焦点陷阱/还原、`appearance.motion` 三态、`forced-colors` 系统色、`appearance.uiScale` 90–130%（按窗口宽度动态钳制，1180×760 不放大小于设计最小宽度）与 `Ctrl+= / Ctrl+- / Ctrl+0`；四语 `r24.ts` 与 `pnpm verify:i18n` 0 漏译。
5. **依赖、许可证与工程门禁**：`pnpm audit --prod` 生产 0 漏洞；补丁级处置；dev 打包工具链余项需 major 跳跃如实 `WARN_NOT_MET`；许可证扫描 unknown=0 / GPL·AGPL=0；CI 追加 verify:r23/r24、i18n、行数、冻结哈希、跨语零重叠与独立 a11y job（仅配置未推送）；核心行数 `main.ts 312/350`、`backend-service 60/250`、`App 294/450`、`ArticleReaderPane 309/500`、`SourcesSection 292/420`、`SwarmView 258/380`；首包 `index-*.js` 1,233,974 bytes ≤1.8 MB；React Doctor 终测 86/100（0 errors / 0 security / 0 a11y，低于 ≥88 记 `WARN_NOT_MET`）。
6. **门禁、实窗与隔离打包**：`pnpm test` 1006 通过 / 22 跳过；`verify:r17`…`r24`、`verify:r18:quality` / `verify:r24:quality`、`verify:i18n`、`verify:skill-sync`（51/9/7）、`benchmark:r18`…`r24`、`probe:sources --json`（244/244）、`pnpm build`、`pnpm test:e2e`（13/13，含崩溃自愈/哨兵/ErrorBoundary/`quick_check` 恢复 E2E）、视觉矩阵 40/40 通过；`verify:r7` 8/8、`verify:r9` 8/8、`verify:r10` 14/14、`verify:r11:portable` 双轮 SQLite 23、打包态 `verify-r9-desktop --packaged` SQLite 23 PASS；`verify:desktop` 因外部 GitHub 实时接口波动在沙箱内 4 次失败，需用户本机复跑并如实记账；`release/r24/` 隔离打包 NSIS + Portable + Skill + blockmap + latest.yml + `SHA256SUMS.txt`，资源审计 unknown=0 / CJK 字体 101，`release/r16…r23` 哈希零变动；严格零发布、`src/components/liquid-glass/` 零改动、`plans/` 顶层仅 2 份、`docs/assets/social-preview.miora` 原样。

## 核心验收样板（零配置桌面闭环）

在完全不配置 API Key、不手动填写 RSS 地址的前提下，冷启动桌面端自动从「纯国内直连」默认公开源拉取实时热点并落盘本地 SQLite，完整跑通：

- **实时热点（65% 头版专题精读 + 自适应多源对照 + 35% 实时流与一键真刷新）**；
- **平台与频道（报摊总览 → 35% 单源列表 + 65% 内置干净本地正文阅读器与外链原文）**；
- **GitHub 开源（零登录榜单/搜索/README/Releases）**、**关注与收藏（追踪变化、晨报、高亮批注、离线快照、笔记库）**；
- `Ctrl+K` 全库检索、关键词屏蔽/关心词置顶、柔和骨架屏与离线诚实空态；
- 按需进入「AI 研判台」可带着真实入库信源发起可选 BYOK/Ollama 研判、趋势推演与复盘（未配置密钥时明确引导而非阻塞看新闻）。

## 硬禁忌与反例清单

1. **禁止 AI 凌驾于免费实时热点之上**：严禁要求用户填写 API Key 或安装 Ollama 才能获取热点、分类、聚题或阅读正文；严禁把侧栏/主操作区做成以 AI 推演为主、看新闻为辅。
2. **禁止假开关、生产假数据与伪刷新**：前端不得展示后端未实现的平台开关；生产首次启动或拉取失败不得静默用写死 Mock 假新闻冒充实时热点，不得保留「模拟拉取更新」按钮。
3. **禁止 GPL/AGPL 源码污染、登录墙侵入式爬虫与沙箱凭据串用**：严禁拷入 `MiroFish`、`BettaFish`、`TrendRadar`、`Folo`、`RSSHub` 源码，严禁引入 `NanmiCoder/MediaCrawler` 或绕过微博/X 登录墙的爬虫；`WebContentsView` 必须 `sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`、`webSecurity: true` 且绑定 `persist:reader-web`，分区 Cookie 不得被后台采集器读取。
4. **禁止暗黑赛博风与纯黑暗黑**：默认仍为亮色现代编辑大报；唯一允许的夜间纸面是克制出版级「暖炭黑墨（`charcoal-ink`）」（默认关闭、不发光、不霓虹、不使用纯 `#000000`）；严禁黑底霓虹、发光边框、赛博金融屏与额外暗黑主题。
5. **禁止滥用 WebGL 折射与不安全富文本注入**：滚动新闻卡/列表不得套大量 WebGL2 玻璃；外部图片必须经本地代理转发；本地正文只渲染受控结构化 `ArticleBlock[]`，严禁未清洗 HTML 注入。
6. **禁止无出处 AI 瞎编与隐私外传**：现实事实锚点必须绑定真实 `SourceItem` ID 与可点原文 URL；合成内容必须显式标记「模拟推演 · 非真实发言」；严禁强制登录、云端托管、遥测或未经触发外传密钥/本地数据；备份 v4 不得包含密钥、密码、Cookie、离线正文或图片。
7. **禁止放宽性能/行数门禁**：`[data-glass-host] ≤ 8`、双尺寸静止/移鼠 0 次 WebGL2 绘制、`plans/` 顶层严格 2 份、核心大文件行数上限与 React Doctor 0 错误不可删减或放宽断言。
8. **禁止 R14 越界与本末倒置**：单源代理切换严禁对 HTTP 4xx/5xx 或空解析结果重试换通路，严禁改写用户已保存路由设置；双语翻译严禁放宽 `persist:reader-web` 沙箱、严禁 `innerHTML` 注入译文、严禁默认走付费 AI；Agent/MCP 严禁默认开启回环服务、严禁监听 `0.0.0.0`、严禁把 Token/密钥/Cookie 写进 `settings.json`、日志、备份 v4 或工具输出；严禁在 Stage R14 执行 `git push` / `git tag` / Release 发布，严禁写入本机私密路径，严禁改动未跟踪文件 `docs/assets/social-preview.miora`。
9. **R15 安全与范围红线**：Webhook URL/Token/Secret/Auth Header 仅存 `safeStorage`（`webhook-secret:<channelId>`），绝不写 `settings.json`、SQLite、备份 v4、日志或 MCP 输出；`listCredentialSummaries()` 跳过 `local-agent-token` 与 `webhook-secret:*`，`clearAllCredentials()` 不误删二者；Webhook URL 仅允许 `https://` 与显式本机 loopback，硬拒绝 `file:`/`javascript:`/`data:`/`169.254.169.254`/`0.0.0.0` 等；`send_webhook_digest` 禁止任意 URL 且受 `agentApi.allowWebhookPush`（默认 `false`）门控；可选源包默认全关且先实网探针后锁表；R16 只扩展桌面回访、长期趋势与个人主线。协作和云同步继续冻结。
10. **R17 时间、差异与头版红线**：严禁将榜单/排行类来源的采集时刻伪装为来源发布时间；未知时间不得显示“报道于”；严禁把转载通稿或跨型号/年份/地区的相似数字当作确认或可核对变化；严禁 AI 参与头版排序、变化判定或证据生成；首屏最多五条且同一事件不得重复占位，不足不凑数；严禁只从渲染层已加载列表选取头版；部分失败/离线/无缓存必须如实标注覆盖与空态；独立真实样本、真人体验与竞品对照未实测时必须标记 `NOT_RUN`。
11. **R20 体验与第三数据源红线**：多标签精读舱、65/35 分栏拖拽/折叠、大报语音听读（系统语音）、Zero-AI 本地证据副驾驶、覆盖盲点条、Spotlight 关心词轻标、排名微折线、原生查找、网页监测源与零 Key 主题搜索源一律严禁绑定任何付费或 BYOK Key；网页监测零 JS 执行、不得读取 `persist:reader-web` Cookie、不得借 `dateSelector` 伪造发布时间；`tts-api-key:*` / `search-api-key:*` 仅存 `safeStorage`（`credentials.enc`），绝不写入 `settings.json`、SQLite、日志、备份 v4 或 MCP 输出；副驾驶默认本地证据合成，BYOK 仅按需触发且必须硬 Token 预算与引用白名单；`save_search_watch` 禁止传入任何 Key 字段与私网 URL；新增 `[data-glass-host]` 严格为 0（总 ≤ 8），`ArticleReaderPane.tsx` 不得超 500 行，`electron/main.ts` 保持 0 增长。
12. **R22 外部热议与导航红线**：外部评论仅限公开只读通路，严禁绕过登录墙、严禁读取 `persist:reader-web` Cookie 或后台静默拉取；评论与译文渲染严禁使用 `dangerouslySetInnerHTML`；所有抓取与重定向每一跳必须执行严格 SSRF 校验（仅公网 http/https，硬拒私网、回环、云元数据、IPv6 字面量与 IPv4-mapped 私网、非 80/443 端口，≤3 跳）；新增 6 套源包默认全部关闭、先实网探针 100% 通过后锁表，不得改变默认 27 源 / 56 源开箱集；严禁把回顶、键盘速览流、双轨源包、精选报刊目录或外部评论绑定到付费 Key；备份 v4 绝不导出 `external_comment_cache`；严格零发布（不 push/tag/Release、不动 `docs/assets/social-preview.miora`、`plans/` 顶层仅 2 份）。

## 验收底线（v0.1.1 开发态）

本节保留 R24 收口时的验收记录与对应路径，不作为 R28 已运行的凭证；现行门槛见上文 Stage R28 及其验收账本。

- **静态与单测**：`pnpm typecheck`、`pnpm test`（1006 通过 / 22 跳过）、`pnpm verify:i18n`（0 漏译）、`pnpm verify:skill-sync`（51/9/7）、`pnpm verify:r17`、`pnpm verify:r18`、`pnpm verify:r18:quality`、`pnpm verify:r19`、`pnpm verify:r20`、`pnpm verify:r21`、`pnpm verify:r22`、`pnpm verify:r23`、`pnpm verify:r24`、`pnpm verify:r24:quality`、`pnpm benchmark:r18`…`r24`、`pnpm probe:sources --json`（244/244）、`pnpm build`、`pnpm test:e2e`（13/13）全绿；新增行为必须有自动化回归。
- **R17 数据质量**：`pnpm benchmark:r17` 达到头版 P95 ≤ 150ms、差异 P95 ≤ 100ms、回访 P95 ≤ 150ms、30 天趋势 P95 ≤ 300ms；独立真实新闻验证集与真人对照在未执行时保持 `NOT_RUN`。
- **R20 体验与数据源**：`pnpm benchmark:r20` 达标（`askLocalLibrary` P95 ≤ 120ms、`getTopicCoverage` P95 ≤ 15ms、`inferWebWatchSelectors` P95 ≤ 30ms，且 R18/R19 八项预算零回归）；`e2e/r20-experience-and-watches.spec.ts` 通过（多标签/分栏拖拽与复位/听读条/本地证据副驾驶/盲点条/网页监测配方导入与保存/搜索追踪写入 SQLite v19/`[data-glass-host] ≤ 8`）。
- **桌面实窗**：`verify:desktop`（含亮色与暖炭纸面光学抽检）、`verify:r7`、`verify:r9`、`verify:r10`、`verify:r11` 顺序通过（实窗脚本不得并发），双纸面双尺寸五视图+推演活跃宿主 `≤ 8`、稳定后静止与非玻璃区移鼠绘制 = 0、无控制台/页面错误与横向溢出。
- **信源**：`pnpm probe:sources --json` 实网只读通过（R22 实测 244/244，含 11 套可选源包与 99 条目录源）；调整默认源或新增源包必须先探针后锁表。
- **代码健康**：`react-doctor@0.9.23` 活跃桌面端 0 errors / 0 security / 0 accessibility；R24 终测 **86/100**（低于 ≥88 目标，因禁改 `liquid-glass/` 2 条 P2 结构性封顶，如实记 `WARN_NOT_MET`）；非错误风格复杂度告警继续跟踪。
- **持久层 / 打包**：SQLite v23（v13–v22 幂等迁移，损坏库恢复后继续启动、迁移失败快照可回退）与备份 v4 兼容/恢复测试通过；Windows 隔离打包输出产物至 `release/r24/`（NSIS 每用户非提权 + Portable + Skill zip + blockmap + latest.yml + SHA256SUMS.txt），打包态 `verify-r9-desktop --packaged`（SQLite 23）、`test:e2e`（13/13）与 `verify:r11:portable`（双轮 SQLite 23，来源 71→239 保留）通过；`pnpm verify:skill-sync` 通过、`GLASSNEWS_SKILL_OUTPUT_DIR=release/r24 pnpm package:skill` 产出 `release/r24/glassnews-skill-0.1.1.zip`；`report-r11-resources.mjs release/r24` 未知许可证 0 / CJK 字体 101 完整；`release/r16…r23` 哈希零变动。
- **仓库卫生**：全仓 Markdown 相对链接 0 死链；`plans/` 顶层严格 2 份；`sweep-workbench.ps1` 0 告警；不推远端、不建 Tag、不发布 Release、不在本机执行系统级 NSIS 安装；未跟踪文件 `docs/assets/social-preview.miora` 保持原样。
- **R21 生态与同步**：`pnpm benchmark:r21` 达标且 5×4×2 视觉矩阵 40/40 通过；`e2e/r21-ecosystem-and-polish.spec.ts` 通过；同步凭据仅存 `safeStorage` 且纳入 `isProtectedVaultKey()`/脱敏/Backup 剥离，绝不写入 `settings.json`、SQLite、日志、备份 v4 或 MCP 输出；SMTP/WebDAV/Embedding/自托管同步严守 SSRF、TLS、CRLF 与超时限制；聚类冻结验证集哈希不符或放宽阈值即失败。
- **R22 导航、源包与外部热议**：`pnpm benchmark:r22` 19 项预算全达标（R22 新增 4 项 + R18–R21 15 项零回归）；`e2e/r22-navigation-sources-comments.spec.ts` 通过；视觉矩阵 40/40 且每组合 `[data-glass-host]=4 ≤ 8`、静止与移鼠绘制均为 0；12 路评论 Provider 全部公开只读、逐跳 SSRF 护栏、`external_comment_cache` 不导出、四语 `r22.ts` 等价；未实测项（R17 独立真实样本与真人对照、可选 Embedding 重排真实提供方、12 路评论 Provider 逐一真实线上人工抽检、Linux/macOS 实机与签名）必须标记 `NOT_RUN`，不得夸大。
- **R24 稳态、跨语、无障碍与实窗**：`pnpm benchmark:r24` 4 项通过且既有 24 项零回归（冷启动 P95 3506ms、百万行快照迁移 33.93ms、健康摘要 51.62ms、留存预览 2.16ms）；`tests/r24-soak.test.ts` 10 万来源 7 天加速模拟通过；`pnpm probe:sources --json` 244/244；`verify:i18n` 0 漏译（327 文件）；`verify:r7` 8/8、`verify:r9` 8/8、`verify:r10` 14/14 通过；`verify:desktop` 在沙箱内因外部 GitHub 实时接口波动 4 次失败（非 R24 回归），记 `NOT_RUN` 待用户本机复跑；视觉矩阵 40/40（hosts=4、溢出 0、静止/移鼠 WebGL2 绘制 0）；无障碍 13 组合 critical/serious 0；跨语审计冻结整体 P0.8883/R0.7952 不低于基线、en-zh R1.0000（+0.80），holdout P0.9000<0.95 与原 97%/90% 未达记 `WARN_NOT_MET`；真实设备睡眠/物理断网/磁盘写满/两小时真实长跑及 R17 真人任务、外部 Embedding 真 API、Linux/macOS 实机与签名记 `NOT_RUN`。
- **绝不算通过**：不配置 API Key 无法刷到实时热点或完整阅读；UI 出现空壳开关或生产假新闻；出现暗黑赛博风、整屏玻璃掉帧、不安全 HTML 注入或 GPL/AGPL 源码；`plans/` 顶层出现第 3 份文档；删减/放宽既有零绘制或宿主上限断言；MCP 回环服务默认开启或可被跨域网页访问；四语词典缺键、出现 `{placeholder}` 不一致或核心视图漏译；Webhook 密钥/URL 出现在 `settings.json`、SQLite、备份 v4、日志或 MCP 输出中；Webhook 接受非 `https` 公网或云元数据地址；任何零 Key 精读/听读/本地证据副驾驶/覆盖盲点/网页监测/零 Key 搜索源/回顶/键盘速览/源包目录/外部评论必须填写付费 Key 才可用；`tts-api-key:*` 或 `search-api-key:*` 出现在 `settings.json`、SQLite、日志、备份 v4 或 MCP 输出中；网页监测执行目标网页脚本、读取原貌网页 Cookie、绕过 SSRF/大小/超时护栏或伪造来源发布时间；外部评论读取 `persist:reader-web` Cookie、绕过登录墙、后台静默拉取、跳过逐跳 SSRF 校验或使用 `dangerouslySetInnerHTML` 渲染；备份 v4 导出 `external_comment_cache`；备份 v4 导出 `stability_events` / `health_snapshots` / `text_embeddings_cache` / `reading_history`；崩溃自愈或完整性恢复静默覆盖用户数据库；安全模式删除用户数据；跨语词典运行时联网或外发标题；以合成样本或从冻结集拷贝伪造 R24 跨语数据集；放宽冻结 600 对 97%/90% 阈值或拿冻结集调参。

## R24 延续约束（SQLite v23，Backup v4）

1. **自愈不静默改数据**：任何从快照/备份恢复必须经用户确认并先留当前库副本；安全模式只关停功能、不删任何数据。
2. **稳定性数据隔离**：`stability_events` / `health_snapshots` 不进 Backup v4、不进 MCP 输出；诊断包经硬脱敏，不含路径、Token、Cookie。
3. **跨语零作弊**：冻结 600 对集只读；holdout 不参与调参；词典静态离线、运行时零外发标题；未达标如实 `WARN_NOT_MET`；`zh-zh`/`en-en` 路径不得退化。
4. **a11y 与光学护栏**：检查器零新增依赖；`liquid-glass/` 零改动；`[data-glass-host] ≤ 8`、静止/移鼠 WebGL2 绘制 = 0；新样式全入 `@layer gn-components`；不引入纯黑/霓虹/发光边框。
5. **429 不换通路**：沿用 R14；退避只影响频率，不改路由、不改用户已保存代理模式。
6. **门面行数与零发布**：`main.ts ≤350`；零 push/tag/Release；`plans/` 顶层 2 份；MCP 保持 **51 Tools / 9 Resources / 7 Prompts**（本阶段不新增 MCP 工具，避免 skill-sync 抖动）。

## Stage R25 验收底线

- 桌面身份由三形态真实 HWND 证据确认，未授权或非本项目快捷方式一律保留；四处系统通知归一，满 3000ms 关闭，免打扰/静音与四语溢出提示一致。安装形态契约与用户目视不得混作已测。
- 重启和损坏库恢复先保留证据；磁盘故障须能解除、无托盘可二次置前。自动演练在隔离数据目录运行，不要求提权；物理睡眠/断网/两小时长跑必须另记录。
- 按[分轨决策](../../docs/adr/r25-windows-stability-scope.md)，R25 稳定版采用 R24 跨语逻辑；R24 与冻结 600 对不得退化。原 R25 研究每区至少 150 对，P ≥0.95 / R ≥0.40 分开报告；一次留出审计已封存，不能用于调参或重跑，对稳定版生产验收为 NOT_APPLICABLE。
- 保持 SQLite v23、备份 v4、MCP 51/9/7；Electron 仅在 45.8.x 内补丁升级（R25 锁定 45.8.2）；只在 release/r25 隔离打包，不影响 R16–R24。各项证据和硬停条件见[阶段验收](../../docs/design/r25/acceptance.md)和[实施计划](../../docs/design/r25/implementation-plan.md)。

## Stage R26 新增验收样板（`v0.1.1` 开发态）

在 R25 与 Mobile A5 全部能力不退化的前提下，新增必须自动化可验证的能力底线（Zero-AI First + 严格零发布；未实测项标记 `NOT_RUN`，软目标未达记 `WARN_NOT_MET`；详见 [R26 实施计划](../../docs/design/r26/implementation-plan.md) 与 [R26 验收账本](../../docs/design/r26/acceptance.md)）：

1. **聚类内核合拢与双端边界**：新建纯 TS（0 Node/Electron 导入）`src/core/clustering/{types,ontology,features,scoring,candidate-index,xlingual-engine,category-and-heat,index}.ts`；`xlingual-engine.ts` 通过 `configureXlingualLexicon(...)` 注入词典，未注入时返回 `null`；`electron/backend/clustering.ts` 与 `clustering-xlingual.ts` 收敛为极薄桌面装配与兼容导出层；删除 `src/core/clustering-r22/` 并更新 `src/core/sources-bridge.ts` 指向 `./clustering`；移动端不打包约 304 KB 离线词典，首屏 JS ≤ 819,200 B 且 0 Node 导入，`verify:mobile:a1`–`a5`、`verify:r16`、`verify:r18:quality`、`verify:r24:quality` 零退化（纯重构阶段逐比特一致）。
2. **桌面瘦身、域归并与行数棘轮**：十大巨文件拆瘦并保留原路径兼容导出（`globals.css` 主入口 ≤ 120 行且单子表 ≤ 380 行、全部落入 `@layer gn-components`；`defaults.ts ≤ 420`；`tools-registry.ts ≤ 120` 且 MCP 51/9/7 逐字一致；`search-index.ts ≤ 350`；`storage-maintenance.ts ≤ 350`；`translation-service.ts ≤ 320`；`PulseView.tsx ≤ 380`；`ChannelsView.tsx ≤ 380`；`usePaletteCommandItems.ts ≤ 280`；`QuickCaptureModal.tsx ≤ 340`）；`electron/backend/r16..r24-schema.ts` 归并 `electron/backend/migrations/` 且 SQLite v13–v22→v23 DDL 不变；`electron/ipc/` 按域整理并拆瘦 `mcp-ipc.ts`，100% 既有 IPC 通道名不变、`electron/main.ts ≤ 350`；本地 React Doctor 警告 99 → ≤ 40 且保持 0 errors / 0 security / 0 accessibility（官方分 `NOT_RUN`）；`scripts/check-core-line-limits.mjs` 棘轮覆盖新拆文件与 2 个移动入口；清理真实死代码且不破坏既有契约（含 `reddit.ts`）。
3. **多维信源体检与 1:1 源表维护**：`scripts/probe-sources.mjs` 支持新鲜度/僵尸（>90d）、导语完整率、单源 URL 重复率、重定向/域名漂移、`--sample-readability`、`--rounds 2` 两轮结构性 vs 瞬时故障分类与跨目录重复审计；`scripts/probe-comments.mjs` 先取真实最新条目 ID/URL，不可达明确记 `fallback_sample`；修复 `feed-parser.ts` 日期解析（`nikkei-asia` / `meituan-tech` / `dir-kr-hani` 等 `parseableTime=0`）；默认纯国内 27 源 / 全球 56 源总数不变，11 套源包、99 条目录（去重并准确标 `packId`）、12 路评论源经实网 100% 通过后重锁 `tests/fixtures/sources-probe.json`；结构性失效或 >90 天僵尸源仅做 1:1 同层/同语/同分类公开源替换并登记 `expectedDomains` 与 `timePolicy`。
4. **应用内运行时信源健康闭环**：修复 `electron/backend/source-quality.ts` `last_error_kind` → `error_kind` 与 `SourceHealthCheckupPanel.tsx` 未定义 `global` → `sources.networkMode === 'global'`；`probeBackendSources` 纳入已启用可选源包、RSS 304 条件请求计入 `summary.notModified`、输出 `newestItemAgeDays` / `stale(>30d)` / `missingTimeCount`（向后兼容可选字段，不升 SQLite v23）；设置页现有体检面板轻量展示且 0 新增 `[data-glass-host]`、四语 `settings.ts` 同步；补回归单测覆盖 304、停更判定与 `disableFailures()` 双模式。
5. **聚类三轨调优与防过拟合防火墙**：同语/运行时修正 `staticNewsTermWeight` 与 `CandidateIndex` IDF 口径、削弱 Stratum 2/3 泛实体误并、补齐通用英文不规则动词/新闻词干、去除狭窄硬编码 `ENTITY_ROLES`、`CandidateIndex` 增加抗链式桥接一致性检查与 Top-32 罕见信号候选池、`recluster.ts` 确定性入库排序；跨语 `en-zh` 保守高精治理；硬不退化基线：冻结 600 对整体 ≥ P 0.8883 / R 0.7952（`zh-zh` 1.00/1.00、`en-zh` 1.00/1.00、`en-en ≥ 0.8844/0.7887`）、R24 70 留出 ≥ P 0.9000 / R 0.3000、R16 300 派生与 R18 315 变化对全绿，未达旧 97%/90% 门槛如实 `WARN_NOT_MET`；严禁偷看、打印或分析冻结 validation 600 对、R24 holdout 70 对及 R25 封存 176/204 留出集的逐对错例，仅允许使用 r17 tuning（128 对）、r24 dev（163 对）、r25 dev（178 对）与通用 IR/NLP 原理迭代；Embedding 重排接入 `sync-engine.ts` / `topic-store.ts` / `recluster.ts`，默认 `enabled: false`，仅显式启用时对灰区 [0.14, 0.36) 触发，读写 `text_embeddings_cache`，8s 超时/异常静默回退词法分，单次同步调用配额上限，单测全程 Mock，严守 Zero-AI First。
6. **R26 端到端聚题基准与全量门禁**：新增独立公开多源快照 `tests/fixtures/r26-cluster-benchmark/`（与 R17/R24/R25 四向零重叠并 SHA256 锁）、`tests/r26-clustering-e2e-benchmark.test.ts` 与 `scripts/benchmark-r26.mjs`，实测 Cluster-level B-Cubed P/R/F1、5 次随机入库顺序稳定性 ≥ 0.92、早报黑洞与链式桥接 0 误并、Mock Embedding 灰区收益与超时回退；`r9-clustering-benchmark` 默认并发稳定远低于 250ms；W6 按实施计划完整实测双端门禁、40 格视觉矩阵、串行桌面实窗（`verify:r7` → `verify:r9` → `verify:r10` → `verify:r25:shell`）与离线 Android `build-android-debug.ps1 -RunTests`（JVM 60/60 + 精确 7 权限）；保持 SQLite v23、Backup v4、MCP 51/9/7、`src/components/liquid-glass/` 零 diff、`plans/` 顶层 2 份、`release/r16..r25/` 哈希零变动、`docs/assets/social-preview.miora` 原样未跟踪；严格零发布且不生成 `release/r26/`。

## Stage R27 新增验收样板（`v0.1.1` 开发态）

2026-12-20 W2.2 追加确认：修复默认拒绝下载影响的全部桌面导出。应用生成的文件走原生保存对话框，成功落盘后才报成功，取消不报成功，网页下载保持默认拒绝。保留既有 IPC 通道、浏览器与移动端行为。

追加顺序为 W2 → W2.1（重做 W0，五轨只读补审与立账）→ W2.2（重走 W1 安全修复与验收）→ W2.3（重走 W2 数据层、MCP/CLI、设置与并发修复及验收）→ W3。各波沿用对应原波次验收要求。

在 R26 全部能力不退化的前提下，本阶段把审阅发现全部转成可验收修复（Zero-AI First + 严格零发布；未实测项标记 `NOT_RUN`，未达标如实 `WARN_NOT_MET`；详见 [R27 实施计划](../../docs/design/r27/implementation-plan.md) 与 [R27 验收账本](../../docs/design/r27/acceptance.md)）：

1. **审阅与 5 轨补审立账**：W0 逐条复核预置 18 条审阅发现并完成 5 轨（安全/IPC、数据库/查询、后端并发/错误、前端/移动/Android、依赖/CI/测试）补审，台账每条含位置（`文件:行号`）、证据、原因、影响、优先级与拟修复波次；基线快照 `artifacts/r27/w0-baseline.json`；W0 结果 0 条新 P0、11 P1 / 32 P2 / 26 P3（含预置），按 W1–W6 在本地 `main` 分波提交（Author `Lucy77m`）。
2. **安全 P1（W1）**：新增会话权限与下载默认拒绝（仅放行 `fullscreen` 与 `clipboard-sanitized-write`；`will-download` 默认取消并提示；`defaultSession`、`persist:reader-web`、捕获窗口一律安装且不读分区 Cookie）；新增解析后 SSRF 复核（只拦环回/链路本地/元数据/未指定地址及其 IPv4-mapped/compatible 形式，不拦 RFC1918/`100.64/10`/`198.18/15`，DNS 失败交给 fetch，代理路径不本地解析，loopback 显式豁免，接入 `net-client` 咽喉与手动重定向每一跳，TOCTOU 残余风险入 ADR）；出站重定向/体积上限、SMTP 连接校验、BYOK 端点校验与导出 PDF 路径限制同步收口；更新链选项（`autoDownload=false`、`autoInstallOnAppQuit=false`、`allowDowngrade=false`、feed 白名单、sha512）以测试锁定，**不引入代码签名**，无签名验证写进风险账本与发版前置清单并记 `WARN_NOT_MET`。验收：`probe:sources` 244/244、`probe:comments` 12/12 不退化，`verify:r7`/`verify:r10` 串行实窗通过，`electron/main.ts ≤ 350`。
3. **数据层、MCP/CLI、设置与并发（W2）**：MCP/CLI 读工具只读打开、不再设 WAL、返回明确错误码 `DB_BUSY`/`DB_UNAVAILABLE`/`SCHEMA_NEWER_THAN_SUPPORTED`（工具/资源/提示数量与名称不变），写连接开启外键级联；`database.ts` 仅更新不一致行并合并版本读取，增补 `synchronous=NORMAL`/`wal_autocheckpoint=1000`/`journal_size_limit=67108864`；设置损坏备份滚动 5 份 + `stability_events` + 一次通知；读者代理失败 fail-closed（仅成功后赋值、重试一次、仍失败拒绝打开并给重试入口）；`uncaughtException` 计入 5 分钟 ≥3 次安全模式断路器；同步/重聚类/本地同步/定时晨报周报互斥与去重、退出清理、空 catch 与未处理拒绝、MCP 出口路径脱敏。验收：对应单测（含 10 万 topics 合成库启动耗时不增、R24 备份往返/升级保真）与 `verify:skill-sync`（51/9/7）通过。
4. **前端、移动与 Android（W3）**：修复 `useEffect`/异步竞态与 IPC 失败后永久 loading，补齐模态框焦点陷阱/Escape/还原与检查器覆盖，压低 React Doctor 警告（目标 ≤ 40 不增、争取 ≤ 30，0 errors / 0 security / 0 accessibility），修复移动端未处理拒绝与 `GlassNewsMediaService` 前台服务异常路径；验收 `verify:i18n` 0 漏译、首屏 JS ≤ 819,200 B、`test:e2e` 13/13、`test:e2e:mobile` 17/17、视觉矩阵 40/40、`build-android-debug.ps1 -RunTests` 通过并精确 7 权限。
5. **测试、CI 与依赖（W4）**：`vitest.config.ts` 默认 `maxWorkers=2`、拆独立串行 `perf-serial` project（计时阈值与断言一字不改并用契约测试哈希锁定）、新增 `pnpm test:perf`、连续 3 次默认 `pnpm test` 全绿；`ci.yml` 补齐 `verify:r17`–`r22`、移动 A1–A5、`test:perf`、红线/链接/许可证门禁、`audit:prod`、E2E 与移动构建（Node 24），`android-debug.yml` 改为精确 7 权限校验并补 a5 与 pnpm/Node 版本，新增 `workflow_dispatch` 基准任务（不设定时任务），`uses:` 固定提交 SHA（无网络核对记 `NOT_RUN`）；新增 `scripts/audit-prod.mjs` 强制官方 npm 源，尝试升级 `electron-builder` 并仅 `--dir` 校验到临时目录（失败回退并记 `WARN_NOT_MET`，不生成 `release/r27/`）；新增 Node 版本前置检查（`engines` 不变）。CI 仅配置未推送未触发，如实记账。
6. **P2 清零与 P3 登记（W5）**：回环 MCP 增 `Host` 白名单、鉴权失败限速（429）与 500 通用文案（`/health` 不变）；在 `registerAllIpcHandlers` 入口一次性包装 `ipcMain.handle/on` 做发送方校验（通道名与签名不变、`sendSync` 可用）；表名/列名拼接改常量允许列表加断言；其余 P3 只入账。
7. **全量门禁与零发布收口（W6）**：全量重跑双端门禁、聚类质量门禁（冻结 600 对整体 ≥ P 0.8883 / R 0.7952、R24 holdout ≥ P 0.9000 / R 0.3000、R25 封存集不重跑）、R26 基准、探针 244/244 与 12/12、E2E 13/13 与移动 17/17、视觉矩阵 40/40、串行实窗、Android JVM 与 7 权限、React Doctor 本地与 `pnpm audit:prod`；保持 SQLite v23、Backup v4、MCP 51/9/7、既有 IPC 通道名、`SettingsV1` 仅可选扩展、`src/components/liquid-glass/` 零 diff、`plans/` 顶层 2 份、`release/r16..r25/` 64 文件哈希零变动、冻结语料哈希未变、`docs/assets/social-preview.miora` 原样未跟踪；严格零发布且不生成 `release/r27/`；未实测记 `NOT_RUN`，未达标如实 `WARN_NOT_MET`。