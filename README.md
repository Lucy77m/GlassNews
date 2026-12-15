# GlassNews

> **零注册、零 API Key、100% 本地优先（Local-First）的亮色编辑大报桌面阅读器：免费刷全网实时热点，65/35 头版专题与干净本地正文精读；需要深挖时再按需唤起可选 AI 研判与趋势推演。**

[English README](README.en.md) · [MIT License](LICENSE) · [变更日志](CHANGELOG.md) · [安全与隐私](SECURITY.md)

## 界面截图（1440×900 实窗）

![实时热点 65/35 头版精读](docs/assets/screenshot-realtime.png)

| 平台与频道 · 报摊总览 | 单源精读 · 内置本地正文与免费直译 |
| :---: | :---: |
| ![频道报摊总览](docs/assets/screenshot-channels.png) | ![本地正文精读](docs/assets/screenshot-reader.png) |

## 项目定位（Zero-AI First）

**GlassNews** 把基础新闻获取、聚合、分类与阅读做成完全免费且不依赖任何大模型的主链路，把 AI 严格收口为按需增强层：

- **开箱免费刷真热点**：零配置启动自动拉取「纯国内直连」默认公开源并落盘本地 SQLite；支持零 AI 同题聚类、**8 档分类**（含独立「AI 圈」跨板块聚合与独立「体育」）、一键真刷新、骨架屏与离线诚实空态、关键词屏蔽/关心词置顶。
- **亮色编辑大报 × 克制液态玻璃**：`220/56px` 折叠侧栏 + `44px` 无边框融合顶栏 + 全站统一 `65% / 35%` 纵向细线中轴 + 4 套矿石纸面；物理折射控件（[bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass)）严格限制在焦点控件，单视口活跃 `[data-glass-host] ≤ 8`，稳定后静止与非玻璃区移鼠 WebGL2 绘制 = 0。
- **三层站内阅读 + 默认免 Key 免费直译**：纯净阅读增强（`@mozilla/readability` + `linkedom` 输出受控 `ArticleBlock[]`）→ 富媒体卡片与热搜关联全文 → 受控单实例 `WebContentsView` 原貌网页模式（独立 `persist:reader-web` 沙箱分区）；外文内容默认走免 Key 多路免费直译，可手动切换 AI 精译重译。
- **双网络模式**：默认「纯国内直连」稳定可用，显式切换「全球全源」叠加海外公开源并自动点亮中外温差/双语对照。
- **GitHub 开源专栏**：零登录、零 Key 的 Trending 榜单、仓库搜索、受控 README 精读、Releases 与本地 Star 快照追踪。
- **个人工作台**：关注追踪与变化日志、今日晨报、三色高亮批注、离线快照、本地笔记库直写、`Ctrl+K` FTS5 全库检索、`J/K/O/S` 键盘刷流、`Ctrl/Cmd+Shift+G` 独立快捕窗、PNG/Markdown 导出、单文件工作台备份 **v4**。
- **按需可选 AI 增强**：多方研判（5 视角带 `[S#]` 原帖引用）、趋势推演 Swarm（群体动力学、真实 Token 预算与中止、反事实分叉、模拟群体访谈）、预测复盘；密钥仅通过系统 `safeStorage` 本地加密存储，零遥测、零云账号。

## 方案 B `4+1` 核心视图

| 模块 | 核心职责 | 关键体验（前 4 项零 AI 可用） |
| :--- | :--- | :--- |
| **1. 实时热点** *(默认首页)* | 65% 头版专题精读 + 35% 实时流 | 零 AI 同题聚合、自适应多源对照、一键真刷新、骨架屏与离线诚实空态、关键词过滤 |
| **2. 平台与频道** | 报摊总览卡片墙 ↔ 单源列表 + 本地正文精读 | 置顶常用频道、单源/RSS 刷新、65% 干净正文阅读器与原貌网页模式 |
| **3. GitHub 开源** | 榜单、搜索、README 与 Releases | 零登录免费双语速览、本地 Star 快照与版本追踪 |
| **4. 关注与收藏** | 追踪变化 + 个人沉淀 | 关注生命周期、变化日志、今日晨报、三色高亮批注、离线快照、收藏稍后读 |
| **5. AI 研判台** *(按需可选)* | 多方研判 / 趋势推演 / 预测复盘 | 5 视角 `[S#]` 引用研判、群体动力学趋势推演与分叉、45° 校准曲线复盘 |
| **桌面工具** | 高频工作流 | `Ctrl/Cmd+Shift+G` 全局快捕（失败可重试不丢输入）、`Ctrl+K` 全库检索、2×/3× DPI 海报与 Markdown 导出 |

## 系统架构概览

