# R40 有颜色，有手感 · 实施计划 W0–W6

> 执行记录（2026-12-30）。按用户最新授权，G1–G3 均由执行者自行看图和修正，原计划中等用户看图的步骤取消。纯中文专题保留两个标签。各波均为本地提交，未推送。实际结果见[验收表](acceptance.md)。

先读[简报](brief.md)和[设计交接](spec-handoff.md)。验收按[验收表](acceptance.md)，比 R39 轻很多，不要自己加回去。

## 开工

1. 核对 `git status` 和 `git log -1`。起点是 `f5e27d4`，或其后只含 R40 规划文档的提交。有不认识的改动先问用户。
2. 把 AGENTS、SPEC、CURRENT 的状态改成“W1 进行中”。
3. 直接开始做，不重建基线，不重跑 R39 的度量。

每波做完本地提交一次，不推送。用户看图之前不必等全部完美，先拿出来看。

## 总览

| 波次 | 交付 | 用户看图 |
| --- | --- | --- |
| W0 | 截图小脚本 | 否 |
| W1 | 五套配色能选、能用、能记住 | 否 |
| W2 | 字标、分类色、按钮、动效 | **G1**：底子 |
| W3 | 头版、专题 | 否 |
| W4 | 报摊、热力与趋势 | **G2**：四个主要页面 |
| W5 | 搜索、弹窗外壳、空页面 | 否 |
| W6 | 四语、旧配色回看、收口 | **G3**：全部 |

看图只有三次。每次给同一数据的改前改后，挑两三套配色，不用十套全拍。

## 每波只跑这些

```powershell
pnpm typecheck
```

```powershell
node scripts/check-design-tokens.mjs
```

外加跟改动直接相关的单测文件，以及一次截图自己看。全量单测、双构建、四语检查只在 W6 跑一次。

截图用构建后的窗口，所以拍之前先跑一次 `pnpm build`。实窗必须在大写的 `D:\GlassNews` 下一个一个跑，不能并行。

## W0 截图小脚本

- 新建 `scripts/qa/r40-shots.mjs`，参考 `scripts/measure-r39-density.mjs`，本机还有一份写好步骤的 `artifacts/r40-preview/capture.mjs` 可以抄。
- 参数：`--page=` 选页面，`--paper=` 选配色，`--width=` 默认 1440。直接复用 `withR39Window` 和 R39 夹具。
- 不量数字，只拍图。一次一分钟内结束。
- 新配色的设置字段在 W1 才有，W0 先让旧配色能拍。

## W1 配色底子

这一波最容易踩坑，按顺序做。

### 1. 为什么不能直接加五个主题

`palette.ts` 和 `themes.css` 移动端也在用，被 `tests/r31/design-foundation.test.ts` 逐字节锁住。更麻烦的是 `sanitize-settings.ts` 会把不认识的 `paperTheme` 改回素白画廊，移动端、备份和 WebDAV 同步也走这条路。直接加新名字，用户的选择会被悄悄清掉。

所以：**`paperTheme` 继续存旧配色的名字当回退，新配色另存一个可选字段。** 旧版本、手机、备份、MCP 看到的都是它们认识的值。

### 2. 设置字段

新建 `src/settings/desk-paper.ts`，只放名字和回退对照表，**不放色值**。它会进移动包，要小。

```ts
export const DESK_PAPER_FALLBACK = {
  'amethyst-dusk': 'studio-white',
  'peach-teal': 'newsprint-burgundy',
  'navy-ivory': 'ivory-carbon',
  'fuji-dawn': 'studio-white',
  'aubergine-butter': 'charcoal-ink',
} as const satisfies Record<string, PaperThemeId>
export type DeskPaperId = keyof typeof DESK_PAPER_FALLBACK
```

`schema.ts` 的 `appearance` 加三个可选字段：

| 字段 | 含义 |
| --- | --- |
| `deskPaper?` | 现在用的新配色 |
| `deskLightPaper?` | 跟随系统时，白天用哪套新配色 |
| `deskNightPaper?` | 夜间用哪套，空着就是暖炭黑墨 |

`sanitize-settings.ts` 是逐个字段重建的，**不加进去就会丢**。名字不认识就去掉。

再写两个函数，全应用只通过它们读写：

- `resolveDeskPaper(appearance, prefersDark)`：返回新配色名或空。**回退对不上就当作没有**，例如 `deskPaper` 是紫晶，但 `paperTheme` 已被别处改成石纸，说明用户在别的地方换过，以 `paperTheme` 为准。
- `choosePaper(appearance, id)`：选任意一套时返回完整的改动，同时处理 `paperTheme`、`preferredLightTheme`、三个新字段和 `followSystemDark`。选旧配色时要把 `deskPaper` 清空。

