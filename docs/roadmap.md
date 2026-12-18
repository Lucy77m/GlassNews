# GlassNews 分阶段演进路线图（Roadmap · v0.1.1 开发态）

> 更新日期：2026-12-18（Stage R24 本地开发与验收完成，严格零发布）
> 坚持 **Zero-AI First**：先让免费实时热点与正文阅读真正好用，再按需增强可选 AI 研判/推演。完整历史证据与探针锁定表见 [R0–R11 历史总归档](../plans/archive/HISTORY_R0_R11.md)，当前阶段见 [CURRENT.md](../plans/CURRENT.md)。

```mermaid
flowchart LR
    H["历史基线\nPhase 0 / M1 大报视觉\nM1.5 / M2.1 本地存储"] --> R05["R0–R5\n方向复位、国内实时热点、\n方案 B、全球全源、扩源/翻译/阅读"]
    R05 --> R6["R6\n二级标签滑轨、频道报摊、\nGitHub 开源"]
    R6 --> R7["R7\nWindows 桌面化、\n更新与耐用性"]
    R7 --> R8["R8\n晨报、高亮、离线、\nFTS5 与备份 v2"]
    R8 --> R9["R9\n架构瘦身、源体检、\n聚类精度"]
    R9 --> R10["R10\nSwarm 趋势推演\nSQLite v12 / 备份 v3"]
    R10 --> R11["R11\n可靠性收口\nSQLite v13 / 备份 v4"]
    R11 --> R12["R12（已完成）\n发版前收尾、Windows 图标根治、\n全仓清理、文档与开源门面"]
    R12 --> R13["R13（已收口）\nv0.1.0 开源公开：GitHub 仓库、\nRelease 与 5 个 Windows 资产"]
    R13 --> R14["R14（本地开发完成 · 暂不发布）\n三端跨平台 / 四语 i18n /\n原貌双语 / MCP+CLI+Skill / 路由体检"]
    R14 --> R15["R15（本地开发完成 · 暂不发布）\nSQLite v14 生命周期与爆发热力榜 /\n规则与 9 通道推送 / 可选源包 /\n暖炭黑墨 / 四语收口 / MCP 25 工具"]
```

## 已收口阶段（R0–R12 计划）

| 阶段 | 核心交付 | 状态 |
|---|---|---|
| **R0** | 文档复位、防偏航红线、MIT 防火墙、工作台卫生 | 已完成 |
| **R1** | 国内直连免费实时热点引擎、`net.fetch` 单源隔离、SQLite v4、零 AI 聚类、本地正文清洗 | 已完成 |
| **R2** | 方案 B 头版精读复位、`Ctrl+K`、关键词过滤、零 Mock 生产闭环 | 已完成 |
| **R3** | 全球全源模式、中外温差与双语对照 | 已完成 |
| **R4** | 继承桌面 P0 清零、可选 BYOK/Ollama 研判实网验收 | 已完成 |
| **R5** | 扩源三件套、AI 圈独立 8 档分类、免 Key 免费直译、三层阅读、二级标签滑轨 | 已完成 |
| **R6** | 二级标签滑轨、频道报摊双态、GitHub 开源零登录专栏 | 已完成 |
| **R7** | 单实例/窗口记忆/托盘/自启/日志/CSP、`electron-updater`、SQLite v9、备份 v1、NSIS/Portable | 已完成 |
| **R8** | 今日晨报与提醒、三色高亮批注、离线快照、笔记库直写、FTS5 混合检索、备份 v2 | 已完成 |
| **R9** | 5 核心模块拆分、信源体检与熔断、89 源锁表、聚类基准、SQLite v11 | 已完成 |
| **R10** | Swarm 趋势推演（三档深度、真实中止/预算、分叉、模拟群体访谈）、SQLite v12、备份 v3 | 已完成 |
| **R11** | 桌面可靠性收口：SQLite v13、关联证据备份 v4、快捕身份统一、索引队列、渲染分包、Windows 隔离打包 | 已完成并归档 |
| **R12** | Windows 三态 AUMID/失效快捷方式自愈/便携壳层加固；R11 同步计数/访谈取消/快捕重试/预取收敛修复；全仓清理；文档与双语 README 刷新；CHANGELOG/SECURITY/元数据；全量门禁与最终 `release/` 出包；R12 后 Phase 1–3 补测与打磨 | 已完成（2026-12-15） |

