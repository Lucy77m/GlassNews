> [!WARNING]
> **状态声明（2026-12-14 R0 方向复位）**：本规划基于复位前的旧 4 视图（`Pulse / Debate / Swarm / Ledger`）基线制定。自 2026-12-14 起，项目已切换至 [realtime-news-reset-plan.md](realtime-news-reset-plan.md)（Zero-AI First 免费实时热点 + 方案 B `3+1` 导航）：
> - 本文件 **Phase 2–4 旧 4 视图精修与移动端任务已暂停/由新蓝图取代**，当阶段冻结 `Swarm`（R10 已解冻）与 `src/mobile/`；
> - 仅保留并承接其中对新桌面架构仍成立的少数桌面 **P0 止血项**（`1.2` 编辑 `baseUrl` 防误删、`1.4` 无边框恢复页窗控与局部 `ErrorBoundary`、`1.6` 复盘 URL 逗号/非法日期分桶/YAML 转义、`2.2` 未定义 `var(--danger)` 与海报 `< 12px` 字号）至 R1/R4 落地；
> - 下文保留作为历史审阅与代码位置检索参考（不删档）。

# GlassNews 前端全面审阅综合规划与四阶段施工蓝图

> **文档状态**：定稿可执行（6 项产品与视觉决策已于 2026-12-14 确认，待按 Phase 1 → Phase 4 分批施工）  
> **编写日期**：2026-12-14  
> **适用代码基线**：`<repo-root>`（M2.1 + 桌面无边框窗控修复后基线；`src/app/App.tsx` 1,291 行；14 测试套件 / 99 用例通过）  
> **关联规范**：[SPEC.md](../plans/SPEC.md) · [CURRENT.md](../plans/CURRENT.md) · [ui-design-system.md](ui-design-system.md) · [m1.5-workbench-plan.md](m1.5-workbench-plan.md) · [glassnews-optical-guardrails](../.agents/skills/glassnews-optical-guardrails/SKILL.md)  
> **评审来源简称**：
> - **文档 A**：`GlassNews-前端全面审阅与修复规划.md`（2026-12-13，M2.1 基线，全量静态审阅 + WCAG 对比度实算 + 7 张实窗截图）
> - **文档 B**：`GlassNews-前端审阅与整改规划-2026-12-13.md`（2026-12-13，M1.5 Batch 1 旧基线，纯静态精读）
> - **文档 C**：`GlassNews前端审阅与改进规划_2026-12-14.md`（2026-12-14，M2.1 基线，代码阅读 + 本地浏览器 + Playwright 运行时实测）
> - **文档 D**：`GlassNews前端审阅与改进规划.md`（2026-12-13，M2.1 基线，静态审阅 + 5 张截图）

---

## 1. 背景、目标与已锁定的 6 项核心决策

### 1.1 背景与总目标

GlassNews 当前已完成 Milestone 1 黄金样板、Stage 8 Electron 实窗验收、M2 本地 RSS/Atom + SQLite + Debate 垂直闭环及 Electron 45 沙盒 Preload 窗控修复，即将进入**真实云端 Provider 实网验收**与**持续研究工作台精细打磨**阶段。

本蓝图将四份前置审阅报告在 `<repo-root>` 现行源码上进行逐行核验，剔除已修复过时项与死代码、裁决跨文档分歧，合并为按依赖排序的 **Phase 1 → Phase 4** 可执行施工计划，达成四项目标：

1. **开发与数据安全止血**：立刻打通移动端 `dev:mobile` 404 阻断，消除编辑 `baseUrl` 误删服务商、本地导入写错议题、无边框恢复页丢窗控、浏览器 Anthropic 400、复盘 URL 误截断与 YAML 注入等高危缺陷。
2. **状态治理与双轨闭环**：对 `App.tsx` 做精准三刀解耦，修通翻译中止/设置引用粒度竞态、Debate 多议题历史与防重入、后端 `Promise.allSettled` 分级降级及移动端核心链路，为真实云端 Provider 实网验收扫清障碍。
3. **双端无障碍与容器响应式**：补全 7 处弹窗/抽屉退场焦点竞态、移动端弹层焦点陷阱与 `≥ 44px` 触控热区、SVG 图表与 `GlassTabs` 对比度，并在合规桌面尺寸内引入 `@container` 容器查询。
4. **设计系统收敛与防回退**：收口 Tailwind v4 `@layer`、主题 Token 一致性、组件形制与双端术语，并固化自动化守卫单测与 Playwright 扩展矩阵。

### 1.2 已锁定的 6 项核心决策（施工硬输入）

以下 6 项在四份文档中存在分歧或待定之处，已于 **2026-12-14 正式拍板锁定**，后续各阶段必须严格遵照执行，不得擅自偏离：

| 编号 | 决策主题 | 已锁定方案 | 施工约束与落地位置 |
|---|---|---|---|
| **D1** | **`SettingsOverlay` 交互模式** | 维持「非模态工作区子视图」（保留顶栏返回入口与侧栏导航，不给顶栏/侧栏加 `inert`） | `SettingsOverlay.tsx` 与 `AppShell.tsx` 保持主内容 `inert`；补齐进入聚焦设置主体、关闭归还触发控件、`role="tabpanel"`、`aria-controls`、`Home`/`End`、`sr-only` 自定义标识及指示条 `ResizeObserver`（依赖 `fontScale`） |
| **D2** | **桌面端 `< 1180px` 视口边界策略** | 低于 `1180px` 仅显示清晰尺寸提示/引导切移动端，不做桌面窄屏单栏重构 | 严守 `CURRENT.md` 的 `1180×760` 最低验收底线；在合规视口（`≥ 1180×760`）内部将 `PulseView`、`OpticalPerspectiveLens`、`CohortShiftBand` 改为 `@container` 容器查询消除双栏挤压 |
| **D3** | **后端初始加载失败展示策略** | 允许继续浏览演示数据，但顶栏/横幅**持续展示**“本地数据读取失败 · 当前为演示数据”与显式重试按钮 | 禁用“仅弹 2.6s Toast 后静默回退 Mock”行为；错误状态与来源标记必须持久可见直到用户重试成功 |
| **D4** | **`DebateView`「追问」短期口径** | 采用显式视觉隔离方案——保留演示追问交互，但增加独立 `[模拟演示]` 视觉徽标与非模型样式隔离 | 移除「风险审视 · 补充核查」真实角色署名，明确标注“本地演示追问 · 非模型输出”，彻底区分于真实模型研判 |
| **D5** | **移动端功能边界** | 本轮仅修通与打磨现有 4 个 Tab（Pulse / Debate / Review / Settings），**不新增 `Swarm` 视图** | 移动端 `Swarm` 留待桌面端 Swarm 后端解冻后再评估，本轮聚焦开发链路、无障碍、`≥ 44px` 触控与 BYOK 翻译闭环 |
| **D6** | **Phase 4 主观视觉精修口径** | 1. `ivory-carbon` **保持**无彩色纯碳墨 `--accent`；<br>2. `stone-pine` 解决 `--accent` 与 `--pine` 同为 `#1B5C41` 完全重合的语义撞色（微调色相/明度或通过边框/底色拉开选中态与正面语义，并满足 WCAG AA ≥ 4.5:1），同步核查 `newsprint-burgundy` 区分度；<br>3. `GlassButton` **维持** `SPEC.md` 玻璃折射形态；<br>4. Pulse 三层翻译控件精简、Debate 移除右栏重复「双语对照」与右栏区块可折叠纳入 Phase 4 | Phase 4.1 客观样式清理与 Phase 4.2 主观视觉精修分离提交；主观精修必须先输出 Electron 实窗四主题对比截图并经人工视觉签收后定稿 |

---

## 2. 四份前置审阅文档的核验汇总（去伪存真与分歧裁决）

### 2.1 四份文档定位与采信策略

