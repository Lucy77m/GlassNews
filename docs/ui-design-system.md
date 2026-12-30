# 编辑大报、暖炭黑墨与 Liquid Glass 规范（UI Design System）

> 更新日期：2026-12-30（v0.2.0 · Stage R44 · 方案 B `4+1` 编辑大报）
> 本文档确立 GlassNews 的亮色现代编辑大报北极星、方案 B `4+1` 空间布局、内置本地正文阅读排版尺度，以及 [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass) 的精确使用边界、性能预算与 Tailwind v4 / CORS 护栏。

## 1. 审美北极星与视觉红线

* **设计基准**：**现代编辑大报工作台（Broadsheet + Craft 纸墨克制 + Folo 高密度桌面阅读秩序 + 亮色杂志长文精读）**，辅以克制精确的 **Apple Liquid Glass** 物理折射控件作为交互焦点。
* **核心原则——「瑞士编辑部 × macOS 原生桌面 × Apple Liquid Glass」**：
  * **两层到三层清透纸面景深**：外框底板（`--canvas`）托住侧栏、顶栏与右侧辅栏；65% 主阅读工作区作为洁净浮起纸面（`--sheet`，`rounded-[14px]`）微浮起；核心操作焦点作为 **Apple Liquid Glass** 悬浮其上；
  * **同心圆角体系（Concentricity）**：外框主浮起纸面 `14px`、弹窗与抽屉 `14px`、内嵌面板 `10px`、普通控件 `6px`，页面级操作可用胶囊形；彻底杜绝满屏 `rounded-full` 胶囊汤与 `border-l-[3px]` 弯折彩条；
  * **双层光学玻璃架构**：
    1. **真 WebGL2 核心层**：每视口 3–5 个核心交互使用 `bilalgursen/liquid-glass`（`GlassButtonGroup` 顶栏工具组及右侧栏折叠键、`GlassTabs`、`GlassActionButton`、`GlassSlideToConfirm`、`GlassCard`、`GlassLayer` Toast），以清透水晶（`clear` / `tint 0.48–0.78`）为主；
    2. **共享休眠控件层 + 干练微圆角触感层**：设置开关采用真实 WebGL2 `controls/Switch`（共享休眠运行时，静止 0 帧且不占 `[data-glass-host]` 配额）；普通按钮与信息流/阅读器操作按钮统一收口为 `6px` 微圆角 `EditorialButton`（严格 `28px / 32px` 两档）；图标关闭键统一使用 `.gn-icon-btn`。
* **桌面窗口与方案 B 导航形态（已锁定）**：
  * **左侧 `220px` 可折叠固定导航边栏**（收起 `56px`，`Ctrl/Cmd + \` 切换）：分为 **信息主区（① 实时热点 · ② 平台与频道 · ③ 关注与收藏）** + 随主视图切换的情境目录+ 细线分隔后 **可选增强区（④ AI 研判台）**；底栏呈现网络模式与信源健康指示（如 `国内直连 · 9/10 源正常`）；
  * **顶部 `44px` 无边框融合拖拽工具条**：集成真实「刷新热点」操作与嵌套 `GlassButtonGroup` 顶栏工具胶囊（「刷新热点 | 双语对照[跨语种激活] | 更多（导入素材、导出报告）」+ 独立 `32px` 右侧辅栏折叠键 `Ctrl/Cmd + Shift + \`）；Windows/Linux 保留独立高区 `WindowControls`（`--gn-win-controls-safe: 152px`，恒定 `32px` 呼吸净距）；
  * **全站统一空间骨架**：浏览视图使用左情境导航（220/56px）、35% 中列表与 65% 右纸面。研判与设置使用 65% 主区与 35% 右检视栏。同类视图保持分隔线对齐。单源热点直达纯净正文，多源专题渐进披露。频道媒体目录随左栏切换，正文与原貌网页共用单行工具栏。
* **v1 硬禁忌 & Anti-Slop 清单**：
  * **默认亮色、严禁赛博霓虹**：默认纸面仍为 `studio-white`；桌面夜间可选暖炭黑墨或茄紫黄油（默认关闭，可跟随系统深浅色）；**严禁**黑底霓虹、发光边框、纯 `#000000` 暗黑与赛博金融屏元素；
  * **严禁**背景大模糊光晕球（ambient pastel blobs）、`Sparkles` 星星图标 Logo/徽章、多层白卡嵌套（box-in-box）、三列同构 SaaS 卡片墙、满屏胶囊药丸（pill soup）、以及任何非分层的全局重置 CSS。

