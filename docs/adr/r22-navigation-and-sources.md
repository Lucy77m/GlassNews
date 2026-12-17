# ADR R22-01 · 防遮挡全站回顶、键盘速览流与双轨源包目录

- 状态：已采纳（Stage R22）
- 日期：2026-12-18

## 背景

用户长列表（如 35% 实时流滚到 250+ 条）缺少统一、不遮挡内容的回顶入口；原貌网页（原生 `WebContentsView`）层级高于 DOM，任何 DOM 悬浮按钮都会被完全盖住；`LiveWireRail` 窄栏顶部重复渲染的覆盖盲点条占用约 95px 视野；同时 `SourcePackDefinition.networkMode` 此前把所有专业源包硬编码为 `'global'`，导致「纯国内直连」用户没有可选源包，缺少可搜索的精选报刊目录与报摊文件夹筛选。

## 决策

1. **防遮挡回顶（绝不用全局 `fixed`）**
   - `ScrollToTopButton.tsx` 纯 CSS 零玻璃，锚定每个独立滚动容器外层 `relative` 包装内的 `absolute right-4 bottom-4 z-20`；
   - 滞回阈值 `scrollTop >= 360` 显示、`<= 220` 隐藏；`requestAnimationFrame` 节流；`motion === 'off'` 或 `prefers-reduced-motion: reduce` 降级 `behavior: 'auto'`；
   - 点击后 6 秒「回到原位」撤销胶囊（手动滚动 > 120px 或切换条目立即消失）；
   - 主工作区根部维护 CSS 变量 `--gn-audio-dock-offset`（音频条激活时非 0），回顶按钮 `bottom-[calc(1rem+var(--gn-audio-dock-offset,0px))]` 自动避让 `BroadsheetAudioBar`，不遮挡底部 `加载更多专题` footer 与原生滚动条；
   - 阅读器（`ArticleReaderPane`、`GitHubRepoReaderPane`）启用 28×28 纯 SVG `showProgressRing` 阅读进度环，墨色使用 `var(--accent)`；
   - 直接内置 `RailColumn.tsx` 一次性覆盖全部 8 个列表栏；其余主区与弹窗统一挂载。
2. **原貌网页回顶**
   - `electron/reader-webview.ts` 新增 `scrollToTop(smooth?: boolean): Promise<boolean>`，经 `executeJavaScriptInIsolatedWorld` 执行受控只读 `window.scrollTo`，不暴露 IPC / Node / 密钥，不放宽 `persist:reader-web` 沙箱参数；
   - 经 `electron/ipc/reader-ipc.ts` + `electron/preload.ts` 暴露 `readerWeb.scrollToTop()`，在 `ArticleToolbar.tsx` 原貌网页模式顶栏渲染紧凑回顶图标按钮。
3. **清理重复盲点条**：移除 `LiveWireRail.tsx` 窄栏顶部重复的 `<CoverageBlindspotStrip>`，仅保留 `PulseView.tsx` 65% 主栏实例。
4. **键盘速览流**：`useEditorialNavigationKeys.ts` 接入 `src/lib/keymap.ts` 新增可选槽位 `scrollToTop` / `toggleDiscussions`（向后兼容旧 `settings.json`）；`Home` / 连按 `g g`（600ms）回顶、`G` 到底、`J/K` 切换条目、`M` 切换已读、`C` 展开/滚动至真实热议；严格忽略输入框/可编辑元素与阻塞弹窗态。
5. **双轨源包与精选报刊目录**
   - `SourcePackDefinition.networkMode: NetworkMode`：`cn-direct` 源包在两种网络模式下启用即生效，`global` 源包仅 `global` 模式生效，严禁静默改网络模式；
   - 新增 6 套默认关闭可选源包（3 `cn-direct` + 3 `global`）与零登录 JSON 适配器 `zhihu_daily`（`expectedDomains: ['zhihu.com']`）；默认 27/56 开箱集不变；
   - `source-directory.ts` 内置 60+ 条实测 HTTPS 源静态目录（`capabilities`：`comments` / `podcast` / `fulltext` / `official`），`SourceDirectoryPanel` 支持搜索、网络模式/分类/能力筛选、一键订阅（写 `cnRssPresets` / `globalRssPresets` / `customRssUrls`，不重复）与加入本地 `feed_groups` 文件夹；
   - `NewsstandOverview` / `ChannelsView` 接入 `r22:feed-groups-list` 按嵌套文件夹筛选、同步文件夹、批量标已读，并显示克制能力微标。
6. **先探针后锁表**：`scripts/probe-sources.mjs` 修正 `tier: pack.networkMode` 并探测全部 11 套源包 + 目录源；实网 `--json` 100% 通过后 `--write-lock` 更新 `tests/fixtures/sources-probe.json`。

## 后果

- 全站 20+ 滚动容器统一获得零玻璃回顶能力，新增 `[data-glass-host]` 为 0；`ScrollToTopButton` 不进入 WebGL 渲染路径。
- 纯国内直连用户可直接启用 3 套中文专业源包；各模式用户均可从「精选报刊目录」按能力（公开评论/播客/纯净全文）发现并订阅实测源。
- 实网探针锁表覆盖 165+ 源；新增 `r22:feed-groups-list` / `r22:feed-groups-assign` 通道位于 `r22-discussions-ipc.ts`。
