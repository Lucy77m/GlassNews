# 当前阶段计划与状态（CURRENT）

> 更新日期：2026-12-13

## 当前阶段目标

- **Milestone 1.5 第一批（持续研究工作台 · 追踪、快照与复盘闭环）**：在已收口的 Milestone 1 与后续全站界面精修（瑞士编辑部 × macOS 原生桌面感：4 套现代出版纸墨与独立调和语义色、`SplitWorkspace` 280ms 弹性推拉与同材质真玻璃右侧折叠键、`⌘K` 全局命令面板与 `Ctrl+Shift+F` 专注阅读模式、`J/K` 议题键盘流、去白色堆叠卡片的编辑部平铺检视栏、Pulse 单行变化边注与去重、三大图表实时悬停探针与低饱和出版物群体色板，以及 Windows `titleBarStyle: 'hidden'` 自绘编辑室圆角窗口三键 + 3 抽屉 `top-[44px]` 悬浮纸页分层 + 4 弹窗顶部安全区改造）基础上，补齐每日持续使用所需的核心本地能力，并将实窗检查项与 M1.5 Batch 1 一并完成桌面联调验收：
  1. **本地持久化底座**：沿用 `electron/settings-service.ts` 同构方案，新增 `electron/workspace-service.ts` 原子写入 `userData/workspace.json`（含 `version: 1`、损坏 `.bak` 自动备份与浏览器 `localStorage` 降级），前端统一通过 `WorkspaceRepository`（`src/lib/workspace-store.ts`）读写，向下兼容 M2 SQLite 接管；
  2. **议题关注与生命周期**：在不膨胀侧边栏的前提下，于焦点议题实现 `未关注 / 关注中 / 已暂停 / 已处理 / 已关闭` 生命周期管理、重点标记、右栏队列筛选（`全部 / 关注中 / 有更新 / 已关闭`）与左侧边栏静默数字角标；
  3. **议题快照与确定性变化日志**：落地 `src/lib/topic-diff.ts` 确定性 Diff 引擎、4 个内置议题预置基线快照、左栏三层变化摘要条、`ChangeLogDrawer` 变化抽屉、手动保存快照、演示模式显式「模拟拉取更新」，并打通「导入素材」及独立导入窗 `#capture` 真实写入议题信源与新建本地议题闭环；
  4. **预测复盘队列增强与可选本地提醒**：保留现有 `LedgerView` 原位核验体系，增补多方研判/趋势推演记入前到期预设（`24h / 72h / 7 天 / 30 天 / 自定义`）、`今日到期 / 待验证 / 已延后` 队列排序、延后复盘、第 4 核验态「无法判断」（严格不计入准确率分母并显式标出可计分样本量）、应用内提示与默认关闭的可选 Electron 系统桌面通知（支持静音 7 天）。
- 完整数据契约、逐文件施工细则与验收门禁见 [docs/m1.5-workbench-plan.md](../docs/m1.5-workbench-plan.md)。

## 本阶段范围与不做项

- **本阶段要做（M1.5 Batch 1）**：
  - 按 [docs/m1.5-workbench-plan.md](../docs/m1.5-workbench-plan.md) 顺序落地 Stage 1 至 Stage 7 全部代码、单测与多分辨率验证；
  - 保持现有 4 视图 `65% / 35%` 统一中轴、4 套现代出版纸墨、全视口 `[data-glass-host] <= 8` 与 `tests/copy-hygiene.test.ts` / `tests/design-tokens.test.ts` 全绿；
  - 合并完成原 M1 桌面实窗检查项与 M1.5 重启持久化/通知验收。
- **本阶段明确不做**：
  - 不修改冻结文件 `plans/SPEC.md`，不在 `plans/` 顶层新增第 3 份文件，不新增任何第三方 npm / 原生 C++ 依赖；
  - 不写 M2 真实外部采集器、SQLite 数据库或复杂群体仿真后端，不做系统托盘常驻与后台异动规则；
  - 本轮暂不做 M1.5 Batch 2（信源管理与证据包、素材收件箱、全局搜索 `Ctrl/Cmd+K` 与保存筛选）与 Batch 3（情景保存对比、研判运行记录对比、一页研究简报）；
  - 不做暗黑主题，不引入外部字体 CDN 或外部跨域图片，不拷入 GPL/AGPL 上游源码。

## 进度勾选（Progress）

