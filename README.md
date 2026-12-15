# GlassNews

> **零注册、零 API Key 开箱即可免费获取全网实时热点与新闻的亮色数字杂志桌面应用：用 `65/35` 头版专题精读与干净本地正文阅读器看清每日热点，并在你需要深入思考时按需唤起可选的本地 AI 研判。**

English README: [README.en.md](README.en.md)

## 项目定位（Zero-AI First）

大多数开源热点工具要么把十几个榜单粗暴平铺成拥挤列表，要么强迫用户先配好大模型 API Key 才能聚合、摘要和阅读。**GlassNews** 回归最纯粹的信息工具初心——面向全球开源（MIT）、**100% Local-First + Zero-AI First**：

- **开箱免费刷全网实时热点**：不填任何 API Key、不登录账号、不手动贴一条 RSS，打开桌面端即可自动拉取公开热榜与快讯并落盘本地 SQLite；支持零 AI 本地同题聚合、8 档分类（含独立「AI 圈」与体育）、跨视图已读状态与 `J/K/O/S` 键盘刷流、`Ctrl+K` 全文搜索与关键词屏蔽/关心词置顶。
- **亮色编辑大报 × 克制液态玻璃**：延续左 `220/56px` 可折叠导航边栏 + `44px` 融合无边框顶栏 + 全站统一的 `65% / 35%` 纵向细线中轴 + 4 套矿石纸面；物理折射控件（[bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass)）克制地落在核心交互点（单视口 `≤ 8` 宿主），阅读纸面始终保持清爽哑光。
- **内置干净本地正文阅读 + 一键原文**：点击热点或频道新闻，既可在 `65%` 纸面直接阅读由本地 Readability 清洗的无广告正文（支持离线秒开），也能随时一键在外部浏览器打开原网页。
- **双网络模式切换（国内直连优先 → 全球全源）**：先打稳「纯国内直连」默认源包 100% 稳定可用，再提供显式切换的「全球全源」模式；跨语种事件自动点亮「中外温差 / 双语对照」。
- **按需可选的 AI 研判台**：日常刷热点绝不被 AI 打扰；当你遇到值得深挖的事件时，可一键带真实信源进入「AI 研判台」，用自己的 OpenAI 兼容 API 或本地 Ollama 跑 5 视角多方研判，并把可证伪判断记入预测复盘。

## 方案 B `4+1` 核心视图

| 模块 | 核心职责 | 关键体验（前 4 项零 AI 可用） |
| :--- | :--- | :--- |
| **1. 实时热点** *(默认首页)* | 65% 头版专题精读 + 35% 实时热点流 | 零 AI 多源同题聚合、自适应多源视角对照（全球模式自动点亮中外温差）、一键真刷新与定时同步、关键词屏蔽/置顶 |
| **2. 平台与频道** | 报摊总览、35% 单源列表与 65% 本地正文阅读 | 置顶常用频道，通过预览标题直达精读，支持单源刷新与 RSS |
| **3. GitHub 开源** | 榜单、仓库搜索与站内精读 | 免费双语 README、Releases、本地 Star 快照与新版本提醒 |
| **4. 关注与收藏** | 持续追踪变化与稍后读 | 议题关注生命周期、前后快照变化日志与文章收藏队列 |
| **5. AI 研判台** *(按需可选)* | 收拢多方研判与预测复盘 | 5 视角带 `[S#]` 原帖引用的多方对抗讨论与 45° 校准曲线预测复盘 |
| **桌面高频工作流** | 全局快捕与双格式导出 | `Ctrl/Cmd + Shift + G` 全局玻璃浮窗快速导入链接或文本；Canvas 2×/3× DPI 杂志 PNG 海报与 Markdown 导出 |

## GlassNews 做什么 / 明确不做什么

**做什么：**
- 100% 本地运行（Electron 主进程单栈：`TypeScript + node:sqlite + Electron net.fetch`），零 Python 运行时依赖，不上传隐私浏览记录或 API Key。
- 严格遵守 **MIT 协议防火墙**：只整合 MIT / Apache-2.0 / ISC 等宽松协议组件（含 `newsnow` 适配器架构、`@mozilla/readability`、`linkedom`），绝不捆绑 GPL/AGPL 源码或违禁爬虫。
- 严格区分真实新闻与可选 AI 推演：所有 AI 结论必须绑定可点击的真实信源 ID 与原文 URL。

