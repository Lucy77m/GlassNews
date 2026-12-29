# R38 验收记录

起点 main@9ff062e。W0–W6 门禁通过，已本地收口，零推送、零 tag。旧测试调整按波登记。仅在临时用户目录使用已有 QA 文章样本，数据不进入产品。

## W0

运行 node scripts/measure-chrome-budget.mjs，隔离 R30 临时库，100% CSS 尺寸。artifacts/r38-baseline/metrics.json 和 28 张 PNG 留在本机。按正文或列表前可见控件中心相差至少 9px 分行，缺少可见锚点记 null。亮暗纸面相同，热点主/中栏 4/2 行，首段 406.59 / 388.59px，6 宿主含 2 单项。收藏中栏 4 行，首项 221px。28 场景页面横向溢出均为 0。

门禁日志 artifacts/r38-w0-gates。首次单 worker 命令面板冷启动超时，单文件 7/7，双 worker 全量复跑 2269 通过、22 跳过。类型、设计、行数、红线、链接、四语、Skill、双构建、工作台、冻结检查均通过。

## W1

每波门禁通过，单测 2269 通过、22 跳过。首轮推演色板硬编码触发设计测试，改以原色混合 48% 暗纸墨色，五色在 #242320 上计算最低 5.83:1。平台朱红在徽章底上由 4.45 调至约 4.80，亮纸保留原色。分段按钮采用独立类，补齐 DossierWorkspaceIntro 图标。实窗对比度见 W5。

## W2

每波门禁通过，2269 单测通过、22 跳过。artifacts/r38-preview 的 28 场景预检中，热点主/中栏 2/2，首段均 248.59px，2 宿主，单项 0。收藏中栏仍为 4 行。

- e2e/r16-progress.spec.ts 等首条热点再打开视图菜单，按 menuitemradio 进入回访。初次因重建超时，复测通过。
- e2e/r18-rumor-and-provenance.spec.ts 先开视图菜单再点原 testid，通过。
- e2e/helpers/r30-curation-reading.ts 从菜单进入，显式返回键退出。键盘旅程通过。
- e2e/r29-ux-honesty-and-ja-layout.spec.ts 展开覆盖摘要后核实独立来源，追加 Escape 关闭断言。P18 通过。
- tests/linux-renderer-parity.test.ts 从两组顶栏玻璃收紧为一组，另保留无关宿主。就绪后命中 0，撤销就绪后恢复 1，Windows 仍为 0。
- tests/window-controls.test.ts 报摊要求 0，设置恰好 1 且至少两动作，保留展开与收起断言。

## W3

全波门禁通过。单测 2269 通过、22 跳过。100% 实窗 R31 W5.3 键盘、R34 副驾驶、R37 W4 批量导入与分页 3/3 通过。收藏中栏 3 行，首项 181px。统计展开状态按会话记忆，选题单按接口 200 上限标 200+。

- tests/r31/settings-page.test.ts 折叠状态由允许换行改为强制 8 个标签、单行、可横滚。
- e2e/r34-framing-docs-recall.spec.ts 与 e2e/helpers/r36-library.ts 范围按钮变为 radio，选中态逐处改查 aria-checked。
- e2e/r37-batch-and-library.spec.ts 直接选本地文档侧栏标签，非空库从精读主动打开导入区，两处返回改点导入本地文档。加入选题单从唯一中栏列表触发。

## W4

每波门禁通过。桌面 JSX 节点按 className 值长度（去掉最外层引号或花括号）大于 80 统计，原生按钮 143 → 16。Badge 提供五色、两尺寸与填充/描边。原 146 处小圆角也包含输入框、按钮与列表，非徽章控件使用桌面同值的控件圆角。FilterChip 支持原生 summary，保留导出键盘路径。ListRow 保留直接子按钮。研判无结果时用紧凑状态与同页来源，保留模型失败和重试原因。

## W5

每波门禁通过，2270 通过、22 跳过。tests/r31/design-foundation.test.ts 新增反例，逐项验证层序、半径、字号、图标、死类、单项组、断点与长按钮。构建检查以产物 HTML 首次层序声明为准。宽度查询 3 条，长原生按钮 16，其他新增欠账均 0。层序在 HTML 先建立，不能仅按打包 CSS 的输出位置推断优先级。

实窗预检 62/70，失败路径修正后逐项复测通过。新增 e2e/r38-chrome-budget.spec.ts 四项覆盖双纸面双宽、5 视图、设置双态、副驾驶、选题单及 1600px 下 90/100/130% 实际缩放。一次暗纸启动等待精确尺寸超时，未改尺寸断言，复测通过。暗纸平台点 4.801–5.829，禁用主按钮暗 4.927、亮 5.043。150% 的视图栏、阅读工具栏和纸面三个边框计算宽度均 0.666667 CSS px × 1.5 = 1.0000005 物理 px，保留 Chromium 自带取整。仅验证采样处宽度。

