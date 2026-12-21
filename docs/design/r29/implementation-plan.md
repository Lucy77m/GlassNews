# R29 · 分波实施计划

每波先在 `plans/CURRENT.md` / 本阶段验收账本立账，再改代码；每波结束跑 `pnpm typecheck` 与该波定向测试后本地提交（Author 延续本仓配置 `Lucy77m`）。

| 波次 | 工作内容 | 验收关键 |
| --- | --- | --- |
| **W0 文档瘦身与立账**（本轮已完成） | 压缩 `AGENTS.md` 至 ≤10 KB、`plans/SPEC.md` 至 ≤18 KB；R14–R23 红线索引保留；R14–R24 验收样板迁 `docs/archive/stage-acceptance-r14-r24.md`；R24–R27 开发态说明迁 `plans/archive/HISTORY_R12_R27.md`；深度目录迁 `docs/INDEX.md`；更新 `plans/CURRENT.md`；新建 R29 四文档与 ADR（含 25 条痛点签收表） | `sweep-workbench.ps1`、`check-redline-coverage.mjs`、`check-markdown-links.mjs` 全绿；顶层 `plans/` 仍仅 2 份 |
| **W1 SQLite v24 与判定引擎**（已完成） | 新增 `electron/backend/migrations/r29-schema.ts`：`ai_circle_tier`、`search_index_docs.fts_rowid` 与部分唯一索引、迁移回填；改 `search-documents.ts`/`search-rebuild.ts`/`storage-maintenance.ts`/`db-diagnostics.ts`；`core-service.ts` schema 24；AI 圈三层与防误杀、泛 AI 开关；热度平滑饱和；传闻口径归一；`src/core/entity-extract-pure.ts` 实体提取；相对时间「刚刚」 | `tests/r29/ai-circle-precision.test.ts`、`rumor-and-entity-precision.test.ts`、`sqlite-v24-and-b06.test.ts`（含 `EXPLAIN QUERY PLAN`）；R24 备份往返全绿；实测 20/20 + 全套 1622 passed |
| **W2 状态诚实度与可解释性**（已完成） | 飙升/跨平台拆解与置灰；今天要闻按筛选重算；同步阶段进度与海外 0 条失败归因；原貌错误码四语人话；无声线预检与播控条防遮挡；AI 密钥预检与模型配置 5 槽位计数（Ollama 不探端口） | 定向单测；`verify:i18n` |
| **W3 减法、去黑话与高频交互** | 单层互斥迎新条与自然隐身；蓄水态引导卡；去黑话/去重/统一热度量纲/移除重复盲点条；关注时间线去重与「标为已读」；今日速览上下文、唯一议题计数与导出收敛；预测复盘解耦、全部标已读全覆盖 + 5s Undo、新上榜降权、精读标签替换与关闭全部、频道页口径/置顶/排序 | `tests/r29/state-honesty-and-ux.test.ts` |
| **W4 设置、日语与原貌快捷键** | 设置 8 分节 `focusAnchor` 滚动高亮与语言上提；右栏上下文卡与快捷键 `1–5`；`ja-JP` 布局防截断/竖排与几何门禁；原貌网页快捷键转发；帮助页实时搜索与目录 | `verify:i18n` + 定向单测 |
| **W5 全面验收（严格串行）** | 新增 `e2e/r29-ux-honesty-and-ja-layout.spec.ts`；串行执行 W5 门禁并落盘 `docs/design/r29/acceptance.md`（25 条痛点逐条 PASS/NOT_RUN） | 全部门禁结果、更新 `plans/CURRENT.md` |

## W5 计划门禁清单（未执行前均记 `NOT_RUN`）

`sweep-workbench.ps1`、`check-redline-coverage.mjs`、`check-markdown-links.mjs`、`check-core-line-limits.mjs`、`pnpm typecheck`、`pnpm verify:i18n`、`pnpm verify:skill-sync`、`pnpm exec vitest run --maxWorkers=2`、`pnpm build`、`pnpm build:mobile`、React Doctor（`--no-telemetry --no-supply-chain --no-score --no-cache`）、串行实窗 `pnpm test:e2e` / `verify-r21-visual-matrix.mjs` / `verify:r7` / `verify:r9` / `verify:r10`。

[返回简报](brief.md) · [交接契约](spec-handoff.md) · [验收账本](acceptance.md)