### 3. 页面怎么认出新配色

`data-paper` 保持旧名字不变，`applySettingsToDocument` 另写一个 `data-desk-paper`。好处是现有的 `html[data-paper='charcoal-ink']` 夜间规则和 `.dark` 会自动对茄紫黄油生效，没写到的变量也有回退值。

- 新建 `src/styles/desktop/papers.css`，写 `html[data-desk-paper='…']` 五段。全部放在 `@layer gn-components` 里，在 `main.tsx` 里排在 `tokens.css` **后面**，否则会被它盖掉。
- 新建 `src/styles/desk-papers.ts`，给色卡、玻璃和窗口底色用，只存设计交接“基础色”那张表。加一条小测试，核对它和 `papers.css` 的基础色一致。
- `--glass-surface` 是写在 `html` 行内的，优先级最高，`apply.ts` 里要按新配色取值。
- `getLightGlassCardOptics` 只认旧名字，会拿到旧纸面的颜色。在 `desk-papers.ts` 里包一层，换掉其中的 `tintColor`、`borderColor`、`outlineColor`，用到它的三个弹窗改调新函数。

### 4. 窗口外壳铺渐变

现在从外到内好几层都各自涂了 `bg-[var(--canvas)]`，不清掉的话渐变会被盖住或断成几截：

| 文件 | 做法 |
| --- | --- |
| `AppShell.tsx:191` | 最外层改用新类 `gn-shell-backdrop`，画 `--gn-canvas-paint` |
| `AppShell.tsx:257,263`、`TopUtilityBar.tsx:81`、`RailColumn.tsx:34`、`SplitWorkspace.tsx:89`、`ChannelsView.tsx:54`、`LedgerView.tsx:171` | 去掉底色，透出外壳 |
| `SettingsOverlay.tsx:207` | 必须不透明，也用 `gn-shell-backdrop` |
| `ErrorBoundary.tsx:90` | 移动端共用，不改 |

去掉底色后，看一眼列表滚动时有没有吸顶的栏目透出后面的字，有就给那一条单独补底。

### 5. 深侧栏

在 `Sidebar.tsx` 的 `<aside>` 上加类 `gn-sidebar`，画 `--gn-sidebar-paint`，并在三套深侧栏里就地改写变量。注意：

- `--input-border`、`--gn-scroll-thumb` 这类用 `color-mix` 算出来的变量，在 `html` 上就已经定值，**不会跟着侧栏里的新 `--ink-subtle` 变**。要在侧栏里重新声明一遍。同类的还有 `--rule*`、`--track-well`、`--segment-track`、`--accent-*`。
- 加上 `color-scheme: dark`，滚动条和 `light-dark()` 才会对。
- `ContextActions` 渲染在 `body` 下，不受影响。原生 `<dialog>` 即使浮在最上层，变量仍从父元素继承，侧栏里如有弹层要核对。
- 折叠到 56px、置顶空区的拖放提示、更新红点、选中态、网络状态色点都看一眼。

### 6. 其他要改的地方

| 位置 | 改什么 |
| --- | --- |
| `useWorkspaceLayers.ts:59` | `Ctrl+K` 换配色只写 `paperTheme`。用着紫晶时选素白，回退名字一样，会**没有反应**。改用 `choosePaper` |
| `AppearanceSection.tsx:70-122` | 色卡点选、试看、“恢复默认”、跟随系统都改走 `choosePaper`。“恢复默认”的显示条件要加上 `deskPaper` |
| `src/lib/byok-helpers.ts:33` | “外观有改动”的判断要加上 `deskPaper` |
| `windows-tray-settings.ts` | 托盘的亮暗切换写死了 `charcoal-ink`，改为 `deskNightPaper` 和最近的亮色 |
| `paletteNavigation.ts:118` | “纸面与墨色”列出十套 |
| `PaperSwatchBook.tsx` | 两组，十张 |
| `App.tsx:184`、`WorkspaceModals.tsx:275` 起 | 传的是旧名字，确认只影响导出和当前项标记 |
| `store.ts:105` | 通知主进程时带上三个新字段。类型在 `env.d.ts`、`platform/types.ts` 两处 |
| `electron/settings-service.ts:394` | 另加一张新配色窗口底色表，不动原来那张，有测试在比对 |
| `electron/ipc/desktop-ipc.ts:192` | 用 `#131312` 判断是否夜间，换了夜间配色就错。改成由 `resolveWindowThemeColors` 一起返回 |

