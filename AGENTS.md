# GlassNews — Agent Instructions

## 1. 冷启动最小读入

新窗口接手本项目时，**只先读以下 3 个文件**：
1. 本文件（`AGENTS.md`）
2. [plans/SPEC.md](plans/SPEC.md)（冻结层目标、复位核心样板与硬禁忌）
3. [plans/CURRENT.md](plans/CURRENT.md)（当前阶段任务、冻结范围与续接状态）

## 2. 目录边界与 `docs/` 按需索引

- `plans/` 根目录**只允许存在 2 份文件**：`SPEC.md` 与 `CURRENT.md`；`plans/archive/` 为历史归档，**默认不读取**。
- `docs/` 为深度设计文档库，**禁止开局全量读入**，请按当前任务定向翻查：
  - **现行主施工蓝图（R1–R5 免费实时热点引擎、方案 B 界面复位、双网络模式与 R5 增强；R10 趋势推演见同文档解冻补充）** → [docs/realtime-news-reset-plan.md](docs/realtime-news-reset-plan.md)
  - **一站式项目总设计文档（项目定位、方案 B 架构、复位路线图与参考仓库台账）** → [docs/DESIGN.md](docs/DESIGN.md)
  - 产品需求、方案 B `4+1` 视图交互、本地正文阅读与功能边界 → [docs/product-spec.md](docs/product-spec.md)
  - 亮色编辑大报视觉规范、本地正文排版、`liquid-glass` 使用矩阵与防 CORS/掉帧护栏 → [docs/ui-design-system.md](docs/ui-design-system.md)
  - Electron TS 单栈架构、SQLite 数据契约、双网络模式与可选 BYOK 路由 → [docs/system-architecture.md](docs/system-architecture.md)
  - 上游开源项目清单（MIT/Apache-2.0/ISC vs GPL/AGPL 防火墙与平台合规边界） → [docs/upstream-ecosystem.md](docs/upstream-ecosystem.md)
  - 历史基线与 R0–R5 复位路线图及门禁 → [docs/roadmap.md](docs/roadmap.md)
  - *历史已承接*：M1.5 持续研究工作台规划（Batch 1 成果由「关注与收藏 / AI 研判台」承接，Batch 2–3 已按 Zero-AI First 重排） → [docs/m1.5-workbench-plan.md](docs/m1.5-workbench-plan.md)
  - *暂冻结*：M2.1 后旧 4 视图前端治理规划（Phase 2–4 已暂停；仅极少数桌面 P0 项承接至 R1/R4） → [docs/frontend-improvement-plan.md](docs/frontend-improvement-plan.md)

## 3. 项目硬红线（不可违背）

1. **Zero-AI First（免费实时热点第一原则）**：零注册、零登录、零 API Key 开箱免费获取并阅读全网实时热点与新闻永远是 GlassNews 的第一主价值。严禁将基础新闻拉取、基础同题聚合、8 档分类（含独立「AI 圈」跨板块聚合）、三层应用内阅读、应用内免 Key 免费直译、`Ctrl+K` 搜索与关键词过滤绑定到任何付费或 BYOK AI 模型；所有 AI 能力（多方研判、趋势推演、AI 精译/摘要）严格退回按需触发的可选增强层。
2. **双网络模式与真数据诚实红线**：必须先打稳「纯国内直连」默认源包 100% 可用，再叠加可显式切换的「全球全源」模式；采集器必须单源隔离容错并暴露真实健康状态。严禁在界面渲染后端未接通的空壳平台开关，严禁在生产路径静默回退写死 Mock 假新闻冒充实时热点或保留伪刷新按钮。
3. **MIT 协议防火墙与合规采集红线**：GlassNews 采用 MIT License。只允许集成或魔改 MIT / Apache-2.0 / ISC / BSD 等宽松协议底座（含 `@mozilla/readability` [Apache-2.0] 与 `linkedom` [ISC]）；**严禁向本仓库拷入任何 GPL / AGPL 上游源码**（如 `MiroFish`、`BettaFish`、`TrendRadar`、`Folo`、`RSSHub`），也严禁引入 `NanmiCoder/MediaCrawler` 或任何绕过微博、X (Twitter) 等登录墙/反爬风控的侵入式爬虫（微博仅取公开热榜与公开导语，X 仅支持用户自填外部 RSSHub 或快捷导入）。应用内「原貌网页模式」（`WebContentsView`）必须绑定独立沙箱分区 `persist:reader-web`（`sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`、`webSecurity: true`），仅限用户交互浏览，绝不将分区 Cookie 用于后台爬虫。
4. **亮色编辑大报与 65/35 精读红线**：坚持亮色现代编辑大报风格（4 套矿石纸面 + `220/56px` 侧栏 + `44px` 无边框融合顶栏 + 方案 B `4+1` 的双栏视图统一 `65% / 35%` 纵向细线中轴 + 内置干净本地正文阅读器）；**v1 严禁做黑底霓虹赛博风，也严禁在 v1 分散精力做暗黑主题**。
5. **WebGL2 与 CORS 防护**：`liquid-glass` 仅用于悬浮导航胶囊、主动作按钮、滑动解锁与精选浮窗，同视口活跃 `[data-glass-host]` 严格 `≤ 8` 个，降级探针使用真实上游属性 `data-glass-host` / `data-glass-ready` / `data-glass-fallback`；所有外部图片与头像必须经本地后端代理转发，禁止跨域图片污染 WebGL2 DOM 折射画布。
6. **Tailwind v4 `@layer` 隔离与前端模块化边界**：严禁在 `globals.css` 顶层编写未分层的 `* { box-sizing: border-box; }` 或 `button { border: 0; }`（会覆盖 `@layer utilities` 中的 `box-content` 导致 `GlassActionButton` 中文裁字）；严禁将全站多视图堆入单个 `App.tsx` 或编写压缩单行 CSS。
7. **100% Local-First + 单栈隐私边界**：锁定 **Electron 主进程单栈（TypeScript + `node:sqlite` + Electron `net.fetch`）**，零 Python/uv 运行时依赖，零注册、零官方云端服务器、不上传 API Key 或本地浏览记录；可选 AI 研判的事实论断必须严格回溯至真实 `SourceItem` ID 与原帖链接。
8. **真实信源先于 AI 扩张门禁**：R6 的方案 B 为 `4+1`（信息阅读 `实时热点` / `平台与频道` / `GitHub 开源` / `关注与收藏`，可选增强 `AI 研判台`）。入口随实现上线，GitHub 专栏仅在具备真实 Electron 桥接的桌面环境显示。R10 已解冻并落地 `Swarm`（趋势推演：`多方研判` / `趋势推演` / `预测复盘` 三标签），`src/mobile/` 移动端迭代继续冻结。