---

## 2. 现代出版纸墨 Color & Surface Tokens

### 2.1 基础表面与语义色板（默认：素白画廊 · 瑞士蓝）

保留 4 套已通过 WCAG AA/AAA 对比度守卫的亮色出版纸墨主题（默认**素白画廊** `#F3F4F6` / `#FFFFFF` / 瑞士蓝 `#1B54C6`，另有**精装书页**、**财经新闻纸**、**建筑石纸**），并在 R15 新增第 5 套可选出版级夜间纸面 **暖炭黑墨（`charcoal-ink`）**：暖炭底 `#131312` / 纸面 `#1E1D1A` / 象牙墨字 `#ECE8E0` / 次级 `#B8B2A7` / 暖古铜金强调 `#C99E61`（WCAG AA ≥ 4.5:1，无纯黑、无霓虹光晕）；`getLightGlassCardOptics` / `getExportLightOptics` 对暗纸面返回烟熏矿石玻璃参数（`tintColor: palette.surface`、`borderColor: '#ECE8E0'`、`borderAlpha: 0.13`、`outlineAlpha: 0.05`）。`globals.css` 硬编码浅色 inset 阴影统一改用 `--inset-highlight` / `--inset-shadow` token，保证亮色 4 套零退化与暖炭纸面无杂白边。

| Token 类别 | 精确色值（默认主题） | 用途说明 |
| :--- | :--- | :--- |
| `--canvas` | `#F3F4F6` | 最外层桌面银灰底板、侧栏、顶栏与右侧辅栏统一底色 |
| `--sheet` | `#FFFFFF` | 65% 主阅读/正文/研判浮起纯白纸面底色（`rounded-[14px]`） |
| `--paper` | `#FAFAFB` | 列表选中与次级纸面底色 |
| `--sidebar` | `#F3F4F6` | 左侧 220px 固定边栏底色（与 `--canvas` 融为一体） |
| `--surface` | `#FFFFFF` | 局部聚焦浮卡与控件底色 |
| `--glass-surface` | `#FFFFFF` | `controls/*` WebGL2 采样基色 |
| `--ink` | `#111214` | 主标题、核心正文与表头碳墨主色 |
| `--ink-muted` | `#4B4F58` | 次级摘要、平台名、作者栏与辅助说明 |
| `--ink-subtle` | `#616671` | 时间戳、引用编号 `[S#]`、快捷键提示（对画布 ≥ 5.23:1，满足 WCAG AA） |
| `--rule` | `rgba(17, 18, 20, 0.095)` | 1px 报业结构分割线（替代厚重圆角盒边框） |
| `--rule-strong` | `rgba(17, 18, 20, 0.16)` | 悬停态分割线、表格基线与交互控制描边 |
| `--input-border` | `rgba(17, 18, 20, 0.24)` | 输入框与选择框可见边界 |
| `--segment-track` | `rgba(17, 18, 20, 0.055)` | 全站分段控制器与切签统一轨道底色 |
| `--accent` | `#1B54C6`（瑞士蓝） | 唯一主强调色：主动作按钮、选中态标识、主要趋势与交互高亮 |
| `--vermilion` | `#B8382B`（砖红） | 质疑方立场、负面情绪、同步异常提示与「未成立」预测状态 |
| `--pine` | `#1E6B47`（松青） | 信源健康正常、正向信号与「符合预期」预测状态 |
| `--amber` | `#8A530B`（深琥珀） | 争议升温提醒、模拟声明标签、登录墙降级提示与「部分偏差」状态 |

> 注：历史遗留组件中使用到的 `var(--danger)` 将在 R1/R4 统一补齐或迁移为 `var(--vermilion)`，禁止出现未定义语义变量。

---

## 3. 排版、本地正文阅读尺度与文案规范（Typography & Copy）

* **100% 离线本地字体栈（禁止外部字体 CDN）**：
  * **主力无衬线（UI、榜单与正文）**：`"Inter", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", sans-serif`；
  * **社论衬线点缀（本地打包字体）**：用于头版大标题、正文阅读器长文标题/引述与导出海报标题（`'Newsreader', 'Noto Serif SC', 'Source Han Serif SC', 'Songti SC', 'Microsoft YaHei UI', 'PingFang SC', Georgia, serif`）；
  * **等宽数字**：热榜排名、热度值、时间、引用角标 `[S1]` 强制启用 `font-variant-numeric: tabular-nums`。