**明确不做什么：**
- 绝不把基础热榜获取、聚合、分类或正文阅读绑死在付费/BYOK AI 上；不在生产环境用写死假新闻冒充实时热点。
- 不做黑漆漆的霓虹赛博战情室，v1 也不做暗黑模式。
- 不做云端账号、强制登录、后台遥测，也不编写绕过微博、X (Twitter) 登录墙的侵入式爬虫。

## 系统架构概览

```mermaid
flowchart TD
    subgraph Desktop["GlassNews 桌面端 (Electron + 亮色大报 + 方案 B 4+1 视图)"]
        V1["1. 实时热点 - 65% 头版精读 + 35% 实时流"]
        V2["2. 平台与频道 - 35% 分平台榜单 + 65% 本地正文阅读"]
        V3["3. GitHub 开源 - 榜单、仓库精读与本地追踪"]
        V4["4. 关注与收藏 - 追踪变化 + 稍后读"]
        V5["5. AI 研判台 (按需可选) - 多方研判 + 预测复盘"]
    end

    subgraph Engine["Electron 主进程单栈 (TypeScript + node:sqlite + Electron net.fetch)"]
        NET["双网络模式路由 (纯国内直连 ↔ 全球全源)"]
        ADP["MIT newsnow 风格免费热榜/RSS 适配器 (单源隔离容错)"]
        CLU["零 AI 同题聚类 + 8 档分类 + 关键词屏蔽/置顶"]
        RDR["本地正文阅读引擎 (@mozilla/readability + linkedom + 图片代理)"]
        DB["本地 SQLite (WAL) 持久化与全文检索"]
        BYOK["按需可选 BYOK / Ollama 路由 (safeStorage 加密)"]
    end

    Desktop --> Engine
    NET --> ADP --> CLU --> DB
    ADP --> RDR --> DB
    V5 -.-> BYOK -.-> DB
```

## 本地运行与开发命令

```bash
pnpm install
pnpm dev            # 启动 Electron 桌面窗口
pnpm typecheck      # TypeScript 类型检查
pnpm build          # 构建 main / preload / renderer
pnpm test           # 运行 Vitest 单元测试
pnpm verify:desktop # R6 实窗回归验收
pnpm verify:r7      # R7 桌面化/更新/已读/单实例实窗验收
pnpm verify:r9      # 信源、聚类、阅读和双尺寸光学回归
pnpm verify:r10     # 隔离回环推演回归
pnpm verify:r11     # 数据、性能与 Playwright 桌面回归，先运行 build
pnpm package:win    # 构建 Windows NSIS 安装包与 Portable 便携版
```

## 当前状态与文档索引

Stage R11 在 Windows 本地验证 0.1.0。应用沿用免费热点与本地阅读，研判和推演只按需调用用户配置的服务。SQLite v13 保留个人快照和离线记录。工作台备份 v4 可读取 v1–v3，恢复会替换工作台、合并关联新闻，并先保留回滚副本。备份不含密钥、离线正文和图片。请妥善保管含个人笔记的文件。

当前构建不签名、不发布，未绑定正式更新渠道。请查看[阶段状态](plans/CURRENT.md)和[验收说明](docs/design/r11-quality/acceptance.md)。

- [AGENTS.md](AGENTS.md)：AI 协作冷启动入口、Zero-AI First 红线与 2026-12-14 防偏航教训
- [plans/SPEC.md](plans/SPEC.md)：冻结规范、R1+R2 核心验收样板与硬禁忌清单
- [plans/CURRENT.md](plans/CURRENT.md)：当前阶段状态、锁定决策与下一窗口起手任务
- **[docs/realtime-news-reset-plan.md](docs/realtime-news-reset-plan.md)：现行主施工蓝图（R1–R4 免费实时热点引擎、方案 B 复位与双网络模式）**
- **[docs/DESIGN.md](docs/DESIGN.md)：项目总设计文档**
- [docs/product-spec.md](docs/product-spec.md)：方案 B `4+1` 视图交互、本地正文阅读与双网络模式规格
- [docs/ui-design-system.md](docs/ui-design-system.md)：亮色编辑大报设计系统与 `bilalgursen/liquid-glass` 使用护栏
- [docs/system-architecture.md](docs/system-architecture.md)：Electron TS 单栈、SQLite 数据契约与可选 BYOK 路由
- [docs/upstream-ecosystem.md](docs/upstream-ecosystem.md)：上游开源依赖清单与 MIT 协议防火墙
- [docs/roadmap.md](docs/roadmap.md)：历史基线与 R0–R5 复位路线图

## License

[MIT](LICENSE)