## 4. 历史教训与防偏航守则（2026-12-14 复位复盘）

### 4.1 为什么此前发生了「本末倒置」

1. **精装 Mock 样板制造了“信源已就绪”的幻觉**：M1 用 4 条精雕细琢的静态假新闻撑起了 4 个大视图的杂志质感，让人误以为“内容底座已经有了”。
2. **未接通真实数据源就过早堆砌重度研究流**：M1.5 在 0 条实时热榜流入的情况下，率先做完了关注生命周期、手动快照、变化日志与预测延后队列。
3. **M2 跳过多平台免费热榜并抢跑 M3 AI**：原计划 M2 要落地 `newsnow` 风格中英文免费公开源，实际仅落了一个默认列表为空的 34 行 RSS 解析器（且 UI 上 8 个平台开关全是后端零引用的空壳），随后却直接跳去接 M3 的 AI 多方研判接口。
4. **导航权重与代码体量倒挂**：旧版 4 个主视图中有 3 个围着 AI 与预测打分转（7,000+ 行相关逻辑），真实新闻获取不足 80 行，侧栏底部印着“自备密钥”，把本应零门槛的免费实时热点阅读器包装成了必须配 Key 才能体验的 AI 工具。

### 4.2 开工前三条强制自检（防再次偏航）

1. **Zero-AI 灵魂拷问**：每次立项、排期或加功能前先问：**「如果用户不填任何 API Key、不手动贴一条 RSS，这次改动是否能让他每天免费获取和阅读实时热点更好用？」** 若答案是否定的，且当前基础热点链路尚未打穿，一律让路。
2. **严禁空壳开关与先测后锁**：UI 上出现的所有信源开关必须对应真实的后端适配器；新增或调整默认源前，**必须先跑实网只读探针测试**验证可达性、字段完整度与响应耗时，绝不凭印象写配置。
3. **先改账本再动代码**：任何方向或优先级调整，必须在动手改业务源码前先同步更新 `AGENTS.md`、`plans/SPEC.md`、`plans/CURRENT.md` 与 `docs/`，彻底清理自相矛盾的旧指令，再进入施工。

## 5. 常用命令与验收方式

- `pnpm dev`：启动 Electron + Vite 开发窗口
- `pnpm typecheck`：TypeScript 类型检查（`tsc -p tsconfig.web.json --noEmit && tsc -p tsconfig.node.json --noEmit`）
- `pnpm build`：`electron-vite` 主进程、Preload 与渲染进程构建
- `pnpm test`：Vitest 单元测试（`vitest run`）
- 总工作台只读巡检：
  ```powershell
  pwsh.exe -NoProfile -File <agent-workbench>\scripts\sweep-workbench.ps1
  ```

