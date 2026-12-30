# GlassNews 项目总设计文档（Master Design Document）

> **文档状态**：桌面 `v0.2.0` 待发布（Stage R44），最近公开版为 `v0.1.2`（R32）；Android 伴侣端冻结在 `v0.1.1`
> **现行规范入口**：[AGENTS.md](../AGENTS.md) · [plans/SPEC.md](../plans/SPEC.md) · [plans/CURRENT.md](../plans/CURRENT.md)  
> **开源协议**：[MIT License](../LICENSE) · **应用版本**：桌面 `0.2.0` / Android `0.1.1`
>
> **现行阶段**：R44 整理 R33–R43 的成果，准备桌面 `v0.2.0`。见 [R44 简报](design/r44/brief.md)、[验收](design/r44/acceptance.md)与 [ADR](adr/r44-v020-rebrand-cleanup-and-release.md)。

---

## 1. 项目总览与核心名片

> **GlassNews** 是一份开源（MIT）的桌面大报：聚合实时热榜、RSS 与 GitHub 动态，把同一件事的多家报道放在一起，提供干净正文、双语直译、剪藏批注和个人资料库。需要深挖时，再接入自己的模型或 MCP Agent。看新闻不用注册，资料默认留在本机。Android `v0.1.1` 伴侣端已冻结。

| 维度 | 现行基线设定（`v0.2.0` / R44） |
| :--- | :--- |
| **第一性价值** | 核心阅读不依赖 AI、登录或密钥：实时热点拉取、同题聚合（含离线双语词典跨语同题）、8 档分类（含独立 AI 圈与体育）、三层站内阅读、免费直译、`Ctrl+K` 高级检索与关键词过滤；AI 严格为按需可选增强 |
| **技术栈** | **Electron 主进程单栈**（TypeScript + `node:sqlite` WAL + Electron `net.fetch`）+ React 19 + Tailwind CSS v4 + Vite；零 Python/uv |
| **导航架构（方案 B）** | `4+1`：信息阅读 `实时热点` / `平台与频道` / `GitHub 开源` / `关注与收藏` ＋细线分隔可选 `AI 研判台`（`多方研判` / `趋势推演` / `预测复盘`）；`220/56px` 侧栏、`44px` 融合顶栏、统一 `65% / 35%` 纵向细线中轴 |
| **双网络与信源** | 默认「纯国内直连」30 源；显式切换「全球全源」共 59 源；另配 11 套默认全关专业源包、95 条静态只读报刊目录与 12 路公开只读外部评论源 |
| **阅读与翻译** | 三层站内阅读（纯净增强多候选抽取 / 富媒体卡片 / `persist:reader-web` 受控原貌网页）+ 单域名自定义正文选择器 + 免费直译 + 可选冷静阅读模式与轻负载模式 |
| **个人工作台** | 关注追踪与变化日志、每日头版与报道差分、多素材选题单、多标签精读舱（≤6）、系统听读/播客队列、三色高亮批注、离线快照、本地笔记库、FreshRSS/Miniflux/OPML 与跨设备同步、浏览器剪藏扩展、PDF/`.eml` 导入、定时备份与 Backup v4 |
| **审美与性能底座** | 经典 4 亮 1 暗加 R40 的 4 亮 1 暗，共 10 套纸面（默认 `studio-white`，禁黑底霓虹与纯黑）；`liquid-glass` 焦点控件同视口 `≤ 5` 宿主、静止/移鼠 0 绘制；旧机默认首屏瘦身与 `WebContentsView` 闲置回收 |
| **合规与发布** | MIT 协议防火墙、零登录墙爬虫、资料默认留在本机、零遥测；`v0.2.0` 计划提供三端未签名安装包、Skill 与两种剪藏扩展 ZIP（见 [CODE_SIGNING.md](CODE_SIGNING.md)） |

### 做什么 / 明确不做什么

- **做**：开箱免费真热点、跨平台同题专题与跨语同题、高质量三层站内精读与免费直译、GitHub 开源专栏、晨报/选题单/高亮/离线/本地同步/备份、按需 BYOK/Ollama 研判与 Swarm 推演、MCP（51/9/7）与本地 CLI。
- **不做**：不要求 API Key 才能看新闻；不在生产路径写死 Mock 假新闻或空壳开关；严禁黑底霓虹赛博风与纯黑 `#000000`；不做云端账号、强制登录、遥测或上传本地数据；不拷入 GPL/AGPL 源码；不写绕过登录墙/反爬的侵入式爬虫；移动端资产（`src/mobile/`、`android/`）保持冻结。

