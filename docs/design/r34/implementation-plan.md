# R34 实施计划 · W0–W4 分波执行（纯桌面 · 每波独立本地提交）

> 依据[简报](brief.md)与[交接](spec-handoff.md)执行；各波实测结果回填至[验收账本](acceptance.md)与 [CURRENT](../../../plans/CURRENT.md)。

## 波次总览

| 波次 | 交付重点 | 波次必过门禁 | 提交边界 |
| --- | --- | --- | --- |
| **W0** | 立账本（5 份新文档 + INDEX/AGENTS/SPEC/CURRENT）+ `artifacts/r34/w0/` 冻结基线 SHA-256 快照 | 红线覆盖、Markdown 链接、核心行数、冻结聚类哈希、`sweep-workbench.ps1`、AGENTS ≤ 10 KB、SPEC ≤ 18 KB、`plans/` 顶层 2 份 | 仅文档；本地 commit，不 push |
| **W1** | SQLite v25 幂等迁移与 `pre-v25` 快照、Backup v4 往返、MCP `SUPPORTED_SCHEMA_VERSION=25`；`unpdf` + `postal-mime` 本地 PDF/`.eml` 解析与 `local-doc://` 全功能精读舱接入 | `typecheck`、W1 定向单测、`check-licenses.mjs`、`pnpm audit:prod`、`verify:i18n`、`verify:skill-sync`、`check-design-tokens.mjs`、`check-core-line-limits.mjs`、`pnpm build`、`pnpm build:mobile` | 本地 commit，首红存 `artifacts/r34/w1/` |
| **W2** | 五维确定性多视角对照引擎（`framing-lens.ts`）+ 按需 AI 分歧简报（`framing-ai.ts`）+ 5 个受控 `r34:*` IPC + `FramingLensPanel` 嵌入头版与 `ContrastDrawer` + 四语 | 同 W1 波次门禁 + W2 单测（`framing-lens.test.ts`） | 本地 commit，首红存 `artifacts/r34/w2/` |
| **W3** | Zero-AI 历史记忆回流（`context-recall.ts` + `ContextRecallStrip`）、每日高亮间隔回顾（`highlight-review.ts` + `DailyHighlightReviewCard` + 晨报可关闭入口）、副驾驶 4 档范围切换与站内引用直跳 + 四语 | 同 W1 波次门禁 + W3 单测（`context-recall-and-review.test.ts`、`copilot-library-scope.test.ts`） | 本地 commit，首红存 `artifacts/r34/w3/` |
| **W4** | 新增适配 150% DPI 的 `e2e/r34-framing-docs-recall.spec.ts` + 全量静态/单测/双构建/Doctor/严格串行实窗队列/冻结边界核对 + 账本回填 | 下方「W4 终检清单」全项执行并如实记账 | 本地收口 commit，严格零发布 |

---

## Wave 0 · 立账与基线

1. 新建 `docs/design/r34/{brief,spec-handoff,implementation-plan,acceptance}.md` 与 `docs/adr/r34-framing-multiformat-and-knowledge-loop.md`，登记至 `docs/INDEX.md`，刷新 `AGENTS.md`、`plans/SPEC.md`、`plans/CURRENT.md`。
2. 采集 `f8a755e` 冻结资产 SHA-256 快照至 `artifacts/r34/w0/`（不入库）。
3. 全绿通过文档与卫生门禁后做 W0 本地提交。

## Wave 1 · SQLite v25 + PDF / `.eml` 多格式深读

1. `electron/backend/migrations/r34-schema.ts` + `electron/backend/database.ts` + `electron/db-snapshot.ts` + `electron/mcp/core-service.ts` + Backup v4 导出/导入往返 + 契约单测版本对齐与 `tests/r34/sqlite-v25-migration.test.ts`。
2. 引入 `unpdf`（MIT）与 `postal-mime`（MIT-0），过 `check-licenses.mjs` 与 `pnpm audit:prod` 并登记 `THIRD_PARTY_NOTICES.md`。
3. 新建 `electron/backend/local-doc-parsers.ts`（≤ 320 行），扩展 `electron/backend/local-doc-importer.ts` 与 `src/contracts/r23.ts`（`encoding?: 'utf8' | 'base64'`），支持 PDF（≤ 20 MB，魔数校验与无文字层扫描件诚实报错）和 `.eml`（≤ 5 MB，剥离脚本样式/1×1 跟踪像素/退订页脚），入 FTS5 索引。
4. `electron/backend/article-reader.ts` 识别 `local-doc://<id>` 零网络直读 `getLocalDoc(id)`；拖放（`window-drop-input.ts` / `useWindowDropImport.ts` / `DropImportOverlay.tsx`）与 `QuickCaptureModal.tsx` 支持 `.pdf`/`.eml`；导入后与命令面板/收藏打开本地文档直接进完整 `ArticleReaderPane`（隐藏外网专有按钮并拦截非法外链）；新增 `tests/r34/local-doc-pdf-eml.test.ts`。