## 6. 阶段收口自动归档

阶段完成或方案被替换时，主动运行总工作台归档脚本并刷新 `plans/CURRENT.md`：

```powershell
pwsh.exe -NoProfile -File <agent-workbench>\scripts\archive-plan.ps1 -ProjectPath "." -ResetCurrent
```

## R5.6 增补验收

8 档含独立体育。文娱细分为音乐与说唱、影视娱乐、游戏与ACG、潮流与社区。旧引擎一次迁回免费直译，默认自动翻译纯外文头版、脉络及正文，付费引擎手动触发。实时流显示缓存译文与媒体名，支持全部/国内/海外和热度/最新/温差。频道可按媒体浏览。

[实测锁定表](plans/archive/CURRENT_20261214-1955.md#stage-r56--探针锁定表) 规定双区默认源、目录 v3 与 SQLite v7 无损重算。Sky Sports 和 France 24 实窗遇到 403，均不入池。

## R5.8 桌面性能与中栏翻译

桌面采用瞬时折叠与 120ms 淡入，三视图虚拟列表仅自动使用免费直译。

## R5.9 增补验收

浏览三视图的列表栏折叠键紧邻视图标题，研判与设置的折叠键居顶栏右端。两组顶栏玻璃均为 tinted，双尺寸实窗检查静止和非玻璃区移鼠均为零次 WebGL2 绘制。四套纸面使用统一 20px 报版图标与 GlassNews 双材质字标。

「全部」固定首位。七板块及提升的自定义专题可置顶和拖拽，频道目录同步内置板块的顺序。二级标签与自定义规则仅查本地数据和已缓存译文。打开专题浮层与工具菜单时暂隐原貌网页。见 [R5.9 实测](plans/archive/CURRENT_20261214-1955.md)。

## R6 增补验收

方案 B 桌面导航按 1–5 顺序对应 `实时热点`、`平台与频道`、`GitHub 开源`、`关注与收藏` 和 `AI 研判台`。

- **二级标签滑轨（Wave 1）**：仅单行且溢出时出现底部 3–5px 淡墨轨道与 ≥28px 滑块，支持点击轨道、Pointer Capture 拖拽与左右键微调；竖向滚轮转横向；标签区横拖 >4px 吞点击且不破坏右键菜单；点半截标签自动露出；仅可滚动侧启用边缘渐隐与微箭头；`+ 自定义` 旁可展开多行、切换分类自动回单行。零 WebGL 玻璃，字号 ≥ 12px。
- **频道报摊（Wave 2）**：`overview` 卡片墙与 `reader` 精读双态、会话内记忆、首次升级预置顶 6 个高频国内源（幂等）、单次 `backend:channel-previews` 批量 Top 5、左栏手风琴只展开当前分类、去满屏绿点仅异常亮告警、`全部 RSS` 移出综合热榜、单源精读去重复平台名并支持 RSS 单源刷新、面包屑 `平台与频道 / 报摊总览` 或 `平台与频道 / <分类> / <媒体名>`。
- **GitHub 开源（Wave 3）**：使用 GitHub Trending HTML、`search/repositories`（限流降级）、`raw.githubusercontent.com` 与 `releases.atom`。仓库公开页面补齐可读元数据。README 只渲染受控 `ArticleBlock[]`，图片走 `backend:proxy-image`。可选 PAT 存 `safeStorage`（键名 `github-pat`）。禁用 `api.ossinsight.io` 与未登录 repo 核心接口。
- **验收**：Wave 0–2 每波 `pnpm typecheck && pnpm test` 全绿；`plans/` 顶层 2 份；全部视图 `[data-glass-host] ≤ 8`、静止与非玻璃区移鼠 WebGL2 绘制 0；`globals.css` 新增样式全在 `@layer gn-components` 内。实测见 [当前阶段](plans/CURRENT.md)。

## R7 增补验收

- **桌面底盘与安全**：单实例锁、`window-state.json` 原子窗口几何记忆、系统托盘与关闭策略、打包态开机自启、主进程后台同步、2 MiB 脱敏轮转日志与渲染窗 CSP。
- **应用内检查更新**：MIT 协议 `electron-updater` + 代理穿透 + 15s 静默检查 + 便携版只查不覆写 + 侧栏 6px 纯 CSS 提示点（0 新增 WebGL 宿主）。
- **耐用性与打包**：SQLite v9 `read_items` 迁移与保留期维护、跨视图已读与 `J/K/O/S` 键盘刷流、不含密钥的全量工作台备份与 `.bak` 事务回滚恢复；`electron-builder.yml` 输出 Windows NSIS（非提权每用户）与 Portable 便携版，`pnpm verify:r7` 与 `win-unpacked` 隔离冒烟通过。当阶段 `Swarm` 与 `src/mobile/` 保持冻结（`Swarm` 于 R10 解冻）。

## R9 增补验收

- 主进程 ≤350 行，后端兼容门面 ≤250 行，应用壳 ≤450 行，正文阅读器 ≤500 行，信源设置容器 ≤420 行。保留原有 IPC 通道和后端公开导出。活跃桌面代码通过 React Doctor 的 0 错误门禁。
- SQLite v11 增量保存信源遥测与 RSS 条件请求验证值。体检、熔断与设置入口继续零 AI；默认源调整以 `pnpm probe:sources` 实测锁表为准。设置页新增组件使用语义纸面色与纯 CSS，零新增玻璃宿主。
- 近 72 小时热点重算保护关注、置顶、研判、晨报及手动快照关联议题，并在同一事务内更新 FTS5。备份仍使用 v2，应用版本保持 0.1.0。各门禁与证据见 [当前阶段](plans/CURRENT.md)。

## R10 增补验收

- **推演引擎**：主进程分阶段混合群体动力学推演（Seed 建模 5 群体 + `+0h` 锚点 + 3–4 条假设 → 递进时间步演化，喂入上一步群体状态 / 极化度 / 最大分歧 / 发言摘要，占比守恒 100% 且单步情绪钳位 0.35 → 总评与可核验预测）。三档深度：`quick [0,24,72]`、`standard [0,12,24,48,72]`（默认）、`deep [0,6,12,24,48,72]`。
- **真实进度 / 中止 / 预算**：`swarm:event` 推送阶段、锚点与真实 Token 用量；`AbortController` 真中止；优先读取 provider 原生 `usage`（缺失按字符确定性估算并标记）；达预算或中止时保留已完成时间步落盘，绝不丢弃已付产物。
- **反事实分叉**：复用基准群体底座与 `+0h` 锚点，可选 `shockHour 0 | 12 | 24`；早于生效时刻的时间步零消耗继承，`parent_run_id` 持久化父子关系。
- **模拟群体访谈**：主进程真实模型接口，绑定群体画像 / 当前 `+Xh` 状态 / 生效条件 / 真实信源摘要，`citedSourceIds` 严格校验专题信源白名单，按 `(run_id, cohort_id)` 落盘 `swarm_interviews`，永久保留「模拟推演 · 非真实发言」标识。
- **跨模块联动**：研判 → 推演自动带入最新 `debate_runs` 的核心分歧与 72h 触发信号；中外双语立场自动构建 `regionFocus: cn | en | global` 并计算 72h 预测温差；`topic_snapshots` 真实走势菱形点回测叠画（零额外 Token）；`buildReviewMarkdown` / `ExportPreviewModal` 支持附带推演摘要、群体演化表、拐点与分叉结论。
- **模型槽位与界面**：统一 `settings.byok.slots.swarmAgentModel`，未就绪时按 `fastDebateModel` → `reportModel` → 首个已配置 provider 给出可一键改用的建议并直达「设置 → 模型配置」。`趋势推演` 子标签解冻，`TopicSelect` + 4 格报版 KPI + 双叉图 + 右栏 3 标签（`假设与发言` / `分支与结论` / `信源依据`），`SwarmView.tsx ≤ 380 行`。
- **持久层与验收**：SQLite v12（`swarm_runs` / `swarm_interviews` + 索引、启动自愈 `running → aborted`、`topics.has_swarm` 同步）；`storage-maintenance.collectProtectedEntities` 纳入推演议题；备份 v3（向后兼容 v1/v2，按 baseline → fork → interviews 事务恢复）。推演视图禁用 `controls/Checkbox` 与 `controls/RangeSlider`，`GlassSlideToConfirm` 必须 `cursorLight={false} hint={false}`；`pnpm verify:r10` 覆盖空态 → 流式基准 → 回测 → 分叉 → 中止/预算 → 访谈 → 导出 → 双尺寸零 WebGL2 绘制。`src/mobile/` 继续冻结，应用版本保持 0.1.0。

## R11 现行目标

Stage R11 · 桌面可靠性收口

基线 639bb8d。保留 Zero-AI First、默认源、原 IPC 和 0.1.0，冻结移动端。本地 Windows 验收，不发布。

SQLite v13、关联证据备份 v4，读 v1–3。详见 docs/design/r11-quality/，实际进度见 plans/CURRENT.md。

先执行 pnpm build 再运行 pnpm verify:r11。隔离验收的包可用 pnpm package:win --config.directories.output=artifacts/r11/final 生成，便携版使用 pnpm verify:r11:portable。实窗顺序执行，保留失败记录，禁止降低稳定后零绘制要求。
