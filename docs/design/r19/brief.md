# Stage R19 设计简报（Brief）：创作者与研究者工作台

> 版本：`v0.1.1` 本地开发态（零发布） · 基准提交：`d0bbfb9`（Stage R18 收官）

## 1. 背景与目标

在 Stage R17（每日头版、报道版本差异与时间诚实）与 Stage R18（信息溯源、相似转载折叠与风声传闻观察室）打稳事实与溯源底座后，Stage R19 聚焦**从「读完新闻」到「可核对地创作与研究」的最后一公里**，严格遵循 **Zero-AI First** 原则：

1. **多素材持久化选题单（Dossiers）**：将事件（Topic）、收藏文章（Saved）、划词高亮（Highlight）与手动笔记（Note）汇总进本地持久化选题单，并纳入防自动清理与防重聚类保护、兼容 Backup v4。
2. **零 AI 优先的三平台创作流**：无需任何 API Key，直接基于真实证据包导出公众号（结构化大纲 + 外链自动转文末脚注的安全内联 HTML 富文本复制）、B 站（开场钩子 + 口播/画面双栏分镜 + 章节时间戳）与小红书（3 组克制标题 + 短句正文 + 纯 2D Canvas `1080×1440` 编辑大报风多页 PNG 图卡）。
3. **研究者学术引用与本地笔记生态**：内置 CSL-JSON（Zotero/Pandoc）、BibTeX、RIS、GB/T 7714-2015 与 APA 7 导出（严守 R17 时间诚实铁律，未知时间绝不伪造出版年份）；扩展 Obsidian/Markdown Vault 落盘 `Dossiers/`；新增默认关闭、严格本机回环限定的思源笔记（SiYuan）直推与 `safeStorage` 凭据隔离。
4. **零 AI 确定性自检 + 可选证据绑定 AI**：开箱即用确定性自检草稿引用标号、无依据数字/日期、传闻免责与未知时间断言风险；可选 BYOK/Ollama 起纲与逐条事实核查严格绑定证据包白名单 ID 并落库 `dossier_drafts`。
5. **Claude / Codex MCP & CLI 深度协同**：扩展至 **33 Tools / 5 Resources / 4 Prompts**，新增 `prompts/list` 与 `prompts/get` 标准协议支持，赋能外部 Agent 直接获取脱敏证据包并按防幻觉规则协同创作。

## 2. 非目标与硬边界

- 不修改 R17/R18 同题聚类引擎与冻结的 600 对聚合集（`tests/fixtures/r17-corpus/aggregation-pairs.json`）。
- 不新增左侧一级导航（守住 `4+1`）与任何 `[data-glass-host]`。
- 零新增 npm 依赖，严守 MIT 防火墙；`src/mobile/` 继续冻结；严格零发布（不 push / 不 tag / 不建 Release）。