主进程只改这两处，IPC 名字不变。窗口底色不改的话，启动和拉伸窗口时会闪白。

导出的海报、卡片和网页仍用回退的旧配色，本轮不管，写进验收表。

### 7. 会碰到的旧测试

- `tests/design-tokens.test.ts` 不许别处出现色值。给 `desk-papers.ts` 和 `papers.css` 两个文件放行。
- “恰好五套”“唯一暗色”两条测的是 `palette.ts`，它没变，**应当继续通过**。如果挂了，说明方法走偏了。
- `design-foundation.test.ts` 不许写死像素字号，圆角只能 6、10、14，`--ink-subtle` 的 `color-mix` 恰好两处。侧栏里重新声明时会多一处，改测试里的数字并登记。

收工：五套都能选，重启后还在，换回旧配色正常，旧设置文件能打开。

## W2 字标、按钮、动效

### 字标

- 新建 `src/components/common/SourceMark.tsx` 和 `src/lib/source-mark.ts`。后者从 `ALL_ADAPTER_CATALOG` 取默认分类，再加设计交接里的字标表。两个文件都只给桌面用。
- 字标表要覆盖 `Platform` 的全部值，用 `Record<Platform, …>` 让类型检查把关。
- 分类色写在 `papers.css`，新建 `marks.css` 写字标样式和 `[data-cat]` 规则。
- 替换五处小圆点：`PlatformBadge.tsx`、`FrontPageStory.tsx:58`、`LiveWireRow.tsx:143`、`TopicSpreadTimeline.tsx:77`、`WatchlistRows.tsx:79`。
- `PLATFORM_META` 移动端在用，**不改**，桌面只是不再读它的颜色。
- 列表用 18px 的小号，放在原来圆点的位置，行高不变。R39 的列表按内容测量行高，字标撑高一点就会少显示一条。
- 侧栏分类前面加 6px 分类色圆点。折叠态不加。

### 按钮

`EditorialButton` 移动端在用，**不改组件**，全部在 `src/styles/desktop/controls.css` 里做。

它的颜色写在 Tailwind 工具类里，优先级比 `gn-components` 高，直接写 `background` 会没效果。有两个不用 `!important` 的办法：

- 工具类只设了底**色**，没设底**图**。渐变写进 `background-image` 就能盖上去。
- 阴影读的是 `--inset-highlight-strong`、`--inset-highlight-soft`、`--shadow-card`。在按钮上就地改写这几个变量即可。

选择器用现成的 `[data-editorial-variant='secondary']` 和 `'primary'`。不可用的主按钮也带 `primary`，要排除 `:disabled` 和 `[aria-disabled='true']`，否则灰按钮会变成实色。

胶囊形只给页面级操作，外面包一个 `gn-pill-actions` 容器。`check-design-tokens.mjs` 会报没人用的类名，加了就要用上。

`FilterChip` 和 `SegmentedControl` 的选中态跟着新变量走，看一眼夜间够不够清楚。

### 动效

- `tokens.css` 加 `--gn-dur-1/2/3` 和两条曲线。
- 现有时长大多已是 150、200、220，保持不动。只收拢零散的：120、140、100 改 150，300 和 320 改 200 或 240。
- 共享的 `global/motion.css` 不改，要改的在桌面层覆盖。
- 抽屉和弹窗退场后 170ms 会被 `use-animated-presence.ts` 卸载，退场动画别超过它。
- 按下的缩放先确认有没有过渡：Tailwind v4 的 `scale-*` 写的是独立的 `scale` 属性，而按钮的过渡清单里只有 `transform`，很可能现在是硬跳的。用 `getComputedStyle` 看一眼，是的话在桌面层把 `scale` 加进 `transition-property`，这里需要 `!important`。
- `CommandPaletteModal.tsx` 去掉四个进出场类，关闭时也立即消失。

**G1**：给用户看紫晶、富士、茄紫三套的头版和报摊，加设置里的色卡。用户点头再往下。

## W3 头版和专题

### 头版