---

## 2. 方案 B `4+1` 产品蓝图

| 视图 | 定位 | 关键体验（前 4 项零 AI 可用） |
| :--- | :--- | :--- |
| **1. 实时热点** *(默认)* | 65% 头版专题精读 + 35% 实时流 | 每日头版与可核对变化、零 AI 同题聚合、中外温差、24h 爆发热力榜、风声观察室、实体 30 天档案、冷静阅读模式、一键真刷新与诚实空态 |
| **2. 平台与频道** | 报摊总览 `overview` ↔ 单源精读 `reader` | 报摊文件夹树与 95 条精选报刊目录、单源刷新、多标签精读舱（≤6）、三层站内阅读（含站点配方与单域名选择器）、合规外部公开评论 |
| **3. GitHub 开源** | 零登录、零 AI、零 Key 开源雷达 | Trending HTML 日/周/月、仓库搜索、受控 README 渲染、Releases、本地 Star 快照与追踪 |
| **4. 关注与收藏** | 持续追踪与个人沉淀 | 追踪生命周期与变化日志、今日晨报与 7 天周报、多素材选题单与三平台创作导出、高亮批注、离线快照、最近阅读历史、本地阅读统计 |
| **5. AI 研判台** *(按需可选)* | 收拢增强能力 | `多方研判`（5 视角带 `[S#]` 真实信源引用）、`趋势推演`（群体动力学、中止/预算、分叉、模拟访谈）、`预测复盘`（45° 校准曲线） |
| **桌面工具与生态** | 高频工作流与自动化 | `Ctrl+K` 高级检索与保存搜索、`Ctrl/Cmd+Shift+G` 全局快捕与本地文档导入、`glassnews://` 只读深链、If-Then 规则与 9 通道 Webhook、51/9/7 MCP 与 `glassnews` CLI |

---

## 3. 核心架构与数据底座

- **采集层**：MIT 风格免费热榜/RSS 适配器、零 JS 网页监测源与零 Key 搜索源；双网络模式路由与单源熔断/429 退避；`tests/fixtures/sources-probe.json` 锁表（默认 30/59 源、11 套默认全关源包、95 条目录、12 路评论源）。
- **零 AI 聚类与信号**：中文 bigram + 英文/数字/实体加权 + 离线双语实体词典（3328 条 CC0/项目词条）与动词族 + 72 小时候选窗；8 档分类（含三层精准 AI 圈与独立体育）；转载折叠与报道版本差分；人工合并/拆分纠偏持久化。
- **阅读与翻译**：`electron/backend/` 内置 Pre-Readability HTML 预处理、20 站点声明式配方、纯 `JSON.parse` 静态状态抽取、多候选确定性打分与单域名自定义选择器，输出受控 `ArticleBlock[]`；`WebContentsView` 独立 `persist:reader-web` 沙箱分区并带 90s（轻负载 15s）空闲进程回收；`free-direct` 多路免费直译默认开启。
- **持久层**：SQLite **v25**（含 `ai_circle_tier`、`fts_rowid`、生命周期、版本历史、选题单、本地同步、外部评论缓存、阅读历史、稳态自愈与健康快照表；v13–v24 幂等迁移并保留 pre-v25 快照）。`SettingsV1` 仅做带默认值的可选扩展（R33 新增 `reading.customSiteSelectors`、`desktop.lowLoadMode`、`reading.calmMode`）。
- **备份与同步**：单文件 **Backup v4**（兼容 v1–v4，可选 `data.r16…r23`，绝不导出凭据、Cookie、离线正文/图片、评论/向量缓存、阅读历史与稳定性/健康表）；另支持同步文件夹 / 纯 TS WebDAV + 可选 AES-256-GCM 端到端加密与 FreshRSS/Miniflux/OPML 同步。
- **稳态、安全与生态**：266 个既有 IPC 名稳定、MCP **51 Tools / 9 Resources / 7 Prompts**（`SUPPORTED_SCHEMA_VERSION=25`）；密钥与敏感凭据仅存 `safeStorage`（`credentials.enc`）；崩溃自愈与安全模式、逐跳 SSRF 护栏、脱敏轮转日志与一键脱敏诊断包；桌面样式隔离至 `src/styles/desktop/` 与 `@layer gn-components`。

详细契约见 [system-architecture.md](system-architecture.md)，交互细节见 [product-spec.md](product-spec.md)，视觉与性能护栏见 [ui-design-system.md](ui-design-system.md)。

---

