# 上游开源生态与协议防火墙（Upstream Ecosystem & Compliance）

> GlassNews 采用 **MIT License** 开源。本文档逐一登记所有参考与候选整合的 GitHub 仓库、已核验的开源协议、允许的魔改边界与禁区红线。

## 1. 协议分级防火墙总则

为了确保 `GlassNews` 本身保持干净的 **MIT License** 供全球开发者自由商用、二次开发与贡献：

1. **绿灯区（MIT / Apache-2.0 等宽松协议）**：可直接作为依赖引入、Fork 魔改、或在保留原作者版权声明的前提下深度整合进本仓库代码。
2. **黄灯区（GPL / AGPL 等强传染 Copyleft 协议）**：**严禁向本仓库拷贝任何一行源码、严禁将其作为库静态/动态打包进发布产物！** 仅允许学习其产品交互理念/算法思路（Clean-Room 重写），或者作为**完全独立的外部服务由用户自行部署并通过 HTTP/RSS URL 可选接入**。
3. **红灯区（停更 / 合规风险）**：**绝对禁止引入、参考或分发**。

---

## 2. 上游开源仓库台账（2026-12-12 核验）

| 级别 | 仓库名称 | 已核验协议 | 在 GlassNews 中的定位 | 允许集成姿态 |
| :--- | :--- | :--- | :--- | :--- |
| 🟢 绿灯 | [`bilalgursen/liquid-glass`](https://github.com/bilalgursen/liquid-glass) | **MIT** | 核心 WebGL2 物理折射控件库（顶栏/动作按钮/滑动解锁/迷你浮窗） | **直接组件引入与按需微调**（保留 MIT 声明） |
| 🟢 绿灯 | [`ourongxing/newsnow`](https://github.com/ourongxing/newsnow) | **MIT** | 中英文多平台实时热榜聚合架构与优雅适配器设计 | **架构借鉴与 MIT 适配器风格魔改** |
| 🟢 绿灯 | [`TauricResearch/TradingAgents`](https://github.com/TauricResearch/TradingAgents) | **Apache-2.0** | 极速红蓝圆桌的多角色对抗辩论与裁判裁决架构 | **借鉴/改编其对抗辩论编排范式至舆情观察员** |
| 🟢 绿灯 | [`camel-ai/oasis`](https://github.com/camel-ai/oasis) | **Apache-2.0** | 深度群体沙盒的社交网络多 Agent 模拟核心（亦是 MiroFish 底层所依赖的开放模拟框架） | **直接依赖或围绕其接口重构轻量群体沙盒** |
| 🟢 绿灯 | [`TradingView/lightweight-charts`](https://github.com/tradingview/lightweight-charts) | **Apache-2.0** | 事件 24h 升温曲线与情绪温度折线图表 | **直接前端依赖引入** |
| 🟢 绿灯 | [`xyflow/xyflow`](https://github.com/xyflow/xyflow) | **MIT** | 群体因果节点关系图 / 事件推演分支画布 | **直接前端依赖引入** |
| 🟢 绿灯 | [`getzep/graphiti`](https://github.com/getzep/graphiti) | **Apache-2.0** | 时序知识图谱（实体随时间演进的建模思路） | **v1 借鉴其时序数据结构存于 SQLite；v1.5+ 可选接入** |
| 🟡 黄灯 | [`RSSNext/Folo`](https://github.com/RSSNext/Folo) | **AGPL-3.0** | 亮色现代桌面阅读器三栏排版韵律、命令面板与阅读体验标杆 | **仅作视觉与 UX 启发，严禁拷贝源码** |
| 🟡 黄灯 | [`DIYgod/RSSHub`](https://github.com/DIYgod/RSSHub) | **AGPL-3.0** | 万能 RSS 扩展信源生态 | **绝不捆绑！仅允许用户在设置里填自己搭建的外部 RSSHub 实例 URL** |
| 🟡 黄灯 | [`666ghj/MiroFish`](https://github.com/666ghj/MiroFish) | **AGPL-3.0** | 群体智能预测引擎与上帝视角 What-If 变量注入体验启发 | **仅借鉴产品思路，严禁拷贝源码（实际引擎走 Apache-2.0 的 `camel-ai/oasis`）** |
| 🟡 黄灯 | [`666ghj/BettaFish`](https://github.com/666ghj/BettaFish) | **GPL-2.0** | 多 Agent 舆情拆解维度启发 | **仅借鉴分析维度思路，严禁拷贝源码** |
| 🟡 黄灯 | [`sansan0/TrendRadar`](https://github.com/sansan0/TrendRadar) | **GPL-3.0** | 多平台关键词过滤与热点权重筛选启发 | **仅借鉴评分维度思路，严禁拷贝源码** |
| 🔴 红灯 | `NanmiCoder/MediaCrawler` | 已永久停更删库 | 原部分社交平台爬虫项目 | **永久禁用：存在合规与停更风险，严禁以任何形式接入** |

---

## 3. 新增上游依赖或灵感借鉴 PR 核对清单

每当准备引入新的开源包或参考新仓库前，必须先过以下 4 项检查：
1. **License 检查**：只允许引入 `MIT`、`Apache-2.0`、`BSD-2/3-Clause`、`ISC` 或 `MPL-2.0`（且仅文件级修改隔离）；发现 `GPL`、`AGPL`、`SSPL` 一律转黄灯或红灯。
2. **数据源合规检查**：只抓取公开热榜接口、公开 RSS/Atom、官方公开页面或用户通过快捷浮窗主动投喂的内容；不内置绕过登录墙、付费墙或破解风控的侵入式爬虫。
3. **归属致谢（Attribution）**：所有直接整合或明显魔改的 MIT/Apache-2.0 项目，必须在后续 `THIRD_PARTY_NOTICES.md` 与 README 致谢栏保留原始版权与协议链接。
4. **单点降级**：外部服务（如用户自填的 RSSHub 实例、Ollama）不可用时，GlassNews 主流程必须能平滑降级，不得崩溃。
