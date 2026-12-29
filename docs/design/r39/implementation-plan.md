# R39 新闻优先 · 实施计划 W0–W6

先读[简报](brief.md)和[设计交接](spec-handoff.md)。每波单独完成、验证并在本地提交一次，不混波次，不推送。每波先写能失败的检查，再改实现。

## 开工步骤

1. 核对 `git status` 与 `git log -1`。起点应为 `f18904b`，或其后只含 R39 规划文档的提交。
2. 工作区若有不认识的改动，停下来问用户，不覆盖。
3. 请用户看头版、报摊、GitHub 三张补画图。未确认前可做 W0–W2 和 W3 的列表部分。
4. 把 AGENTS、SPEC、CURRENT 的状态改成“W0 进行中”，再开始写代码。

## 总览

| 波次 | 交付 | 用户看图 |
| --- | --- | --- |
| W0 | 贴近真实的夹具、度量脚本和现状基线 | 否 |
| W1 | 修坏的地方，不改布局 | 否 |
| W2 | 侧栏、宽屏和中英文间距 | 否 |
| W3 | 可变行高、热点列表、头版 | **G1** |
| W4 | 专题页 | **G2** |
| W5 | W5a 报摊；W5b GitHub；W5c 热力、收藏、研判台、设置 | W5c 动手前 **G3** |
| W6 | 暖炭黑墨、四语、窗口尺寸、全量回归和收口 | **G4** |

看图节点给出同一数据、同一尺寸的现状与改后对比，等用户回复再进入下一波。每个节点都是合适的停点，已完成的波次可以单独保留。

## W0 换样本，立基线

- 新建 `e2e/helpers/r39-dense-fixture.ts`，**不改** R29 和 R30 夹具。用合成标题，不收真实新闻。200 个专题：约 35% 多来源（2–7 个平台），标题一行与两行混排，含长英文、数字与中文相连、日韩文；约 20% 没有独立摘要；另备双语、推广语摘要、部分“新上榜”与全部“新上榜”、单一来源失败。
- 新建 `scripts/qa/r39-metrics.mjs` 和采集脚本。参照 `scripts/measure-chrome-budget.mjs`，记录验收表 B 组各项。采集控制在约一分钟，超时就按页面拆开。
- 截图范围：头版、专题、报摊、GitHub、热力、收藏、研判台、设置；`studio-white` 与 `charcoal-ink`；1180×760、1440×900、1920×1080。
- 用真实新闻补看一次**暖炭黑墨**，此前没有拍到。只截图留在 `artifacts/`。
- 记录冻结清单哈希和移动入口体积。R38 为 522,345 B。

收工：夹具能复现简报中的主要问题，基线写入验收表。

## W1 修坏的地方

| 问题 | 位置 | 做法 |
| --- | --- | --- |
| 图标压在文字上 | `CommentSources.tsx:50,56`、`CommentsHeader.tsx:27,71,84`、`SiyuanExportSettings.tsx:130,135,143` | 图标改传 `icon=`。只有 `CommentsHeader.tsx:27` 亲眼见过错位，其余逐个核实 |
| 同类写法再出现 | `scripts/check-design-tokens.mjs` | 新增检查：非扁平 `EditorialButton` 的子节点里不得直接放图标，欠账 0，并配反例测试 |
| 星标含义相反 | `NewsstandOverview.tsx`、`channel-controls.tsx`、`ChannelDirectory.tsx`、`GitHubRepositoryDetails.tsx` | 实心为已置顶，空心为未置顶，提示文字与 `aria-pressed` 不变 |
| 空列表仍有“加载更多专题” | `LiveWireRail.tsx`、`WatchlistRail.tsx` 及其传参 | 当前列表为空时不显示。先确认筛选后为空但后面还有数据的情况，此时须保留继续查找的入口 |
| 两种“最早”互相矛盾 | `TopicSpreadTimeline.tsx`、`ProvenanceSourceRow.tsx` | 按设计交接改桌面文案，四语同步 |
| 推广语当摘要 | `src/views/pulse/` 新建小函数 | 只滤掉整段均为关注、扫码等推广语的摘要，附正反例。拿不准就显示 |
| 研判台重复提示 | `AnalysisUnavailable.tsx` | “模型还不能用”只说一次，按钮仍有不可用原因 |
| 同一信源在侧栏两处高亮 | `ChannelDirectory.tsx` | 只高亮用户点的那一处。从别处进入时优先置顶组 |

