# 当前阶段 · M2 本地真实数据与 Debate 垂直闭环

> 更新日期 2026-12-14

## 目标与依据

- 在 Stage 8 Electron 实窗验收通过后，收口真实 RSS/Atom、SQLite、Pulse 和 Debate 的本地闭环。
- 保留四套纸墨主题、65/35 中轴、侧栏 220/56px、标题栏 44px、现有密度选项和玻璃护栏。
- 桌面最低验收尺寸为 1180×760。
- 批次 2 完成后必须由用户进行视觉验收，未获得确认前不扩大批次 3 的视觉推广。

## 执行进度

- [x] 批次 0 基线检查，真实类型检查、单元测试、桌面构建和移动端构建通过。
- [x] 批次 1 内容归属、真实统计、数据恢复、持久化及异步失败处理。
- [x] 批次 2 焦点议题与多方研判视觉样板、共享交互和无障碍。
- [x] Electron Stage 8 实窗人工验收。
- [x] RSS/Atom fixture 同步、SQLite 落盘、议题聚类、快照和变化日志。
- [x] Debate 主进程安全调用骨架和来源引用校验。
- [x] SQLite schema v3、Debate 运行记录和稳定 IPC 契约。
- [x] Debate 前端真实运行入口、失败状态和来源引用校验。
- [x] 后端物理文件拆分与 Debate 历史运行记录可视化。

## 已实施内容

- 修复 `package.json` 类型检查入口，覆盖 `tsconfig.web.json` 与 `tsconfig.node.json`。
- 补齐浏览器环境类型声明、Node 配置中的共享契约，并让设置服务进入类型检查范围。
- 加强信源、议题、快照、变化日志、工作区和设置导入的结构校验与恢复提示。
- 增加串行保存队列、失败快照保留、重试和丢弃待写入能力。
- 为翻译和网络请求增加取消、超时、迟到结果保护及失败状态提示。
- 完成 Pulse、Debate 的层级、摘要、演示标识、IME 输入和来源引用收敛。
- 完成 Swarm 多事件推演去重与取消一致性，Ledger 日期分桶、自动刷新和键盘核验交互。
- 完成议题标签横向滚动、键盘导航、ARIA 关联、设置局部错误边界和导入导出浮层整理。
- 修复按议题刷新在可重复读取响应体场景下的失败，保留成功订阅正文作为进程内重试缓存。
- 不增加新的 `[data-glass-host]` 宿主，继续使用视口最多 8 个的护栏。

## 验证证据

### 自动检查

- `pnpm typecheck` 通过。
- `pnpm test` 通过，12 个测试套件、89 个测试通过。
- `pnpm build` 通过，Electron 主进程、Preload 和 Renderer 均完成构建。
- `pnpm build:mobile` 通过。
- `sweep-workbench.ps1` 对 GlassNews 报告 `plans/` 顶层文件数为 2。

### Playwright 桌面矩阵

- 视口 1440×900、1280×800、1180×760 均无水平溢出。
- Pulse、Debate、Swarm、Ledger 均可切换并渲染主要内容。
- 设置页、导出报告浮层、导入素材浮层均可打开。
- 可见玻璃宿主数量最高为 7，未超过 8。
- 验证视图未出现 `[role=alert]`。
- 模拟系统深色媒体后页面仍保持亮色背景，未引入暗色主题污染。
- 模拟 `prefers-reduced-motion: reduce` 后页面仍可访问，未出现布局溢出。
- 重新加载后的浏览器控制台无错误或警告。开发服务器热更新期间曾出现一次旧模块 Hook 依赖数组长度提示，刷新后不再复现。

### 截图

- `docs/acceptance/frontend-pulse-pilot.png`
- `docs/acceptance/frontend-debate-pilot.png`
- `docs/acceptance/frontend-swarm-pilot.png`
- `docs/acceptance/frontend-ledger-pilot.png`
- `docs/acceptance/frontend-settings-pilot.png`
- `docs/acceptance/frontend-export-pilot.png`
- `docs/acceptance/frontend-import-pilot.png`

## 待实施与未验证项

