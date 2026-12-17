# R17 实施计划

| Wave | 内容 | 优先级 | 主责任范围 |
|---|---|---|---|
| W0 | 基线保护、规格冻结、证据与样本规则 | P0 | 架构、项目管理 |
| W1 | 时间语义、SQLite v16、报道版本历史 | P0 | 采集、数据库 |
| W2 | 同题新稿与报道差异识别 | P0 | 聚合、规则算法 |
| W3 | 头版候选、排序服务与 IPC | P0 | 后端服务 |
| W4 | 首屏概览、精读与四语交互 | P0 | 桌面前端 |
| W5 | 独立真实样本、质量与性能验证 | P0 | 数据质量、测试 |
| W6 | 真人体验与竞品对照 | P1 | 产品、体验验证 |
| W7 | 实窗回归、打包与文档收口 | P0 | 工程交付 |

## 依赖

```text
W0 规格与基线
 ├── W1 时间可信度与历史数据
 │    ├── W2 报道差异识别
 │    │    └── W3 头版排序与 IPC
 │    │         └── W4 首屏与阅读交互
 │    │              └── W6 真人体验
 │    └── W5 独立样本、算法与性能验证
 │
 └── W7 全量回归与工程收口（前置要求 W1–W5 全部通过）
```

## 实现落点

| 范围 | 文件 |
|---|---|
| 时间语义与适配器登记 | `electron/backend/sources/**`、`electron/backend/source-utils.ts`、`electron/backend/time-provenance.ts` |
| v16 迁移与版本历史 | `electron/backend/r17-schema.ts`、`electron/backend/observation-history.ts`、`electron/backend/storage-maintenance.ts` |
| 报道差异引擎 | `electron/backend/report-diff.ts` |
| 头版排序与证据 | `electron/backend/front-page.ts`、`electron/ipc/front-page-ipc.ts` |
| 首屏概览与交互 | `src/views/pulse/FrontPageOverview.tsx`、`src/views/pulse/DifferenceEvidence.tsx`、`src/views/pulse/PulseView.tsx` |
| 契约与桥接 | `src/contracts/progress.ts`、`src/contracts/front-page.ts`、`src/platform/progress-bridge.ts`、`electron/preload.ts` |
| 设置与四语 | `src/settings/schema.ts`、`src/i18n/locales/*/pulse.ts` |
| 门禁 | `tests/r17-*.test.ts`、`scripts/benchmark-r17.mjs`、`package.json` 中 `verify:r17` / `benchmark:r17` |

## 关键约束

- 不新增一级导航、不新增 WebGL 绘制、不引入重型图表库或新依赖、不调用真实付费模型、不向外发送通知、不发布。
- 新增主进程服务独立成模块，经 `electron/ipc/` 挂载；`electron/main.ts` 与核心文件行数上限不变。
- `src/mobile/` 零改动；`plans/` 顶层保持两份文件。