| 文档 | 基线与验证方式 | 核验评价 | 本规划采信策略 |
|---|---|---|---|
| **文档 A** | M2.1 + 窗控修复后；全量静态 + WCAG 对比度实算 + 7 张实窗截图 | 覆盖最全面、紧贴现行源码，绝大多数条目经源码复核属实；仅遗漏运行时才会暴露的 `dev:mobile` 404 与 Swarm 假 token 文案 | 作为**施工主清单底座** |
| **文档 B** | M1.5 Batch 1 旧基线（`App.tsx` 1147 行）；纯静态精读 | 11 项「严重」缺陷中绝大多数已在 M1.5 Batch 2 / M2 修复；但对主题完整性、组件性能与死代码洞察准确 | **剔除已修复项**，仅提取仍成立的主题/性能/结构细节 |
| **文档 C** | M2.1 + 窗控修复后；代码阅读 + 本地浏览器 + Playwright 快照实测 | 唯一含运行时实测，独家抓住 `dev:mobile` 404 阻断项，范围控制与产品边界取舍最审慎；覆盖深度略浅 | 作为**范围控制与关键决策校准层**（仅剔除死代码 `F10`） |
| **文档 D** | M2.1；静态审阅 + 5 张截图 | 补足了 Swarm 虚构消耗文案、`Promise.all` 全盘丢弃、核验离开确认、`gn-scroll-fade` 遮字、`dark:` 残留；存在 4 处阶段误判或红线冲突 | **甄别吸收**有效缺陷，**明确否决**违规 `11px` 建议与过时阶段前提 |

### 2.2 经源码核实已过时 / 误报 / 死代码剔除表（防返工备忘）

以下条目在当前 `<repo-root>` 代码中已不存在或属于零引用死代码/违规建议，**不进入 Phase 1–4 施工清单**：

