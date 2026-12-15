# GlassNews 项目总设计文档（Master Design Document）

> **文档状态**：R5 方向扩展同步版（2026-12-14 · R1–R4 已收口，Stage R5 推进中）  
> **现行施工入口**：[realtime-news-reset-plan.md](realtime-news-reset-plan.md)  
> **开源协议**：[MIT License](../LICENSE)  
> **适用读者**：项目发起人、开源贡献者、以及接手本项目推进的 AI Coding Agent

---

## 目录

1. [项目总览与核心名片](#1-项目总览与核心名片)
2. [问题洞察与产品差异化](#2-问题洞察与产品差异化)
3. [参考开源仓库全景与协议防火墙](#3-参考开源仓库全景与协议防火墙)
4. [产品设计蓝图与方案 B 用户旅程](#4-产品设计蓝图与方案-b-用户旅程)
5. [视觉语言与本地正文阅读规范](#5-视觉语言与本地正文阅读规范)
6. [技术架构、Electron 单栈与数据契约](#6-技术架构electron-单栈与数据契约)
7. [关键工程风险矩阵与防御机制](#7-关键工程风险矩阵与防御机制)
8. [质量保障与阶段门禁](#8-质量保障与阶段门禁)
9. [复位实施路线图与开源发布策略](#9-复位实施路线图与开源发布策略)
10. [项目文档地图](#10-项目文档地图)

---

## 1. 项目总览与核心名片

### 1.1 一句话定位

> **GlassNews** 是一款面向全球开源（MIT）、**100% Local-First + Zero-AI First** 的亮色桌面热点阅读器：零注册、零 API Key 开箱即可免费获取国内及全球实时热点与新闻，在**「通透、克制、像现代数字杂志一样好看」**的 `65/35` 大报工作台中聚合成专题、内置干净本地正文阅读器，并允许你在需要深度思考时按需唤起可选的本地/BYOK AI 多方研判。

### 1.2 核心身份标签

| 维度 | 最终拍板设定 |
| :--- | :--- |
| **第一性价值** | **Zero-AI First（免费实时热点优先）**：零配置、零登录、零 API Key 免费拉取、聚合、分类、检索与阅读全网实时热点；AI 能力严格作为按需触发的可选增强层 |
| **产品形态** | 跨平台桌面应用（**Electron 主进程单栈锁定：TypeScript + `node:sqlite` + Electron `net.fetch`**；React 19 + Tailwind CSS v4 + Vite） |
| **导航架构（方案 B）** | 左侧 `220/56px` 导航分为 **3 个信息主入口（实时热点 / 平台与频道 / 关注与收藏）+ 细线分隔后 1 个收拢 AI 研判台**，全站统一 `65% / 35%` 中轴 |
| **双网络模式** | 一期先打稳 **「纯国内直连」** 默认源 100% 稳定（财联社/B站/知乎/微博[公开热榜]+`newsnow` 谱系高稳源），二期提供 **「全球全源」** 一键切换与跨语种温差 |
| **开源策略** | **MIT License** 面向全球 GitHub 开源，严守宽松协议防火墙与无登录墙合规采集边界 |
| **审美与阅读底座** | **亮色现代编辑大报（4 套矿石纸面）+ 克制 `bilalgursen/liquid-glass`（`≤ 8` 宿主）+ 内置零 AI 本地正文阅读视图（`@mozilla/readability` + `linkedom`）+ 外部浏览器打开原文** |

### 1.3 做什么 / 明确不做什么

* **GlassNews 做什么**：
  * **开箱即刷真热点**：零配置启动自动拉取国内直连免费公开热榜与快讯，不靠 AI 即可完成本地同题聚类、**7 档通用分类（含独立「AI 圈」跨板块聚合与公司/主题筛选条）**、`Ctrl+K` 全文搜索与关键词屏蔽/关心词置顶；
  * **三层应用内阅读 + 免费直译**：头版 65% 看跨平台事件专题与自适应多源视角（全球模式下自动点亮中外温差），点击条目可在站内通过纯净阅读增强、富媒体卡片与热搜关联全文、或受控 `WebContentsView` 原貌网页模式完整读完，并支持免 Key 多路免费直译与一键 AI 精译重译；
  * **按需深度研判**：内置可选「AI 研判台」（支持多方研判与到期预测复盘），所有 AI 结论必须绑定真实 `SourceItem` ID 与原文链接；
  * **桌面高频工具**：全局快捷键 `Ctrl/Cmd+Shift+G` 快速导入链接/文本、一键导出高 DPI 大报 PNG 海报与 Markdown 笔记。
* **GlassNews 明确不做什么**：
  * **绝不**要求用户先配 API Key 或手填 RSS 才能看到实时新闻，**绝不**在生产路径静默用写死假新闻冒充实时热点；
  * **不做**黑漆漆的霓虹赛博战情室，**v1 也不做暗黑模式**；
  * **不做**云端账号、强制登录、后台遥测或托管中转用户 API Key；
  * **不拷入**任何 GPL/AGPL 强传染开源项目源码，也不针对微博、X (Twitter) 等平台编写绕过登录墙的侵入式爬虫。

---

## 2. 问题洞察与产品差异化

| 现有工具痛点 | 传统方案的典型问题 | GlassNews 的复位破局 |
| :--- | :--- | :--- |
| **1. 免费聚合器排版粗糙、割裂重复** | 要么是黑底表格大屏，要么把十几个热榜堆成密密麻麻的文字墙；点了条目只能跳出浏览器被广告弹窗包围 | **亮色编辑大报 `65/35` + 内置干净本地阅读器**：零 AI 聚合多源同题成专题，点进正文直接在本机暖白纸面清爽读完，也随时可跳原网页 |
| **2. AI 资讯工具本末倒置、门槛过高** | 动辄强制配 API Key 才能拉新闻、做摘要、分标签，把高频日常阅读做成高成本、慢吞吞的 AI 工具 | **Zero-AI First 铁律**：拉取、聚合、分类、搜索、屏蔽词、阅读全链路零 AI；仅在需要多角度辩论复盘时按需调用可选 AI |
| **3. 国内直连体验脆弱、全球源混杂报错** | 默认源里夹带大量墙外或失效 RSS，在国内网络下一打开就是满屏超时红字 | **双网络模式隔离**：先死磕「纯国内直连」默认源 100% 稳定可用，再提供「全球全源」一键切换，并走 `Electron net.fetch` 自动兼容系统代理 |
| **4. 开源协议混杂与合规隐患** | 热门爬虫/聚合库多为 GPL/AGPL 或高危破风控脚本，难以安全二次开发 | **MIT 防火墙 + 合法匿名公开源**：全仓仅整合 MIT / Apache-2.0 / ISC 底座，只抓公开热榜与官方 Feed |

---

## 3. 参考开源仓库全景与协议防火墙

| 上游仓库 / 依赖 | 核验协议 | 在 GlassNews 中的角色 | 具体借鉴与整合方式 |
| :--- | :--- | :--- | :--- |
| [`ourongxing/newsnow`](https://github.com/newsnext/newsnow) | **MIT** | **免费实时热榜适配器层核心参考** | 借鉴其中英文公开热榜数据源适配器架构与单源隔离写法，落地至 Electron 主进程 TS |
| [`@mozilla/readability`](https://github.com/mozilla/readability) | **Apache-2.0** | **内置本地正文阅读抽取核心** | 在 Electron 主进程中将公开文章 HTML 清洗为可读正文 DOM |
| [`linkedom`](https://github.com/WebReflection/linkedom) | **ISC** | **主进程轻量 DOM 解析器** | 零原生依赖解析 HTML，配合 Readability 输出安全结构化块 |
| [`bilalgursen/liquid-glass`](https://github.com/bilalgursen/liquid-glass) | **MIT** | **克制 WebGL2 物理折射控件层** | 仅用于悬浮胶囊、主动作键、滑动解锁与精选浮窗，严格 `≤ 8` 宿主 |
| [`TauricResearch/TradingAgents`](https://github.com/TauricResearch/TradingAgents) | **Apache-2.0** | **可选「AI 研判台」对抗辩论范式** | 借鉴多角色循环挑刺至可选多方研判，强制绑定真实信源 |
| [`camel-ai/oasis`](https://github.com/camel-ai/oasis) | **Apache-2.0** | **群体模拟方法论参考（R10 趋势推演已落地，净室重写）** | 仅借鉴群体动力学概念，不拷贝源码 |
| [`RSSNext/Folo`](https://github.com/RSSNext/Folo) & [`DIYgod/RSSHub`](https://github.com/DIYgod/RSSHub) | **AGPL-3.0** | 排版启发 & 外部自填 RSSHub 实例 | **黄灯隔离：严禁拷贝源码或捆绑**，RSSHub 仅允许用户自填外部 URL |
| `NanmiCoder/MediaCrawler` | 已停更删库 | 违规爬虫禁区 | **红灯永久禁用**，严禁编写绕过微博/X 登录墙的爬虫 |

---

## 4. 产品设计蓝图与方案 B 用户旅程

```mermaid
flowchart LR
    NET["国内直连 (默认) / 全球全源 (可选)"] --> V1["1. 实时热点 (默认首页)\n65% 头版专题 + 自适应对照\n35% 全网实时流 + 真刷新"]
    NET --> V2["2. 平台与频道\n35% 分平台完整榜单\n65% 本地正文阅读 + 外链原文"]
    V1 -->|"关注 / 收藏"| V3["3. 关注与收藏\n持续追踪变化 + 稍后读"]
    V2 -->|"收藏"| V3
    V1 -.->|"按需可选: AI 深入研判"| V4["4. AI 研判台\n多方研判 / 趋势推演 / 预测复盘"]
    V2 -.->|"按需可选: AI 深入研判"| V4
```

桌面外壳保持 **左侧 `220/56px` 可折叠导航边栏 + 顶部 `44px` 融合无边框顶栏 + 统一 `65% / 35%` 纵向细线中轴**：

```text
+--------------------+--------------------------------------------------------------------+
| GlassNews          | 实时热点 / 当前专题        [刷新] [导出报告 | 导入素材] [收起右栏] |
+--------------------+------------------------------------------+-------------------------+
| [1] 实时热点       |                                          |                         |
| [2] 平台与频道     |   左栏 65% 主阅读舞台                     |  右栏 35% 实时热点流     |
| [3] 关注与收藏 •   |   (头版专题 + 自适应视角对照 /            |  (或 分平台完整热榜 /    |
| ────────────────── |    干净本地正文阅读器 + 外部原文按钮)     |   关注队列 / 研判结论)   |
| [4] AI 研判台 •    |                                          |                         |
|                    |                                          |                         |
| 分类(全部/AI圈/热榜 |                                          |                         |
| 科技/财经/社会/文娱) |                                          |                         |
| 国内直连 · 9/10源  |                                          |                         |
+--------------------+------------------------------------------+-------------------------+
```

---

## 5. 视觉语言与本地正文阅读规范

1. **亮色编辑大报基底（4 套矿石纸面）**：默认「素白画廊」，支持切换精装书页、财经新闻纸、建筑石纸；全站最小字号 `≥ 12px`，`tabular-nums` 等宽数字，零暗黑模式与赛博霓虹。
2. **克制使用 `bilalgursen/liquid-glass`**：单视口 `[data-glass-host] ≤ 8`，严禁套在滚动新闻列表或正文段落上；外部图片统一经 `electron/backend/image-proxy.ts` 代理转发防 WebGL2 CORS 污染；严守 Tailwind v4 `@layer gn-components` 隔离。
3. **内置本地正文阅读器安全红线**：主进程用 `@mozilla/readability` + `linkedom` 清洗后转为白名单结构化块 `ArticleBlock[]` 渲染，**禁止任何未经清洗的第三方 `dangerouslySetInnerHTML`**；遇微博等登录墙站点优雅退回公开导语并提示跳外部浏览器。

---

## 6. 技术架构、Electron 单栈与数据契约

* **正式锁定单栈**：**Electron 主进程（TypeScript + `node:sqlite` WAL + Electron `net.fetch`）**，零 Python 运行时依赖，自动兼容 Windows/macOS 系统代理。
* **SQLite schema v4 持久化**：在既有 `feeds / sources / topics / topic_sources / topic_snapshots / topic_changes / debate_runs` 基础上，新增 `source_adapters_state`（各平台健康状态）与 `article_cache`（本地清洗正文块与全文检索文本）。
* **按需可选 BYOK 路由**：仅在用户点进「AI 研判台」或主动触发翻译时读取 `safeStorage` 加密的 OpenAI-compatible / Anthropic / DeepSeek / Ollama 凭据；日常看新闻零消耗、零报错弹窗。

---

## 7. 关键工程风险矩阵与防御机制

| 风险类别 | 具体风险描述 | 架构与工程防御手段 |
| :--- | :--- | :--- |
| **再次偏航风险** | 开发者或 AI Agent 顺惯性把基础能力绑上 AI 或画出空壳 UI 开关 | 在 `AGENTS.md` 固化「Zero-AI First 三条开工自检」与先实网探针后写适配器门禁 |
| **热榜接口改版/限流** | 某个免费平台接口临时抽风导致全盘失败 | `Promise.allSettled` 单源隔离 + 健康状态灯 + SQLite 缓存兜底 + `R1.0` 先测后锁 |
| **正文 HTML XSS 与 CORS** | 抓取的第三方网页含脚本、追踪像素或无 CORS 图片污染 WebGL2 | 主进程 `linkedom + Readability` 输出白名单 `ArticleBlock[]`，图片强制经本地代理 |
| **登录墙站点爬取风险** | 微博正文/X 等强鉴权站反复 403/风控甚至合规风险 | 严格只采公开热榜与导语，登录墙返回诚实摘要 + 外部浏览器打开；X 仅支持外部 RSSHub/快捷导入 |
| **WebGL2 掉帧与 `@layer` 覆盖** | 玻璃宿主超标或重置规则裁字 | 严格 `≤ 8` 宿主、正文阅读器 0 新增宿主、维持 `@layer gn-components` 与单元测试守卫 |

---

## 8. 质量保障与阶段门禁

* **R0 门禁（本轮收口）**：`sweep-workbench.ps1` 零告警、全仓相对链接 0 死链、业务源码零修改且 `pnpm typecheck` / `pnpm test` 全绿。
* **R1 门禁**：国内候选源实网探针报告完成；零 AI 拉取、聚类、6 档分类、Readability 正文提取与 SQLite v4 单测全绿。
* **R2 门禁（核心复位样板）**：Electron 实窗零配置冷启动 5 秒内拉通国内直连真热点；方案 B `3+1` 与站内阅读+外链跑通；无默认 Mock 静默回退；经用户实窗点按点头。
* **R3 门禁**：`纯国内直连 ↔ 全球全源` 切换流畅，海外源稳定入库，中英共振事件自动点亮中外温差。
* **R4 门禁**：继承 P0 止血项清零 + 可选云端 AI Provider 实网验收通过。

* **R5 门禁（现行阶段）**：先完成 R5.0 实网只读探针锁源与免 Key 译道；完成国内全品类与 AI 垂直扩源 + 自助扩源三件套、「AI 圈」独立板块与跨板块聚合、免费直译/AI 精译双轨切换、三层应用内阅读（含 `WebContentsView`）及 `--user-data-dir` 隔离实窗验收。

---

## 9. 复位实施路线图与开源发布策略

1. **路线顺序**：`历史基线 (M1/M1.5/M2.1) → R0 (文档复位) → R1 (国内实时热点引擎) → R2 (方案 B 界面复位) → R3 (全球全源与中外温差) → R4 (继承 P0 与可选 AI 验收) → R5 (阅读闭环、扩源、AI 圈与免费翻译) → R6 (跨平台打包与生态)`。
2. **冻结边界**：R1+R2 桌面端热点核心闭环获实窗验收前曾冻结 `Swarm` 后端；R10 已按计划解冻并落地趋势推演。`src/mobile/` 与旧 4 视图前端 Phase 2–4 非阻断打磨继续冻结。
3. **未来开源 Demo 叙事重置（30 秒分镜）**：
   * `0–10s`：零注册、零 API Key 打开亮色大报，3 秒刷出国内/全球全网实时热点与 6 档分类；
   * `10–20s`：点开事件头版与「平台与频道」，直接在暖白纸面上清爽精读本地清洗后的长文，并展示 `Ctrl+K` 瞬时搜全库与屏蔽词过滤；
   * `20–30s`：按需点击「AI 深入研判」弹出源锚定多方讨论，并用 `Ctrl+Shift+G` 浮窗快捷收藏或导出 2× DPI 杂志海报。

---

## 10. 项目文档地图

* 冷启动入口、Zero-AI First 红线与防偏航教训：[../AGENTS.md](../AGENTS.md)
* 中英双语开源首页：[../README.md](../README.md) · [../README.en.md](../README.en.md)
* 冻结规范、核心验收样板与硬禁忌：[../plans/SPEC.md](../plans/SPEC.md)
* 当前阶段进度与续接状态：[../plans/CURRENT.md](../plans/CURRENT.md)
* **现行主施工蓝图（R1–R4）**：[realtime-news-reset-plan.md](realtime-news-reset-plan.md)
* 专项深度文档（`docs/`）：
  * [product-spec.md](product-spec.md) — 方案 B `4+1` 视图交互、本地正文阅读与双网络模式规格
  * [ui-design-system.md](ui-design-system.md) — 亮色纸墨 Token、本地正文排版与 `liquid-glass` 护栏
  * [system-architecture.md](system-architecture.md) — Electron TS 单栈架构、SQLite v4 契约与可选 BYOK 路由
  * [upstream-ecosystem.md](upstream-ecosystem.md) — 上游开源依赖（含 Readability / linkedom / newsnow）与协议防火墙
  * [roadmap.md](roadmap.md) — 历史基线与 R0–R5 复位演进门禁
  * *历史/暂停参考*：[m1.5-workbench-plan.md](m1.5-workbench-plan.md) · [frontend-improvement-plan.md](frontend-improvement-plan.md)

## R11 现行目标

Stage R11 · 桌面可靠性收口

基线 639bb8d。保留 Zero-AI First、默认源、原 IPC 和 0.1.0，冻结移动端。本地 Windows 验收，不发布。

SQLite v13、关联证据备份 v4，读 v1–3。详见 docs/design/r11-quality/，实际进度见 plans/CURRENT.md。

现行桌面质量边界和模块审阅见 [R11 审阅](design/r11-quality/audit-report.md)。各历史章节的旧数据版本按所属阶段理解。