```mermaid
flowchart TD
    subgraph Desktop["GlassNews 桌面端 (Electron + React 19 + Tailwind v4)"]
        V1["实时热点 - 65% 头版 + 35% 实时流"]
        V2["平台与频道 - 报摊总览 / 单源精读"]
        V3["GitHub 开源 - 榜单、搜索与精读"]
        V4["关注与收藏 - 晨报 / 高亮 / 离线 / 备份"]
        V5["AI 研判台 (可选) - 多方研判 / Swarm / 复盘"]
    end

    subgraph Engine["Electron 主进程单栈 (TypeScript + node:sqlite + Electron net.fetch)"]
        NET["双网络模式路由 (纯国内直连 ↔ 全球全源)"]
        ADP["免费公开源适配器 (单源隔离 / 冷却 / 健康遥测)"]
        CLU["零 AI 同题聚类 + 8 档分类 + 关键词过滤"]
        RDR["三层阅读 (@mozilla/readability + linkedom + WebContentsView)"]
        DB["本地 SQLite WAL (schema v13) + FTS5 混合检索"]
        BYOK["按需可选 BYOK / Ollama 路由 (safeStorage 加密)"]
    end

    Desktop --> Engine
    NET --> ADP --> CLU --> DB
    ADP --> RDR --> DB
    V5 -.-> BYOK -.-> DB
```

## 本地运行与验收命令

```bash
pnpm install
pnpm dev                 # 启动 Electron 桌面窗口
pnpm typecheck           # TypeScript 双工程检查
pnpm build               # 构建 main / preload / renderer
pnpm test                # Vitest 单元测试
pnpm test:e2e            # Playwright 隔离桌面 E2E
pnpm verify:r11          # R11 数据/性能/迁移单测与独立桌面 E2E（先 build）
pnpm verify:desktop      # 真实 Electron 窗口综合回归
pnpm verify:r7           # 桌面化 / 更新 / 已读 / 单实例验收
pnpm verify:r9           # 信源、聚类、阅读与双尺寸光学回归
pnpm verify:r10          # Swarm 推演回环回归
pnpm probe:sources       # 信源实网只读探针（--json 输出）
pnpm package:win         # 输出 Windows NSIS 与 Portable 到 release/
pnpm verify:r11:portable # 便携版隔离运行验收（默认读 release/）
```

> 真实 Electron 验收脚本必须**顺序执行**，避免多个窗口争抢焦点。仓库里的验收包与截图产物位于本地忽略目录 `artifacts/`，最终发布构建输出位于 `release/`。

## 当前状态（v0.1.0）

- 应用版本保持 **`0.1.0`**；SQLite **schema v13**；工作台备份 **v4**（兼容读取 v1–v3，不包含密钥、Cookie、离线正文与图片，恢复前自动保留回滚副本）。
- Stage R12 完成 Windows 任务栏 AUMID 图标根治与便携版壳层加固（便携版禁用开机自启、失效 `%TEMP%` 快捷方式自愈）、R11 同步计数/访谈取消/快捕重试/预取收敛修复、全仓清理与文档刷新。最终实测结果与 `release/` 包 SHA-256 见 [plans/CURRENT.md](plans/CURRENT.md) 与 [CHANGELOG.md](CHANGELOG.md)。
- 本地 Windows 构建未签名、未绑定正式更新渠道、未发布；R13 将统一填入 GitHub 仓库 URL、updater 远端通道与安全反馈链接。`.workbuddy/` 等本地目录与 `src/mobile/` 冻结边界见 [AGENTS.md](AGENTS.md)。

## 文档索引

- [AGENTS.md](AGENTS.md) — 冷启动规范、硬红线与防偏航守则
- [plans/SPEC.md](plans/SPEC.md) — 冻结规范、验收底线与硬禁忌
- [plans/CURRENT.md](plans/CURRENT.md) — 当前阶段状态、实测证据与 R13 待办
- [plans/archive/HISTORY_R0_R11.md](plans/archive/HISTORY_R0_R11.md) — R0–R11 里程碑总归档与源池锁定表
- [docs/DESIGN.md](docs/DESIGN.md) — 项目总设计
- [docs/product-spec.md](docs/product-spec.md) — `4+1` 视图交互与功能边界
- [docs/ui-design-system.md](docs/ui-design-system.md) — 亮色编辑大报视觉规范与 `liquid-glass` 护栏
- [docs/system-architecture.md](docs/system-architecture.md) — Electron 单栈、SQLite v13 契约与可选 BYOK 路由
- [docs/upstream-ecosystem.md](docs/upstream-ecosystem.md) — 上游开源清单与 MIT 协议防火墙
- [docs/roadmap.md](docs/roadmap.md) — R0–R13 演进路线
- [docs/realtime-news-reset-plan.md](docs/realtime-news-reset-plan.md) — R1–R5 原始施工蓝图（历史参考）
- [CHANGELOG.md](CHANGELOG.md) · [SECURITY.md](SECURITY.md)

## License

[MIT](LICENSE)