旧实窗逐项同步如下。
- e2e/r20-experience-and-watches.spec.ts 多来源摘要也显示覆盖徽章，点击后验证原五维和声明，增加 Escape 关闭。
- e2e/helpers/r30-curation-reading.ts 分组标题精确到 h3，避免同时选中新空态 h2，保留键盘焦点检查。
- e2e/helpers/r30-ja-deepviews.ts 日语 README 改查 radio。先断言侧栏选题单计数 1，再注入工作区故障。独立的 limit 200 侧栏刷新单独响应，保留工作区两次读取和失败恢复断言。
- e2e/helpers/r30-dpi-optics.ts 宿主上限 8 → 5，选题标题定位到状态区 strong，保留原生选中项、就绪、裁切与零绘制断言。无刷新与对比时将导入素材从更多菜单提到顶栏，保留真实双动作。
- e2e/r31-stop-the-bleeding.spec.ts 快捷键分类由设置内容区改为页面内唯一标签。
- e2e/r33-extraction-performance-calm.spec.ts 阅读、诊断分类分别改查页面内标签，开关仍在设置区内检查。

## W6 前后对照

使用 node scripts/measure-chrome-budget.mjs --after 复采。artifacts/r38-baseline 与 artifacts/r38-after 各含 28 张 PNG 和 metrics.json，按同名文件配对。数值从 W0 指向 W6，位置及溢出用 CSS px，— 表示没有匹配的可见正文或列表锚点。副驾驶行度量底层纸面。

| 纸面 | 窗口 | 场景 | 主栏行 | 中栏行 | 首段 | 中栏首项 | 宿主 | 单项 | 溢出 |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| studio-white | 1180×760 | realtime | 4 → 2 | 2 → 2 | 406.59 → 246.19 | 128 → 128 | 6 → 2 | 2 → 0 | 0 → 0 |
| studio-white | 1180×760 | channels | — → — | — → — | — → — | — → — | 2 → 1 | 2 → 0 | 0 → 0 |
| studio-white | 1180×760 | github | — → — | — → — | — → — | — → — | 3 → 1 | 3 → 0 | 0 → 0 |
| studio-white | 1180×760 | watchlist | 3 → 2 | 4 → 3 | 333.59 → 250.59 | 221 → 181 | 5 → 1 | 3 → 0 | 0 → 0 |
| studio-white | 1180×760 | ai_desk | — → — | — → — | — → — | — → — | 2 → 1 | 2 → 0 | 0 → 0 |
| studio-white | 1180×760 | settings | — → — | — → — | — → — | — → — | 2 → 1 | 1 → 0 | 0 → 0 |
| studio-white | 1180×760 | copilot | 4 → 2 | 2 → 2 | 406.59 → 246.19 | 128 → 128 | 6 → 2 | 2 → 0 | 0 → 0 |
| studio-white | 1440×900 | realtime | 4 → 2 | 2 → 2 | 388.59 → 246.19 | 128 → 128 | 6 → 2 | 2 → 0 | 0 → 0 |
| studio-white | 1440×900 | channels | — → — | — → — | — → — | — → — | 2 → 1 | 2 → 0 | 0 → 0 |
| studio-white | 1440×900 | github | — → — | — → — | — → — | — → — | 3 → 1 | 3 → 0 | 0 → 0 |
| studio-white | 1440×900 | watchlist | 3 → 2 | 4 → 3 | 333.59 → 250.59 | 221 → 181 | 5 → 1 | 3 → 0 | 0 → 0 |
| studio-white | 1440×900 | ai_desk | — → — | — → — | — → — | — → — | 2 → 1 | 2 → 0 | 0 → 0 |
| studio-white | 1440×900 | settings | — → — | — → — | — → — | — → — | 2 → 1 | 1 → 0 | 0 → 0 |
| studio-white | 1440×900 | copilot | 4 → 2 | 2 → 2 | 388.59 → 246.19 | 128 → 128 | 6 → 2 | 2 → 0 | 0 → 0 |
| charcoal-ink | 1180×760 | realtime | 4 → 2 | 2 → 2 | 406.59 → 246.19 | 128 → 128 | 6 → 2 | 2 → 0 | 0 → 0 |
| charcoal-ink | 1180×760 | channels | — → — | — → — | — → — | — → — | 2 → 1 | 2 → 0 | 0 → 0 |
| charcoal-ink | 1180×760 | github | — → — | — → — | — → — | — → — | 3 → 1 | 3 → 0 | 0 → 0 |
| charcoal-ink | 1180×760 | watchlist | 3 → 2 | 4 → 3 | 333.59 → 250.59 | 221 → 181 | 5 → 1 | 3 → 0 | 0 → 0 |
| charcoal-ink | 1180×760 | ai_desk | — → — | — → — | — → — | — → — | 2 → 1 | 2 → 0 | 0 → 0 |
| charcoal-ink | 1180×760 | settings | — → — | — → — | — → — | — → — | 2 → 1 | 1 → 0 | 0 → 0 |
| charcoal-ink | 1180×760 | copilot | 4 → 2 | 2 → 2 | 406.59 → 246.19 | 128 → 128 | 6 → 2 | 2 → 0 | 0 → 0 |
| charcoal-ink | 1440×900 | realtime | 4 → 2 | 2 → 2 | 388.59 → 246.19 | 128 → 128 | 6 → 2 | 2 → 0 | 0 → 0 |
| charcoal-ink | 1440×900 | channels | — → — | — → — | — → — | — → — | 2 → 1 | 2 → 0 | 0 → 0 |
| charcoal-ink | 1440×900 | github | — → — | — → — | — → — | — → — | 3 → 1 | 3 → 0 | 0 → 0 |
| charcoal-ink | 1440×900 | watchlist | 3 → 2 | 4 → 3 | 333.59 → 250.59 | 221 → 181 | 5 → 1 | 3 → 0 | 0 → 0 |
| charcoal-ink | 1440×900 | ai_desk | — → — | — → — | — → — | — → — | 2 → 1 | 2 → 0 | 0 → 0 |
| charcoal-ink | 1440×900 | settings | — → — | — → — | — → — | — → — | 2 → 1 | 1 → 0 | 0 → 0 |
| charcoal-ink | 1440×900 | copilot | 4 → 2 | 2 → 2 | 388.59 → 246.19 | 128 → 128 | 6 → 2 | 2 → 0 | 0 → 0 |