## 4. 上游开源与协议防火墙

GlassNews 采用 **MIT License**。只整合 MIT / Apache-2.0 / ISC / BSD 等宽松协议底座（`@mozilla/readability`、`linkedom`、`bilalgursen/liquid-glass` 等）；字体为 OFL（Android 仅原样 MPL-2.0 PSL 数据）。严禁拷贝 GPL/AGPL 项目（`MiroFish`、`BettaFish`、`TrendRadar`、`Folo`、`RSSHub`）源码或引入 `MediaCrawler` 等绕登录墙爬虫。完整清单见 [upstream-ecosystem.md](upstream-ecosystem.md) 与 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。

---

## 5. 演进路线与当前状态

- **R0–R11**：方向复位、国内/全球热点引擎、方案 B 复位、三层阅读与翻译、报摊与 GitHub、桌面化与更新、晨报/高亮/离线/FTS5、架构瘦身、Swarm 推演、SQLite v13 与 Backup v4。见 [plans/archive/HISTORY_R0_R11.md](../plans/archive/HISTORY_R0_R11.md)。
- **R12–R27 & Mobile A1–A5**：`v0.1.0` 公开、Linux/macOS 适配、四语与 MCP 演进（至 51/9/7）、每日头版与差分、溯源/传闻、选题单与创作导出、精读舱/听读/副驾驶/网页监测、生态同步与大报出版、双轨源包/99 报刊目录/12 路公开评论、体验收口与深链、稳态自愈与跨语同题/无障碍、Windows 壳层精修、核心瘦身与 SSRF/更新链加固，以及 Android 伴侣端 A1–A5 冻结底座。见 [plans/archive/HISTORY_R12_R27.md](../plans/archive/HISTORY_R12_R27.md)。
- **R28（`v0.1.1` 发布）**：完成 Windows/Linux/macOS 三端桌面与维护者签名 Android APK 公开发布。见 [R28 验收](design/r28/acceptance.md)。
- **R29–R31（桌面体验升级）**：SQLite **v24** 与 AI 圈三层精准度、个人规则/拖放/深视图加固、桌面大报视觉与弹层栈统一及桌面样式隔离（移动端全程零改动）。见 [R29 验收](design/r29/acceptance.md) · [R30 验收](design/r30/acceptance.md) · [R31 验收](design/r31/acceptance.md)。
- **R32（`v0.1.2` 桌面发布）**：完成生产审计清零、交互回归修复、三端跨平台 CI 6/6 + 3/3 与 `v0.1.2` 桌面正式发布（Android 沿用 `v0.1.1`）。见 [R32 验收](design/r32/acceptance.md)。
- **R33–R43（桌面，随 `v0.2.0` 发布）**：正文抽取提质、多视角对照与 PDF/`.eml` 精读（SQLite v25）、可解释的筛选、中英资料检索、浏览器剪藏、五套新纸面、入口合并、信源评级和 36 项缺陷修复。阶段记录见 [roadmap.md](roadmap.md)。
- **R44（现行）**：清理仓库、复查信源与 CI、统一文案、升版 `0.2.0` 并做打包和升级演练。见 [R44 验收](design/r44/acceptance.md)。

---

## 6. 项目文档地图

- 冷启动规范与防偏航守则：[../AGENTS.md](../AGENTS.md)
- 冻结规范与验收底线：[../plans/SPEC.md](../plans/SPEC.md)
- 当前阶段状态与证据：[../plans/CURRENT.md](../plans/CURRENT.md)
- 深度设计/阶段/ADR 完整索引：[INDEX.md](INDEX.md)
- 历史总归档：[../plans/archive/HISTORY_R0_R11.md](../plans/archive/HISTORY_R0_R11.md) · [../plans/archive/HISTORY_R12_R27.md](../plans/archive/HISTORY_R12_R27.md)
- 变更日志：[../CHANGELOG.md](../CHANGELOG.md) · 安全与隐私：[../SECURITY.md](../SECURITY.md) · 术语表：[../GLOSSARY.md](../GLOSSARY.md)
- 签名与分发说明：[CODE_SIGNING.md](CODE_SIGNING.md) · 路线图：[roadmap.md](roadmap.md)
- 产品/视觉/架构/生态：[product-spec.md](product-spec.md) · [ui-design-system.md](ui-design-system.md) · [system-architecture.md](system-architecture.md) · [upstream-ecosystem.md](upstream-ecosystem.md)
- 中英双语首页：[../README.md](../README.md) · [../README.en.md](../README.en.md)
