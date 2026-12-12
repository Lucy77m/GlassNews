# 当前阶段计划与状态（CURRENT）

> 更新日期：2026-12-12

## 当前阶段目标

- **Phase 0（Docs-First 开垦）**：按工作台标准初始化 `<repo-root>` 项目骨架、治理规则、双语 README 与全套深度架构/UI/契约/合规文档，并完成台账登记与健康巡检，为下阶段 **Milestone 1（全 4 视图亮色可交互 UI 原型）** 扫清一切边界争议。

## 本阶段范围与不做项

- **本阶段要做**：
  - 初始化 `<repo-root>` 标准目录与本地 Git 仓库，登记到 `<agent-workbench>\PROJECTS.md`；
  - 写全 `AGENTS.md`、`LICENSE`（MIT）、`.gitignore`、中英双语 `README`、`plans/SPEC.md`、`plans/CURRENT.md`；
  - 编写 `docs/` 下 5 份深度文档（产品规格、亮色 UI 与 `liquid-glass` 规范、Local-First+BYOK 架构与 JSON 契约、上游开源协议防火墙、分阶段路线图）。
- **本阶段明确不做**：
  - **暂不锁定后端语言与桌面壳实现**（在 `docs/system-architecture.md` 提供客观对比矩阵，留待 M1/M2 前拍板）；
  - 不安装 npm/pip 依赖，不编写业务代码，不克隆外部上游仓库到本仓库内。

## 进度勾选（Progress）

- [x] 对齐 `SPEC.md` 中的目标、受众、视觉基线与协议防火墙禁忌
- [x] 通过 `new-project.ps1` 初始化 `<repo-root>` 并登记到 `PROJECTS.md`
- [x] 完成根治理文件、双语 README 与 `docs/` 5 份深度设计文档并提交 Git
- [x] 通过 `sweep-workbench.ps1` 与跨文档链接校验
- [ ] Milestone 1：拍板桌面壳并完成全 4 视图亮色可交互 UI 原型（黄金样板）
- [ ] Milestone 1 人工视觉与 `liquid-glass` 手感验收

## 踩坑与发现（Findings）

- **本机工具链现状（2026-12-12 实测）**：已安装 `git`、`node`、`npm`、`pnpm`、`python`、`uv`、`pwsh`；**`rustc` 与 `cargo` 当前缺失**（若 M1 选择 Tauri 2，需额外安装 Rust 工具链与 MSVC Build Tools；若选 Electron 则可零障碍直接启动）。
- **`bilalgursen/liquid-glass` 技术核查**：MIT 协议，基于 React 19 + Tailwind CSS v4 + 单上下文 WebGL2 SDF 折射与弹簧物理；静止时自动暂停渲染，不支持 WebGL2 时降级为 `data-liquid-glass="fallback"` CSS 样式；对背景中的跨域图片敏感，必须配套本地图片代理以防 WebGL2 Canvas 污染。
- **上游协议核查与避雷**：
  - 宽松可整合（MIT / Apache-2.0）：`bilalgursen/liquid-glass` (MIT)、`ourongxing/newsnow` (MIT)、`TauricResearch/TradingAgents` (Apache-2.0)、`camel-ai/oasis` (Apache-2.0)、`TradingView/lightweight-charts` (Apache-2.0)、`xyflow/xyflow` (MIT)、`getzep/graphiti` (Apache-2.0)。
  - 强传染严格隔离（GPL / AGPL）：`666ghj/MiroFish` (AGPL-3.0)、`666ghj/BettaFish` (GPL-2.0)、`sansan0/TrendRadar` (GPL-3.0)、`RSSNext/Folo` (AGPL-3.0)、`DIYgod/RSSHub` (AGPL-3.0)——绝不拷入其源码。
  - 已封禁避雷：`NanmiCoder/MediaCrawler` 因合规问题已永久停更删库。

## 关键决策与验证证据（Decisions & Verification）

- **已拍板决策（7 项 `/grill-me` 对齐结果）**：
  1. 中英双语混合信源 + 面向全球开源，主打「同题跨平台 / 中外温差对照」；
  2. 本次仅做 Docs-First 骨架与详尽文档，暂不锁后端语言与写代码；
  3. MIT 主协议 + 宽松底座干净整合（严格隔离 GPL/AGPL 源码）；
  4. Milestone 1 采用「全 4 视图亮色 UI 原型先行」（契约化 Mock 数据 + 真实 `liquid-glass`）；
  5. 100% Local-First + BYOK（OpenAI 兼容 + Ollama，极速档与深度档独立路由模型）；
  6. 死磕极致亮色现代杂志风，v1 不做暗黑模式；
  7. v1 纳入 3 大亮点：跨平台/中外温差对照、全局快捷键玻璃浮窗投喂、一键导出杂志风 PNG 长图 & Markdown/Obsidian 笔记（托盘静默弹窗与本地 MCP Server 归入 v1.5+ Backlog）。
- **最近一次验证**：2026-12-12 实测 `sweep-workbench.ps1` 返回 `[OK] GlassNews | plans 顶层文件数: 2`；10 份 Markdown 共 30 处相对链接全部解析有效。

## 下个窗口续接一句话（Next Handoff）

- 如果现在开新窗口进入 Milestone 1，第一步直接：审阅 `docs/system-architecture.md` 的桌面壳对比表拍板 `Electron` 还是 `Tauri 2`，并参照 `docs/ui-design-system.md` 与 `docs/system-architecture.md` 的 JSON 契约初始化全 4 视图亮色 UI 原型工程。
