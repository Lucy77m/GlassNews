# GlassNews — Agent Instructions（v0.1.0 现行基线）

## Linux x64 · shalong 分支

在 `shalong` 上对照正式 Windows `v0.1.0` 做 Linux x64 适配，先读 [Linux 验收矩阵](docs/linux-release.md)。Windows 发布物、默认源池、移动端、SQLite v13 和备份 v4 保持不变。不要因验证环境限制关闭产品沙箱；不推送、不打标签、不发布。

## 1. 冷启动最小读入

新窗口接手本项目时，**只先读以下 3 个文件**：

1. 本文件（`AGENTS.md`）
2. [plans/SPEC.md](plans/SPEC.md)（冻结规范、验收底线与硬禁忌）
3. [plans/CURRENT.md](plans/CURRENT.md)（当前阶段状态、冻结范围与续接任务）

## 2. 目录边界与文档索引

- `plans/` 根目录**只允许存在 2 份文件**：`SPEC.md` 与 `CURRENT.md`。
- `plans/archive/` 为只读历史归档，**默认不读取**；全部 R0–R11 里程碑收敛于唯一文件 [plans/archive/HISTORY_R0_R11.md](plans/archive/HISTORY_R0_R11.md)（保留 `.gitkeep`）。
- `docs/` 为深度设计文档库，按当前任务定向翻查：
  - 项目总设计（定位、方案 B 架构、路线与协议台账）→ [docs/DESIGN.md](docs/DESIGN.md)
  - 产品需求与 `4+1` 视图交互、本地正文阅读、功能边界 → [docs/product-spec.md](docs/product-spec.md)
  - 亮色编辑大报视觉规范、本地正文排版、`liquid-glass` 使用矩阵与 CORS/掉帧护栏 → [docs/ui-design-system.md](docs/ui-design-system.md)
  - Electron TS 单栈架构、SQLite v13 契约、双网络模式与可选 BYOK 路由 → [docs/system-architecture.md](docs/system-architecture.md)
  - 上游开源清单与 MIT 协议防火墙 → [docs/upstream-ecosystem.md](docs/upstream-ecosystem.md)
  - R0–R12 里程碑路线与门禁 → [docs/roadmap.md](docs/roadmap.md)
  - R1–R5 免费实时热点引擎原始施工蓝图（历史参考，已被现行实现吸收）→ [docs/realtime-news-reset-plan.md](docs/realtime-news-reset-plan.md)
  - R11 备份 v4 / 主题身份 ADR → [docs/adr/r11-backup.md](docs/adr/r11-backup.md) · [docs/adr/r11-identity.md](docs/adr/r11-identity.md)

## 3. 项目硬红线（不可违背）