* **内置本地正文阅读器排版规格（Zero-AI Reader）**：
  * **行宽与行高**：正文列宽锁定 `max-w-[66ch]`（跟随用户 `measureCh` 设置 `60/66/72ch`），行高 `1.7`（跟随 `bodyLeading`），字号严格 `≥ 14.5px`（全站所有最小辅助文字 `≥ 12px`）；
  * **安全结构化渲染**：只渲染主进程 `Readability` 清洗后的白名单块（`heading` / `paragraph` / `blockquote` / `list` / `code` / `image`），正文内插图统一圆角 `var(--r-md)` 且经本地 `image-proxy` 加载，**零新增 WebGL2 玻璃宿主**；
  * **顶部常驻动作条**：平台徽标 + 发布时间 + 显式「在浏览器打开原文」+「收藏」+ 可选「AI 深入研判」；遇登录墙站点使用 `--amber-soft` 纸面提示卡诚实展示公开导语与打开原文入口。
* **冷静编辑部中文主界面文案规范（受 `tests/copy-hygiene.test.ts` 守卫，R2 随导航重构同步更新测试词表）**：
  * **去术语化与去 AI 门神化**：全站界面严禁暴露内部开发词（`BYOK`、`What-If`、`Pulse`、`Live Wire`、`Swarm`、`Milestone`、`TopicCluster`、`TopicSnapshot`、`TopicChange`、`controls/*`、`[data-glass-host]`、`safeStorage`、`localStorage`、`2D Canvas`）与游戏/黑话词（`热点脉搏 / 红蓝圆桌 / 群体沙盒 / 复盘账本 / 封存 / 投喂 / 胶囊 / 群落 / 已应验 / 已证伪`）；
  * **方案 B 统一标准词典**：
    * 主导航：`实时热点` / `平台与频道` / `关注与收藏` / `AI 研判台`；
    * 网络模式：`纯国内直连` / `全球全源`；
    * 全网分类：`全部` / `综合热榜` / `科技与 AI` / `财经快讯` / `社会与民生` / `文娱与社区`；
    * 头版视角：`多源脉络` / `平台分布` / `双语对照` / `中文观点` / `英文观点` / `信源原文`；
    * 议题状态：`未关注` / `关注中` / `已暂停` / `已处理` / `已关闭`；
    * 核验四态：`符合预期` / `部分偏差` / `未成立` / `无法判断`。

---

## 4. `bilalgursen/liquid-glass` 使用矩阵

`bilalgursen/liquid-glass` 基于 **React 19 + Tailwind CSS v4 + 单上下文 WebGL2 SDF 折射与弹簧物理**。组件按职责严格落位，严防为了视觉效果造成滚动卡顿或预算超标：

| 组件名 | 在 GlassNews 中的精确落位 | 风格与约束要求 | 严禁使用场景 |
| :--- | :--- | :--- | :--- |
| **`GlassButtonGroup`** | **顶栏 `TopUtilityBar` 快捷工具组**、设置诊断页导出/导入组 | `material="clear"`（`tint={0.48–0.55}`），多按钮合一只占 1 个宿主 | 不可在热榜列表行或正文阅读流内重复挂载 |
| **`GlassTabs`** | **实时热点视角切换 & 排序、AI 研判台子切换、设置右栏预览切换** | 自适应宽度 `w-fit`，同心圆角胶囊滑块 | 不可用于大段长文标题容器 |
| **`GlassActionButton`** | 唯一核心强触发动作（如「进入多方研判」/「核验结果」） | 保留小液滴融并动效；确保 `@layer base` 不覆盖 `box-content` | 严禁在信息主列表或正文阅读器堆放多个玻璃动作按钮 |
| **`GlassButton`** | 每表面唯一主动作（`QuickCapture`、`ExportPreview`、抽屉提交、空态主刷新） | 统一 `pull={false}` 保证桌面点击精度 | 严禁把玻璃主按钮用在列表行内或次级操作上 |
| **`GlassSlideToConfirm`** | **1) AI 研判台「滑动确认 · 记入预测复盘」**<br>**2) 设置页诊断「滑动确认 · 恢复全部默认设置」** | 作为防误触发提交门禁 | 严禁挡住首屏新闻阅读；不用于普通关闭/取消 |
| **`RangeSlider` / `Checkbox` / `Switch`** | **设置页全部开关 (`Switch`)**（设置页时间轴等非推演场景；推演视图改用语义化纯 CSS 勾选框与原生 range，绝不复用带 `cursorLight` 的控件） | 走共享休眠 WebGL2 `controls/*` 运行时（不占 `[data-glass-host]`）；**父容器必须 `overflow-visible`** | 不可加 `overflow-hidden` 裁切 |
| **`GlassCounter`** | **实时热点条数、频道条目数、预测复盘顶部统计 KPI** | 纯 DOM 滚轮数字动画（不占 WebGL2 宿主机预算），开启 `tabular-nums` | 不可用于静态纯文本年份/ID |
| **`GlassCard` & `GlassLayer`** | **`QuickCaptureModal`、`ExportPreviewModal` 与全局液态悬浮 Toast** | 必须搭配 `@custom-variant dark` 隔离与显式 `LIGHT_GLASS_CARD_OPTICS` | **绝对禁止套在新闻列表条、正文段落或辩论发言上！** |

