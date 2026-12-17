# GlassNews 项目总设计文档（Master Design Document）

> **文档状态**：v0.1.1 开发态 / Stage R16（本地开发，暂不发布；公开 `v0.1.0` 资产仍为 Windows x64）
> **现行规范入口**：[AGENTS.md](../AGENTS.md) · [plans/SPEC.md](../plans/SPEC.md) · [plans/CURRENT.md](../plans/CURRENT.md)  
> **开源协议**：[MIT License](../LICENSE) · **应用版本**：`0.1.1`（开发态）
>
> **R16 范围**：本机观测、回访确认、可撤销证据排除、7/30 天趋势和个人主线。见 [阶段交接](design/r16/spec-handoff.md)。
>
> **R15 补充**：热点生命周期（连榜/离榜重置、`rank_delta`、确定性徽章）、跨平台扩散时间线与 24h 爆发热力榜（实时热点顶栏双态，守住 `4+1` 导航）；If-Then 规则引擎、动态智能频道与 9 通道零依赖 Webhook 推送；4 套默认关闭的可选专业源包；第 5 套出版级夜间纸面「暖炭黑墨（`charcoal-ink`）」与可选跟随系统深浅色；四语全视图彻底收口与 `pnpm verify:i18n` 静态门禁；MCP / CLI / Agent Skill 扩展至 25 Tools / 4 Resources。SQLite 纯增量升级至 **v14**，备份保持 v4，`src/mobile/` 冻结，Zero-AI First 与 MIT 防火墙不变。详见 [CURRENT.md](../plans/CURRENT.md) 与 [roadmap.md](roadmap.md)。
>
> **R14 补充**：三端跨平台（Win / Linux x64 / macOS 打包配置）、单源智能路由与连通性体检、原貌网页滚屏双语对照与静音、中英日韩四语壳层、本地零 Key MCP/CLI/Agent Skill 基础底座。详见 [CODE_SIGNING.md](CODE_SIGNING.md)。

---

## 1. 项目总览与核心名片

> **GlassNews** 是一款面向全球开源（MIT）、**100% Local-First + Zero-AI First** 的亮色桌面热点阅读器：零注册、零 API Key 开箱即可免费获取国内及全球实时热点与新闻，在 `65/35` 亮色编辑大报工作台中聚合成专题、内置干净本地正文阅读器与三层站内阅读，并在需要深挖时按需唤起可选 AI 多方研判、趋势推演与预测复盘。

