# R31 实施计划 · W0–W6

每波单独提交、不混入其他波次；回退关系见文末。先写能失败的回归用例，再改实现。

| 波次 | 交付 | 主要位置 | 收工条件 |
| --- | --- | --- | --- |
| W0 | 切换 AGENTS/SPEC/CURRENT 到 R31，归档 R30 摘要，补 ADR；实测首屏条数、控件高度和各项基线并截图 | `plans/`、`docs/`、`artifacts/r31/w0/` | 只有文档与证据；巡检、红线、链接通过；`plans/` 顶层仍两份 |
| W1 | 先给过期的 R26 聚类用例固定时钟，让单测回到全绿；再止血：快捷键保留；头版误跳；提示条分类与排队；抽屉遮挡和 Esc；输入框焦点；选题单失败提示；“加载更多”移到底部；重置文案与范围一致；话题失效不再显示别的话题 | [store.ts](../../../src/settings/store.ts)、[usePulseNavigation.ts](../../../src/views/pulse/usePulseNavigation.ts)、[useWorkspaceOverlayState.ts](../../../src/app/hooks/useWorkspaceOverlayState.ts)、[ToastViewport.tsx](../../../src/components/common/ToastViewport.tsx) | 每个缺陷有先红后绿用例；快捷键在隔离实窗重启后仍在 |
| W2 | 视觉基础：替换未定义变量；桌面样式目录；滚动条；基础控件与内容状态；按 D1 接入衬线字体及许可文件；新增设计变量检查脚本 | `src/styles/desktop/`、`src/components/common/`、`scripts/check-design-tokens.mjs` | 未定义变量 0；移动端变量计算值不变；五纸面截图复核 |
| W3 | 实时热点：两行控件、筛选面板、全宽标题、头条分级、盲点条归位、返回保位 | `src/views/pulse/`、[TopUtilityBar.tsx](../../../src/components/shell/TopUtilityBar.tsx) | 首屏条数达标；R17 头版、R29 诚实状态、R30 键盘与右键用例仍通过 |
| W4 | 其余页面：W4a 频道与 GitHub；W4b 收藏与选题单（统计压成一行、清除横向滚动）；W4c AI 台与设置（空右栏收起、追问框按 D2、表单校验与未保存提醒） | `src/views/channels/`、`github/`、`watchlist/`、`debate/`、`src/components/settings/` | 三小波各自提交；原生弹窗 0；每页五种内容状态可复现 |
| W5 | 结构与无障碍：统一弹层栈；`useDesktopWorkspace` 按导航、弹层、阅读、数据拆分；四个最大组件拆分；方向键；日语校对 | `src/app/`、`DebateView`、`ExternalCommentsPanel`、`HighlightsTab`、`CommandPaletteModal` | 界面行为与截图不变；上述文件各 ≤380 行并入行数脚本 |
| W6 | 完整串行验收与收口 | `e2e/r31-*.spec.ts`、`artifacts/r31/` | [验收表](acceptance.md)逐项有证据 |

## 依赖与顺序

W1 可独立交付，中途停止也有价值。W3、W4 依赖 W2 的控件，W5 放在界面定型之后，避免边改外观边搬代码。W4a、W4b、W4c 之间无依赖，仍按顺序合入。

## 主要风险

| 风险 | 处理 |
| --- | --- |
| 共享样式波及移动端 | 桌面样式单独引入；每波跑移动构建，W2 起比对变量计算值 |
| 旧测试按按钮名称查找控件 | 保留“返回头版概览”“上次看完之后”等可访问名称；动作移入菜单时，用例改走真实新路径，不删断言 |
| 精简控件后找不到功能 | 每个移走的动作列出新位置，至少保留菜单或键盘入口 |
| 衬线字体拖慢启动或增大体积 | 只加载大标题字重；W2 记录体积和冷启动，超出验收线即退回系统字体 |
| W5 重构引入回归 | 不与外观改动同提交；拆分前先补行为用例 |

## 每波必跑

```powershell
$env:GLASSNEWS_R26_BENCH_ARTIFACT_DIR = 'artifacts/r31/<波次>/r26-bench'
pnpm typecheck
pnpm test --maxWorkers=2
pnpm verify:i18n
pnpm build
pnpm build:mobile
node scripts/check-core-line-limits.mjs
pwsh.exe -NoProfile -File sweep-workbench.ps1
```

W2 起增加 `node scripts/check-design-tokens.mjs`（由 W2 新建）。涉及界面的波次在 1180×760 与 1440×900 各留改前、改后截图。

## 回退

各波用 `git revert` 回退对应提交，不改数据库与备份，因此无需数据回滚。W2 被回退时，W3、W4 必须一并回退；W5 可单独回退。