- Debate 运行记录已落盘，真实结果已接入 DebateView 和现有 Ledger 预测胶囊写入流程。
- 后端已拆出数据库迁移、Feed 解析、Provider 请求和图片代理职责，`electron/backend-service.ts` 保留兼容门面。
- 真实云端模型请求仍需按 Provider 分别进行实网验证，自动化契约测试已覆盖 OpenAI-compatible、Anthropic 和 Ollama。
- Swarm 后端继续冻结，等待真实来源和 Debate 闭环通过门禁。

## 保护事项

- 未修改 `plans/SPEC.md`。
- 未清理或回退仓库已有修改和未跟踪文件。
- 未读取或输出 `.env`、密钥、令牌或真实用户数据。

## M2.1 验证记录

- 后端职责拆分完成，保留 `electron/backend-service.ts` 兼容导出。
- Debate 启动恢复和右侧历史运行记录入口已接入。
- 设置页 RSS / Atom 列表显示最后同步时间和最近错误。
- pnpm typecheck 通过。
- pnpm test 通过，13 个测试套件、95 条用例。
- pnpm build 通过。
- pnpm build:mobile 通过。
- pnpm dev 成功启动 Electron。已确认初始窗口可渲染，后续窗口交互回归因窗口在检查过程中被系统最小化，未完成完整的 Debate 历史和设置页点按复核。
- Provider 自动化契约测试已覆盖请求路径、请求头、请求体和响应提取。真实云端 Provider 实网调用仍待人工验收。

## 桌面窗口控制与沙盒 Preload 修复记录

- 定位并修复了 Electron 45 在 `"type": "module"` + `sandbox: true` 下因加载 ESM `out/preload/index.mjs` 失败导致 `window.glassNewsDesktop` 丢失及右上角窗口三键消失的问题：`electron.vite.config.ts` 的 `preload` 段改为通过 `build.rolldownOptions` 输出 CommonJS `out/preload/index.cjs`，`electron/main.ts` 主窗与独立导入窗同步指向 `../preload/index.cjs`（保留 `sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`）。
- 统一在 `src/styles/globals.css` `:root` 定义桌面壳层几何常量（`--gn-shell-max-w: 1680px`、`--gn-titlebar-h: 44px`、`--gn-win-controls-w: 120px`、`--gn-win-controls-gap: 32px`、`--gn-win-controls-safe: 152px`），重构 `AppShell.tsx`、`TopUtilityBar.tsx` 与 `WindowControls.tsx` 为「Fitts 满角热区 + 8px 同心圆角视觉内胶囊」，实现全分辨率与最大化下稳定 `32px` 呼吸通道、弹窗激活态提亮及 `min-[1960px]:hidden` 自动隐去细线。
- 新增 `tests/window-controls.test.ts`（4 条守卫用例），全仓 `pnpm typecheck`、`pnpm build`、`pnpm build:mobile` 与 `pnpm test`（14 套件 99 用例）通过；真实 Electron 实窗（隔离临时 `userData`）实测 `1520×980`、`1440×900`、`1280×800`、`1180×760`（含 `--font-scale: 1.15`）及最大化 `1920×1078` 均零控制台报错、净间距恒为 `32px`、最大化⇄向下还原点击切换正常、弹窗态关闭键可点且可见 `[data-glass-host]` 为 5–7（≤ 8）。

## 前端全面治理规划（已定稿，待按阶段施工）

- **规划蓝图入口**：[docs/frontend-improvement-plan.md](../docs/frontend-improvement-plan.md)（综合桌面备份 4 份审阅报告并经现行源码逐项核验去重定稿）。
- **已锁定 6 项核心决策**：
  1. `SettingsOverlay` 维持「非模态工作区子视图」（保留顶栏返回与侧栏导航，补全聚焦与 `tabpanel` 语义）；
  2. `< 1180px` 仅提示最低尺寸/引导切移动端，合规视口（`≥ 1180×760`）内部改用 `@container` 容器查询；
  3. 后端初始加载失败允许浏览演示数据，但顶栏/横幅持续展示「本地数据读取失败 · 当前为演示数据」与重试按钮；
  4. `DebateView`「追问」短期采用独立 `[模拟演示]` 视觉徽标隔离并移除真实角色署名；
  5. 移动端本轮仅修通与打磨现有 4 Tab，暂不新增 `Swarm` 视图；
  6. Phase 4 保持 `ivory-carbon` 纯碳墨与 `GlassButton` 玻璃折射，解决 `stone-pine` `--accent`/`--pine` 撞色，并将 Pulse/Debate 减噪精修纳入实窗视觉签收。