| 维度 | v0.1.0 最终设定 |
| :--- | :--- |
| **第一性价值** | **Zero-AI First**：零配置、零登录、零 API Key 完成实时热点拉取、同题聚合、8 档分类、三层阅读、免 Key 免费直译、`Ctrl+K` 全库检索与关键词过滤；AI 严格为按需可选增强 |
| **技术栈** | **Electron 主进程单栈**（TypeScript + `node:sqlite` + Electron `net.fetch`）+ React 19 + Tailwind CSS v4 + Vite |
| **导航架构（方案 B）** | `4+1`：信息阅读 `实时热点` / `平台与频道` / `GitHub 开源` / `关注与收藏` ＋细线分隔可选 `AI 研判台`（`多方研判` / `趋势推演` / `预测复盘`）；统一 `65% / 35%` 纵向细线中轴 |
| **双网络模式** | 默认 `纯国内直连` 100% 可用；显式切换 `全球全源` 叠加海外公开源并自动点亮中外温差/双语对照 |
| **阅读与翻译** | 三层阅读（纯净增强 / 富媒体卡片与热搜关联全文 / 受控 `WebContentsView` 原貌网页）+ 默认免 Key 多路免费直译 + 按需 AI 精译重译 |
| **个人工作台** | 关注追踪与变化日志、今日晨报、三色高亮批注、离线快照、本地笔记库直写、`Ctrl+K` FTS5 混合检索、备份 v4 |
| **审美底座** | 亮色现代编辑大报（4 套亮色矿石纸面 + 第 5 套可选出版级夜间纸面「暖炭黑墨」`charcoal-ink`、`220/56px` 侧栏、`44px` 无边框融合顶栏、`liquid-glass` 焦点控件 `≤ 8` 宿主、静态/移鼠 0 绘制护栏） |
| **合规与发布** | MIT 协议防火墙、无登录墙侵入爬虫、100% Local-First、零遥测；Windows NSIS + Portable 本地构建，未签名；已绑定 GitHub 仓库 `https://github.com/Lucy77m/GlassNews` 更新通道（支持 `GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 与本地 loopback 覆盖），Stage B 推送发布待确认 |

### 做什么 / 明确不做什么

- **做**：开箱免费真热点、跨平台同题专题、三层站内精读与免费直译、GitHub 开源专栏、晨报/高亮/离线/备份、按需 BYOK/Ollama 研判与 Swarm 趋势推演、全局快捕与 Markdown/PNG 导出。
- **不做**：不要求 API Key 才能看新闻；不在生产路径写死 Mock 假新闻；严禁黑底霓虹赛博风（夜间仅可选出版级暖炭黑墨纸面，默认仍亮色，不做纯黑暗黑模式）；不做云端账号、强制登录、遥测或上传本地数据；不拷入 GPL/AGPL 源码；不写绕过登录墙/反爬的侵入式爬虫；v0.1.0 不包含移动端迭代（`src/mobile/` 冻结）。

---

## 2. 方案 B `4+1` 产品蓝图

| 视图 | 定位 | 关键体验（前 4 项零 AI 可用） |
| :--- | :--- | :--- |
| **1. 实时热点** *(默认)* | 65% 头版专题精读 + 35% 实时流 | 零 AI 同题聚合、自适应多源对照、全球模式中外温差、一键真刷新、骨架屏/离线诚实空态、关键词屏蔽与关心词置顶 |
| **2. 平台与频道** | 报摊总览 `overview` ↔ 单源精读 `reader` | 单次批量 Top 5 卡片墙、常用置顶与按分类手风琴、RSS 单源刷新、65% 本地正文阅读器与原貌网页模式 |
| **3. GitHub 开源** | 零登录、零 AI、零 Key 开源雷达 | Trending HTML 日/周/月、仓库搜索、受控 README 渲染、Releases、本地 Star 快照与追踪 |
| **4. 关注与收藏** | 持续追踪与个人沉淀 | 追踪生命周期、快照变化日志、今日晨报、三色高亮批注、离线快照、本地笔记库、收藏稍后读 |
| **5. AI 研判台** *(按需可选)* | 收拢增强能力 | `多方研判`（5 视角带 `[S#]` 引用）、`趋势推演`（群体动力学、中止/预算、分叉、模拟访谈）、`预测复盘`（45° 校准曲线） |
| **桌面工具** | 高频工作流 | `Ctrl/Cmd+Shift+G` 独立快捕窗（失败可重试不丢输入）、`J/K/O/S` 刷流、2×/3× DPI 海报与 Markdown 导出、托盘与检查更新 |

---

## 3. 核心架构与数据底座

- **采集层**：MIT `newsnow` 风格免费热榜/RSS 适配器 + 公开官方 RSS；双网络模式路由；单源超时/冷却/熔断与真实健康遥测；89 源锁表存入 `tests/fixtures/sources-probe.json`。
- **零 AI 聚类**：中文 bigram + 英文/数字/实体加权 + 72 小时候选窗 + 本地译文索引；8 档分类含独立「AI 圈」跨板块聚合与独立体育；同题重算保护用户关联议题并事务更新 FTS。
- **阅读与翻译**：`linkedom` + `@mozilla/readability` + JSON-LD/`__NEXT_DATA__` 兜底输出受控 `ArticleBlock[]`；`WebContentsView` 独立 `persist:reader-web` 沙箱分区；`free-direct` 多路免 Key 免费直译默认开启，按需切换 AI 精译/DeepL。
- **持久层**：SQLite **v14**（`sources` 含 `first_seen_at / last_seen_at / consecutive_runs / best_rank / prev_rank / rank_delta` 生命周期列 + `topics` / `topic_snapshots` / `topic_changes` / `article_cache` / `feeds` / `feed_sources` / `current_board` / `briefing_article_refs` / `topic_identity_map` / `index_pending` / `swarm_runs` / `swarm_interviews` / `interview_failed_usage` / `source_rank_history` / `rule_matches` / `webhook_deliveries` 等）；`search_index_docs` + FTS5 触发器队列增量维护；旧 v13 库幂等增量迁移。
- **自动化与推送**：If-Then 规则引擎（`all/any`、7 动作、`rule_matches` 幂等）与 9 通道零依赖纯 HTTP Webhook（`feishu / dingtalk / wecom / telegram / bark / ntfy / discord / slack / generic`）；URL/Token/HMAC Secret/Auth Header 仅经 `safeStorage` 存 `credentials.enc` 键 `webhook-secret:<channelId>`，绝不进入 `settings.json`、SQLite、备份 v4 或日志；SSRF 护栏、合批摘要、去重、静默时段、速率限制与投递审计。
- **可选专业源包**：4 套默认关闭（`ai-research` / `macro-markets` / `dev-security` / `east-asia-jp-kr`），默认 56 源开箱集不变，先实网探针后锁表。
- **备份与恢复**：单文件 **v4** 关联证据备份（读取 v1–v3，包含新闻证据、运行记录与引用映射，绝不包含密钥、Cookie、离线正文或图片）；恢复前刷写队列、预检、确认并创建 `.bak` 回滚副本。
- **模型路由（可选）**：统一 `settings.byok.slots`（`fastDebateModel` / `translateModel` / `reportModel` / `swarmAgentModel`）；支持 OpenAI-compatible / Anthropic / Ollama；密钥经 `safeStorage` 加密；所有 AI 事实必须绑定真实 `SourceItem` ID 与原链接；推演/访谈模拟内容永久标记「模拟推演 · 非真实发言」。
- **桌面与安全**：单实例锁、窗口几何记忆、托盘与关闭策略、打包态开机自启（便携版禁用）、`electron-updater`（MIT）与代理穿透、2 MiB 脱敏轮转日志、渲染窗 CSP、Windows 三态 AUMID 隔离与便携壳层自愈。

详细契约见 [system-architecture.md](system-architecture.md)，交互细节见 [product-spec.md](product-spec.md)，视觉与性能护栏见 [ui-design-system.md](ui-design-system.md)。

---

## 4. 上游开源与协议防火墙

GlassNews 本身采用 **MIT License**。只允许整合 MIT / Apache-2.0 / ISC / BSD 等宽松协议底座（`@mozilla/readability`、`linkedom`、`bilalgursen/liquid-glass` 等）；严禁拷贝 GPL/AGPL 项目（`MiroFish`、`BettaFish`、`TrendRadar`、`Folo`、`RSSHub`）源码或引入 `NanmiCoder/MediaCrawler` 等违规爬虫。完整清单与合规姿势见 [upstream-ecosystem.md](upstream-ecosystem.md)。

---

## 5. 演进路线与当前状态

- **R0–R11 已收口**：方向复位 → 国内实时热点引擎 → 方案 B 复位 → 全球全源 → 阅读/扩源/翻译 → 滑轨/报摊/GitHub → Windows 桌面化 → 晨报/高亮/离线/FTS → 架构瘦身与源体检 → Swarm 推演 → 桌面可靠性收口（SQLite v13 / 备份 v4）。详见 [plans/archive/HISTORY_R0_R11.md](../plans/archive/HISTORY_R0_R11.md)。
- **R12（已完成 · 2026-12-15）**：Windows 任务栏 AUMID 图标根治与便携壳层加固、R11 高感知缺口修补、全仓清理与归档压缩、文档/双语 README 刷新、v0.1.0 开源门面（CHANGELOG/SECURITY/元数据）与顺序全量门禁 + 最终 `release/` 出包；随后按审查清单完成 Phase 1–3（分页闭环与关注页变化读取、访谈超时/过滤语义/排序/自启清理、P3 快捕边界与最终门禁）。实际进度与证据见 [plans/CURRENT.md](../plans/CURRENT.md)。
- **R13（完成准备 · 2026-12-15）**：Stage A 已完成历史隐私脱敏、GitHub 仓库与更新通道绑定（`https://github.com/Lucy77m/GlassNews`，支持 `GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 与本地 loopback 覆盖）、开源元数据/CI/社区模板、双主题 Banner、5 张 1440×900 实窗截图与 `1280×640` 社交封面、双语 README 重构；随后公开发布 `v0.1.0`（Windows x64 资产）。
- **R14（本地开发完成 · 2026-12-16）**：Linux x64 适配、单源智能路由与连通性体检、原貌网页双语与静音、四语壳层、本地零 Key MCP/CLI/Skill（19 工具 / 4 资源）、macOS 菜单与 dmg 配置、三端非发布 CI 与签名模板；未推送、未打 Tag、未发布 Release。
- **R15（本地开发完成 · 2026-12-16）**：SQLite v14 热点生命周期与 24h 爆发热力榜、跨平台扩散时间线、If-Then 规则与动态智能频道、9 通道 Webhook 推送、可选专业源包、暖炭黑墨第 5 套纸面与跟随系统深浅色、全视图四语收口与静态门禁、MCP/CLI/Skill 扩展至 25 工具 / 4 资源；全部零 API Key 可用。**零发布保护**：仅在本地 `main` 提交，未 push、未打 Tag、未建 Release。实测门禁与未验证项见 [CURRENT.md](../plans/CURRENT.md)。
- **v0.1.x 延后项**：大模块拆分、React Doctor 非错误风格告警清理、30/90 天容量压测、四纸面全键盘焦点矩阵、升级卸载矩阵与正式签名、长期趋势库与协作同步。

---

## 6. 项目文档地图

- 冷启动规范与防偏航守则：[../AGENTS.md](../AGENTS.md)
- 冻结规范与验收底线：[../plans/SPEC.md](../plans/SPEC.md)
- 当前阶段状态与证据：[../plans/CURRENT.md](../plans/CURRENT.md)
- R0–R11 历史总归档：[../plans/archive/HISTORY_R0_R11.md](../plans/archive/HISTORY_R0_R11.md)
- 变更日志：[../CHANGELOG.md](../CHANGELOG.md) · 安全与隐私：[../SECURITY.md](../SECURITY.md)
- 产品规格：[product-spec.md](product-spec.md)
- UI 设计系统：[ui-design-system.md](ui-design-system.md)
- 系统架构与数据契约：[system-architecture.md](system-architecture.md)
- 上游生态与协议防火墙：[upstream-ecosystem.md](upstream-ecosystem.md)
- 路线图：[roadmap.md](roadmap.md)
- R1–R5 原始施工蓝图（历史参考）：[realtime-news-reset-plan.md](realtime-news-reset-plan.md)
- R11 ADR：[adr/r11-backup.md](adr/r11-backup.md) · [adr/r11-identity.md](adr/r11-identity.md)
- 中英双语首页：[../README.md](../README.md) · [../README.en.md](../README.en.md)
- R17 每日头版与重要变化：[design/r17/brief.md](design/r17/brief.md) · [design/r17/spec-handoff.md](design/r17/spec-handoff.md) · [adr/r17-report-history.md](adr/r17-report-history.md) · [adr/r17-front-page.md](adr/r17-front-page.md) · [GLOSSARY](../GLOSSARY.md)