- [x] Stage 0：完成功能扩展规划优化、全套 `docs/` 同步更新与 Codex 施工蓝图（`docs/m1.5-workbench-plan.md`）
- [x] Stage 1：数据契约（`src/contracts/glassnews.ts`、`src/contracts/workspace.ts`）与提醒设置项（`src/settings/schema.ts`、`src/settings/defaults.ts`、`src/lib/byok-helpers.ts`）
- [x] Stage 2：Electron 本地持久化（`electron/workspace-service.ts`）、桌面通知与 `#capture` 独立导入窗回传 IPC（`main.ts`、`preload.ts`、`src/env.d.ts`、`src/platform/types.ts`、`src/platform/electron-adapter.ts`）
- [x] Stage 3：纯逻辑引擎（`topic-diff.ts`、`review-queue.ts`、`workspace-store.ts`、`workspace-actions.ts`、`workspace-filters.ts`、`export-markdown.ts`）与 4 议题预置基线快照
- [x] Stage 4：焦点议题关注生命周期、三层变化摘要、`ChangeLogDrawer`（0 新增玻璃宿主）、手动快照/模拟刷新与「导入素材」真实写入
- [x] Stage 5：多方研判/趋势推演到期预设（`DuePresetPicker.tsx`）+ 预测复盘到期队列、延后复盘、第 4 态「无法判断」与样本量提示
- [x] Stage 6：Sidebar 静默数字角标、应用内提醒与 Electron 桌面通知调度、设置页「本地提醒设置」区块
- [x] Stage 7：全量测试（当前 11 套件 73 条用例全绿，含 `backend-service.test.ts`、`workspace-tracking.test.ts`、`review-queue.test.ts` 与文案/令牌/平台/移动边界守卫）、`pnpm build` & `pnpm build:mobile`、`impeccable` 与三分辨率（`1440×900` / `1280×800` / `1180×760`）+ `colorScheme: 'dark'` + 重启持久化 Playwright 验收
- [ ] Stage 8：用户在 Electron 窗口（`pnpm dev`）联合实看验收（含原 M1 实窗清单：100%/125% 缩放 GPU 折射、Windows 自定义编辑室圆角窗口三键「最小化/最大化⇄还原/关闭」与 3 抽屉零重合防碰撞、右上角真玻璃折叠键与 280ms 弹性分栏、`Ctrl+Shift+G` 独立导入窗、4 套现代出版纸墨冷启动底色、`safeStorage` 加密 + M1.5 `workspace.json` 重启持久化与桌面通知开关）

## 踩坑与既有防线提醒（Findings & Guardrails）

- **Tailwind v4 × `liquid-glass` 与 React 19 层序铁律**：`globals.css` 顶层严禁未分层 `*` 或元素重置；项目自研组件类（`.gn-glass-pill` / `.gn-glass-icon` / `.gn-input` 等）必须留在 `@layer gn-components { ... }`（`index.html` 已声明 `@layer properties, theme, base, gn-components, utilities;`），`@import 'tailwindcss';` 后紧接 `@custom-variant dark (&:where(.dark, .dark *));` 防止系统深色模式误触发。
- **WebGL2 预算与控件约束**：M1.5 Batch 1 **新增 `[data-glass-host]` 严格为 `0`**，任意视口并发保持 `≤ 8`；`RangeSlider`、`Checkbox`、`Switch`、`EditorialToggle` 走共享休眠运行时，父容器严禁设 `overflow-hidden`；`QuickCaptureModal` / `ExportPreviewModal` / `HelpGlossaryModal` 必须使用浅暖遮罩与白底 Optics。
- **设计令牌与文案守卫**：`tests/design-tokens.test.ts` 禁止非 `palette.ts` / 主题块外出现裸 hex；`tests/copy-hygiene.test.ts` 严禁旧副本词、英文视图名或内部开发标识符（如 `Pulse`、`Watchlist`、`TopicSnapshot`、`TopicChange`、`PredictionReview`、`待复盘`）出现在用户可见界面文本中；状态表达必须配合文字/图标，不能仅靠颜色区分。
- **窗口与单行防溢出**：设置页保持 6 分类单行不增第 7 签；预测复盘左栏队列筛选采用两段紧凑分组，确保 `1180×760` 与 `1280×800` 下不折行溢出。

## 下个窗口续接一句话（Next Handoff）

- **M1.5 Batch 1 代码实现与全部自动化/浏览器验收已完成（Stages 1–7 已收口，Codex 先前补充的 `src/platform/` 与 `src/mobile/` 成果亦已完整保留兼容）**：
  - 实测通过：`pnpm typecheck`、`pnpm test`（10 套件 61 用例全绿，新增 `backend-service.test.ts`）、`pnpm build`。`pnpm dev` 已确认可启动 Electron 窗口并显示工作台，完整设置页、窗口控制、缩放和重启持久化实窗清单仍待人工点按确认。
  - 已开始 M2 本地业务后端基础：`electron/backend-service.ts` 提供 SQLite WAL、RSS/Atom 同步、来源标准化、确定性聚类、手动素材入库和工作区迁移桥，并通过 Electron IPC 接入平台适配器与信源设置“立即同步”。Debate/Swarm 仍保持演示数据路径。
- M2 第一条真实闭环已扩展为 RSS/Atom → SQLite → 议题 → 快照/变化日志 → Pulse。新增 schema v2 迁移、Atom 命名空间与 `content:encoded` 解析、URL/私网地址防护、失败重试、快照和变化日志 IPC。当前自动化结果为 11 个测试套件 73 条用例，`pnpm typecheck`、`pnpm build`、`pnpm build:mobile` 均通过。
- 新增 `docs/acceptance/m1.5-electron.md` 记录实窗门禁。Stage 8 仍待人工点按，不能视为已完成。