## Wave 2 · 多视角报道对照（Framing Lens）+ 按需 AI 分歧简报

1. 新建 `src/contracts/r34.ts`、`electron/backend/framing-lens.ts`（≤ 340 行）、`electron/backend/framing-ai.ts`（≤ 200 行）：复用 R20 五维中性阵营、`source_provenance` 折叠、`entity-extract-pure.ts` 提取独有数字/日期/实体焦点、可信最早时间与跨阵营时间差（`unknown` 不伪造）、盲点阵营；按需 AI 简报校验 `reportModel` 与真实 `[S#]` 引用。
2. 新建 `electron/ipc/r34-knowledge-ipc.ts` 经 `electron/ipc/index.ts` 与 `registerTrustedIpc` 注册 5 个 `r34:*` 通道，暴露于 `electron/preload.ts`、`src/env.d.ts`、`src/platform/r34-bridge.ts`，保持 266 个既有 IPC 名零改动、`main.ts ≤ 315`。
3. 新建 `src/views/pulse/FramingLensPanel.tsx`（≤ 320 行），挂于 `OpticalPerspectiveLens.tsx`（「多视角对照」分栏）与 `ContrastDrawer.tsx`；四语补齐 + `tests/r34/framing-lens.test.ts`。

## Wave 3 · 历史记忆回流 × 每日高亮回顾 × 副驾驶 4 档范围

1. `electron/backend/context-recall.ts`（≤ 280 行）+ `src/components/recall/ContextRecallStrip.tsx`（≤ 180 行）挂于 `PulseTopicSummary.tsx` 与 `ArticleReaderBody.tsx`（0 命中严格 `null`）。
2. `electron/backend/highlight-review.ts`（≤ 220 行）+ `src/views/watchlist/DailyHighlightReviewCard.tsx`（≤ 220 行）挂于 `HighlightsTab.tsx` 顶部；`DailyBriefingModal.tsx` 加可关闭回顾轻入口；`SettingsV1.reading.showDailyReviewInBriefing?: boolean`（默认 `true`）及「设置 → 阅读」开关。
3. 扩展 `CopilotScopeKind`（`'dossier' | 'library'`）与引用类型（`'local_doc' | 'dossier'`），升级 `library-qa.ts`、`copilot-runner.ts`、`CopilotDrawer.tsx`、`CopilotDrawerPanels.tsx` 支持 4 档范围切换与站内引用直跳；四语补齐 + `tests/r34/context-recall-and-review.test.ts`、`tests/r34/copilot-library-scope.test.ts`。

## Wave 4 · 全量串行收口验收（严格零发布）

1. 新增 `e2e/r34-framing-docs-recall.spec.ts`（离线隔离 `userData`，适配 150% DPI）。
2. 执行完整终检并将日志留存 `artifacts/r34/w4/`：静态/许可/审计全套 → `vitest run --maxWorkers=1` + 单独 `pnpm test:perf` → `pnpm build` + `pnpm build:mobile` + 冻结边界哈希与 `git diff f8a755e` 核对 → React Doctor `0.9.23` → **严格串行实窗（大写盘符 `D:\GlassNews`）**：`r34-framing-docs-recall` → `pnpm test:e2e -- --workers=1` → `verify-r21-visual-matrix.mjs` → `verify:r7` → `verify:r9` → `verify:r10`。
3. 如实回填 `docs/design/r34/acceptance.md` 与 `plans/CURRENT.md`，确认工作区干净后做 W4 本地收口提交。
