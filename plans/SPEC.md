# 冻结规范与禁忌（SPEC）

> 本文件只写核心目标、黄金样板、硬禁忌与验收底线；方案确认后保持稳定，不写入阶段流水账。

## 目标与受众水准

- **给谁看 / 给谁用**：面向全球 GitHub 开源受众（中英双语），服务关注全网热点、跨平台舆论温差与事件演化推演的开发者、研究员、独立创作者与分析者。
- **风格与产品基线**：
  - **100% Local-First + BYOK**：零注册、零官方云端服务器，全量历史与账本落盘本地，支持 OpenAI 兼容 API 与本地 Ollama，并支持双档独立路由不同模型。
  - **亮色现代杂志桌面应用**：借鉴 `RSSNext/Folo` 的三栏/阅读排版韵律 + Apple News/Craft 的克制留白 + `bilalgursen/liquid-glass` 的 WebGL2 物理折射交互控件。
  - **MIT 协议开源保洁**：只整合 MIT / Apache-2.0 宽松协议底座，严格隔离 GPL/AGPL 源码与违规爬虫。

## 唯一黄金样板（Milestone 1）

- **已验收样板路径**：`TBD - 下阶段先完成 Milestone 1（全 4 视图亮色可交互 UI 原型）并经人工点按验收`
- **样板范围定义**：基于 [docs/system-architecture.md](../docs/system-architecture.md) 约定的 JSON 契约 Mock 数据，在桌面应用前端中完整跑通 **「热点脉搏 (Pulse) / 红蓝圆桌 (Debate) / 群体沙盒 (Swarm) / 复盘账本 (Ledger)」** 4 个视图及全局快捷玻璃浮窗交互态，且真实接入 `bilalgursen/liquid-glass` 控件。

## 硬禁忌与反例清单（Negative Examples）

1. **禁止黑漆漆赛博风与暗黑分心**：严禁任何「黑底荧光绿/赛博战情室/密集高频交易黑屏」视觉方案；v1 明确**不做暗黑模式**，禁止分心开发主题切换。
2. **禁止滥用 WebGL 折射导致掉帧与阅读发糊**：严禁把大量滚动新闻卡全部套上 WebGL2 `liquid-glass`；`liquid-glass` 仅允许用于顶栏 `GlassTabs`、关键触发 `GlassActionButton`、`GlassSlideToConfirm` 与精选悬浮控件。所有外部图片必须经本地代理转发，严禁跨域图片污染 WebGL2 画布。
3. **禁止无出处 AI 瞎编**：红蓝圆桌与群体沙盒的所有现实事实锚点必须绑定 `SourceItem` ID 与可点击原帖 URL；合成模拟角色发言必须显式标记为「推演假设 / 虚拟角色」，严禁与真实新闻混为一谈。
4. **禁止 GPL/AGPL 源码污染与高危爬虫**：严禁向 `GlassNews` 仓库拷贝 `MiroFish`、`BettaFish`、`TrendRadar`、`Folo`、`RSSHub` 的源码（仅允许借鉴概念或由用户自行填外部 HTTP/RSS 地址）；严禁引入已永久停更删库的 `NanmiCoder/MediaCrawler`。
5. **禁止云端账号与静默外传**：严禁加入强制登录、官方云端托管同步或未经用户触发外传 API Key 与本地数据的逻辑。
6. **禁止跳过黄金样板直接铺后端**：未完成 Milestone 1 全 4 视图亮色 UI 原型并获人工验收前，禁止大面积编写采集器或群体仿真业务代码。

## 验收底线

- **Phase 0（Docs-First）算通过**：
  - 目录符合工作台三层规范，`plans/` 顶层仅 `SPEC.md` 与 `CURRENT.md`，`sweep-workbench.ps1` 巡检零告警；
  - 双语 README、`LICENSE`（MIT）、`.gitignore`、`AGENTS.md` 与 `docs/` 5 份深度文档齐备，前后端语言无关数据契约、上游协议防火墙与 Milestone 1 样板标准清晰可执行。
- **Milestone 1（黄金样板）算通过**：
  - 4 个视图 + 跨平台/中外温差对照面板 + 快捷投喂浮窗 + 导出预览交互全部可点按流转；
  - `bilalgursen/liquid-glass` 在真实桌面壳内稳定渲染、支持降级且常规交互流畅（目标 60fps）；
  - 经用户实际打开界面审阅后明确点头。
- **绝不算通过**：
  - 出现黑底赛博风格、整页满屏玻璃掉帧或跨域 Canvas 报错；
  - 仓库混入 GPL/AGPL 代码或无出处纯编造 Mock 文本；
  - `plans/` 顶层出现第 3 份文档导致工作台巡检失败。