## W6 终检

首轮门禁与实窗全部通过后，离线 Doctor 报总 23、桌面 16，超出 17 / 10 上限。多出的 8 条均由 R38 引入，修复后重建并重跑全部检查，下列均为最终源码的结果。日志在 artifacts/r38-w6-gates/final，首轮日志在其上一级。

- 单测 2,270 通过、22 跳过、0 失败，分两片各单 worker 运行。中途一次与构建并行时，tests/r31/layer-stack.test.ts 命令面板用例未等到输入框，单文件 7/7，随后全量两次均通过，与 W0 记录的冷启动超时相同。首轮另有一次完整单 worker 运行，结果同为 2,270 / 22。
- 类型、设计、行数、红线、链接、四语、Skill 51/9/7、双构建、工作台均通过。移动入口 522,345 B，上限 819,200 B。设计欠账全 0，长原生按钮 16，上限 40。
- 100% 缩放实窗 70/70，R38 单跑 4/4，R7 8/8，R9 8/8，R10 14/14，R21 40/40。R7、R9、R10、R21 均以 force-scale-100 运行。最终构建重采 28 场景，数值与上表逐项一致。
- React Doctor 0.9.23 离线，原仓与干净源码同为 15 条可维护性告警，桌面 8、移动 7，0 error/security/a11y，与 R37 持平。官方分 NOT_RUN。
- git diff 9ff062e 对移动、核心、玻璃库、themes.css、palette.ts、tests/fixtures、artifacts/r28、依赖清单、electron、.github、docs/assets 均为空。

W6 源码改动如下，未改任何测试。

- 其余 9 个桌面文件的 Sparkles 换为普通编辑图标，桌面源码引用为 0。移动端按冻结保留。
- 覆盖详情改用原生 dialog。亮暗纸面实拍核对定位、文字色、无裁切，Escape 后焦点回到徽章。
- 收藏子视图请求改由 WorkspaceModals 直接写入标签状态，不再等 WatchlistView 挂载后回传。实窗从命令面板打开最近阅读，标签正确选中。
- 拆分 EditorialButton、PulseViewToggle、TopUtilityBar 与本地文档状态，日期和大小格式化移入 local-doc-format.ts。行为不变。

## 未实测与限制

- NOT_RUN：Doctor 官方分、macOS / Linux 实窗、日韩母语校对、安装包、旧套件在原生 150% DPI 下的完整复跑。
- 150% DPI 只验证视图栏、阅读工具栏和纸面三处边框的计算宽度，未逐条检查其余分隔线。