### R12 验收门禁摘要

- `pnpm typecheck`、`pnpm test`、`pnpm build` 全绿；`verify:r11`、`verify:desktop`、`verify:r7`、`verify:r9`、`verify:r10` 顺序通过（禁止并发开窗）。
- React Doctor 活跃桌面端 0 错误；`probe:sources --json` 实网通过；`package:win` 输出唯一产物至 `release/`；打包态 `verify-r9-desktop --packaged`、`pnpm test:e2e`、`verify-r11-portable` 通过。
- 仓库卫生：`plans/` 顶层严格 2 份、`plans/archive/` 仅 `.gitkeep` + `HISTORY_R0_R11.md`、Markdown 0 死链、`git diff -- src/mobile/` 为空。

## R13：v0.1.0 开源公开准备与发布（Stage A 本地收口，Stage B 待确认）

- 已绑定 GitHub 仓库 `https://github.com/Lucy77m/GlassNews`：`package.json` 的 `repository` / `homepage` / `bugs`、`SECURITY.md` 安全反馈链接、`electron-builder.yml` publish 配置、`electron/release-config.ts` 默认 GitHub Releases 更新通道（最高优先级 `GLASSNEWS_UPDATE_FEED_URL` 且打包态仅放行 loopback；`GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 显式关闭；开发态停在 `dev` 不请求 GitHub API）。
- 已补齐 GitHub Actions CI、Issue/PR 模板、`CONTRIBUTING.md`、双主题 SVG Banner、5 张 1440×900 实窗截图、`1280×640` 社交分享封面与双语 README 重构；`CHANGELOG.md` 转正 `0.1.0`。
- 已生成 `release/SHA256SUMS.txt`、双语 Release Notes 与 Stage B 幂等发布脚本；**尚未创建远端仓库、未推送代码或 Tag、未发布 Release**，待用户确认后执行 Stage B。
- 继续严守：不静默发布、不改动默认源池、不调用真实付费模型、`src/mobile/` 保持冻结。

## v0.1.x 延后跟踪（不阻塞 v0.1.0）

- `LedgerView` / `OpticsDiagnosticsSection` / `DailyBriefingModal` 等大文件拆分；清理 React Doctor 剩余非错误风格告警。
- 30/90 天与永久保留容量实验、跨阶段报告自动对比、四纸面全键盘焦点矩阵。
- 升级/卸载矩阵、正式签名后的多版本自动更新回归。


## Stage R14 · `v0.1.1` 本地开发版（已完成开发与门禁，暂不发布）

- 合入 Linux x64 发行支持（AppImage/deb、沙箱 AppRun、离线简体中文回退字体），Windows 全回归零回归；
- 单源智能路由（auto/direct/proxy）与传输层单次容错、只读连通性体检弹窗、热榜域名防劫持白名单；
- 原貌网页 `persist:reader-web` 沙箱内隔离世界双语对照翻译（免费直译默认 + AI/DeepL 切换 + 缓存复用 + 一键还原）与媒体静音；
- 中 / 英 / 日 / 韩四语 UI、韩语免费直译、非中文首启可关闭全球全源引导条；
- 双通道本地零 Key MCP（Stdio + 可选回环 HTTP）+ `glassnews` CLI + 官方 Agent Skill 包；
- macOS 原生菜单与 dmg 配置、三端非发布 CI 矩阵、SignPath 草稿与 Scoop/Homebrew/Winget 模板；
- 实测记录见 [plans/CURRENT.md](../plans/CURRENT.md)。未验证项：真实 macOS 实体机运行、Linux 实机桌面/GPU、Windows 代码签名流程。

## Stage R15 · `v0.1.1` 本地开发态完整体（本地开发完成，暂不发布）

- SQLite 纯增量升级至 **schema v14**（旧 v13 幂等迁移），备份保持 v4；热点生命周期（连榜/离榜重置、`rank_delta`、确定性徽章）、跨平台扩散路径时间线与 24h 爆发热力榜（实时热点顶栏双态切换，守住 `4+1` 导航）；
- If-Then 规则引擎 + 动态智能频道 + 9 通道零依赖纯 HTTP Webhook（`safeStorage` 凭据隔离、SSRF 护栏、合批、去重、静默时段、速率限制与审计）；
- 4 套默认关闭的可选专业源包（先实网探针后锁表，默认 56 源不变）；
- 第 5 套出版级暖炭黑墨夜间纸面（`charcoal-ink`）+ 可选跟随系统深浅色（默认关闭，严禁赛博霓虹）；
- 四语（中/英/日/韩）全视图彻底收口 + `pnpm verify:i18n` 静态漏译门禁；
- MCP / CLI / Agent Skill 扩展至 25 Tools / 4 Resources（5 只读 + `allowWebhookPush` 独立门控的 `send_webhook_digest`）；
- 实测记录与门禁结果见 [plans/CURRENT.md](../plans/CURRENT.md)。**零发布保护**：不 push、不打 tag、不建 Release。
- 未验证项：真实 macOS 实体机、Linux 实机桌面/GPU、Windows 代码签名流程（与 R14 相同，仍待后续发版阶段）。

## Stage R16（Windows 本地开发与验收完成）

- 热点长期趋势库与自定义看板；
- 桌面回访、证据对照和本机可撤销排除；
- 移动端、协作与云同步继续冻结。

## Stage R17（本地开发与工程验收 · 待独立样本与真人验证）

- 每日头版概览（≤3 要闻 + ≤2 可核对变化）与 SQLite v16 报道版本历史；
- 时间来源区分与保守报道差异引擎、只读头版 IPC 与概览/证据桌面交互；
- 工程门禁 `verify:r17` / `benchmark:r17` 与 R17 桌面 E2E；
- 待完成：独立真实新闻验证集（≥600 聚合 + ≥300 变化）、真人 30 秒任务与竞品对照、实窗/打包复核。详见 [design/r17/implementation-plan.md](design/r17/implementation-plan.md) 与 [design/r17/acceptance.md](design/r17/acceptance.md)。

## Stage R18（本地开发与验收完成 · 零发布）

- SQLite v17：信息溯源与转载折叠（4-gram Shingle + SimHash）、风声与传闻观察室（6 领域 + 5 态 + 双向原句证据 + 手动覆写）、RSS/Atom 按需订阅发现与 30 天信源体检；
- 零作弊质量门禁与 28 MCP Tools / 4 Resources；详见 [design/r18/acceptance.md](design/r18/acceptance.md)。

## Stage R19（本地开发与验收完成 · 零发布）

- SQLite v18：多素材选题单（`topic_dossiers` / `dossier_items` / `dossier_drafts`）、持久保护、65/35 `DossierWorkspace`；
- Zero-AI 三平台创作流（公众号安全 HTML / B 站分镜 / 小红书 3:4 图卡）、CSL-JSON/BibTeX/RIS/GB/T 7714/APA 7 引用导出、思源回环直推、确定性自检与可选证据绑定 AI；
- MCP 33 Tools / 5 Resources / 4 Prompts；详见 [design/r19/acceptance.md](design/r19/acceptance.md)。

## Stage R20（本地开发与验收完成 · 零发布）

- SQLite v19：多标签精读舱（≤6 标签）、65/35 可拖拽/双击复位/折叠分栏、系统语音听读、Zero-AI 本地证据副驾驶、覆盖盲点条、Spotlight 关心词轻标、24h 排名微折线、原生 `Ctrl+F` 查找（含原貌网页）；
- 第三数据源：声明式无脚本网页监测源（Selector 推导）与零 Key / 可选 BYOK 主题搜索源；MCP 38 Tools / 6 Resources / 5 Prompts；
- React Doctor 0 errors；详见 [design/r20/acceptance.md](design/r20/acceptance.md)。

## Stage R21（本地开发与验收完成 · 零发布）

- SQLite v20：FreshRSS / Miniflux 双向同步、OPML 2.0 嵌套文件夹树、Local-First 跨设备同步（同步文件夹 / 纯 TS WebDAV / 可选 AES-256-GCM 端到端口令加密、LWW + 删除墓碑）、7 天本地周报、大报 HTML/PDF 导出、24h 定时调度、纯 TS SMTP、播客附件与直通听读条、批量整理、本地阅读统计与 SQLite 体检；
- 聚类双轨如实门禁（Zero-AI `WARN_NOT_MET`，变化验证集 315 对 P/R 100%，可选 Embedding 重排默认关闭并如实记录真实提供方 `NOT_RUN`）；
- 9 个超长非玻璃核心文件拆分；React Doctor 0 errors / 0 security / 0 accessibility / Score 86/100；MCP 43 Tools / 7 Resources / 6 Prompts；
- 5 纸面 × 4 语 × 双尺寸视觉矩阵 40/40、全量 E2E 7/7、`release/r21/` 隔离打包与双轮便携实窗通过；详见 [design/r21/acceptance.md](design/r21/acceptance.md)。

## Stage R22（本地开发与验收完成 · 零发布）

- SQLite v21：`sources` 追加 `external_item_id` / `comment_rss_url`、`<wfw:commentRss>` 解析与 `external_comment_cache` TTL 缓存；幂等兼容 v13–v20 迁移，Backup 保持 v4 且绝不导出评论缓存；
- 全站统一回顶 `ScrollToTopButton`（撤销胶囊 + 进度环）、`RailColumn` 内置回顶、原貌网页隔离世界 `scrollToTop` 与 `useEditorialNavigationKeys` 键盘速览流；
- 双轨 `cn-direct` / `global` 源包与 6 套默认关闭新专业源包、`zhihu_daily` 零登录适配器、99 条精选报刊目录、报摊 `feed_groups` 文件夹树与能力微标，实网探针 244/244 后锁表；
- 合规外部真实热议：12 路公开只读评论 Provider、L2 聚合与 HN URL 反查、L3 登录墙诚实降级、逐跳 SSRF 护栏、XSS 净化、TTL 缓存、限流与 singleflight、可选 AI 观点提炼；评论面板接入精读器与话题视图，支持免 Key 直译与摘录至选题单；
- MCP 46 Tools / 8 Resources / 6 Prompts、CLI 与 Agent Skill 同步；
- React Doctor 0 errors / 0 security / 0 accessibility / Score 86/100；`benchmark:r22` 19 项预算达标、视觉矩阵 40/40、全量 E2E 8/8、`release/r22/` 隔离打包与打包态/双轮便携实窗 SQLite 21 通过；详见 [design/r22/acceptance.md](design/r22/acceptance.md)。
- 未验证项如实标记 `NOT_RUN`：R17 独立真实样本与真人对照、可选 Embedding 重排真实外部提供方、12 路评论 Provider 逐一真实线上人工抽检、Linux/macOS 实机与代码签名。

## Stage R23（本地开发与验收完成 · 零发布）

- 体验收口：设置中心跨 8 分节实时搜索 +「仅看已修改项」+ 信源手风琴折叠；`Ctrl+K` 确定性高级检索语法（`platform:` / `domain:` / `tag:` / `unread:true` / `since:24h|7d|30d` / `has:comment` / `entity:`）与 `saved_searches` 保存/置顶/调用；零阻塞无玻璃「场景快配条」（切「全球科技与 AI」须显式确认）；`?` 帮助与快捷键速查表；
- 外部闭环与安全：`glassnews://` 只读深链（`article`/`clip` 严格公网 SSRF、`clip` 绝不静默写库/抓网、便携版禁写注册表）、零安装浏览器剪藏、`QuickCaptureModal` Zero-AI 主动作重构、本地 `.md/.html/.txt`（≤5 MB）主进程安全导入、导出可选回跳链（公众号安全 HTML 仍 0 个 `<a>`）；
- 每日精读闭环：最近阅读历史（≤2000 条、绝不进备份）、播客/听读队列与睡眠定时、单篇纯净 Markdown/HTML/PDF 导出、4 类批注分类导出；
- 信号升维：实体 30 天全景档案、人工合并/拆分可撤销纠偏（`recluster`/`sync-engine` 保真）、12 路公开只读评论探针与客户端排序过滤；
- 持久层与工程：SQLite v22（`reading_history`/`saved_searches`/`topic_curation_overrides`/`local_imported_docs` + `article_highlights.category`），Backup 保持 v4 且可选 `data.r23`；首包 `index-*.js` ≈1.26 MB（≤1.8 MB）；核心文件行数拆弹达标；定时滚动自动备份（默认关闭）与脱敏诊断包；MCP 51 Tools / 9 Resources / 7 Prompts；
- 门禁：`pnpm test` 925 通过、`verify:r17`–`verify:r23` 全绿、`benchmark:r23` 24 项达标、`probe:sources` 实网留证、`probe:comments` 12 路留证；聚类冻结集哈希一致、聚合如实 `WARN_NOT_MET`（P88.6/R77.6，97%/90% 不放宽）、变化对 `PASS`；
- **React Doctor 实测 82/100（0 errors / 0 security / 0 a11y），低于 R23 目标 ≥92，如实记为待跟进专项（`WARN_NOT_MET`）**；未验证项：GUI 实窗/E2E 与隔离打包视环境执行或标 `NOT_RUN`，R17 真人 30 秒/竞品对照、外部 Embedding 真 API、Linux/macOS 实机与签名继续 `NOT_RUN`；详见 [design/r23/acceptance.md](design/r23/acceptance.md)。