---

## 5. WebGL2 性能预算、降级策略、Tailwind v4 与工程护栏

1. **视口内同时活跃的折射控件预算**：
   * 同一视口内同时可见的 WebGL2 `[data-glass-host]` 元素数量**严格控制在 `≤ 5` 个**；
   * 滚动热点流、平台完整热榜列表、本地正文阅读段落与收藏列表一律保持纯 CSS 哑光纸白/浅底，**新增组件严禁增加玻璃宿主预算**。
2. **真实上游属性与优雅降级（Fallback）必测**：
   * 上游 `liquid-glass` 真实使用的 DOM 属性为 **`data-glass-host`**、**`data-glass-ready`** 与 **`data-glass-fallback`**；
   * 在无 WebGL2 或开启 `prefers-reduced-motion: reduce` 时，必须实测 `[data-glass-fallback]` 保持高对比度、边框清晰、文字不裁切且完整可读。
3. **Tailwind CSS v4 `@layer`、`dark:` 隔离与 React 19 `<GlassStyles>` 提升铁律**：
   * 在 Tailwind v4（`@import 'tailwindcss';`）下，严禁未包裹在 `@layer ...` 中的全局重置规则覆盖 `box-content`；
   * 维持 `index.html` `<head>` 显式声明 `<style>@layer properties, theme, base, gn-components, utilities;</style>`，项目自研样式写入 `@layer gn-components { ... }`（不得写入 `@layer components`），且在 `@import 'tailwindcss';` 后紧接 `@custom-variant dark (&:where(.dark, .dark *));`。
4. **本地图片代理防 Canvas 跨域污染（强制约定）**：
   * 第三方热榜与新闻正文配图/头像若直接跨源加载且无 CORS 响应头，WebGL2 在抓取底层 DOM 绘制折射纹理时会出现画布污染报错或图片变白块；
   * **硬规则**：所有外部图片必须统一经过本地图片代理（`electron/backend/image-proxy.ts`）加载后再渲染进 DOM。
5. **前端模块化结构边界**：
   * 业务代码按职责拆分为 `src/components/{shell,common,reader,drawers,modals,charts,settings}/`、`src/views/{pulse,channels,watchlist,ai-desk}/`（及内部承接视图）与 `src/settings/`；禁止将全站多视图堆入单个 `App.tsx`，禁止编写压缩单行 CSS。

---

## 6. 排版、密度语义 Token 与设置页规范

1. **排版与密度语义 Token（`src/styles/globals.css`）**：全站字号缩放采用 `--font-scale` + `max(12px, calc(... * var(--font-scale)))` 硬钳下限，**严禁使用 CSS `zoom`**。
2. **设置页 65/35 壳层级覆盖层（`SettingsOverlay`）**：覆盖 `<main>` 并保留侧栏与 44px 顶栏，内部严格锁定 `65% / 35%` 中轴与单行 6 分类切签；底层 `<main>` 通过 `inert` 保活隐藏。
3. **桌面十套纸面**。经典五款和桌面新增五款均支持按住试看。默认素白画廊，跟随系统默认关闭。导出沿用经典色，详见下文 R40。
4. **R15 双态视图与数据可视化约束**：实时热点顶栏提供「头版精读 65/35」↔「24h 爆发热力榜」双态切换（不增加左侧导航条目）；跨平台扩散时间线、单源排名微折线、24h 分时段热力矩阵一律使用纯 CSS / 内联 SVG，零重型图表库、零新增 WebGL 绘制；`[data-glass-host] ≤ 5` 与双尺寸静止/移鼠 0 绘制在亮色与暖炭纸面均须成立。