1. **Zero-AI First（免费实时热点第一原则）**：零注册、零登录、零 API Key 开箱免费获取并阅读全网实时热点与新闻永远是第一主价值。严禁将基础新闻拉取、同题聚合、8 档分类（含独立「AI 圈」跨板块聚合与独立体育）、三层应用内阅读、应用内免 Key 免费直译、`Ctrl+K` 搜索与关键词过滤绑定到任何付费或 BYOK AI 模型；所有 AI 能力（多方研判、趋势推演、模拟群体访谈、AI 精译/摘要）严格退回按需触发的可选增强层。
2. **双网络模式与真数据诚实红线**：必须先打稳「纯国内直连」默认源包 100% 可用，再叠加可显式切换的「全球全源」模式；采集器必须单源隔离容错并暴露真实健康状态。严禁在界面渲染后端未接通的空壳平台开关；严禁生产路径静默回退写死 Mock 假新闻冒充热点或保留伪刷新按钮；离线无缓存必须展示诚实空态与重试入口。
3. **MIT 协议防火墙与合规采集红线**：GlassNews 采用 MIT License。只允许集成或魔改 MIT / Apache-2.0 / ISC / BSD 等宽松协议底座（含 `@mozilla/readability` [Apache-2.0] 与 `linkedom` [ISC]）；**严禁向本仓库拷入任何 GPL / AGPL 上游源码**（如 `MiroFish`、`BettaFish`、`TrendRadar`、`Folo`、`RSSHub`），严禁引入 `NanmiCoder/MediaCrawler` 或绕过微博、X (Twitter) 登录墙/反爬风控的侵入式爬虫（微博仅采公开热榜与公开导语；X 仅支持用户自填外部 RSSHub 或快捷导入）。应用内「原貌网页模式」（`WebContentsView`）必须绑定独立沙箱分区 `persist:reader-web`（`sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`、`webSecurity: true`），仅限用户交互浏览，严禁将分区 Cookie 用于后台爬虫。
4. **亮色编辑大报与 65/35 精读红线**：坚持亮色现代编辑大报（4 套矿石纸面 + `220/56px` 侧栏 + `44px` 无边框融合顶栏 + 方案 B `4+1` 双栏视图统一 `65% / 35%` 纵向细线中轴 + 内置干净本地正文阅读器）；**v1 严禁黑底霓虹赛博风，也严禁分散精力做暗黑模式**。
5. **WebGL2 与 CORS 防护**：`liquid-glass` 仅用于悬浮导航胶囊、主动作按钮、滑动解锁与精选浮窗；同视口活跃 `[data-glass-host]` 严格 `≤ 8` 个，降级探针使用真实属性 `data-glass-host` / `data-glass-ready` / `data-glass-fallback`；所有外部图片与头像必须经本地 `backend:proxy-image` 转发，禁止跨域图片污染 WebGL2 DOM 折射画布。1440×900 与 1180×760 稳定后静止与非玻璃区移鼠 WebGL2 绘制必须为 0，不得放宽断言。
6. **Tailwind v4 `@layer` 隔离与前端模块化边界**：严禁在 `globals.css` 顶层编写未分层的 `* { box-sizing: border-box; }` 或 `button { border: 0; }`（会覆盖 `@layer utilities` 中的 `box-content` 导致 `GlassActionButton` 中文裁字）；新增样式全部落入 `@layer gn-components`；严禁将全站多视图堆入单个 `App.tsx` 或编写压缩单行 CSS。
7. **100% Local-First + 单栈隐私边界**：锁定 **Electron 主进程单栈（TypeScript + `node:sqlite` + Electron `net.fetch`）**，零 Python/uv 运行时依赖，零注册、零官方云端服务器、零遥测、不上传 API Key 或本地浏览记录；可选 AI 研判/推演的事实论断必须严格回溯至真实 `SourceItem` ID 与原帖链接；合成模拟内容必须显式标记「模拟推演 · 非真实发言」。
8. **真实信源先于 AI 扩张门禁**：方案 B 为 `4+1`（信息阅读 `实时热点` / `平台与频道` / `GitHub 开源` / `关注与收藏`，可选增强 `AI 研判台` 含 `多方研判` / `趋势推演` / `预测复盘`）。GitHub 专栏仅在具备真实 Electron 桥接的桌面环境显示；`src/mobile/` 移动端迭代持续冻结。
9. **持久层与发版基线**：SQLite 保持 **schema v13**（`feed_sources` / `current_board` / `briefing_article_refs` / `topic_identity_map` / `index_pending` / `interview_failed_usage` 等），工作台备份保持 **v4**（兼容读取 v1–v3，绝不导出凭据、离线正文、会话或图片），应用版本保持 **`0.1.0`**，保留全部既有 IPC 通道兼容，不扩默认源池，不调用真实付费模型；`electron/release-config.ts` 已绑定 GitHub 更新通道 `https://github.com/Lucy77m/GlassNews`（`electron-builder.yml` publish 指向 `Lucy77m/GlassNews`，保留最高优先级 `GLASSNEWS_UPDATE_FEED_URL` 且打包态仅放行 loopback，支持 `GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 显式关闭，开发态停在 `dev` 不请求 GitHub API）。`src/mobile/` 严格冻结，`git diff -- src/mobile/` 必须为空。
10. **核心文件行数上限**：`electron/main.ts ≤ 350` 行、后端兼容门面 `electron/backend-service.ts ≤ 250` 行、应用壳 `src/app/App.tsx ≤ 450` 行、正文阅读器 `≤ 500` 行、信源设置容器 `≤ 420` 行、`src/views/swarm/SwarmView.tsx ≤ 380` 行；活跃桌面代码通过 React Doctor 的 0 错误门禁。

## 4. 历史教训与防偏航守则（2026-12-14 复位复盘）

### 4.1 为什么此前发生了「本末倒置」

1. **精装 Mock 样板制造了“信源已就绪”的幻觉**：M1 用 4 条静态假新闻撑起 4 个大视图的杂志质感。
2. **未接通真实数据源就过早堆砌重度研究流**：M1.5 在 0 条实时热榜流入前做完了关注生命周期、手动快照与变化日志。
3. **跳过多平台免费热榜并抢跑 AI**：M2 仅落了一个默认列表为空的 34 行 RSS 解析器（UI 8 个平台开关全是空壳），随后直接去接 M3 AI 研判接口。
4. **导航权重与代码体量倒挂**：旧版 4 个主视图有 3 个围着 AI 与预测打分转（7,000+ 行），真实新闻获取不足 80 行。

### 4.2 开工前三条强制自检

1. **Zero-AI 灵魂拷问**：每次立项、排期或加功能前先问：**「如果用户不填任何 API Key、不手动贴一条 RSS，这次改动是否能让他每天免费获取和阅读实时热点更好用？」** 若答案是否定的且基础热点链路尚未打穿，一律让路。
2. **严禁空壳开关与先测后锁**：UI 上出现的所有信源开关必须对应真实后端适配器；新增或调整默认源前，**必须先跑实网只读探针**验证可达性、字段完整度与响应耗时（锁表 `tests/fixtures/sources-probe.json`），绝不凭印象写配置。
3. **先改账本再动代码**：任何方向或优先级调整，必须在动手改业务源码前先同步更新 `AGENTS.md`、`plans/SPEC.md`、`plans/CURRENT.md` 与 `docs/`，清理自相矛盾旧指令后再施工。

## 5. 常用命令与验收方式

- `pnpm dev`：启动 Electron + Vite 开发窗口
- `pnpm typecheck`：TypeScript 类型检查（web + node 双工程）
- `pnpm build`：`electron-vite` 主进程、Preload 与渲染进程构建
- `pnpm test`：Vitest 单元测试（`tests/**/*.test.ts`）
- `pnpm test:e2e`：Playwright 隔离打包态/源码桌面 E2E
- `pnpm verify:r11`：R11 数据/性能/迁移单测与独立桌面 E2E（先 `pnpm build`）
- `pnpm verify:desktop` / `verify:r7` / `verify:r9` / `verify:r10`：顺序执行的真实 Electron 窗口回归（禁止并发开窗抢焦点）
- `pnpm probe:sources`：信源实网只读探针（`--json` 输出）
- `pnpm package:win`：构建 Windows NSIS 安装包与 Portable 便携版，产物落在 `release/`
- `pnpm verify:r11:portable`：便携版隔离运行验收（默认读取 `release/GlassNews-Portable-0.1.0-x64.exe`）
- `npx --yes react-doctor@0.9.23 . --yes`：活跃桌面端 React Doctor 静态健康检查（0 错误门禁）

## 6. 阶段收口与归档

阶段完成或方案被替换时，先刷新 `plans/CURRENT.md` 与相关文档，必要时运行工作台归档脚本；`plans/archive/` 只保留 `.gitkeep` 与 `HISTORY_R0_R11.md`，不要重新堆积碎片 `CURRENT_*.md`。历史归档仅作回溯，不覆盖现行规范。
