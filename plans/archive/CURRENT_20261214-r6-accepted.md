# 当前阶段 · Stage R6 二级标签滑轨、频道报摊与 GitHub 开源

> 更新日期：2026-12-14
> 本轮复核 Wave 0–2，继续施工 Wave 3（GitHub 开源）与 Wave 4（双尺寸隔离实窗验收）。

## 阶段目标

方案 B 信息架构为 **`4+1`**。信息阅读依次为实时热点、平台与频道、GitHub 开源、关注与收藏，细线之下为可选增强 AI 研判台。`Swarm` 后端与 `src/mobile/` 继续冻结。

1. **二级小标签滑轨（Wave 1）**：解决隐藏滚动条下右侧标签被 `+ 自定义` 硬切、无溢出提示的问题。
2. **平台与频道报摊（Wave 2）**：左栏 40+ 同质绿点长蛇阵改为「报摊总览卡片墙 → 单源 35%/65% 精读」两层动线。
3. **GitHub 开源专栏（Wave 3）**：4 组榜单、站内搜索、README 与 Releases 零登录精读、本地追踪。

## Wave 进度

- **Wave 0（账本先行）· 完成**：旧 `plans/CURRENT.md` 已归档至 `plans/archive/CURRENT_20261214-1955.md` 并由归档脚本重置；本文件、`plans/SPEC.md`、`AGENTS.md`、`docs/product-spec.md`、`docs/system-architecture.md` 同步登记 `4+1` 目标与 R6 三大目标。`plans/` 顶层严格仅 `SPEC.md` 与 `CURRENT.md`。
- **Wave 1（二级标签滑轨）· 完成**：`SubfilterBar` 以 `ResizeObserver` + `scroll` 测量溢出与可滚动边界，底部 3px 淡墨轨道 + 最小 28px 滑块（点击轨道跳转、Pointer Capture 拖拽、`←/→` 键盘微调），竖向滚轮转横向、标签区按住横拖 >4px 吞当次点击、点中半截标签自动 `scrollIntoView`，左右仅可滚动侧启用 `mask-image` 渐隐 + 微箭头，`+ 自定义` 侧新增展开全部/收起单行（切换分类自动回单行）。纯函数抽取至 `src/lib/subfilter-scroll.ts`，`tests/subfilter-bar.test.ts` 覆盖。
- **Wave 2（频道报摊）· 完成**：`overview | reader` 双态与会话内记忆、首次升级预置顶 6 个高频国内源（幂等，清空后不复灌）、`backend:channel-previews` 单次 SQLite 批量 Top 5、左栏「报摊总览 / 常用置顶 / 按分类浏览」手风琴仅展开当前组、去满屏绿点改首字徽章（仅异常亮告警）、`全部 RSS` 移出综合热榜、单源精读去重复平台名 + RSS 单源刷新 + 关键词快筛、面包屑三态。`tests/channels-newsstand.test.ts` 覆盖。
- **Wave 3 · 完成**。独立 GitHub IPC、SQLite v8 内置事务迁移、按需公开榜单及组合筛选、Search 配额降级、受控 README 图片代理与免费双语、Releases、原貌网页、本地 Star 追踪、新版本提醒和可选 PAT/AI 速览。
- **Wave 4 · 完成**。Windows 1440×900 与 1180×760 隔离 Electron 实窗验收 23 项全部通过，含预设 RSS 单源实网刷新。

## 本轮验证

- **`pnpm typecheck`**：网页及 Electron 主进程类型检查通过。
- **`pnpm test`**：最终 29 个文件、250 项测试通过。新增覆盖 SQLite v7 升级保留、公开 README/Atom 解析、403 网页降级和陈旧缓存、本地追踪去重，以及预设 RSS 单源刷新后仍能从原媒体查询到最新文章。
- **`pnpm build`**：`electron-vite build` 成功（主进程 / preload / 渲染进程），仅保留既有的 `INEFFECTIVE_DYNAMIC_IMPORT`（`liquid-glass` 玻璃运行时静态与动态导入并存）提示，与本次改动无关。
- **`sweep-workbench.ps1`**：GlassNews `plans/` 顶层 2 份文件零告警；全局另报外部独立仓库 `plans` 超限，属既有历史问题。
- **`pnpm verify:desktop`**：23 项通过。两尺寸五视图均无横向溢出，玻璃宿主 3–5 个，布局稳定后静止和非玻璃区移鼠实测均为零次 WebGL2 绘制，Console 与 Page 错误均为零。可选 PAT 用合成值验证，AI 速览走回环测试模型。报告与截图索引由现行阶段入口提供。

## 复核修正

- 修复报摊预览在主进程读取整批历史条目、以及总览只向后端请求前 40 个频道的问题。SQLite 直接返回各频道受关键词规则过滤后的 Top 5，并保留真实总数与更新时间。
- 修复手风琴可同时展开多组、用户自定义 RSS 选择无法命中、预览标题超出单源首屏时无法定位，以及单源刷新预设 RSS 丢失媒体名和区域元数据的问题。
- 补齐现行 `4+1` 入口文档并指回 R5.6 探针历史记录。

## 规格约束备忘

- `backend:channel-previews` 走一次 SQLite 聚合查询，禁止逐源 IPC 瀑布；单源刷新复用既有 `syncFeeds([url])`，RSS 媒体同样可刷。
- 预览标题复用免费直译缓存，**零 AI、零登录、零 Key**；报摊卡片墙、列表行、README 与滑轨一律不挂 `liquid-glass`。
- `WebContentsView` 浮层边界：切回报摊总览、切换主视图、打开菜单/浮层时暂隐或关闭 `persist:reader-web` 单实例。

## Wave 3 施工依据

可选 PAT 通过「设置 → 信源管理」折叠区配置，存入既有 `safeStorage` 凭据库，键为 `github-pat`。v8 沿用启动时的事务迁移，在隔离数据目录验证升级和重载。
