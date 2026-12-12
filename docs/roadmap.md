# GlassNews 分阶段演进路线图（Roadmap）

> 坚持「黄金样板先过关、再铺真实引擎」原则，避免一边改后端采集一边重构前端审美导致烂尾。

## 总览路线

```mermaid
flowchart LR
    P0["Phase 0: Docs-First 骨架与契约 (已完成)"] --> M1["Milestone 1: 全4视图亮色 UI 原型 (黄金样板)"]
    M1 --> M2["Milestone 2: 合规中英信源与中外温差雷达"]
    M2 --> M3["Milestone 3: BYOK 极速红蓝圆桌与快捷键浮窗"]
    M3 --> M4["Milestone 4: 深度群体沙盒、复盘账本与导出"]
    M4 --> M5["Milestone 5: 开源首发打磨与 v1.5+ 生态"]
```

---

## Phase 0：Docs-First 蓝图与项目开垦（当前已完成）

* **目标**：确立产品方向、亮色视觉基准、协议防火墙与前后端语言无关数据契约，搭建标准项目骨架。
* **核心产出**：`AGENTS.md`、`README.md` / `README.en.md`、`LICENSE`（MIT）、`.gitignore`、`plans/SPEC.md`、`plans/CURRENT.md` 及 `docs/` 下 5 份设计文档，完成总工作台台账登记与健康巡检。

---

## Milestone 1：唯一黄金样板 — 全 4 视图亮色可交互 UI 原型（下一站）

* **进入前提**：Phase 0 文档收口；首先基于 [docs/system-architecture.md](system-architecture.md) 拍板桌面壳（推荐 **Electron** 以获得零 Rust 编译链与跨端一致 WebGL2 折射体验，或按需选 Tauri 2）。
* **核心交付物**：
  1. React 19 + TypeScript + Tailwind CSS v4 + Vite 前端工程就绪；
  2. 真实集成 `bilalgursen/liquid-glass`，完成顶栏 `GlassTabs`、卡片 `GlassActionButton`、沙盒 `GlassSlideToConfirm`、悬浮控制按钮，并实测 `data-liquid-glass="fallback"`；
  3. 编写高度贴近真实双语热点的高质量 Mock Fixtures（覆盖至少 6 个真实感中英双语事件、温差光谱、多轮圆桌对话、时间步沙盒快照与复盘账本胶囊）；
  4. 完整可交互走通 **Pulse / Debate / Swarm / Ledger** 4 大主视图 + **中外温差对照抽屉** + **快捷投喂玻璃浮窗交互态** + **杂志长图预览/导出交互态**。
* **退出门禁（验收标准）**：
  * 人工实际打开桌面窗口点按 4 个视图无死链、无白屏、常规滚动流畅；
  * 严守亮色杂志风，无任何黑漆漆赛博元素；
  * 用户明确点头确认「外观、留白与交互手感已到位」。

---

## Milestone 2：真实信号雷达与中外温差计算

* **进入前提**：Milestone 1 黄金样板获用户点头；拍板本地后端语言（Python + `uv` 或 Node/TS）。
* **核心交付物**：
  1. 合规采集器首期接入 **4~6 个高价值中英文公开数据源**（如知乎/微博/B站/财经快讯 + Hacker News/Reddit/公开 RSS + 用户自填外部 RSSHub URL）；
  2. 本地 SQLite（WAL）持久化存储 + 本地图片缓存代理（`/api/proxy/image` 解决 WebGL2 CORS 问题）；
  3. 基于轻模型的跨语种同题聚类与「CN vs EN 情绪温度差」自动计算管道；
  4. 用真实后端接口无缝替换 Milestone 1 Pulse 视图的 Mock 数据源。

---

## Milestone 3：BYOK 极速红蓝圆桌 + 全局快捷键浮窗

* **核心交付物**：
  1. 本地 BYOK 设置面板（支持多组 OpenAI 兼容 API Key 与本地 Ollama 探测，支持为 4 个模型槽位分别指派模型）；
  2. 流式 **极速红蓝圆桌引擎**（15 秒左右完成 4~6 位观察员交锋与三栏结论，并强制校验每条 `citedSourceIds` 必须真实存在于 `TopicCluster.sources` 中）；
  3. 桌面端注册全局快捷键，随时唤起独立「迷你玻璃投喂浮窗」，粘贴链接或文本后自动抓取正文并直接拉起圆桌研判。

---

## Milestone 4：深度群体沙盒、复盘账本与一键导出

* **核心交付物**：
  1. 围绕 Apache-2.0 的 `camel-ai/oasis` 思路构建轻量化、可随时中止的本地**群体沙盒引擎**（支持 `What-If` 变量注入、时间步快照存储、点击虚拟角色实时采访）；
  2. 集成 Token 预估与硬熔断机制；
  3. **复盘账本**完整闭环：自动从 Debate/Swarm 抽取可证伪预测胶囊，支持到期后自动/手动抓新事实做对比验真与历史准确率统计；
  4. **一键导出**：高 DPI 杂志风 PNG 长图导出 + Obsidian 兼容 Markdown 笔记导出。

---

## Milestone 5：全球开源首发与 v1.5+ 生态演进

* **核心交付物**：
  1. 跨平台桌面安装器打包（Windows / macOS / Linux）；
  2. 30 秒高质感双语 Demo GIF/视频、贡献指南（含协议防火墙核对表）与 `THIRD_PARTY_NOTICES.md`；
  3. **v1.5+ 社区生态扩展**：可插拔 `pack.yaml` 领域剧本包（AI 开源雷达 / 宏观金融 / 跨境竞品监听）、系统托盘静默异动提醒、本地 MCP Server 接口输出。