- `FrontPageStory.tsx`：头条加 `gn-front-lead` 卡片，补“阅读专题”按钮，它和点标题做同一件事。`data-front-page-lead`、`data-front-page-deck` 等标记保留，测试在用。
- 新建 `FrontPageDigest.tsx` 做分类速览，放在 `FrontPageOverview.tsx` 的要闻后面。它需要知道上面五条是谁，所以必须在这个组件里渲染。
- 数据由 `PulseScopedFrontPage.tsx` 传 `allClusters`。**只在 `domainFilter === 'all'` 且没有地区、状态、未读、子标签筛选时传**，其他情况整块不显示，省得一条条对筛选规则。
- `FrontPageOverview` 有 246 行，注意别堆太大。样式另开 `front-page.css`，`realtime.css` 里旧的 `gn-front-*` 一起搬过去。

### 专题

- 把刊头从 `PulseTopicSummary.tsx` 拆成 `PulseTopicMasthead.tsx`。
- 现在内容限宽 760px 居中。改为刊头满宽，下面是容器查询的两栏：报道一栏，传播路线一栏。
- DOM 顺序保持传播路线在前、报道在后，宽屏用网格排到右边。这样键盘顺序和窄屏都不用另外处理。
- `TopicSpreadTimeline.tsx` 改竖排，`id="topic-spread-timeline"`、`data-multiple`、`aria-expanded` 保留，好几个测试靠它们。数据仍来自 `spreadNodes`，不改它的先后算法。
- 右栏用 `position: sticky` 时要给 `max-height` 和自己的滚动，14 家来源会超出屏幕。
- 只有一家来源的专题走文章阅读，不经过这里，不用管。
- `topicScroll` 会记住滚动位置，刊头变高后看一眼返回时停得对不对。
- `ContextRecallStrip`、`TemperatureSpectrumBar`、`ExternalCommentsPanel` 放报道那一栏，位置顺序不变。

**动手前问用户一句**：纯中文专题的“多源脉络”和“信源原文”要不要合成“各家报道”。同意的话改 `OpticalPerspectiveLens.tsx:32`，并把设置里 `defaultLens` 的 `dual` 在国内专题上映射到 `facts`，设置本身不改。没回复就先留着，不耽误别的。

## W4 报摊和热力

### 报摊

- 改 `NewsstandOverview.tsx` 里的 `NewsstandCard`、`NewsstandCardItems` 和 `channels.css`。
- 卡片高度靠 `subgrid` 逐行对齐，一共占 7 行。第一条变两行大标题会撑高同排的卡片，这是对的。别破坏 `grid-row: span 7`，也别在中间加新的一层。
- 卡头淡色要铺到卡片边缘，现在卡片有 12px 内边距，用负边距或把内边距移到各行里。
- 标题截断后要能看全文，给按钮加 `title`。
- 选择器 `article ol li` 和 `[role=tab].gn-chip` 有测试在用，保留。
- 文件有 330 行，卡片部分可以拆到 `NewsstandCard.tsx`。

### 热力与趋势

- 新建 `HeatChartCard.tsx`，24 小时和 7/30 天共用：传入柱子、结论、说明、选中项和点击回调。用普通 `div` 或 SVG，不加图表库。
- `BurstRadarBoards.tsx` 的 `BurstRadarHeatStrip` 换成它。`section` 的无障碍名字“24 小时分时段热力条带”保留。
- 结论写成一个纯函数，放 `pulse-heat-summary.ts`，带单测：普通、并列、全零三种情况。时刻的说法用 `Intl` 和四语模板，别拼中文。
- `hourlyMatrix` 已经按时间从早到晚排好，最后一根是当前这个小时，还没走完。
- `intensity` 封顶 100，多个小时会并列，所以要按设计交接里的规则再比一次。
- `RadarWorkspace.tsx` 的切换从两档变三档：24 小时、7 天、30 天。`days` 提到这一层传给 `ProgressWorkspace`，`ProgressTrendPicker` 里的两个按钮去掉。
- `ProgressWorkspace.tsx` 的趋势模式没选专题时改单栏，数据到了以后默认选中最近一个 `observed && active > 0` 的日子。换天数、换分类时重新选。用户手动点过的不要被刷新顶掉。
- 同一个组件也管“追更”模式，那边的左右两栏**不要动**。
- 单栏里点日期用 `button` 和 `aria-pressed`，原来的无障碍文字照搬。

**G2**：给用户看头版、专题、报摊、热力、趋势，各挑一套配色，再加一张 1180 宽的专题。

## W5 搜索、弹窗、空页面

### 搜索

