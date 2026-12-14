# 上游开源生态与协议防火墙（Upstream Ecosystem & Compliance）

> 更新日期：2026-12-14（R0 方向复位锁定版本）  
> GlassNews 采用 **MIT License** 开源。本文档逐一登记所有参考与候选整合的 GitHub 仓库与 npm 依赖、已核验的开源协议、允许的魔改边界与禁区红线。

## 1. 协议分级防火墙总则

为了确保 `GlassNews` 本身保持干净的 **MIT License** 供全球开发者自由商用、二次开发与贡献：

1. **绿灯区（MIT / Apache-2.0 / ISC / BSD 等宽松协议）**：可直接作为依赖引入、Fork 魔改、或在保留原作者版权声明的前提下深度整合进本仓库代码。
2. **黄灯区（GPL / AGPL 等强传染 Copyleft 协议）**：**严禁向本仓库拷贝任何一行源码、严禁将其作为库静态/动态打包进发布产物！** 仅允许学习其产品交互理念/算法思路（Clean-Room 重写），或者作为**完全独立的外部服务由用户自行部署并通过 HTTP/RSS URL 可选接入**。
3. **红灯区（停更 / 登录墙破解 / 高合规风险）**：**绝对禁止引入、参考或分发**。

---

## 2. 上游开源仓库与核心依赖台账（2026-12-14 核验）

| 级别 | 仓库 / 包名称 | 已核验协议 | 在 GlassNews 中的定位 | 允许集成姿态 |
| :--- | :--- | :--- | :--- | :--- |
| 🟢 绿灯 | [`ourongxing/newsnow`](https://github.com/newsnext/newsnow) | **MIT** | **核心免费实时热榜适配器架构参考**（R1 国内直连 + R3 全球免费公开源） | **架构借鉴与 MIT 适配器风格重构落地至 Electron 主进程** |
| 🟢 绿灯 | [`@mozilla/readability`](https://github.com/mozilla/readability) | **Apache-2.0** | **内置本地零 AI 正文阅读器核心抽取引擎** | **直接 npm 依赖引入（主进程清洗正文为安全结构化块）** |
| 🟢 绿灯 | [`linkedom`](https://github.com/WebReflection/linkedom) | **ISC** | 主进程轻量无原生依赖 DOM 解析器（配合 Readability 使用） | **直接 npm 依赖引入（运行于 Electron 主进程隔离清洗）** |
| 🟢 绿灯 | [`bilalgursen/liquid-glass`](https://github.com/bilalgursen/liquid-glass) | **MIT** | 核心 WebGL2 物理折射控件库（顶栏/动作按钮/滑动解锁/迷你浮窗） | **直接组件引入与按需微调**（保留 MIT 声明） |
| 🟢 绿灯 | [`TauricResearch/TradingAgents`](https://github.com/TauricResearch/TradingAgents) | **Apache-2.0** | 可选「AI 研判台」的多角色对抗辩论与裁判裁决范式 | **借鉴其对抗辩论编排范式至可选多方研判** |
| 🟢 绿灯 | [`camel-ai/oasis`](https://github.com/camel-ai/oasis) | **Apache-2.0** | 群体动力学方法论参考（R10 趋势推演为净室 TypeScript 重写，未拷贝源码） | **仅借鉴概念；如需引入须重新评估协议与实现边界** |
| 🟢 绿灯 | [`TradingView/lightweight-charts`](https://github.com/tradingview/lightweight-charts) | **Apache-2.0** | 事件 24h 升温曲线与趋势图表参考 | **直接前端依赖或 SVG 轻量组件替代** |
| 🟢 绿灯 | [`getzep/graphiti`](https://github.com/getzep/graphiti) | **Apache-2.0** | 时序演化数据模型思路 | **仅借鉴时序快照数据结构存于 SQLite** |
| 🟡 黄灯 | [`RSSNext/Folo`](https://github.com/RSSNext/Folo) | **AGPL-3.0** | 亮色现代桌面阅读器三栏排版韵律、命令面板与阅读体验标杆 | **仅作视觉与 UX 启发，严禁拷贝源码** |
| 🟡 黄灯 | [`DIYgod/RSSHub`](https://github.com/DIYgod/RSSHub) | **AGPL-3.0** | 万能 RSS 扩展信源生态（含外部 X 源可选接入） | **绝不捆绑！仅允许用户在设置里填自己搭建的外部 RSSHub 实例 URL** |
| 🟡 黄灯 | [`666ghj/MiroFish`](https://github.com/666ghj/MiroFish) | **AGPL-3.0** | 群体推演交互启发（暂冻结） | **仅借鉴产品思路，严禁拷贝源码** |
| 🟡 黄灯 | [`666ghj/BettaFish`](https://github.com/666ghj/BettaFish) | **GPL-2.0** | 多维度研判分析启发 | **仅借鉴分析维度思路，严禁拷贝源码** |
| 🟡 黄灯 | [`sansan0/TrendRadar`](https://github.com/sansan0/TrendRadar) | **GPL-3.0** | 多平台关键词过滤与热点权重筛选启发 | **仅借鉴评分维度思路，严禁拷贝源码** |
| 🔴 红灯 | `NanmiCoder/MediaCrawler` | 已永久停更删库 | 原部分社交平台爬虫项目 | **永久禁用：存在合规与停更风险，严禁以任何形式接入** |

---

## 3. 免费信源合规与平台边界核查表

1. **只采公开匿名接口、公开热榜与官方 RSS/Atom**：
   * 国内一期候选源（财联社、B站、知乎、微博热搜、百度、头条、澎湃、抖音、华尔街见闻、36氪、IT之家、少数派、掘金）与海外二期源（Hacker News、Reddit、GitHub Trending、Product Hunt、官方媒体 RSS）**必须先通过只读实网探针确认匿名合法可达**。
2. **登录墙与强风控平台硬边界**：
   * **微博**：仅采集公开热搜榜单与公开导语，**严禁内置任何破解登录墙抓正文/评论的爬虫**；站内点击引导跳转外部浏览器看原帖。
   * **X (Twitter)**：官方免费读接口已关闭且强反爬，**严禁内置绕过反爬脚本**；明确仅支持用户自填外部 RSSHub 地址或全局快捷键 `Ctrl/Cmd+Shift+G` 手动导入单条内容。
3. **新增上游依赖或适配器 PR 核对清单**：
   * **License 检查**：只允许 `MIT`、`Apache-2.0`、`BSD-2/3-Clause`、`ISC` 或 `MPL-2.0`；发现 `GPL`、`AGPL`、`SSPL` 一律拒绝打包。
   * **归属致谢**：直接整合或引入的宽松协议包，在发布前统一收入 `THIRD_PARTY_NOTICES.md` 与致谢栏。
   * **单点降级**：任意外部热榜接口、外部 RSSHub 实例、代理或本地 Ollama 不可用时，GlassNews 主流程必须单源隔离降级并展示清晰状态，绝不得崩溃。
