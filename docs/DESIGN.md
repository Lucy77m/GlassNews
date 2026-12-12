# GlassNews 项目总设计文档（Master Design Document）

> **文档状态**：Phase 0（Docs-First 蓝图与契约期）现行总纲  
> **更新日期**：2026-12-12  
> **开源协议**：[MIT License](../LICENSE)  
> **适用读者**：项目发起人、开源贡献者、以及接手本项目推进的 AI Coding Agent

---

## 目录

1. [项目总览与核心名片](#1-项目总览与核心名片)
2. [问题洞察与产品差异化](#2-问题洞察与产品差异化)
3. [参考开源仓库全景与协议防火墙](#3-参考开源仓库全景与协议防火墙)
4. [产品设计蓝图与用户旅程](#4-产品设计蓝图与用户旅程)
5. [视觉语言与 Liquid Glass 交互规范](#5-视觉语言与-liquid-glass-交互规范)
6. [技术架构、隐私安全与数据契约](#6-技术架构隐私安全与数据契约)
7. [关键工程风险矩阵与防御机制](#7-关键工程风险矩阵与防御机制)
8. [质量保障与验收门禁](#8-质量保障与验收门禁)
9. [分阶段实施路线图与开源发布策略](#9-分阶段实施路线图与开源发布策略)
10. [项目文档地图](#10-项目文档地图)

---

## 1. 项目总览与核心名片

### 1.1 一句话定位

> **GlassNews** 是一款面向全球开源（MIT）、**100% Local-First + BYOK** 的桌面应用：它把中英文全网碎片热点聚合成一份**「通透、克制、像现代数字杂志一样好看」**的亮色桌面早报，并通过**同题跨平台/中外温差对照 + 极速红蓝圆桌 + 深度群体沙盒 + 复盘账本**，帮助用户看清舆论结构、推演事件走向并事后验真。

### 1.2 核心身份标签

| 维度 | 最终拍板设定 |
| :--- | :--- |
| **产品形态** | 跨平台桌面应用（Phase 0 暂不锁定 Electron/Tauri 壳与后端语言；前端已随 `liquid-glass` 锚定 React 19 + Tailwind CSS v4） |
| **核心场景** | **全网热点与舆情推演台**（支持中英文混合信源：CN 微博/知乎/B站/财经快讯 + EN X/Reddit/HN） |
| **开源策略** | **MIT License** 面向全球 GitHub 开源，提供中英双语文档与界面，严守宽松协议防火墙 |
| **审美基线** | **亮色现代杂志风（v1 仅做亮色）** + `bilalgursen/liquid-glass` WebGL2 物理折射控件 |
| **数据与模型** | **100% Local-First + BYOK**：零注册、零官方云端服务器、SQLite 本地落盘；支持 OpenAI 兼容 API 与本地 Ollama，双档独立路由模型 |
| **黄金样板** | **Milestone 1 先做全 4 视图亮色可交互 UI 原型**（Mock 数据驱动 + 真实 WebGL2 折射手感），人工验收后再接入真实后端 |

### 1.3 做什么 / 明确不做什么

* **GlassNews 做什么**：
  * 将跨平台、跨语种碎片热榜去重聚合成单一「事件主卡」，显式呈现中文圈与英文圈的立场与情绪温差；
  * 提供「15 秒极速红蓝圆桌」与「滑动解锁的深度群体沙盒」双档 AI 推演，所有事实论断强制绑定可点击原文锚点；
  * 每次推演自动沉淀可证伪「时间胶囊」，到期拉取新事实自动验真，持续校准模型与信源质量；
  * 提供桌面专属高频入口（全局快捷键玻璃浮窗投喂）与输出能力（一键导出杂志风 PNG 长图 & Obsidian Markdown）。
* **GlassNews 明确不做什么**：
  * **不做**黑漆漆的霓虹赛博战情室，**v1 也不做暗黑模式**，把全部设计精力死磕在亮色高颜值与 60fps 流畅度上；
  * **不做**云端账号、强制登录、后台遥测或托管中转用户的 API Key；
  * **不把**整屏滚动新闻卡片全套上 WebGL2 玻璃折射（防止 GPU 掉帧、阅读发糊与跨域图片污染 Canvas）；
  * **不拷入**任何 GPL/AGPL 强传染开源项目源码，也不内置已停更或存在合规风险的侵入式爬虫。

---

## 2. 问题洞察与产品差异化

当前 GitHub 上的「信息监控」与「AI 舆情」开源工具数量不少，但普通用户与开发者每天打开它们时，往往被四个痛点劝退：

| 现有工具痛点 | 传统方案的典型问题 | GlassNews 的破局设计 |
| :--- | :--- | :--- |
| **1. 信息过载与热榜割裂** | 把 10 个网站热榜排成十列，同一件事重复看十遍；中文圈和英文圈完全割裂 | **同题跨语种聚类 + 中外温差光谱**：一件事合成一张卡，并排看懂「国内吵翻天 vs 海外毫不在意」或「海外已反转 vs 国内滞后转发」 |
| **2. 审美疲劳与黑屏压迫感** | 90% 的开源监控台长得像黑底荧光绿的黑客电影，压抑且不适合日常阅读 | **亮色现代杂志风 + 物理液态玻璃**：阅读层干净哑光纸感（参考 Folo 排版韵律），交互焦点使用真实 WebGL2 物理折射控件 |
| **3. AI 瞎编与「只吹牛不负责」** | 单模型总结喜欢讨好用户、脱离原文编造，且预测完从来不回头看对不对 | **源锚定红蓝对抗 + 复盘账本**：每句事实带 `[S1]` 原帖角标，4~6 角色互相挑刺；每次推演落盘时间胶囊，到期自动抓事实打分 |
| **4. 推演成本失控与协议污染** | 群体模拟动辄跑几十轮烧光钱包；大量热门仓库是 GPL/AGPL 或违禁爬虫，极难二次商用或组件化 | **双档路由 + MIT 协议防火墙**：日常用极速圆桌，大事件再用防误触滑块解锁基于 Apache-2.0 生态的轻量沙盒，支持本地 Ollama |

---

## 3. 参考开源仓库全景与协议防火墙

GlassNews 的工程哲学是：**「站在顶级开源项目的肩膀上，用清晰的协议防火墙做干净的化学反应」**。项目本身采用 **MIT License**，因此对上游仓库按协议传染性严格划分为三区：

### 3.1 绿灯区（MIT / Apache-2.0 — 允许直接整合、依赖或魔改）

| 上游仓库 | 核验协议 | 在 GlassNews 中的角色 | 具体借鉴与整合方式 |
| :--- | :--- | :--- | :--- |
| [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass) | **MIT** | **核心物理交互控件层** | 直接引入/按需调整其 React 19 + Tailwind v4 + WebGL2 SDF 折射组件（`GlassTabs`、`GlassActionButton`、`GlassButton`、`GlassSlideToConfirm`、`GlassBadge`、`GlassCard`），并沿用其 `data-liquid-glass="fallback"` 降级机制 |
| [ourongxing/newsnow](https://github.com/ourongxing/newsnow) | **MIT** | **多平台实时热榜适配器层** | 借鉴其干净的中英文公开热榜数据源适配器架构与轻量缓存设计，重构为符合 `SourceItem` 契约的采集模块 |
| [TauricResearch/TradingAgents](https://github.com/TauricResearch/TradingAgents) | **Apache-2.0** | **极速红蓝圆桌对抗编排** | 借鉴其「多空辩论员 + 分析师 + 风控裁判」的多角色循环挑刺范式，迁移为舆情生态位观察员（业内/受众/怀疑派/历史类比/传播分析） |
| [camel-ai/oasis](https://github.com/camel-ai/oasis) | **Apache-2.0** | **深度群体沙盒模拟底座** | 它是 MiroFish 底层所依赖的开源社交模拟框架且协议干净；v1/M4 直接围绕其社交演化机制构建轻量、可随时中止的本地沙盒 |
| [TradingView/lightweight-charts](https://github.com/tradingview/lightweight-charts) | **Apache-2.0** | **热度与情绪趋势曲线** | 直接用于绘制 Pulse 卡片与详情页的高性能 24h 升温曲线与多空情绪趋势线 |
| [xyflow/xyflow](https://github.com/xyflow/xyflow) | **MIT** | **因果节点与演化画布** | 用于构建沙盒因果分支图或事件脉络节点关系视图 |
| [getzep/graphiti](https://github.com/getzep/graphiti) | **Apache-2.0** | **时序实体演进灵感** | v1 先吸收其「实体与观点随时间演进」的数据表设计存于 SQLite（不强绑定重型图库）；v1.5+ 可选开放深度对接 |

### 3.2 黄灯区（GPL / AGPL — 严禁拷贝源码，仅借鉴理念或外部 HTTP 可选对接）

| 上游仓库 | 核验协议 | 启发点 | 合规隔离红线 |
| :--- | :--- | :--- | :--- |
| [RSSNext/Folo](https://github.com/RSSNext/Folo) | **AGPL-3.0** | 桌面三栏阅读排版韵律、命令面板体验与杂志感克制留白 | **只看界面体验与设计启发，严禁拷贝任何源码** |
| [DIYgod/RSSHub](https://github.com/DIYgod/RSSHub) | **AGPL-3.0** | 万能长尾 RSS 信源生态扩展 | **绝不打包进 GlassNews**；仅在设置页提供可选「自定义外部 RSSHub 实例 URL」，由用户自行连接 |
| [666ghj/MiroFish](https://github.com/666ghj/MiroFish) | **AGPL-3.0** | 「种子信息 → 群体世界 → 上帝视角 What-If 注入」的惊艳产品流 | **仅借鉴产品交互体验，严禁拷贝源码**（实际引擎基于 Apache-2.0 的 `camel-ai/oasis` 实现） |
| [666ghj/BettaFish](https://github.com/666ghj/BettaFish) | **GPL-2.0** | 舆情拆解维度与多 Agent 报告生成结构 | **仅借鉴分析方法论，严禁拷贝源码** |
| [sansan0/TrendRadar](https://github.com/sansan0/TrendRadar) | **GPL-3.0** | 跨平台热榜关键词筛选与异常热度权重思路 | **仅借鉴权重打分灵感，严禁拷贝源码** |

### 3.3 红灯区（已停更或高合规风险 — 永久禁用）

| 仓库 | 状态 | 处理规则 |
| :--- | :--- | :--- |
| `NanmiCoder/MediaCrawler` | **已因合规通知永久停更删库** | **严禁引入、克隆或兼容**；GlassNews 坚持只走公开热榜、公开 RSS/Atom、公开网页与用户主动投喂 |

---

## 4. 产品设计蓝图与用户旅程

### 4.1 端到端闭环体验流

```mermaid
flowchart LR
    IN["公开信源与快捷玻璃浮窗投喂"] --> V1["1. 热点脉搏 (Pulse): 同题聚类与中外温差"]
    V1 -->|"点击 GlassActionButton"| V2["2. 红蓝圆桌 (Debate): 15s 带出处交锋"]
    V2 -->|"滑动 GlassSlideToConfirm"| V3["3. 群体沙盒 (Swarm): What-If 演化与角色采访"]
    V2 -->|"自动沉淀时间胶囊"| V4["4. 复盘账本 (Ledger): 到期验真与校准"]
    V3 -->|"自动沉淀时间胶囊"| V4
    V2 -->|"一键导出"| EX["杂志风 PNG 长图 / Obsidian Markdown"]
    V3 -->|"一键导出"| EX
```

### 4.2 四大核心视图交互与线框布局

顶部常驻一条悬浮居中或顶置的 **`GlassTabs`**（`热点脉搏` · `红蓝圆桌` · `群体沙盒` · `复盘账本`），右侧搭配轻量的「快捷投喂」`GlassButton` 与「设置」图标。

#### 视图一：热点脉搏（Pulse — 杂志式早报主页）
* **用户目标**：3 分钟扫完今天全网真正重要且「存在观点撕裂」的事，挑出值得深挖的话题。
* **界面结构**：
  ```text
  +--------------------------------------------------------------------------------+
  |  [GlassTabs: 脉搏 | 圆桌 | 沙盒 | 复盘]                 [快捷投喂]  [设置]   |
  +--------------------------------------------------------------------------------+
  |  今日脉搏 · 2026-12-12   [全部] [温差最大] [中英文双栖]   [GlassBadge: Top异动] |
  +--------------------------------------+-----------------------------------------+
  |  [Paper Card]                        |  [Paper Card]                           |
  |  事件标题：某开源模型引发协议大讨论    |  事件标题：全球芯片出口新规草案流出       |
  |  客观摘要：两句话交代事实与时间线...  |  客观摘要：...                           |
  |  CN [██████░░░░] 愤怒/质疑 (微博/知乎) |  CN [███░░░░░░░] 观望/算账               |
  |  EN [██░░░░░░░░] 技术吃瓜 (HN/X)       |  EN [████████░░] 激烈博弈               |
  |  24h升温: _.-~^*^  12信源  [推演一下]  |  24h升温: ___.-~*   9信源   [推演一下]  |
  +--------------------------------------+-----------------------------------------+
  ```
* **亮点交互**：点击卡片上的**「中外温差光谱条」**，右侧滑出「同题跨平台对照抽屉」，左右并排展示 CN 平台与 EN 平台的真实高赞原声引述与出处链接；点击右下角 `GlassActionButton`（「推演一下」），小液滴融进按钮，切入红蓝圆桌。

#### 视图二：红蓝圆桌（Debate — 极速档，≤ 15 秒）
* **用户目标**：快速听完不同立场聪明人围绕真实证据吵一架，拿走可操作的三分支预判。
* **界面结构**：
  * **左栏（事实锚点轨，占 30%）**：按时间线排好 `S1..Sn` 真实帖子摘录与出处链接。点击中间对话里的 `[S2]` 角标，左侧自动定位高亮对应证据。
  * **主栏上部（多观察员卡片交锋，占 70%）**：参考 `TradingAgents` 辩论模式，按需激活 **业内人士 / 普通受众 / 冷面怀疑派 / 历史类比官 / 传播观察员** 进行 2 轮短平快交锋；支持针对单条发言点击「追问该角色」。
  * **主栏下部（三栏结论卡）**：清晰拆成 **「目前公认事实」「最大分歧与反转风险」「未来 72 小时 3 条走向（概率区间 + 可观测触发信号）」**，底部放置 **`GlassSlideToConfirm`（「向右滑动解锁深度群体沙盒」）**。

#### 视图三：群体沙盒（Swarm — 深度档）
* **用户目标**：针对重大或高度不确定事件，注入 What-If 假设条件，观察不同人群在 72 小时内的情绪极化与合流。
* **界面结构**：
  * **顶部控制与预算栏**：角色规模选择（24 / 48 角色）、预计 Token 与耗时估算、运行中「安全中止」按钮。
  * **What-If 变量胶囊区**：预设突发情景（如 `[+ 6h 内官方给出完整原始数据]`、`[+ 头部博主下场反转带节奏]`）+ 用户自定义输入框，支持分叉对比。
  * **中心主区（亮色圈层演化画布）**：浅雾灰底上的半透明柔和彩色气泡群，配底部时间滑块（`T+0h` → `T+72h`）实时观看群像聚拢、变色与分裂。
  * **右侧栏（虚拟动态与角色采访）**：滚动代表性合成热帖（顶部强制带 **`[合成推演 · 非真实信源]`** 徽章）；点击画布任意气泡即可打开采访抽屉，直接向该虚拟角色提问「你为何在此时改变态度？」。

#### 视图四：复盘账本（Ledger — 事后验真闭环）
* **用户目标**：检验推演到底准不准，沉淀个人和模型的「信息判断信用档案」。
* **界面结构**：
  * **顶部校准统计条**：累计预测数、已验真数、整体命中率、各 BYOK 模型历史准确率对比。
  * **时间胶囊列表（待观察 / 今日到期 / 已验真）**：到期后一键拉取最新公开报道比对，生成 **`已应验`（鼠尾草绿）/ `部分偏差`（暖琥珀）/ `反转打脸`（柔陶土橙）** 判定标签，并记录「当时遗漏的隐性变量」。

### 4.3 v1 三大桌面亮点与 v1.5+ Backlog

* **v1 必做桌面亮点**：
  1. **同题跨平台 / 中外温差对照**：Pulse 卡片内置光谱条 + 滑出式左右对照抽屉；
  2. **全局快捷键玻璃浮窗投喂**：任意时刻按全局快捷键（如 `Ctrl/Cmd + Shift + G`）唤起独立居中 `GlassCard` 迷你浮窗，粘贴链接或一段话秒进推演；
  3. **一键导出杂志风 PNG 长图 & Obsidian Markdown**：生成适合传播的高颜值暖白杂志卡片长图，或带 YAML Frontmatter 与脚注引用的 `.md` 笔记直落本地知识库。
* **v1.5+ 明确延后清单（Backlog）**：
  * 系统托盘常驻与温差骤变柔和弹窗提醒；
  * 本地 MCP Server 接口（向 Claude Code / Codex / OpenClaw 暴露热点与推演工具）；
  * 社区可插拔 `pack.yaml` 垂直领域剧本包（AI 开源雷达、宏观金融与预测市场、跨境电商/竞品官网变动监听）；
  * 基于 `getzep/graphiti` 的独立时序知识图谱浏览器。

---

## 5. 视觉语言与 Liquid Glass 交互规范

### 5.1 核心美学信条：**「阅读层哑光纸感，控制层液态通透」**

`bilalgursen/liquid-glass` 的 WebGL2 着色器会实时对控件背后的 DOM 进行像素折射、色散与边缘高光渲染。若全屏卡片都套用，既会导致 GPU 掉帧，又会让文字发糊。因此严格遵循 Apple 现代设计哲学：
* **背景底色**：微暖雪花石膏白 `#FAF9F6` + 浅雾米灰 `#F3F2EE` + 画布边缘低饱和柔和氛围光晕（浅天青 `#EBF4FF` 与暖杏 `#FFF2E6`，让顶栏玻璃划过时折射出优雅色泽）；
* **内容卡片**：纯纸白 `#FFFFFF` + 1px 极细描边 `rgba(24, 24, 27, 0.08)`，无厚重黑影；
* **情绪色板**：采用低饱和杂志色——靛青 `#3B6FD8`（CN）/ 暮紫 `#7C5CBF`（EN）/ 鼠尾草绿 `#2F855A` / 暖琥珀 `#D97706` / 柔陶土橙 `#C2410C`（**禁用刺眼正红霓虹绿**）；
* **双语排版**：`"Inter", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC"` 混排，数值全面开启 `tabular-nums` 等宽对齐。

### 5.2 `bilalgursen/liquid-glass` 六组件落位矩阵

| 组件 | 允许使用的唯一位置 | 严禁使用场景 |
| :--- | :--- | :--- |
| `GlassTabs` | 顶部主视图切换栏（脉搏/圆桌/沙盒/复盘） | 二级小筛选器 |
| `GlassActionButton` | 热点卡片主推演按钮（带小液滴融并动效） | 单卡同时堆放多个玻璃按钮 |
| `GlassButton` | 悬浮工具栏主提交/导出动作（可设 `pull={false}`） | 替代常规文字链或密集图标按钮 |
| `GlassSlideToConfirm` | 群体沙盒底部「滑动解锁深度推演」 | 普通日常操作 |
| `GlassBadge` | 顶部关键异动提醒、沙盒激活的 What-If 胶囊（每屏 ≤ 4 枚） | 新闻卡片下的普通分类标签 |
| `GlassCard` | **仅限悬浮层**：快捷键迷你投喂浮窗、悬浮播放控制器 | **绝对禁止套在滚动流里的每张新闻卡片上** |

### 5.3 性能与渲染防坑铁律

1. **视口活跃控件上限**：同一屏幕视口内同时渲染的 WebGL2 折射组件**严格 ≤ 8 个**，保障 60fps 且静止时自动休眠省电。
2. **优雅降级必测**：必须测试无 WebGL2 或开启系统 `prefers-reduced-motion` 时，`data-liquid-glass="fallback"` CSS 降级态依然清晰优雅。
3. **本地图片代理防 CORS 污染（强制）**：所有第三方平台抓取的配图和头像，必须经过本地后端代理（`http://127.0.0.1:<port>/api/proxy/image?url=...`）注入安全同源响应头后再渲染进 DOM，彻底杜绝 WebGL2 抓取 DOM 快照时触发 Canvas 跨域污染异常。

---

## 6. 技术架构、隐私安全与数据契约

### 6.1 四层 Local-First + BYOK 架构

```mermaid
flowchart TD
    subgraph L1["Layer 1: 亮色桌面前端 (React 19 + TS + Tailwind v4)"]
        V["Pulse / Debate / Swarm / Ledger 4大视图 + 快捷浮窗 + 导出"]
    end

    subgraph L2["Layer 2: 本地契约与安全边界 (Milestone 1 Mock化)"]
        API["REST + SSE 流式接口"]
        PRX["本地图片代理 (/api/proxy/image)"]
        VAULT["OS 凭据/本地加密配置 (BYOK Keys)"]
    end

    subgraph L3["Layer 3: 本地引擎编排层 (后端语言待定)"]
        COL["合规采集器 (newsnow 范式 + 可选外部 RSSHub)"]
        CLU["跨语种聚类与 CN/EN 温差计算"]
        RT["4槽位 BYOK 路由器 (OpenAI 兼容 + Ollama)"]
        ENG["极速红蓝圆桌 + OASIS 群体沙盒 + 验真器"]
    end

    subgraph L4["Layer 4: 本地持久化层"]
        DB["SQLite (WAL 模式): 事件簇 / 原帖 / 会话 / 复盘胶囊"]
        TL["轻量时序实体演进表 (Graphiti 思路)"]
    end

    L1 --> L2
    L2 --> L3
    L3 --> L4
```

### 6.2 独立模型路由与成本控制

支持任意 OpenAI 兼容 API（OpenAI、DeepSeek、OpenRouter 等）及本地 **Ollama**，通过 4 个独立模型槽位实现「好钢用在刀刃上」：
* `clusterModel`：负责同题聚类、客观摘要与温差打分（可用极便宜或本地小模型）；
* `fastDebateModel`：负责 15 秒红蓝圆桌高质量交锋（推荐高智商推理模型）；
* `swarmAgentModel`：负责群体沙盒数十个虚拟角色多轮发言（强烈推荐高性价比快模型或本地 Ollama）；
* `reportModel`：负责最终宏观简报、验真比对与复盘总结。
* **预算保护**：深度沙盒启动前先跑预估计算（展示预估 Token），运行中设硬上限熔断与随时中止按钮。

### 6.3 核心领域实体关系（详细 TypeScript 接口见 [system-architecture.md](system-architecture.md)）

```mermaid
erDiagram
    TOPIC_CLUSTER ||--o{ SOURCE_ITEM : "aggregates"
    TOPIC_CLUSTER ||--o{ PLATFORM_STANCE : "contrasts CN vs EN"
    TOPIC_CLUSTER ||--o{ DEBATE_SESSION : "fast analysis"
    TOPIC_CLUSTER ||--o{ SWARM_SIMULATION : "deep sandbox"
    DEBATE_SESSION ||--o{ PREDICTION_CAPSULE : "emits claims"
    SWARM_SIMULATION ||--o{ PREDICTION_CAPSULE : "emits claims"
    SWARM_SIMULATION ||--o{ WHAT_IF_VARIABLE : "injects shocks"
```

### 6.4 暂未锁定的技术栈决策矩阵

* **前端 UI 层（已锚定）**：React 19 + TypeScript + Tailwind CSS v4 + Vite（由 `bilalgursen/liquid-glass` 决定）。
* **桌面应用壳（Milestone 1 开工前拍板）**：
  * **方案 A — Electron（M1 零阻力首选）**：本机已就绪 `node` + `pnpm`，零 Rust 编译环境依赖；自带统一 Chromium，Win/macOS/Linux 上的 WebGL2 折射表现 100% 一致；全局快捷键、透明悬浮小窗与离屏高 DPI 截图导出极其成熟。
  * **方案 B — Tauri 2**：安装包体积极小、内存更低；但本机目前缺 `rustc`/`cargo` 与 MSVC 编译链，且需额外在 Windows WebView2 上验证 WebGL2 DOM 快照折射稳定性。
* **本地后端引擎（Milestone 2 开工前拍板）**：
  * **方案 A — Python（FastAPI + `uv`）**：与 `camel-ai/oasis`、`TradingAgents` 及 NLP 聚类生态天然同源，本机已就绪 `python` + `uv`。
  * **方案 B — TypeScript / Node**：全栈单语言极简打包，天然复用 `ourongxing/newsnow` 采集适配器生态，本机已就绪 `node` + `pnpm`。
  * **混合方案**：Electron 主进程（桌面能力 + 轻量采集）+ Python `uv` Sidecar（按需跑聚类与 OASIS 群体沙盒），全流程通过本地 REST/SSE 契约通信，解耦彻底。

---

## 7. 关键工程风险矩阵与防御机制

| 风险类别 | 具体风险描述 | 架构与工程防御手段 |
| :--- | :--- | :--- |
| **渲染与性能** | 多张玻璃卡片同时跑 WebGL2 折射导致风扇狂转、掉帧或低配机白屏 | 严格限制单视口折射元素 ≤ 8 个；滚动列表纯纸白哑光；强制测试 `data-liquid-glass="fallback"` CSS 降级 |
| **WebGL2 CORS 报错** | 新闻配图与头像无 CORS 响应头，触发 WebGL2 脏画布异常导致图片消失 | 所有外链图片强制走本地 `/api/proxy/image` 代理缓存并注入安全响应头 |
| **AI 事实幻觉** | 圆桌或沙盒脱离真实报道瞎编人名、数据和反转 | 契约层强制 `DebateMessage.citedSourceIds[]` 校验；所有虚拟沙盒发言强制带 `isSynthetic: true` 视觉角标 |
| **Token 失控烧钱** | 用户误点深度沙盒，几十个 Agent 跑多轮把 API 额度刷爆 | 用 `GlassSlideToConfirm` 制造物理防误触摩擦 + 启动前成本预估 + 独立低价 `swarmAgentModel` 槽位 + 硬预算熔断 |
| **信源反爬与停更** | 某个热榜平台改版或限流导致全盘报错 | 仅抓公开热榜与 RSS；采集器单源隔离降级；支持快捷键浮窗人工投喂兜底；严禁高危违禁爬虫 |
| **开源协议传染** | 贡献者不慎引入 GPL/AGPL 库导致整个项目被迫放弃 MIT | 建立 `upstream-ecosystem.md` 三色防火墙，PR 审查必须核对依赖 License |

---

## 8. 质量保障与验收门禁

项目严格执行**阶段门禁制（Stage-Gate）**，上一阶段不过关不准铺开下一阶段代码：

1. **Phase 0 门禁（当前已完成）**：`sweep-workbench.ps1` 检查 `plans/` 顶层仅 2 文件且零告警；所有跨文档链接 100% 有效；契约与协议红线冻结完毕。
2. **Milestone 1 门禁（唯一黄金样板）**：基于契约化 Mock 数据完整跑通 Pulse / Debate / Swarm / Ledger 4 个视图、温差抽屉、快捷玻璃浮窗交互与长图预览；`liquid-glass` 动效与降级态流畅；**经用户人工点按审美验收通过**。
3. **Milestone 2 门禁**：真实现场采集 ≥ 4 个中英信源，跨语种聚类与温差数据入 SQLite，图片代理无 CORS 控制台报错。
4. **Milestone 3 门禁**：BYOK（OpenAI 兼容 + Ollama）联调通过；极速圆桌引文角标校验 100% 有效；全局快捷键浮窗可在后台任意应用上方唤起并提交分析。
5. **Milestone 4 门禁**：群体沙盒支持实时时间轴与中途安全中止；复盘账本到期验真跑通；PNG 长图与 Obsidian Markdown 导出文件实测可用。

---

## 9. 分阶段实施路线图与开源发布策略

### 9.1 演进时间线

| 阶段 | 核心目标 | 关键产出 |
| :--- | :--- | :--- |
| **Phase 0（已完成）** | Docs-First 骨架与全套蓝图 | 标准仓库、MIT 协议、双语 README、冻结 SPEC、本总设计文档及 5 份子文档 |
| **Milestone 1（下一站）** | **全 4 视图亮色可交互 UI 原型** | 拍板桌面壳；React 19 + Tailwind v4 + `liquid-glass` 真实手感样板（Mock 驱动） |
| **Milestone 2** | **真实中英热点雷达与温差** | 拍板后端语言；4~6 个中英信源采集、同题聚类、SQLite 落盘、本地图片代理 |
| **Milestone 3** | **BYOK 极速圆桌与桌面快捕** | 4 槽位模型路由、15s 源锚定圆桌流式输出、全局快捷键迷你玻璃投喂浮窗 |
| **Milestone 4** | **深度群体沙盒、复盘与导出** | 基于 OASIS 思路的可控沙盒 + 角色采访、复盘账本验真、杂志长图 & Obsidian 导出 |
| **Milestone 5** | **全球开源首发与 v1.5+ 生态** | 跨平台安装包、30s Demo GIF、`THIRD_PARTY_NOTICES.md`、社区 `pack.yaml` 剧本包 |

### 9.2 GitHub 开源破圈打法（Open-Source Playbook）

为了让项目一经发布就具备强传播力，从 Milestone 1 起即按以下卖点设计展示素材：
1. **30 秒无废话首屏 Demo GIF 分镜**：
   * `0–8s`：展示清新亮色杂志主页 + 鼠标划过顶栏 `GlassTabs` 的真实物理折射光影；
   * `8–16s`：点开一条事件「中外温差对照」，左右对比 CN 愤怒 vs EN 吃瓜；点击 `GlassActionButton` 液滴融并拉出 15 秒红蓝圆桌；
   * `16–24s`：向右拉动 `GlassSlideToConfirm` 果冻滑块解锁群体沙盒，拖动时间轴气泡迁徙，点开虚拟路人采访；
   * `24–30s`：展示全局快捷键呼出玻璃浮窗投喂 + 一键导出高颜值杂志复盘长图。
2. **中英双语开箱即用**：保证海外开发者装完只需填一个 OpenAI/Ollama 接口就能看懂全套示例；
3. **社区贡献友好**：把「领域剧本包（`pack.yaml`）」与「新增公开热榜适配器」做成低门槛 PR 入口，借社区力量持续裂变。

---

## 10. 项目文档地图

本总设计文档适合一次性通览全貌；进入具体模块研发或新开 AI 会话时，请按以下路径定向查阅专项文档：

* 项目冷启动入口与 AI 协作红线：[../AGENTS.md](../AGENTS.md)
* 中英双语开源首页：[../README.md](../README.md) · [../README.en.md](../README.en.md)
* 冻结规范、黄金样板与硬禁忌：[../plans/SPEC.md](../plans/SPEC.md)
* 当前阶段进度与续接状态：[../plans/CURRENT.md](../plans/CURRENT.md)
* 专项深度文档（`docs/`）：
  * [product-spec.md](product-spec.md) — 4 大视图、交互状态与 v1/Backlog 边界详述
  * [ui-design-system.md](ui-design-system.md) — 亮色色彩/排版 Token 与 `liquid-glass` 性能/CORS 规范
  * [system-architecture.md](system-architecture.md) — Local-First+BYOK 架构、完整 TypeScript 数据契约与技术栈对比矩阵
  * [upstream-ecosystem.md](upstream-ecosystem.md) — 上游开源仓库台账与协议合规核查清单
  * [roadmap.md](roadmap.md) — Phase 0 至 Milestone 5 的里程碑门禁详述