中栏使用细线分隔、两层行排版和渐显次级操作。专题追踪与阅读器低频动作归入更多菜单。

## R5.8 桌面性能与中栏翻译

侧栏和列表栏即时切换，内容仅淡入 120ms。顶栏和消息用 tinted 玻璃，滚动容器保持原生滚动合成。

## Stage R16

回访复用实时热点精读布局。趋势使用轻量 SVG 或 CSS，表示缺失采集区间。

## Stage R17

头版概览沿用编辑大报字体层级、细线、留白与纸面色彩：左栏 65% 显示 `今天要闻` / `重要变化` 列表与覆盖脚注，右栏 35% 保留实时流；差异证据以并列前后报道与原句呈现，新增命令仅文本与细线强调，不新增玻璃宿主与 WebGL 绘制，1440×900 与 1180×760 无横向溢出与裁字。设置 → 阅读新增「实时热点默认首屏（头版概览 / 直接精读）」。四语文案键 `pulse.r17.*` / `settings.frontPage*`。

## Stage R31 桌面视觉基础

桌面样式在 `src/styles/desktop/`，只由 `src/main.tsx` 引入，规则写在 `@layer gn-components`，每个文件 ≤380 行。移动端直接读取 `src/styles/global/`，所以共享变量的值不改，桌面在自己的目录里覆盖。本节与上文旧数字不同时，桌面以本节为准。

| 项目 | 桌面取值 |
| --- | --- |
| 字号 | `--text-caption` 12 来源与时间 · `--text-ui` 14 控件 · `--text-lead` 16 列表标题 · `--text-section` 20 区块标题 · `--text-headline` 28 头条；随 90–130% 缩放，下限 12px。`--text-body` 是用户的阅读字号，不参与 |
| 圆角 | 控件 `--r-sm` 6 · 卡片 `--r-md` 10 · 浮层 `--r-lg` 14 |
| 边界 | `--input-border` 与滚动条滑块在五套纸面上均 ≥3:1 |
| 滚动条 | 10px 槽、无箭头；Windows 高对比度模式交还系统样式 |
| 大标题 | `--font-display`：Newsreader 加内置 Noto Serif SC。只作用于大标题，默认开启（W3 起）；“标题字体”可改回与正文相同，日语、韩语保持原字体 |

基础控件在 `src/components/common/`：

- `TextField`、`SelectField`：标签、提示、错误说明与输入框自动关联；工具栏里用 `labelHidden`，名称仍会播报。
- `FilterChip`：可开关的筛选项，状态写在 `aria-pressed`。`SegmentedControl` 的 `value` 可为 `null`，表示未选。
- `ContentState`：`kind` 取 `loading`、`empty`、`error`、`offline`、`stale`。失败与离线必须写原因和下一步，漏写时类型检查不通过。
- `requestConfirm`：页面内确认框，默认焦点在“取消”，代替 `window.confirm`。

实时热点页（W3 起，样式在 `realtime.css`）：

- 列表上方最多两行控件：标题、数量、排序；只看未读、筛选、全部标已读。其余条件放进“筛选”面板，按钮上显示生效项数。
- 列表标题占满整行，右侧留白 ≤16px。行内只留“已读”和“更多操作”，悬停或聚焦时浮出；隐藏时用 `opacity` 加 `pointer-events: none`，不用 `visibility`，否则焦点回不来。
- 选中行用浅底色加左侧 2px 强调线。已读靠文字颜色，另有供读屏用的文字。
- 不能回退的写入先经 `openUndoWindow` 等 5 秒再落库，退出应用时立即写入。

其余页面（W4 起）：

- 状态只用三种外壳：`PaneState` 占整栏，`ListState` 在列表内，`StateLine` 占一行。读取失败不能显示成“没有内容”。
- 行内最多三个可见动作，其余放进 `ListRowActions` 的“更多操作”。整张列表的批量动作放进标题旁的菜单。
- 设置里的弹窗表单用 `SettingsDialog`，勾选项用 `CheckField`、`CheckGroup`。空值与错值写在字段下方，提交时不清空已填内容；检查函数在 `src/lib/form-checks.ts`。
- 有未保存内容的表单调用 `useUnsavedGuard`；自带关闭按钮的用 `useGuardedClose`。离开设置统一走 `leaveUnsaved`。
- 删除和恢复一律经 `requestConfirm`，标题写出对象名称。
- 右栏没有内容时传 `null`，正文占满全宽，切换按钮一并隐藏。
- 设置行放不下时，控件换到下一行，分段控件里的文字折行，不出现横向滚动。