| 原文档条目 | 来源 | 当前源码实况与精确位置 | 处置结论 |
|---|---|---|---|
| 全项目无 `ErrorBoundary` (`FE-01`) | 文档 B | `src/components/common/ErrorBoundary.tsx` 已挂载于 `src/main.tsx:18`、`App.tsx:1190`、`SettingsOverlay.tsx:182` | 剔除“从零新建”，仅补浮层/移动端边界与根级重载/关闭兜底 |
| `formatDateZh` 抛 `RangeError` (`FE-02`) | 文档 B | `src/lib/format.ts:82-90` 已校验 `Number.isFinite(Date.parse(isoDate))` 并返回 `'时间未知'` | 剔除 |
| `SwarmView` 只传最后一条自定义事件 (`FE-03`) | 文档 B | `SwarmView.tsx:242-246` 与 `swarm-engine.ts:91-141` 已支持并处理完整 `string[]` 数组 | 剔除 |
| `QuickCaptureModal` 剪贴板失败填入编造文本 (`FE-04`) | 文档 B | `QuickCaptureModal.tsx:71-84, 102` 已改为设置 `clipboardError`（`role="alert"`） | 剔除 |
| 术语表逐键写入击穿翻译缓存 (`FE-05`) | 文档 B | `ReadingExportSection.tsx:28-31, 266-275` 已改为 `glossaryDraft` + 「应用术语表」按钮提交 | 剔除 |
| `CalibrationDiagram` `min:0` / `?? 60` (`FE-06`) | 文档 B | `src/lib/calibration.ts:5-11` 已拆出 `0–49%` 与 `50–64%` 桶并严格过滤无效数字 | 剔除（仅保留空态 `(50%,50%)` 孤立点修复） |
| `cnSharePct` 夹取 `[10,90]` & `pickLeadQuote` 兜底 `example.com/S0` (`FE-07`/`FE-08`) | 文档 B | `src/lib/cluster-metrics.ts:95-115` 已移除夹取，无合法引文时返回 `null` | 剔除 |
| `sortCapsulesByUrgency` NaN 比较器 (`FE-09` 后半) | 文档 B | `src/lib/review-queue.ts:62-72` 已使用 `safeTimestamp` 安全排序 | 剔除排序项，仅保留已核验非法日期误分桶问题 |
| `ExportPreviewModal` 海报/复制缺 `try/catch` (`FE-10`) | 文档 B | `ExportPreviewModal.tsx:77-113` 已有完整 `try/catch` 与剪贴板检测 | 剔除（仅保留 `OpticsDiagnosticsSection` 剪贴板缺失） |
| `LedgerView` `now` 随筛选重置 (`FE-12`)、`exportSingleCapsule` 错用序号 (`FE-14`)、`role="radio"` 无方向键 (`A11Y-04`) | 文档 B | `LedgerView.tsx:167-174`（60s+focus 刷新）、`L286-302`（使用 `capsule.id`）、`L741-758`（roving tabindex + 方向键 + `isComposing`）均已实现 | 剔除 |
| `deleteProvider` 留下孤立槽位 (`FE-15` 前半) | 文档 B | `updateSettings` 同步走 `sanitizeSettings`（`src/settings/defaults.ts:326-346`），已自动重映射失效 `providerId` | 剔除槽位孤立项，保留保存密钥校验与防重入 |
| `SwarmView` Promise abort 永不 resolve (`FE-16`) | 文档 B | `SwarmView.tsx:81, 90-97, 263, 282` 已通过 `runResolveRef` 在 `clearRunTimers` 释放 | 剔除 |
| `TopicTabStrip` `010`/硬编码 4 ID/`aria-controls` (`FE-18`/`A11Y-06`)、`DuePresetPicker` 固定 id (`FE-20`)、`isComposing` 缺失 (`IX-01`)、`CommandPalette` 缺 `combobox` (`A11Y-03`)、抽屉不冻结 topbar (`IX-10`)、`SettingRow` 恢复默认缺 `aria-label` (`A11Y-05`)、导入缺 5MB 上限 (`LE-05`)、硬编码 `68%` 置信度、`TemperatureSpectrumBar` 2px 裁切 (`FE-21` 前半) | 文档 B | 均已在现行代码修复（见 `TopicTabStrip.tsx:46-73`、`DuePresetPicker.tsx:44`、`DebateView.tsx:242,358`、`CommandPaletteModal.tsx:348,391`、`InterviewDrawer.tsx:157`、`AppShell.tsx:99,108`、`SettingRow.tsx:26`、`OpticsDiagnosticsSection.tsx:84`、`TemperatureSpectrumBar.tsx:49-63`） | 全部剔除（`ContrastDrawer.tsx:130-134` 的 2px 裁切仍存在，已并入 `2.5`） |
| `glass-search.tsx` 弹性超调 (`F10`) | 文档 C | `src/components/liquid-glass/glass-search.tsx:130` 确有 `1.12` 曲线，但全仓 0 引用、未在 `liquid-glass/index.ts` 导出 | 剔除出主排期 |
| 顶栏“演示数据”徽标降至 `11px` | 文档 D §4.5 | 违反 [glassnews-optical-guardrails](../.agents/skills/glassnews-optical-guardrails/SKILL.md#L13)「自写 UI 文案严格 `≥ 12px`」红线 | **明确否决** |

### 2.3 跨文档 7 大核心分歧裁决摘要

1. **`SettingsOverlay` 焦点契约**：采纳文档 C + 文档 A，维持非模态工作区子视图（决策 D1），拒绝文档 D `inert` 顶栏/侧栏的阻断式方案。
2. **`App.tsx`（1,291 行）拆分节奏**：折中文档 A/B（全量拆至 `< 400` 行）与文档 C（完全不拆），只在 Phase 2 做三刀高收益解耦——拆顶层 `#capture` 入口、清 `setState`/`updateWorkspace` updater 副作用、抽离 `useBackendSync`，不以文件行数为硬性验收指标。
3. **桌面 `< 1180px` 窄屏与容器拥挤**：采纳文档 C 的边界克制（`< 1180px` 提示不重构，决策 D2）+ 文档 D/B 的 `@container` 容器查询（用于 `≥ 1180×760` 合规视口内部防止双栏挤压）。
4. **移动端 `Swarm` 视图**：采纳文档 A/C/D 隐含边界，不执行文档 B `P3-9` 补齐移动端 Swarm 的建议（决策 D5）。
5. **原生表单控件替换策略**：`App.tsx` 与桌面实窗可见 `[data-glass-host]` 峰值已达 **7 个**（逼近 `≤ 8` 上限），否决文档 B `P1-13` 引入玻璃 `Checkbox` 的提议；桌面 `QuickCaptureModal` 原生控件及移动端 `22px` Canvas `EditorialToggle` 均改为**纯 CSS 纸墨控件**，新增玻璃宿主严格为 **0**。
6. **主题配色与 `GlassButton`**：遵循决策 D6，保持 `ivory-carbon` 纯碳墨与 `GlassButton` 玻璃形态，修复客观静态色值泄露并仅处理 `stone-pine` 撞色与对比度缺口。
7. **`DebateView` 追问严重度与口径**：实码 `DebateView.tsx:151` 已有「演示追问已记录…」文本，并非“零标识”；但因仍混于第 2 轮且署真实角色名，仍按 P0 信任止血处理并按决策 D4 增加 `[模拟演示]` 视觉隔离。

---

## 3. 合并去重后的全量有效问题清单（7 大类 · 32 项）

### 类别 1：入口阻断、崩溃兜底与数据安全（P0）

| 编号 | 问题与源码证据（已核实） | 来源依据 | 优先级 |
|---|---|---|---|
| **1.1** | **移动端开发入口 `dev:mobile` 404 阻断**：`vite.mobile.config.ts:7` 设 `root: resolve(__dirname, 'mobile')`，`mobile/index.html:13` 引用越界相对路径 `../src/mobile/main.tsx`，开发服务器请求模块返回 404 无法挂载。 | 文档 C (`F1`) | **P0** |
| **1.2** | **编辑 `baseUrl` 瞬间误删服务商**：`ByokSection.tsx:459` 与 `MobileSettingsTab.tsx:381-386` 对 `baseUrl` 采用 `onChange` 直写 `updateSettings` → `migrateSettings` → `sanitizeProviders`（`src/settings/defaults.ts:274-275`）遇 `!isValidHttpUrl(baseUrl)` 直接 `continue` 丢弃条目（若为最后一个服务商还会重置为默认列表）。 | 文档 A (`WP-1.1`)、文档 B (`IX-03`) | **P0** |
| **1.3** | **本地 SQLite 模式下快速导入写错 Mock 议题**：`App.tsx:270` 定义 `seedClusters`，但 `handleCaptureSubmit`（`App.tsx:794, 798`）仍向 `captureMaterialToWorkspace` 和 `getEffectiveClusters` 传入静态 `clusters`。 | 文档 A (`WP-2.1`) | **P0** |
| **1.4** | **无边框存档恢复页丢失窗控 + 死代码 + 局部 `ErrorBoundary` 缺口**：`App.tsx:963-965` 在 `<AppShell>` 外提前返回裸 `<ContentState>` 导致无边框 `<WindowControls />` 与拖拽区消失，`L1191` 遗留不可达重复分支；`ErrorBoundary.tsx:1-22` 无「重新载入应用」与窗控兜底；`App.tsx:1046-1188` 抽屉/弹窗与 `src/mobile/main.tsx:17-20` 缺少局部/根级 `ErrorBoundary`。 | 文档 A (`WP-1.3`)、文档 D (`F6`)、文档 B (`FE-01` 残余) | **P0** |
| **1.5** | **浏览器模式 Anthropic 翻译 400 与 `syncFeeds` 假成功**：`browser-adapter.ts:139` 未过滤 `m.role !== 'system'`、`L148` 请求头 `'anthropic-version': '2026-10-21'` 违法、`L288` `syncFeeds` 返回 `[]` 触发绿色 0 条成功提示。（*跨层关联隐患*：`electron/settings-service.ts:401` 同样残留 `'anthropic-version': '2026-10-21'`，联调期需同步核查。） | 文档 A (`WP-1.3`) | **P0** |
| **1.6** | **复盘证据 URL 逗号误截断、已核验非法日期误分桶、Markdown YAML 未转义**：`LedgerView.tsx:262-265` 按 `/[\r\n,，]+/` 拆分合法含逗号 URL；`review-queue.ts:42-45` 先判 `!asDate(dueAt)` 使已核验记录误入 `invalid_date`；`export-markdown.ts:32-81` 未转义 YAML 字符串、空 `tags` 输出悬空 `  - `、多行摘要仅首行加 `> `。 | 文档 A (`WP-1.3`)、文档 B (`FE-09` 残余) | **P0** |

### 类别 2：事实可信度、模拟边界与硬红线违规（P0–P1）

| 编号 | 问题与源码证据（已核实） | 来源依据 | 优先级 |
|---|---|---|---|
| **2.1** | **`SwarmView` 冻结态虚构样本数与 Token 消耗承诺**：`SwarmView.tsx:260-279` 以 150ms 定时器模拟 20→100% 假进度并调用本地函数，却在 `L340-341, L438, L464` 展示“模拟样本 48 组 / 正在按新条件推演 / 预计消耗上限 18,600 tokens”。 | 文档 D (`F2`) | **P0** |
| **2.2** | **未定义 `var(--danger)` 与 `< 12px` 字号红线违规 + 海报排版缺陷**：`DebateView.tsx:205, 384, 392` 与 `SourcesSection.tsx:325` 共 4 处使用未定义的 `var(--danger)`（吞掉错误色）；`DebateView.tsx:394` 存在 `text-[11px]`；`export-poster.ts` 存在 8 处 `10.5px`/`11px`、`L214-215` 在 `includeSourceFooter=false` 时漏设 `ctx.font`、`L15-40` `wrapLines` 换行与超长单 token 截断及单行溢出。 | 文档 A (`WP-1.2`) | **P0** |
| **2.3** | **后端初始 `Promise.all` 单点失败全盘回退 Mock + `dataMode` 跳变**：`App.tsx:180-195` 五个请求用 `Promise.all`，任一 reject 即丢弃其余全部数据并仅弹 2.6s Toast 回退 Mock；`App.tsx:998` 用 `clusters.some(...)` 推断 `dataMode` 导致混排时标签在「演示/本地」间跳变。 | 文档 C (`F5`)、文档 D (`F5`/`N4`) | **P1** |
| **2.4** | **`DebateView` 演示追问视觉隔离 + `debate-session` 元数据失真 + `HelpGlossary` 过期文案**：`DebateView.tsx:144-154` 演示追问仍混于第 2 轮且署「风险审视 · 补充核查」；`debate-session.ts:14-54` 缺少显式 `isDemo`、硬编码 `round === 2 ? 2 : 1`、未按 `observerRole` 映射默认 `stanceSide`、未校验 `createdAt` 非法日期；`HelpGlossaryModal.tsx:108-136` 硬编码“当前演示期”并漏列 `Ctrl/Cmd+K` 等快捷键。 | 文档 A (`WP-2.1`/`4.3`)、文档 D (`F1` 修正) | **P0–P1** |
| **2.5** | **伪造图表数据、假 URL 与非法 CSS 宽度**：`AreaSparkline.tsx:45` 数据 `< 2` 点时硬造 `[40, 48]`；`CalibrationDiagram.tsx:103-110` 空样本时仍绘制 `(50%, 50%)` 孤立点；`workspace-actions.ts:355, 468` 与 `mobile-actions.ts:223` 为纯文本伪造 `https://glassnews.local/manual`；`QuickCaptureModal.tsx:219` 写入 `example.com/signals/...`；`TemperatureSpectrumBar.tsx:57, 61` 与 `ContrastDrawer.tsx:131-133` 无声量时写入非法 CSS `width: 暂无声量`（且 `ContrastDrawer.tsx:130-134` 多出 2px 分隔 span 裁切末尾）。 | 文档 A (`WP-1.2`/`2.1`/`2.3`)、文档 D (`F7`)、文档 B (`FE-21` 残余) | **P0–P1** |

### 类别 3：状态管理、异步竞态与读写闭环（P1）

| 编号 | 问题与源码证据（已核实） | 来源依据 | 优先级 |
|---|---|---|---|
| **3.1** | **`runActiveDebate` 覆盖历史/缺防重入/`debateError` 残留/`AnalysisUnavailable` 吞错**：`App.tsx:286, 295-306, 1237` 运行后用单议题结果覆盖全部 `backendDebateRuns`、切议题不重拉、`debateError` 跨议题残留、无并发重入与序号校验；`AnalysisUnavailable.tsx:7-22` 与 `DebateView.tsx:42-47` 缺 `actionDisabled`/`error` 透传允许双击且吞掉报错。 | 文档 A (`WP-2.1`/`2.2`)、文档 D (`F3`/`F4`) | **P1** |
| **3.2** | **`backendChanges` 展示与未读计数/标已读写路径脱节**：`App.tsx:216-219` 拼接 `visibleChanges`，但 `L321-332` 未读数与 `L1074-1081` 标已读只读写 `workspace.changes`（`workspace-store.ts:258-273`），导致后端变更永驻未读。 | 文档 A (`WP-2.1`) | **P1** |
| **3.3** | **翻译与设置联动竞态（全树重建引用掐断翻译、`AbortError` 污染全局错、取消键无效、水合覆写）**：`settings/store.ts:72-73` 每次提交经 `migrateSettings` 重建全部分区引用，触发 `TranslationToolbar.tsx:44` 与 `OpticalPerspectiveLens.tsx:68-77`、`BilingualText.tsx:48` 的 effect cleanup 中断翻译；`translation-store.ts:495-502` 把 `AbortError` 写入 `errorByKey`、`L483-490` 丢 `labelVersion`、`L168-173` 水合覆写内存条目且无 store 级 `AbortController` 供外部取消；`browser-adapter.ts:161` `fetch` 未透传 `AbortSignal`。 | 文档 A (`WP-2.2`)、文档 B (`ST-05`) | **P1** |
| **3.4** | **`settings/store` 混淆读/写状态、快捷键失步、`resetWorkspaceStore` 漏 `emit`、`dueReviewCapsules` 漏 `settings`**：`settings/store.ts:90-144` 用 `saveStatus` 报读取错（导致“重试保存”无操作）、冲突覆盖非冲突字段且误改 `shortcutStatus`、`resetSection('shortcuts')` (`L193-200`) 与 `importSettingsJson` (`L310-319`) 同步脱节；`workspace-store.ts:342` 置 `false` 未 `emit()`；`App.tsx:334-337` 未传 `settings`。 | 文档 A (`WP-2.1`/`2.2`) | **P1** |
| **3.5** | **`App.tsx` 精准三刀解耦与基础设施修复**：`#capture` 独立窗共享主窗快捷键与初始化轮询（`App.tsx:175-197, 369-391, 439-576, 927-958`）；`setState`/`updateWorkspace` updater 内含副作用（`L486-667, L748-803`）；probe effect 依赖含不稳定 `drawer` 对象与高频 `revision`（`L376-391`）；单槽 Toast 报错仍显示绿勾且与 `.gn-persistence-alert` 重叠（`L72-77, L1159-1170`）。 | 文档 A (`WP-2.1`)、文档 B (`ST-01/02/04/09`)、文档 C（控范围） | **P1** |
| **3.6** | **BYOK 探测单锁、密钥保存校验与诊断/RSS 异常处理**：`ByokSection.tsx:76, 154-212` 单一 `probeBusyId` 缺 `try/finally`；`L126-140, 576-582, 852-873` 密钥保存缺空校验/防重入；`MobileSettingsTab.tsx:416-427` 清密钥无二次确认；`OpticsDiagnosticsSection.tsx:58-62, 92-115` `getDiagnosticsMeta` 缺 `.catch`、导入报错吞具体信息、复制缺 `try/catch`；`SourcesSection.tsx:252-264` RSSHub `onBlur` + 按钮双提交。 | 文档 A (`WP-1.1`/`2.3`)、文档 B (`IX-04`/`LE-02`/`LE-05`) | **P1** |
| **3.7** | **`SwarmView` 状态丢失、推演期闭包覆写与全站 `GlassSlideToConfirm` 错误回调缺失**：`SwarmView.tsx:52-56, 77` 空推演分支卸载 `SwarmContent` 丢失 `forkStates`；`L225-258, 589-652` 运行期未禁用右栏控件且闭包覆写；`L459-498` 运行期卸载滑块使 `pendingLabel`/`successLabel`/`resetAfter` 失效并漏 `onConfirmError`；`DebateView.tsx:343-365` 滑块漏 `key` 与 `onConfirmError`。 | 文档 A (`WP-2.2`)、文档 B (`FE-17`) | **P1** |

### 类别 4：交互闭环与边界防护（P1–P2）

| 编号 | 问题与源码证据（已核实） | 来源依据 | 优先级 |
|---|---|---|---|
| **4.1** | **Pulse 主/右栏「关注」语义冲突、空态死按钮与队列筛选脱节**：`PulseView.tsx:299-315` 切换 `watching ↔ untracked`，而 `L560-566` + `LiveWireRail.tsx:225-237` 切换 `watching ↔ paused`；`PulseView.tsx:237-238` 空态传空回调而按钮仍可点；`L181-189, 246-250` 队列筛选排除当前议题时不同步。 | 文档 A (`WP-2.2`)、文档 B (`FE-11`/`FE-13`) | **P1** |
| **4.2** | **移动端业务闭环缺口**：`MobileApp.tsx:52-53` 未读取 `persistence` 恢复与错误状态；`L213-265` 切 Tab 卸载重置 `MobilePulseTab`；`L107-117` `handleToggleTrack`/`handleTogglePin` 闭包读取旧 `workspace`；`MobileSettingsTab.tsx` 缺 `translateModel` 槽位选择器与自定义服务商删除入口；`MobileDebateTab.tsx:22-77` 空态简陋且切议题不重置 `roundFilter`。 | 文档 A (`WP-2.3`)、文档 D (`N5`) | **P1** |
| **4.3** | **表单与浮层细节防护**：`LedgerView.tsx:160-165` 核验表单未保存切记录直接丢失；`DuePresetPicker.tsx:46-52` `min` 挂载锁定跨天失效；`InterviewDrawer.tsx:28-29` 切换群体/议题不重置对话；`CommandPaletteModal.tsx:347-367` 退场期未拦截 `Enter`；`ShortcutRecorder.tsx:14-31` 用 `event.key` 致 `Shift+数字` 录入失败；`DebateView.tsx:122-129` `jumpToSource` 定时未清理且未校验信源存在性。 | 文档 A (`WP-2.2`)、文档 B (`FE-19`)、文档 D (`F8`/`F9`) | **P2** |

### 类别 5：双端无障碍（A11y）与移动端触控人因（P1–P2）

| 编号 | 问题与源码证据（已核实） | 来源依据 | 优先级 |
|---|---|---|---|
| **5.1** | **7 处 Modal/Drawer 退场焦点栈竞态与冗余地标**：全部 4 个 Modal 与 3 个 Drawer 调用 `useDialogFocus(ref, onClose)` 均漏传 `!exiting`（`use-dialog-focus.ts:26-30`）；3 个 Drawer 存在嵌套 `<aside>` 冗余地标。 | 文档 A (`WP-3.1`) | **P1** |
| **5.2** | **移动端弹层焦点陷阱、表单标签、选择语义与 `<44px` 热区/安全区**：`MobileQuickCaptureSheet.tsx` 缺焦点陷阱/Escape/恢复/背景滚锁；`src/mobile/` 共 15 处未关联 `<label>`（0 处 `htmlFor`）、0 处 `aria-pressed`；`MobileSettingsTab.tsx` 复用 22px Canvas `EditorialToggle`（隐式引入 `liquid-glass`）、大量按钮 `28px`/输入框 `40px`、文字链接 `18–26px`；`mobile.css` 缺左右安全区、`MobileApp.tsx:329` Toast 固定 `bottom-24` 缺 `env(safe-area-inset-bottom)`。 | 文档 C (`F2`/`F3`/`F8`)、文档 A (`WP-3.3`) | **P1–P2** |
| **5.3** | **`SettingsOverlay` 非模态焦点契约与 Tabpanel/指示条同步**：`SettingsOverlay.tsx:77-181` 打开未移入焦点、关闭未归还焦点、缺 `role="tabpanel"`/`aria-controls`/`Home`/`End`、自定义蓝点未补 `sr-only`、指示条 `ResizeObserver` 依赖缺 `fontScale`。 | 文档 C (`F4`)、文档 A (`WP-3.1`/`4.2`) | **P2** |
| **5.4** | **SVG 图表、滑块与第三方控件对比度**：`DualForkChart.tsx:168-287` 与 `CalibrationDiagram.tsx:148-158` 外层/节点用 `role="img"` 屏蔽交互子节点且 `focus-visible:outline-none` 无焦点环（前者点击还依赖 `hoverHour`）；`AreaSparkline.tsx:120-127` `aria-hidden` 仅指针悬停可读；`RangeSlider.tsx:12-40, 190-205`（及 `SwarmView.tsx:396-407`）无 `ariaLabel`；`CohortShiftBand.tsx` 缺动态占比 `aria-label` 且「访谈」静止态对比度偏低；`glass-tabs.tsx:86-89` 未选中项 `text-neutral-500` 对比度仅 3.57–4.24:1（不达 AA）；四主题 `--input-border` 透明度 `0.24–0.26` 仅 ~1.72–1.83:1。 | 文档 A (`WP-3.2`)、文档 B (`A11Y-01/02/07`)、文档 C (`F7`)、文档 D (`S3`) | **P2** |
| **5.5** | **桌面键盘与语义收口**：`PulseView.tsx:136-154, 352-436` 状态菜单缺方向键/`Home`/`End`/首项聚焦/`Escape` `stopPropagation`；`LedgerView.tsx:243-253, 635-706` 核验/删除未移入焦点及滚顶、列表缺 `aria-pressed`；`TopicTabStrip.tsx:47, 55` 无匹配时全 `tabIndex={-1}`；`SettingRow.tsx:22` `<span>` 无 `htmlFor`；`OpticalPerspectiveLens.tsx:226-238` `<h3><BilingualText /></h3>` 产生 `h3 > div` 非法嵌套；`ByokSection.tsx:368, 594, 885` 与 `SwarmView` 错文缺 `role="alert"`；全站重复短按钮（「译」「重译」「`[S1]`」等）缺上下文 `aria-label`。 | 文档 A (`WP-3.1`)、文档 B (`FE-23`/`A11Y-05`/`IX-05`)、文档 D (`N2`) | **P2** |

### 类别 6：响应式与布局弹性（P2）

| 编号 | 问题与源码证据（已核实） | 来源依据 | 优先级 |
|---|---|---|---|
| **6.1** | **合规尺寸（1180×760）内容器查询改造与 Debate 右栏空间整理**：`PulseView.tsx:486` 与 `OpticalPerspectiveLens.tsx:119` 使用视口 `md:` 断点、`CohortShiftBand.tsx:59` 使用固定列宽，在双栏挤压时易拥挤或溢出；`DebateView.tsx:264-368`（与 `RailColumn.tsx:32` 无 `flex-wrap`）在 `1180×760` 下顶/底挤压正文高度。 | 文档 D (`S1`)、文档 B (`RS-06`)、文档 C (`F9`) | **P2** |
| **6.2** | **`SplitWorkspace` 减弱动效同步 + 清理死 prop + `< 1180px` 尺寸提示**：`SplitWorkspace.tsx:86-91` 在 `reduced` 早退分支漏调 `followGlass`；`L14` 声明死 prop `mainAriaLabel` 从未消费；`AppShell.tsx` 低于 `1180px` 缺少最低尺寸提示。 | 文档 A (§5.5)、文档 B (`FE-24`)、文档 C (`F6`) | **P2** |
| **6.3** | **`Sidebar` 折叠筛选与标题高度、`LiveWireRail` 点击死区与「重点」互遮**：`Sidebar.tsx:293-306` 折叠态 `<select>` `text-transparent` 看不见当前筛选且 `L142` 硬编码 `h-[44px]`；`LiveWireRail.tsx:33-74, 203-270` 顶部「重点」短接掩盖状态且整行头部为点击死区。 | 文档 D (`N3`)、文档 A (`WP-4.1`/`4.3`)、文档 B (`IX-07`) | **P2** |

### 类别 7：设计系统收敛、样式治理与品牌精修（P2–P3）

| 编号 | 问题与源码证据（已核实） | 来源依据 | 优先级 |
|---|---|---|---|
| **7.1** | **`globals.css` `@layer` 统一与排版样式修复**：`@layer` 仅在 HTML `<head>` 声明且漏 `components`；`globals.css:465-553` 存在 89 行零引用死代码 `.gn-glass-*`；`L591-840` `.font-*`/`.animate-*`/重复 `.tabular-nums` 未分层；`L384-387` `.gn-prose` 漏 `max-width: var(--measure-body)`；`BilingualText.tsx:59-69, 119-124, 228-237` 原文/未翻译态丢失排版类。 | 文档 A (`WP-1.2`/`4.1`)、文档 B (§3.8.4) | **P2–P3** |
| **7.2** | **多主题色值完整性与 `dark:` 清理**：`format.ts:3, 18-58` 导入静态 `PALETTE` 导致平台圆点不随主题；`palette.ts:337-343` `COHORT_PALETTE` 未随主题解析；`globals.css:28-41` `--scrim`/`--shadow-*`/`--r-*` 仅在 `:root` 且含冷灰/纯白高光；`mobile/index.html:7` `theme-color` 硬编码 `#EFECE5` 且不随纸面同步；`glass-slide-to-confirm.tsx:1000-1042` 残留 7 处 `dark:`。 | 文档 A (`WP-4.1`)、文档 B (`RS-02`/`03`)、文档 D (`S5`) | **P3** |
| **7.3** | **组件形制统一与性能解耦**：`LedgerView.tsx:327` 与 `ExportPreviewModal.tsx:205` 误把 `.gn-input` 当按钮；`SwarmView.tsx:529-559` 同排按钮 28px vs 32px 高度差；`QuickCaptureModal.tsx:164-251` 原生控件未统一为纯 CSS 纸墨控件；`EditorialToggle.tsx:18-19` 每实例订阅 `useSettings()`；3 处重复实现 `roving tabindex`；31 处散落像素圆角、9 档图标尺寸、11 处未缩放 KPI 大字。 | 文档 A (`WP-4.2`)、文档 B (`ST-06`/`07`/`IX-02`) | **P3** |
| **7.4** | **双端术语/角标统一与 `gn-scroll-fade` 动态化**：`MobileApp.tsx:37-49, 300-304` 术语（「脉冲/今日脉动/辩论/复盘」）与角标全红（`--vermilion`）跟桌面端不一致；`globals.css:429-432` `gn-scroll-fade` 在 16 个滚动容器滚到底时仍遮淡末行。 | 文档 A (`WP-4.3`)、文档 B (`RS-07`)、文档 D (`S2`/`S4`) | **P3** |
| **7.5** | **主观视觉精修与主题撞色处理（Phase 4.2，须人工视觉签收）**：依决策 D6 保持 `ivory-carbon` 与 `GlassButton`；解决 `stone-pine` `--accent`/`--pine` 同色（`#1B5C41`）与 `newsprint-burgundy` 区分度；精简 Pulse 三层翻译、移除 Debate 右栏重复「双语对照」并探索右栏可折叠区块；`CohortShiftBand` 去伪可点 hover 并提亮「访谈」；图表悬停定高去抖；统一三态卡片、顶栏三级权重与 `GlassNewsMark` 落款。 | 文档 A (`WP-4.3`)、文档 B (§3.8)、文档 D (§4.5) | **P3（待签收）** |

---

## 4. 四阶段可执行施工蓝图（Phase 1 → Phase 4）

### Phase 1 / P0：开发闭环恢复、数据安全与信任止血

> **阶段定位**：先打通移动端调试链路并清零会导致数据损坏、红线违规、崩溃无门或信任误导的 P0 缺陷。

- **P1-1 修复移动端开发入口 404（优先第一笔）**
  - **涉及文件**：`mobile/index.html`、`vite.mobile.config.ts`
  - **改动**：修正 Vite `root: mobile` 下的脚本引用与路径解析，使开发态与打包态均稳定解析 `src/mobile/main.tsx`。
  - **验收**：`pnpm dev:mobile`、`pnpm build:mobile`、`pnpm preview:mobile` 均无 404、首页四 Tab 正常挂载。
- **P1-2 修复编辑 `baseUrl` 误删服务商与 BYOK 基础保护**
  - **涉及文件**：`src/components/settings/sections/ByokSection.tsx`、`src/mobile/views/MobileSettingsTab.tsx`、`src/settings/defaults.ts`
  - **改动**：引入 `baseUrlDraftById` 与 `baseUrlErrorById`，仅在 `onBlur` / `Enter` 且通过 `isValidHttpUrl` 时提交 `patchProvider`；非法输入保留草稿并展示 `role="alert"` 错误。
  - **验收**：清空或改写任意服务商 `baseUrl` 中间态不删除该服务商，补单测覆盖。
- **P1-3 修复本地导入写错议题、存档恢复页死胡同与 `ErrorBoundary` 兜底**
  - **涉及文件**：`src/app/App.tsx`、`src/components/common/ErrorBoundary.tsx`、`src/mobile/main.tsx`
  - **改动**：`handleCaptureSubmit` 改用 `seedClusters`；删除 `App.tsx:963` 裸返回与 `L1191` 死代码，在 `AppShell` 内提供带「导出损坏原件 / 备份并重置 / 重新载入」的恢复面板；`ErrorBoundary` 增加 `scope`、错误详情折叠、「重新载入应用」及根级无边框关闭兜底，并补齐所有浮层与 `src/mobile/main.tsx` 边界。
  - **验收**：本地 SQLite 模式导入归入正确议题；模拟损坏存档仍保留标题栏与 `<WindowControls />`。
- **P1-4 修复浏览器模式 Anthropic 400 与 `syncFeeds` 假成功**
  - **涉及文件**：`src/platform/browser-adapter.ts`
  - **改动**：Anthropic payload 过滤 `m.role !== 'system'` 并把 `anthropic-version` 更正为 `'2023-06-01'`；`syncFeeds` 返回明确失败提示而非 `[]`。（同步提醒核查 `electron/settings-service.ts:401` 的同源版本头。）
  - **验收**：单测断言 Anthropic 请求体不含 `system` role 消息且版本头正确。
- **P1-5 清零未定义 `var(--danger)`、`< 12px` 字号、排版丢失与非法宽度**
  - **涉及文件**：`src/views/debate/DebateView.tsx`、`src/components/settings/sections/SourcesSection.tsx`、`src/lib/export-poster.ts`、`src/components/common/BilingualText.tsx`、`src/components/charts/TemperatureSpectrumBar.tsx`、`src/components/drawers/ContrastDrawer.tsx`
  - **改动**：4 处 `var(--danger)` 改为 `var(--vermilion)`；移除 `DebateView.tsx:394` `text-[11px]`；`export-poster.ts` 全部字号升至 `≥ 12px`、修复 `L214` 漏设 `ctx.font` 与 `wrapLines`/单行溢出；统一 `BilingualText` `primaryClass` 覆盖原文/未翻译态；温差条与对照抽屉改用 `${share ?? 0}%`，无声量隐藏中线并修 `ContrastDrawer` 2px 裁切。
  - **验收**：全局扫描 `var(--danger)` 为 0、`< 12px` 为 0。
- **P1-6 修复复盘证据 URL 逗号截断、已核验非法日期分桶与 Markdown 导出**
  - **涉及文件**：`src/views/ledger/LedgerView.tsx`、`src/lib/review-queue.ts`、`src/lib/export-markdown.ts`
  - **改动**：证据链接仅按换行拆分并去重；`resolveReviewBucket` 优先判定已核验状态，再对 `pending` 判 `invalid_date`；YAML 字符串统一 `JSON.stringify`、空 `tags` 不输出 `- `、多行摘要逐行补 `> `。
  - **验收**：单测覆盖含逗号 URL、已核验坏日期分桶、含引号/换行标题导出。
- **P1-7 止血模拟文案、假数据与假 URL（按决策 D4）**
  - **涉及文件**：`src/views/swarm/SwarmView.tsx`、`src/views/debate/DebateView.tsx`、`src/components/charts/AreaSparkline.tsx`、`src/views/ledger/CalibrationDiagram.tsx`、`src/lib/workspace-actions.ts`、`src/mobile/lib/mobile-actions.ts`、`src/components/modals/QuickCaptureModal.tsx`
  - **改动**：删除 Swarm「48 组样本 / 18,600 tokens」虚构描述，改写为「本地演示推演（未调用模型）」；Debate 演示追问增设 `[模拟演示]` 视觉徽标并移除「风险审视 · 补充核查」署名；`AreaSparkline` `< 2` 点与 `CalibrationDiagram` 空样本改为空态渲染；纯文本导入置空 `url: ''` 并禁用外链；示例链接改为可区分的演示占位行为。
  - **验收**：随机查看 Debate 追问与 Swarm 推演均明确可辨为模拟演示，无伪造链接与假样本曲线。

**Phase 1 退出门禁**：`pnpm typecheck`、`pnpm test`（含新增 P0 回归单测）、`pnpm build`、`pnpm build:mobile` 全通；`pnpm dev:mobile` 首屏挂载零 404。

---

### Phase 2 / P1：状态与异步治理、双轨收口与核心交互闭环

> **阶段定位**：治理异步竞态与全局状态耦合，让本地数据、翻译与 BYOK 流程稳健可用；**本阶段退出后即可衔接真实云端 Provider 实网验收**。

- **P2-1 `App.tsx` 三刀精准解耦与后台读取容错（按决策 D3）**
  - **涉及文件**：`src/app/App.tsx`、`src/components/shell/TopUtilityBar.tsx`
  - **改动**：① 抽离顶层 `CaptureWindowEntry`，彻底隔离 `#capture` 与主窗快捷键/轮询；② 清零 `setState` 与 `updateWorkspace` updater 内部副作用；③ 抽离 `useBackendSync`，初始读取改用 `Promise.allSettled`（核心失败持续展示“本地数据读取失败 · 当前为演示数据”与重试按钮，非核心局部降级），稳定 `dataMode` 来源判断；收敛 probe effect 依赖，Toast 补 `tone` 并避让 `.gn-persistence-alert`。
  - **验收**：`<StrictMode>` 下无双写副作用；断掉任一非核心后端接口不影响主视图，核心失败有常驻错误与重试入口。
- **P2-2 闭环 `Debate` 运行、历史记录与变更未读状态**
  - **涉及文件**：`src/app/App.tsx`、`src/views/debate/DebateView.tsx`、`src/components/common/AnalysisUnavailable.tsx`、`src/lib/debate-session.ts`、`src/lib/workspace-store.ts`
  - **改动**：`runActiveDebate` 补防重入、请求序号校验、按 `topicId` 合并 `backendDebateRuns`、切议题重拉历史并清空 `debateError`；`AnalysisUnavailable` 补 `actionDisabled` 与 `error` 透传；`DebateSession` 补显式 `isDemo`、支持多轮、校验 `createdAt` 并映射 `stanceSide`；统一 `visibleChanges`（含 `backendChanges`）的未读计数与已读标记；`dueReviewCapsules` 补传 `settings`。
  - **验收**：A 议题研判失败切 B 议题不残留错误；本地研判不覆写其他议题历史；后端变更可正确标已读。
- **P2-3 根治翻译中止竞态与设置/工作区存储缺陷**
  - **涉及文件**：`src/lib/translation-store.ts`、`src/components/common/TranslationToolbar.tsx`、`src/components/common/BilingualText.tsx`、`src/views/pulse/OpticalPerspectiveLens.tsx`、`src/settings/store.ts`、`src/lib/workspace-store.ts`、`src/platform/browser-adapter.ts`
  - **改动**：`BilingualText` / `TranslationToolbar` / `OpticalPerspectiveLens` 仅依赖影响翻译的原始字段并等待 `hydrated`；`translation-store` 登记 store 级 `AbortController` 供工具栏取消外部请求、`AbortError` 不写入 `errorByKey`、保留 `labelVersion` 并与内存缓存合并、增设 `clearSessionDisplayMode()`；`browser-adapter` 透传 `AbortSignal`；`settings/store` 拆分 `loadStatus` 与 `saveStatus`、按字段合并水合冲突、同步 `resetSection('shortcuts')`/`importSettingsJson` 与系统快捷键；`resetWorkspaceStore` 置 `false` 立即 `emit()`。
  - **验收**：翻译进行中改主题/折边栏不断流；点击取消可真正中止自动翻译且不留红错。
- **P2-4 补齐 BYOK 异常闭环与四视图交互收口**
  - **涉及文件**：`ByokSection.tsx`、`OpticsDiagnosticsSection.tsx`、`SourcesSection.tsx`、`PulseView.tsx`、`LiveWireRail.tsx`、`SwarmView.tsx`、`LedgerView.tsx`、`InterviewDrawer.tsx`、`QuickCaptureModal.tsx`
  - **改动**：`ByokSection` 改 `probeBusyById` + `try/finally`、密钥保存改 `<form>` 防重入、删除/清理 `await + try/catch`；`OpticsDiagnosticsSection` 补 `.catch`、导入错误信息透传与剪贴板 `try/catch`；`SourcesSection` 去除双提交；Pulse 统一主/右栏关注为 `watching ⇄ untracked`、空态禁用「模拟拉取更新」、队列筛选同步议题；Swarm 提前空领域守卫并将 `forkStates` 提升至 `SwarmView`、运行期禁用右栏控件与函数式合并、手动调时刻停止播放、防重复记入复盘、运行态不卸载滑块并全站接入 `onConfirmError`（Debate 滑块补 `key`）；Ledger 核验表单切换记录增加离开确认；InterviewDrawer 切换群体/议题重置对话并滚底。
  - **验收**：BYOK 探测异常按钮自动解锁；Swarm 推演期间操作右栏不丢失条件。
- **P2-5 补齐移动端现有 4 Tab 核心业务闭环（按决策 D5）**
  - **涉及文件**：`src/mobile/MobileApp.tsx`、`src/mobile/views/MobileSettingsTab.tsx`、`src/mobile/views/MobileDebateTab.tsx`
  - **改动**：`MobileApp` 监听并展示 `persistence` 恢复/重试横幅、保持 `MobilePulseTab` 筛选与滚动状态不因切 Tab 丢失、修复 `handleToggleTrack`/`handleTogglePin` 闭包过期 Toast；`MobileSettingsTab` 补齐 `translateModel` 槽位选择器、自定义服务商删除与清密钥二次确认；`MobileDebateTab` 规范空态并在切议题时重置 `roundFilter`。
  - **验收**：移动端可完成配置服务商 + `translateModel` 槽位并跑通翻译，切 Tab 不丢状态。

**Phase 2 退出门禁**：本地 SQLite 导入/研判/标已读全通；翻译竞态消除；移动端 BYOK 翻译跑通；**具备进入真实云端 Provider 实网验收条件**。

---

### Phase 3 / P2：双端无障碍达标、触控人因与容器响应式

> **阶段定位**：全站键盘可达、屏幕阅读器语义完整、移动端达到触控人因底线、合规桌面尺寸消除布局挤压。

- **P3-1 修复 7 处 Modal/Drawer 退场焦点栈竞态与边界防护**
  - **涉及文件**：4 Modal（`CommandPaletteModal`、`ExportPreviewModal`、`HelpGlossaryModal`、`QuickCaptureModal`）、3 Drawer（`ChangeLogDrawer`、`ContrastDrawer`、`InterviewDrawer`）、`DuePresetPicker.tsx`、`ShortcutRecorder.tsx`、`DebateView.tsx`
  - **改动**：7 处浮层统一传入 `useDialogFocus(ref, onClose, !exiting)`；3 个 Drawer 移除嵌套 `<aside>`；`CommandPaletteModal` 退场拦截 `Enter`；`DuePresetPicker` 动态刷新 `minLocal`；`ShortcutRecorder` 改用 `event.code` 处理 `Shift+数字`；`DebateView` `jumpToSource` 清理定时器并校验信源存在性。
- **P3-2 落地 `SettingsOverlay` 非模态焦点契约（按决策 D1）**
  - **涉及文件**：`src/components/settings/SettingsOverlay.tsx`
  - **改动**：保持 `role="region"` 与壳层可导航，打开设置时将焦点移入设置主体、关闭时归还触发按钮；补全 `role="tabpanel"`、`aria-controls`、`Home`/`End` 键、`sr-only` 自定义标识；指示条 `ResizeObserver` 依赖 `fontScale`。
- **P3-3 修复图表、滑块与第三方控件对比度**
  - **涉及文件**：`DualForkChart.tsx`、`CalibrationDiagram.tsx`、`AreaSparkline.tsx`、`CohortShiftBand.tsx`、`RangeSlider.tsx`、`SwarmView.tsx`、`glass-tabs.tsx`、`src/styles/globals.css`
  - **改动**：`DualForkChart` 与 `CalibrationDiagram` 改 `role="group"` 并绘制 `var(--focus-ring)` 焦点环（前者点击兼容键盘与非悬停触控）；`AreaSparkline` 提供可读数据表/键盘聚焦节点；`RangeSlider` 透传 `ariaLabel` 到 `<Slider>`；`CohortShiftBand` 补动态 `aria-label` 与列头；`glass-tabs.tsx` 未选中改用 `text-[var(--ink-muted)]`、选中 `text-[var(--ink)]` 确保四主题 ≥ 4.5:1；适度提升四主题 `--input-border` 透明度增强 3:1 辨识度；`Sidebar` 诊断按钮补非纯颜色状态提示。
- **P3-4 完成桌面键盘与语义收口**
  - **涉及文件**：`PulseView.tsx`、`LedgerView.tsx`、`TopicTabStrip.tsx`、`SettingRow.tsx`、`OpticalPerspectiveLens.tsx`、`ByokSection.tsx`、`SwarmView.tsx`、`Sidebar.tsx`、`LiveWireRail.tsx`
  - **改动**：Pulse 状态菜单补上下方向键/`Home`/`End`/首项聚焦/`Escape` `stopPropagation` 与归还焦点；Ledger 打开核验滚顶聚焦首控件、删除聚焦「取消」、列表补 `aria-pressed`；`TopicTabStrip` 无匹配默认首项 `tabIndex={0}`；`SettingRow` 改 `<label htmlFor>`；`OpticalPerspectiveLens` 消除 `h3 > div` 非法嵌套；全站表单错文补 `role="alert"`、重复短按钮补具名 `aria-label`；`Sidebar` 折叠筛选可见并改 `h-[var(--gn-titlebar-h)]`；`LiveWireRail` 修复顶部点击死区与「重点」互遮。
- **P3-5 移动端无障碍与 `≥ 44px` 触控人因重构**
  - **涉及文件**：`MobileQuickCaptureSheet.tsx`、`Mobile{Pulse,Debate,Review,Settings}Tab.tsx`、`MobileApp.tsx`、`mobile.css`
  - **改动**：`MobileQuickCaptureSheet` 接入 `useDialogFocus`、支持 `Escape` 与背景滚锁；补齐 15 处 `htmlFor` 与全部控件 `aria-pressed`/`radiogroup`；全部触控热区达到 `min-h-[44px]`（用纯 CSS `≥ 44px` 开关替代 22px Canvas `EditorialToggle`，零新增玻璃宿主）；补齐左右安全区与 Toast `calc(80px + env(safe-area-inset-bottom))`。
- **P3-6 响应式容器化与边界整理（按决策 D2）**
  - **涉及文件**：`PulseView.tsx`、`OpticalPerspectiveLens.tsx`、`CohortShiftBand.tsx`、`DebateView.tsx`、`RailColumn.tsx`、`SplitWorkspace.tsx`、`AppShell.tsx`
  - **改动**：合规尺寸内改用 `@container` 容器查询；整理 `DebateView` 1180×760 右栏顶/底空间分配与 `RailColumn` 换行；`SplitWorkspace` 在减弱动效分支补 `followGlass` 并清理 `mainAriaLabel` 死 prop；`< 1180px` 视口给出最低尺寸提示。

**Phase 3 退出门禁**：纯键盘走通桌面 4 视图+设置+全部浮层；Playwright + `@axe-core/playwright` 无 critical/serious 违规；`1180×760`（含 118% 字号）与移动 `390×844` / `844×390` / `360×800` 零溢出、零 `< 44px` 热区。

---

### Phase 4 / P3：设计系统收敛、审美精修与守卫固化

> **阶段定位**：先做客观技术债清理，再对确认后的主观视觉项出图签收，最后固化自动化防回退守卫并更新阶段文档。

- **P4-1 客观设计系统与样式治理（独立原子提交）**
  - **涉及文件**：`src/styles/globals.css`、`index.html`、`mobile/index.html`、`src/styles/palette.ts`、`src/lib/format.ts`、`src/lib/cluster-metrics.ts`、`src/settings/apply.ts`、`src/components/liquid-glass/glass-slide-to-confirm.tsx`、`LedgerView.tsx`、`ExportPreviewModal.tsx`、`SwarmView.tsx`、`QuickCaptureModal.tsx`、`EditorialToggle.tsx`、`MobileApp.tsx`
  - **改动**：① `globals.css` 顶部统一 `@layer properties, theme, base, components, gn-components, utilities;`，删除 89 行 `.gn-glass-*` 死样式与重复 `.tabular-nums`，分层 `.font-*`/`.animate-*`，为 `.gn-prose` 补 `max-width: var(--measure-body)`；② 清 `format.ts` 静态 `PALETTE`、`COHORT_PALETTE` 改按主题解析、阴影/遮罩改 `--ink` 相对色并去除硬编码冷灰与过亮白高光；③ 修复 `mobile/index.html` `theme-color` 为 `#F3F4F6` 并随纸面同步；④ 清理 `glass-slide-to-confirm.tsx` 7 处 `dark:`；⑤ 清 `.gn-input` 误作按钮、对齐 Swarm 同排 `32px` 按钮、统一 `QuickCaptureModal` 为纯 CSS 纸墨控件、剥离 `EditorialToggle` 内嵌 `useSettings()`、抽取 `useRovingTabindex`、收敛圆角/图标/KPI 大字阶梯；⑥ 统一双端一级导航术语与角标色（未读=accent、到期=amber），`gn-scroll-fade` 改为动态“未到底才渐隐”。
- **P4-2 主观视觉精修（按决策 D6，单独提交并须人工视觉签收）**
  - **涉及文件**：`src/styles/palette.ts`、`PulseView.tsx`、`OpticalPerspectiveLens.tsx`、`DebateView.tsx`、`CohortShiftBand.tsx`、`DualForkChart.tsx`、`CalibrationDiagram.tsx`、`TopUtilityBar.tsx`、`GlassNewsMark.tsx`、`src/components/common/{EmptyState,ErrorState,LoadingState}.tsx`
  - **改动**：① 保持 `ivory-carbon` 纯碳墨与 `GlassButton` 玻璃折射；微调 `stone-pine` `--accent`/`--pine` 撞色（并核查 `newsprint-burgundy` 区分度）；② 精简 Pulse 三层翻译控件、移除 Debate 右栏重复「双语对照」并将「最近运行」「待记录预测」改为可折叠；③ `CohortShiftBand` 去伪可点行 hover 并提亮「访谈」；④ 图表悬停读数定高防抖；⑤ 统一纸面三态卡片、顶栏三级权重与 `GlassNewsMark` 小尺寸/海报页脚落款。
- **P4-3 固化自动化防回退守卫与阶段收口**
  - **涉及文件**：`tests/design-system-guardrails.test.ts`（新建）、Playwright 测试矩阵、`plans/CURRENT.md`
  - **改动**：固化单测拦截未定义 `var(--*)`、`< 12px` 字号、静态 `PALETTE` 导入、渲染路径占位 URL、四主题令牌完整度；扩展 Playwright 至 `1180×760` + `--font-scale: 1.18`、4 主题轮检、reduced-motion 收展与移动端安全区；收口后按规范运行归档脚本并更新 `CURRENT.md`。

**Phase 4 退出门禁**：`@layer` 变更后实窗验证 4 个 `liquid-glass` 宿主中文不裁字；**Electron 实窗 4 主题 × 4 视图（含 `1180×760`、118% 字号、减弱动效）人工视觉签收通过**。

---

## 5. 硬红线约束、技术风险与缓解策略

### 5.1 项目不可违背硬红线

1. **MIT 协议防火墙**：严禁向本仓引入或拷贝任何 GPL/AGPL 上游源码。
2. **亮色杂志视觉红线（v1）**：严禁暗黑主题、霓虹赛博风或背景光球；清理 7 处 `dark:` 仅作删除，绝不补全暗黑样式。
3. **WebGL2 与 CORS 护栏**：同视口活跃 `[data-glass-host]` 严格 **`≤ 8`**（当前已达 7，表单替换一律用纯 CSS）；保留上游真实属性 `data-glass-host` / `data-glass-ready` / `data-glass-fallback`；`RangeSlider` 父容器禁止 `overflow-hidden`；外部图片保持本地代理。
4. **Tailwind v4 `@layer` 与 `>= 12px` 铁律**：严禁在 `globals.css` 顶层写未分层元素重置；严禁任何自写 UI/SVG/海报字号 `< 12px`。
5. **Local-First + BYOK + 事实回溯**：API Key 绝不落 `localStorage`；核心事实论断绑定 `SourceItem` ID/URL，模拟推演与演示追问显式标注。
6. **65/35 中轴与视觉验收门禁**：保持 4 视图与 `SettingsOverlay` 精确 `65/35` 对齐及 `1180×760` 底线；Phase 4.2 主观视觉修改必须经实窗截图人工签收。

### 5.2 施工技术风险与缓解策略

| 风险点 | 触发环节 | 缓解与回滚措施 |
|---|---|---|
| **移动入口修通 dev 却破坏 prod 相对路径** | P1-1 修改 `mobile/index.html` / `vite.mobile.config.ts` | 修改后必须同步实测 `pnpm dev:mobile`、`pnpm build:mobile` 与 `pnpm preview:mobile` 三条链路。 |
| **`globals.css` `@layer` 纳入 `components` 改变层叠顺序** | P4-1 修改 `globals.css` 与 HTML `<head>` | 作为独立原子 commit 提交，立刻在真实 Electron 窗口检查 `GlassTabs`、`GlassButtonGroup`、`GlassSlideToConfirm`、`GlassButton` 中文排版不裁字，异常即回退该 commit。 |
| **修改 vendored `liquid-glass` 文件影响上游同步** | P3-3 / P4-1 修改 `glass-tabs.tsx`、`RangeSlider.tsx`、`glass-slide-to-confirm.tsx` | 优先通过 props / `className` 透传；确需改源文件时在文件顶部显式注释本地补丁范围。 |
| **`Promise.allSettled` 分级降级增加状态复杂度** | P2-1 重构初始后端装载 | 明确仅 `listClusters` 作为核心失败触发持续横幅与重试，`snapshots`/`changes`/`syncStatus`/`debateRuns` 局部降级并保留独立重试提示。 |
| **移动端触控热区扩至 `≥ 44px` 在窄屏挤压换行** | P3-5 改造移动端按钮与表单 | 同步在 `360×800`、`390×844` 与 `844×390` 验证，多按钮并排改 `flex-wrap` 或双列网格，不牺牲 44px 高度。 |
| **跨层同源 Bug 干扰实网验收** | `electron/settings-service.ts:401` 仍保留 `'anthropic-version': '2026-10-21'` | 修 `browser-adapter.ts:148` 时同步核对并修正 Electron 侧该请求头，避免桌面端测试 Anthropic 连通性失败。 |

---

## 6. 待运行时实测验证清单 & 长效自动化守卫

### 6.1 运行时实测补全清单（Electron 实窗 / 真机 / 读屏）

1. `1180×760` + `--font-scale: 1.18` 展开双栏下，`TemperatureSpectrumBar`、`OpticalPerspectiveLens`、`CohortShiftBand` 与 `DebateView` 右栏是否无文字碰撞或水平溢出。
2. `prefers-reduced-motion: reduce` / `motion.mode='off'` 下收展右栏后，主栏/右栏 `[data-glass-host]` 折射坐标与 DOM 同步度。
3. `LedgerView` 在 `1180×760` 下 `GlassTabs` 容器是否裁切 `GlassLens` 光晕阴影。
4. `Sidebar` 折叠态 `<select>` 在 Windows Chromium 原生下拉中的对比度。
5. `globals.css` 调整 `@layer` 后 4 类玻璃宿主与中文排版的实窗表现。
6. 真实读屏器（NVDA / VoiceOver）对 `SettingsOverlay`、图表节点、`CommandPaletteModal` 与移动端表单的实际播报。
7. 真实 iOS Safari / Android Chrome 的左右安全区与软键盘弹出对 `MobileQuickCaptureSheet` 及底部 Toast 的遮挡。
8. 修复 `anthropic-version` 后真实云端 OpenAI / Anthropic / Ollama 实网连通性验收。

### 6.2 长效自动化守卫设计

- **静态与单测守卫（`tests/design-system-guardrails.test.ts`）**：
  1. 扫描 `src/**/*.{ts,tsx,css}` 全部 `var(--...)` 引用，断言均在 `globals.css` 或白名单中定义（零未定义 `--danger`）；
  2. 扫描业务代码与 `export-poster.ts`，严禁任何 `< 12px` 字号；
  3. 禁止除 `palette.ts`、`globals.css`、`export-poster.ts` 外的业务模块直接导入静态 `PALETTE`；
  4. 禁止 `example.com` / `glassnews.local` 占位 URL 进入 `src/lib` 生产写入或视图可点击链接；
  5. 断言 4 套纸墨主题拥有完全一致的 CSS 变量令牌集合。
- **Playwright 矩阵升级**：在既有桌面三分辨率之上，新增 `1180×760` + `--font-scale: 1.18` 零溢出断言、4 主题轮换断言、`@axe-core/playwright` 扫描（桌面 4 视图+设置+浮层 & 移动 4 Tab）、减弱动效玻璃宿主断言及移动端 `360×800` / `390×844` / `844×390` 热区与安全区断言。

---

## 7. 施工进度追踪表

| 阶段 | 任务范围 | 状态 | 验证与提交记录 |
|---|---|---|---|
| **Phase 1 (P0)** | `P1-1` ~ `P1-7`（移动入口、baseUrl 草稿、本地导入、恢复页与 ErrorBoundary、browser Anthropic、复盘与 YAML、模拟文案与假数据止血） | `[ ] 待实施` | — |
| **Phase 2 (P1)** | `P2-1` ~ `P2-5`（`App.tsx` 三刀解耦与 `allSettled`、Debate 闭环与变更已读、翻译/设置竞态、BYOK/四视图闭环、移动端 4 Tab 闭环） | `[ ] 待实施` | — |
| **Phase 3 (P2)** | `P3-1` ~ `P3-6`（7 浮层 `!exiting`、Settings 非模态契约、图表/滑块/GlassTabs 对比度、桌面键盘闭环、移动端 A11y/≥44px/安全区、容器查询） | `[ ] 待实施` | — |
| **Phase 4 (P3)** | `P4-1` ~ `P4-3`（客观样式与 `@layer` 收敛、主观视觉精修与实窗签收、自动化守卫固化与归档） | `[ ] 待实施` | — |