## W2 外壳

- 侧栏按目标图改间距，底部合成一排。涉及 `Sidebar.tsx`、`SidebarNavigation.tsx`、`SidebarFooter.tsx`、`SidebarSourceStatus.tsx`、`CategoryNavList.tsx`。
- 底部一排在日文、韩文和 130% 缩放下可能放不下。放不下时自动变两排，不截断网络状态。
- 折叠到 56px 的状态、置顶空区的拖放目标、更新红点 `data-update-badge` 都要保留。
- 数字快捷键仍只在悬停或聚焦时出现，样式改得不像未读数。
- 宽屏：在 `src/styles/desktop/layout.css` 的 ≥1600px 段覆盖 `--gn-shell-max-w: 100vw`，并去掉外壳左右边线。**不改** `themes.css` 的 1680px，`tests/window-controls.test.ts` 会检查它。顶栏右侧避让会自动按新值计算，需在 1600、1920、1960、2560 宽实测窗口按钮不重叠。
- 中英文间距规则加在桌面样式层。先于 W3 完成，因为它会改变折行。检查高亮批注、双语、查找和大纲跳转不受影响。
- 同步修改 `docs/ui-design-system.md` 中“宽屏纸面最大 1680px”。

## W3 列表和头版

**W3a 可变行高，先不改外观。** 当前 `VirtualList` 按固定行高计算可见区、总高和选中定位，使用者共 4 处：热点列表、频道列表、关注专题、收藏文章。

- 给 `VirtualList` 加可选的测量模式，**默认仍走原来的固定行高**。只有热点列表开启，其余三处不变。
- 用估算高度加已测高度算前缀和，未见过的行用估算值，按 `getKey` 记住测量结果。数据、栏宽、字号、语言变化时失效重算。
- 视口上方的行变高或变矮时补偿 `scrollTop`，首个可见行不能跳。译文到达会改变标题行数，这是最常见的触发情形。
- 覆盖快速拖动滚动条、键盘跳到末行、筛选、加载更多、返回后恢复位置、折叠再展开。
- `.gn-virtual-row` 有 `overflow: hidden`，行内不能放弹层。它在共享样式里，只能在桌面层覆盖测量所需的高度。

`tests/r58-desktop-performance.test.ts` 必须**一字不改**通过。

**W3b 热点列表。** 涉及 `LiveWireRow.tsx`、`LiveWireHeader.tsx`、`LiveWireRail.tsx`、`LiveWireFilterPanel` 和 `src/styles/desktop/realtime.css`。

- 行本身是按钮，里面不能再套按钮。行内小折线用 `aria-hidden` 静态图形，可展开的 `RankSparklinePopover` 移到专题页。W3 与 W4 之间先留在原处，避免中途丢功能。
- 当前首行上沿 128px，两行标题改高后首屏条数容易跌破旧门槛。先收紧列表头间距，不得用缩小点击区或字号换条数。
- 排序仍叫“按热度”“按最新”，旧脚本按文字查找。

**W3c 头版。** 涉及 `FrontPageOverview.tsx`（现 302 行，拆出条目组件）。两列用自适应网格，不新增宽度断点。保留 `data-front-page-lead`、`data-front-page-deck`、`data-front-page-scroll` 和“已看完”“刷新头版”等可访问名称。

**G1**：给用户看列表与头版，亮暗各一张，另附 1180 和 1920 宽。

## W4 专题页

- `PulseTopicSummary.tsx` 重排，新建传播轨迹组件，接管热度、平台、名次和折线。保留 `id="topic-spread-timeline"`，`usePulseRail.tsx` 要滚动到它。
- 只有一个平台时，轨迹收成一行文字，不画孤零零的点线。平台多于一行放得下的数量时换行，不出横向滚动条。
- 时间线尚在加载、为空或读取失败时，仍用 `cluster.sources` 显示热度与平台，不能整块消失。轨迹异步到达时尽量不推动下方报道。
- “返回头版概览”的可访问名称不变，界面可显示短文字。
- 引用信源导语：原文至少 60 字，与标题不重复，非推广语。标明来源，点击打开该信源。
- 覆盖徽章、历史回流、相关报道收起、外部评论保持现有行为。
- 标题用 `text-wrap: balance` 或 `pretty`，避免末行只剩一个字。

**G2**：给用户看单来源、多来源、双语三种专题。

## W5 其余页面