`node scripts/check-design-tokens.mjs` 基础检查覆盖以下四项。变量和 `gn-` 样式类都有定义、移动端代码不依赖桌面变量、桌面样式不外泄、原生弹框与固定黑白色为 0。只作标记用的名称写成 `data-*`。

## Stage R38 桌面阅读预算

主栏工具 ≤2 行，中栏 ≤3 行。常规玻璃宿主 ≤4，硬上限 5，单动作使用扁平按钮。精读正文无玻璃。筛选统一 FilterChip，徽章 Badge，列表 ListRow，按钮 EditorialButton，分段 SegmentedControl，空态 PaneState / ListState / StateLine，多项玻璃入口 GlassCapsule。

紧凑 1180–1279、标准 1280–1599、宽松 ≥1600。中栏宽 320–460px，宽屏外壳铺满窗口，正文保持居中和可读行长。主区使用 --gn-pane-x、--gn-pane-x-compact、--gn-pane-b。

设计检查的 --json 输出另列层序、桌面半径与字号、图标尺寸、未引用类、单子项玻璃组、宽度查询缺口与长类名原生按钮。前八项欠账为 0，长按钮上限 40。实窗预算由 e2e/r38-chrome-budget.spec.ts 验证。

## Stage R39 新闻优先

热点列表按标题测行高：单行 ≤63px，两行 ≤84px，标题用 --text-wire-title（15px）。收藏与关注沿用同一标题字号，行高固定 76px。同一信息同屏只出现一次，每个区域最多三档字号，带 28px 标题的页面可多一档。

选中态要一眼看得出：分段切换的选中块比底槽亮，暖炭黑墨也一样；FilterChip 不论用 aria-pressed 还是 aria-selected，都有底色、描边和加粗。开关跟随当前纸面，不写死亮色。已读只降标题字重与颜色，不给来源行加透明度。

外语放不下时，分段切换在标签内折行，筛选标签整枚换行，不断词、不出横向滚动。正文、说明与平台色点在五种纸面都不低于 4.5:1，由 e2e/r39-papers.spec.ts 验证。

## Stage R40 桌面纸面、按钮与动效

本节更新桌面规则。[设计交接](design/r40/spec-handoff.md)列出完整色值和各页布局，[验收表](design/r40/acceptance.md)记录检查范围。

### 配色

经典五款仍由共享色表提供。桌面另有紫晶深侧栏、蜜桃深青、藏青象牙、富士晨光四款亮色和茄紫黄油一款暗色。正文、说明文字与底色的对比度至少为 4.5∶1。深侧栏的悬停行和选中行统一用正文字色，数字也一样。来源使用本地字标，同一来源按默认分类着色。

| 桌面纸面 | 经典回退 |
| --- | --- |
| 紫晶深侧栏、富士晨光 | 素白画廊 |
| 蜜桃深青 | 财经新闻纸 |
| 藏青象牙 | 精装书页 |
| 茄紫黄油 | 暖炭黑墨 |

桌面用 `data-desk-paper` 指定彩色纸面，`data-paper` 始终表示经典回退。设置里的 `deskPaper`、`deskLightPaper`、`deskNightPaper` 都可省略。跟随系统时分别记住明暗选择。旧设置和不匹配的回退值按经典色显示。

基础色保留纯色。窗口、侧栏和主卡分别使用 `--gn-canvas-paint`、`--gn-sidebar-paint`、`--gn-lead-paint`。主卡包括头条、专题刊头和热力图。专题按内容区宽度排版，满 740px 时传播路线在右侧独立滚动，更窄时移至报道上方。

### 按钮与弹窗

普通操作沿用 `EditorialButton`，主按钮用强调色，次按钮用浅色渐变和内高光。禁用态保留灰阶。页面级操作由 `gn-pill-actions` 统一为胶囊形，设置、表单和行内按钮保留 6px 圆角。弹窗外壳圆角 14px。质感由桌面层 CSS 提供，同屏真玻璃宿主最多 5 个。

### 动效

桌面的 `--gn-dur-1/2/3` 分别为 150、200、240ms，用于按压和退场、按钮回弹和弹窗进入、抽屉进入。按压缩至 97%，过渡包含独立的 `scale` 属性。报摊卡片悬停上移 1px。关闭动效或启用系统减弱动效时遵循动效偏好。Ctrl+K 搜索即时开关，分组后的行序同时决定键盘导航顺序。