- **四阶段施工清单**：
  - [x] Phase 1 (P0)：开发链路恢复（`dev:mobile` 404）、数据安全与信任红线止血 — **2026-12-14 完成，见下方 Phase 1 施工收口记录**
  - [ ] Phase 2 (P1)：状态与异步竞态治理、本地/演示双轨收口与核心交互闭环（完成后衔接云端 Provider 实网验收）
  - [ ] Phase 3 (P2)：双端无障碍达标、移动端 `≥ 44px` 触控人因与容器响应式
  - [ ] Phase 4 (P3)：设计系统收敛、样式治理、自动化守卫与人工视觉签收

## Phase 1 施工收口记录（2026-12-14）

- **P1-1 移动 dev 404**：`mobile/index.html` 越界引用 `../src/mobile/main.tsx` 被 Vite SPA fallback 成 `text/html`。新增 root 内薄入口 `mobile/main.tsx` 并把脚本改为 `./main.tsx`；dev/build/preview 三链路实测四 Tab 挂载、零 404。
- **P1-2 baseUrl 误删服务商**：桌面 `ByokSection` 与移动 `MobileSettingsTab` 改为 `baseUrlDraftById`/`baseUrlErrorById` 草稿态，仅 onBlur/Enter 且 `isValidHttpUrl` 通过才提交；`isValidHttpUrl` 从 `defaults.ts` 导出共用。
- **P1-3 导入错议题/恢复页/ErrorBoundary**：`handleCaptureSubmit` 改用 `seedClusters`；删除恢复态裸返回，`AppShell` 内恢复面板提供「导出诊断报告 / 备份并重置 / 重新载入」；`ErrorBoundary` 增加 scope、详情折叠、重载与桌面关闭兜底；根级与移动端入口均补边界。
- **P1-4 Anthropic 400 / syncFeeds 假成功**：browser-adapter 过滤 system role、版本头改 `2023-06-01`；同步修正 `settings-service.ts` 与 `translation-service.ts` 同源版本头；浏览器 syncFeeds 改为逐条明确失败。
- **P1-5 设计红线**：4 处 `var(--danger)`→`var(--vermilion)`、`text-[11px]` 清零、export-poster 全字号 ≥12px 并修 `ctx.font`/超长 token 换行；`BilingualText` 统一 `primaryClass`；温差条与对照抽屉非法 CSS 宽度改安全百分比、空态隐藏中线。
- **P1-6 复盘/导出**：证据 URL 仅按换行拆分去重；`resolveReviewBucket` 先判核验态再判非法日期；Markdown YAML 用 `JSON.stringify`、空 tags 不输出、多行摘要逐行 `>`。
- **P1-7 模拟止血**：Swarm 改「本地演示推演·未调用模型」；Debate 追问加 `[模拟演示]` 徽标并去真实角色署名； sparkline <2 点与校准图空样本改空态；纯文本导入 `url: ''`；示例链接改 `demo.invalid` 占位。
- **验证证据**：`pnpm typecheck` 通过；`pnpm test` 14 套件 111 用例全过（较施工前 99 例新增 12 条 P0 回归）；`pnpm build`、`pnpm build:mobile` 通过；全局扫描 `var(--danger)`/自写 <12px/假 `glassnews.local`/非法版本头均为 0；`plans/` 顶层仍为 2 份。
- **保护事项**：每步改前备份至 `.gn-backup/phase1/<任务号>/`；未修改 `plans/SPEC.md`；未新增任何 `[data-glass-host]` 宿主；未做人工视觉签收（留待 Phase 4）。
- **保护声明**：本轮仅落盘规划与续接文档，未改动任何业务源码，未修改 `plans/SPEC.md`。
