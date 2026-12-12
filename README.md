# GlassNews

> **把全网中英文碎片热点聚合成一份「通透、克制、像杂志一样好看」的亮色桌面早报，并用红蓝圆桌、群体沙盒与复盘账本看清舆情演化。**

English README: [README.en.md](README.en.md)

## 项目定位

大多数信息监控与舆情看板都做得像黑漆漆的「赛博监控大屏」，或者堆满枯燥的平台热榜列表。**GlassNews** 反向而行——面向全球开源（MIT）、**100% Local-First + BYOK** 的桌面应用：

- **视觉克制且高级**：借鉴现代桌面阅读器（`RSSNext/Folo` 排版韵律）与杂志留白美学，只在悬浮顶栏、主动作按钮与滑动解锁等交互焦点使用基于 WebGL2 的物理折射控件（[bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass)），阅读区保持干净哑光。
- **看懂「同题中外温差」**：不再把微博、知乎、B站、X、Reddit、HN 排成十列让人眼花，而是按事件同题聚类，直观并排对比同一件事在中文互联网与英文互联网的情绪、焦点与立场光谱。
- **双档 AI 推演引擎**：日常点「**红蓝圆桌**」15 秒出带出处的正反方交叉辩论；遇到重大事件滑动解锁「**群体沙盒**」，注入 What-If 假设变量模拟多圈层演化，并能直接采访虚拟角色。
- **拒绝只吹牛不负责**：每次推演自动沉淀可证伪的「时间胶囊预测」，到期自动拉取最新事实跑**复盘验真**，给模型与信源算历史命中率。

## 四大核心视图与 v1 桌面亮点

| 模块 | 核心职责 | 关键交互与亮点 |
| :--- | :--- | :--- |
| **1. 热点脉搏 (Pulse)** | 全网中英信号聚合主页 | 同题聚合成杂志专题卡、**跨平台/中外温差光谱条**、24h 升温微曲线、`GlassActionButton` 一键推演 |
| **2. 红蓝圆桌 (Debate)** | 极速档 15 秒多角色对抗 | 左侧带原帖锚点的事实时间线 + 4~6 位观察员卡片交锋 + 三栏结论卡（共识 / 分歧 / 72h 观察信号） |
| **3. 群体沙盒 (Swarm)** | 深度档群体演化推演 | `GlassSlideToConfirm` 滑动解锁 + What-If 假设胶囊 + 亮色圈层气泡演化 + 虚拟角色对话采访 |
| **4. 复盘账本 (Ledger)** | 事后验真与校准闭环 | 预测时间胶囊自动建档、到期拉取新事实打标（应验 / 部分偏差 / 反转）、复盘笔记沉淀 |
| **v1 桌面专属能力** | 高频工作流增强 | **全局快捷键迷你玻璃浮窗**随时贴入链接/文本开演；**一键导出杂志风 PNG 长图 & Obsidian Markdown 笔记** |

## GlassNews 做什么 / 明确不做什么

**做什么：**
- 100% 本地运行与数据落盘（SQLite），自带 OpenAI 兼容 API Key 或连本地 Ollama，支持为极速档与深度档分别配置不同模型。
- 严格遵守开源协议防火墙：核心保持 MIT 开源，仅复用/魔改 MIT 与 Apache-2.0 上游，绝不捆绑 GPL/AGPL 源码或已停更的高风险爬虫。
- 所有核心分析结论强制绑定真实信源引用，清晰区分「事实信源」与「AI 推演假设」。

**明确不做什么：**
- 不做黑漆漆的霓虹赛博战情室，v1 也不分心做暗黑模式。
- 不做云端账号体系、强制登录或后台遥测，不托管或中转用户 API Key。
- 不把全屏滚动新闻列表做成高耗能 WebGL 玻璃特效，避免 GPU 掉帧与阅读干扰。
- 不做「只管预测不管售后」的空洞 AI 摘要。

## 系统架构概览

```mermaid
flowchart TD
    subgraph Desktop["GlassNews 桌面端 (亮色杂志风 + Liquid Glass 悬浮控制层)"]
        V1["热点脉搏 (Pulse) - 中英同题聚合与温差光谱"]
        V2["红蓝圆桌 (Debate) - 极速档 15s 多角色带出处交锋"]
        V3["群体沙盒 (Swarm) - 深度档滑动解锁与 What-If 演化"]
        V4["复盘账本 (Ledger) - 预测时间胶囊与到期自动验真"]
        QC["全局快捷键玻璃浮窗 - 随时粘贴链接或文本投入推演"]
        EX["杂志长图与 Markdown 导出 - 兼容 Obsidian 归档"]
    end

    subgraph Contract["语言无关本地 API 与 IPC 契约层 (Milestone 1 由 Mock 驱动)"]
        API["统一 JSON Schema 契约 + 本地图片代理 (规避 WebGL CORS 污染)"]
    end

    subgraph Engine["本地后端引擎层 (语言待定: Python / Node / Go)"]
        COL["合规多源采集器 - 参考 newsnow (MIT) + 可选外部 RSSHub"]
        CLU["跨语种同题聚类与中外温差计算"]
        DUAL["双档 AI 推演编排器 (BYOK + Ollama) - 极速圆桌 + 深度沙盒"]
        MEM["本地 SQLite 与时序实体演化记录"]
    end

    Desktop --> Contract
    Contract --> Engine
```

## 文档索引

当前项目处于 **Phase 0（Docs-First 蓝图与契约期）**，完整工程文档如下：

- [AGENTS.md](AGENTS.md)：AI Agent 协作边界、冷启动入口与合规红线
- [plans/SPEC.md](plans/SPEC.md)：冻结规范（目标受众、Milestone 1 黄金样板、硬禁忌清单、验收底线）
- [plans/CURRENT.md](plans/CURRENT.md)：当前阶段状态、已核验环境事实与下阶段续接点
- **[docs/DESIGN.md](docs/DESIGN.md)：一站式项目总设计文档（项目全景、参考仓库台账、产品/视觉/技术架构与路线图）**
- [docs/product-spec.md](docs/product-spec.md)：4 大视图、v1 桌面亮点与远期 Backlog 详细规格
- [docs/ui-design-system.md](docs/ui-design-system.md)：亮色杂志风设计系统与 `bilalgursen/liquid-glass` 使用/性能/CORS 规范
- [docs/system-architecture.md](docs/system-architecture.md)：Local-First + BYOK 架构、核心 JSON 数据契约与桌面/后端栈选型对比
- [docs/upstream-ecosystem.md](docs/upstream-ecosystem.md)：上游开源军火库与 MIT/Apache vs GPL/AGPL 协议防火墙
- [docs/roadmap.md](docs/roadmap.md)：Phase 0 至 Milestone 5 的渐进开发路线图

## 当前状态与下一步

- **Phase 0（已完成）**：建立项目治理规范、双语 README、冻结 `SPEC` 与全套深度架构/契约/合规文档。
- **Milestone 1（下一站 / 黄金样板）**：拍板桌面壳后，基于 [docs/system-architecture.md](docs/system-architecture.md) 中的 JSON 数据契约，完成**全 4 视图亮色可交互 UI 原型**（Mock 数据驱动 + 真实 `bilalgursen/liquid-glass` 物理控件），通过手感与视觉验收后再接入真实后端与 AI 引擎。

## License

[MIT](LICENSE)