- **W5a 报摊**：同排卡片用 `subgrid` 对齐。覆盖不足 5 条、加载失败、无缓存、大字号和 1180 宽。分类筛选、地区、文件夹和“常用置顶”标签页全部保留。
- **W5b GitHub**：`GitHubRepositoryRail.tsx` 的榜单切换换行，时段与刷新另起一行。列表头仍要符合 R38 的中栏三行预算，超出就把时段并入第一排，不改预算。
- **W5c**：先出图再动手，即 **G3**。热力页去掉与上层同名的“24h / 热力与趋势”重复，全空格子补一句说明；关注与收藏跟随列表样式；研判台居中并统一左边缘；设置只做对齐和间距。

## W6 收口

- 暖炭黑墨逐页检查，不能只沿用亮色规则。平台色点对比度不低于 4.5:1。**G4** 给用户看暗色四页。
- 四语、五种纸面、90/100/130% 缩放、冷静阅读、减少动态效果、键盘全程。
- 全量检查，填写验收表，更新 AGENTS、SPEC、CURRENT、INDEX 和 `docs/ui-design-system.md`。

## 每波必跑

互不影响的静态检查可同时跑。单测、构建和实窗分开，避免抢资源造成假失败。实窗始终在 `D:\GlassNews` 串行。

```powershell
pnpm typecheck
pnpm test --maxWorkers=2
pnpm verify:i18n
pnpm verify:skill-sync
node scripts/check-design-tokens.mjs
node scripts/check-core-line-limits.mjs
node scripts/check-redline-coverage.mjs
node scripts/check-markdown-links.mjs
pwsh.exe -NoProfile -File sweep-workbench.ps1
pnpm build
pnpm build:mobile
```

另跑本波相关实窗用例和 `e2e/r38-chrome-budget.spec.ts`，核对冻结文件对 `f18904b` 零差异。W3 加跑 `pnpm test:perf`。W6 跑完整 `pnpm test:e2e`、R7、R9、R10、R21 和离线 React Doctor。

## 旧测试会碰到哪里

只能随布局调整选择器和路径，不降低断言，每处写进验收表。下列名称和数值先按“不改”设计。

| 旧检查 | 它要求什么 |
| --- | --- |
| `tests/r58-desktop-performance.test.ts` | 固定行高下的挂载数量、可见范围和 `scrollTop` |
| `tests/window-controls.test.ts` | 1680px、44px、152px 与 `min-[1960px]:hidden` 原样存在 |
| `e2e/r31-realtime-page.spec.ts` | 首屏完整话题 1180 宽 ≥7、1440 宽 ≥9；列表头 ≤2 行；标题距右缘 ≤16px；隐藏的操作不能被点中 |
| `e2e/r38-chrome-budget.spec.ts` | 工具行数、首段位置、玻璃数量、每组至少两个动作 |
| `e2e/r17-front-page.spec.ts`、`tests/r31/realtime-page.test.ts` | “刷新头版”“返回头版概览”“已看完”等名称 |
| `e2e/r29-ux-honesty-and-ja-layout.spec.ts` | 不可用原因说得清楚，日文不溢出 |
| `scripts/verify-desktop-acceptance.mjs`、`verify-r6`、`verify-r7` | “按热度”“常用置顶”文字与虚拟列表标记。旧脚本不改 |

## 风险和退路

| 风险 | 早发现 | 退路 |
| --- | --- | --- |
| 可变行高导致跳动、选中错位 | W3a 单独验收 | 关闭测量模式，回到固定行高，保留新的行内排版 |
| 首屏条数变少 | W3b 每次改行距都量 | 先减头部间距，再把两行行高收向 80px |
| 改到移动端 | 每波比对冻结目录和移动入口体积 | 把改动移到桌面样式或调用处 |
| 间距规则影响高亮、代码 | W2 跑批注和查找用例 | 规则只留在标题和列表 |
| 合并后找不到功能 | 对照保留清单逐项点一遍 | 恢复原入口，不自行决定删除 |
| 做到一半又减过头 | G1–G4 看图 | 按用户意见调整后再继续 |

回退用 `git revert` 对应波次的提交，不涉及数据。W3b 依赖 W3a，回退 W3a 须一并回退 W3b。W4 依赖 W3b 中小折线的移动，回退 W3b 时检查 W4。W5 各部分互不依赖。

## 必须停下来问用户

想删改保留清单里的任何一项；需要改冻结文件、依赖或旧断言；某波门槛达不到；看图节点；任何推送、标签或发布。