## Stage R24（本地开发与验收完成 · 零发布）

- 稳态自愈与数据健康：SQLite v23 新增 `stability_events` / `health_snapshots`（不进 Backup v4/MCP）；崩溃自动重载并还原视图（≤3 秒）、5 分钟 3 次崩溃进入安全模式、异常退出哨兵与一键脱敏诊断包、损坏库 `quick_check` 失败经确认从最近自动备份恢复并继续启动、迁移前安全快照滚动 2 份、视图级 ErrorBoundary、睡眠/唤醒与网络错峰、I/O 异常降级、429 退避不换通路、健康面板与只建议留存预览；
- 备份恢复演练：Backup v1–v4 与 `data.r16…r23` 逐表行哈希往返、v13–v22→v23 行保真、ENOSPC 迁移失败快照回退、R21 同步与 R23 自动备份 v23 回归；
- 跨语同题（Zero-AI、离线）：3328 条静态双语实体词典（Wikidata CC0 + 项目抽取，297.7 KiB）+ 154 动词族；独立 R24 调优集与冻结 600 对零重叠；实测 holdout P 0.9000/R 0.3000（P≥0.95 未达 `WARN_NOT_MET`），冻结整体 P 0.8883/R 0.7952 不低于基线、en-zh R 1.0000（基线 0.20，+0.80），zh-zh/en-en 不退化；原 97%/90% 仍 `WARN_NOT_MET`；
- 无障碍与键盘：零依赖自研检查器（不引入 MPL-2.0 axe-core，11 条正反例自测）；5 纸面 × 双尺寸实时热点 + 3 关键浮层共 13 组合 critical/serious=0；焦点环/弹窗焦点管理/`appearance.motion`/`forced-colors`/`appearance.uiScale` 90–130 动态钳制与缩放快捷键；四语 `r24.ts` 0 漏译；完整 10 表面 × 5 × 2 矩阵未做记 `NOT_DONE`；
- 工程与门禁：生产依赖审计 0 漏洞、许可证 unknown=0/GPL·AGPL=0、CI 对齐；`pnpm test` 1006 通过/22 跳过、`verify:r17`…`r24` 全绿、E2E 13/13、视觉矩阵 40/40、探针 244/244、R18–R24 基准全达标（R24 冷启动 P95 3506ms、百万行快照迁移 33.93ms）；React Doctor 86/100（0 errors/0 security/0 a11y，≥88 未达 `WARN_NOT_MET`）；`release/r24/` 隔离打包、打包态与双轮便携 SQLite 23 PASS、`release/r16…r23` 哈希零变动；`verify:desktop` 受外部 GitHub 实时接口波动记 `NOT_RUN` 待本机复跑；文档瘦身 `docs/redlines/` + 守恒/死链/工作台检查；详见 [design/r24/acceptance.md](design/r24/acceptance.md)。