- `PaletteScopes.tsx`：时间四个按钮改成 `gn-select` 下拉框，`aria-label` 不变。范围九个不变。
- `PaletteSavedSearches.tsx`：没有保存过就不渲染整行。“保存当前检索”移到输入行。命名输入框还在原位弹出。
- 语法说明 `r23.palette.operatorHint` 移到底栏按钮和空输入时的结果区。
- 结果分组：`CommandItem` 加可选的 `section`，由 `paletteSearch.ts` 按 `hit.kind` 填。

  | 命中种类 | 分组 |
  | --- | --- |
  | `topic`、`rumor` | 热点 |
  | `source`、`article`、`comment` | 文章 |
  | `saved`、`highlight`、`local_doc`、`reading_history` | 收藏与摘录 |
  | `github` | GitHub |
  | `debate`、`dossier`、`weekly_review`、`directory` | 研判与其他 |

- **键盘顺序的坑**：高亮序号是按 `filteredItems` 的顺序数的，分组显示时另外数了一遍，两边顺序必须一致。拆组以后要先把 `filteredItems` 按分组顺序排好，否则按下键高亮会跳到别的行，回车打开错的内容。给它加一条单测。
- 结果是分批到的，已有逻辑会保住用户选中的那条，别破坏。
- 命中词标亮：知识库结果已有 `MatchText`，其他结果按空格分词，在标题里切片包 `<mark>`。不用 `innerHTML`。跳过 `-` 开头的排除词和操作符。
- 字标：命中有 `platform` 就用 `SourceMark`，没有就用原图标。

### 弹窗外壳

只在桌面样式层统一圆角、标题行和底栏。`CommandPaletteModal`、`QuickCaptureModal`、`ExportPreviewModal`、`HelpGlossaryModal`、`ContrastDrawer` 各看一眼就行，不改里面。

### 空页面

- `ContentState.tsx` 移动端在用，不改。给桌面的 `PaneState` 加可选的 `art`，线稿渲染在它上面。
- 新建 `EmptyArt.tsx`，六幅内联 SVG，`aria-hidden`，颜色用变量。
- 接到 `HighlightsTab.tsx`、`WatchlistView.tsx`、`LocalDocsViews.tsx`、`ReadingHistoryEntries.tsx`、选题单的 `DossierWorkspaceIntro.tsx` 和 `HistoryGuideCard.tsx`。
- 这些页面左右两栏常常都是空的。线稿和主按钮只放主栏，左栏留一行字，不要两边都画。
- `HistoryGuideCard` 是四个地方共用的，趋势和热力给线稿，追更和实体档案保持原样。

## W6 收口

1. 旧五套配色各看一遍头版、专题、报摊。重点是刊头平涂好不好看、暖炭黑墨的字标清不清楚。
2. 英、日、韩各看头版、专题、热力、搜索四页，1180 宽。韩文和英文最容易把按钮撑破。
3. 新增文案补齐四语，跑 `pnpm verify:i18n`。
4. 对一遍设计交接最后的保留清单。
5. 跑一次全量，见[验收表](acceptance.md)。
6. 更新 `docs/ui-design-system.md` 的配色、按钮、动效三段，以及 AGENTS、SPEC、CURRENT、INDEX。

**G3**：十套配色拼一张总览图，加四个主要页面的改前改后。

## 旧测试怎么办

外观变了，旧测试会挂一些，这是正常的。

- 选择器、文字、像素位置跟着设计变的，**直接改**，在验收表里记一行“哪个文件，改了什么，为什么”。
- 守功能和数据的测试挂了，先当作自己改坏了，去查。
- 比较可能碰到的：`tests/r31/realtime-page.test.ts`、`tests/r22-scroll-and-navigation.test.ts`、`tests/r24-a11y-checker.test.ts`、`tests/r29/pulse-history-state.test.ts`、`tests/r31/layer-stack.test.ts`，以及 `e2e/r39-*.spec.ts`、`e2e/r36-library.spec.ts`、`e2e/r38-chrome-budget.spec.ts`。
- R38、R39 定的像素数字现在只当参考，超一点没关系，明显变差才处理。

## 退路

- 每波一个提交，哪波不满意就单独退哪波。退之前先问用户。
- 某套配色不好看，从 `DESK_PAPER_FALLBACK` 去掉名字就行，选过它的人会自动回到旧配色。
- 渐变让滚动变卡，就把 `--gn-canvas-paint` 换回纯色，其他都不用动。

## 这些情况停下来问用户

- 想删、藏、挪设计交接没写的东西。
- 两个重复标签要不要合并。
- 必须改移动端、`src/core/`、`palette.ts`、`themes.css`、玻璃库、依赖或数据库才能做下去。
- 实际效果和目标图差得远，准备换一种做法。
- 任何推送、发布和回退。

其他小事自己定，写进验收表就好。
