# ADR R26：聚类核心合拢、桌面瘦身与门禁棘轮

**状态：已按用户审批方案记录（2026-12-19，W0 立项）。本地开发态，不发布。**

## 背景

1. 聚类逻辑同时存在于桌面端与共享核心：`electron/backend/clustering.ts`（基线 944 行）、`electron/backend/clustering-xlingual.ts`（375 行）与 `src/core/clustering-r22/`（3 文件共 1,810 行）并行演进。移动端不能依赖 Node/Electron，桌面端依赖离线双语词典与主进程能力，直接互引会破坏双端边界。
2. 十个桌面文件在快速迭代中膨胀：`src/styles/globals.css`（基线 2,191 行）、`src/settings/defaults.ts`（1,520 行）、`electron/mcp/tools-registry.ts`（1,040 行）、`electron/backend/search-index.ts`（961 行）、`electron/backend/storage-maintenance.ts`（909 行）、`electron/translation-service.ts`（925 行）、`src/views/pulse/PulseView.tsx`（907 行）、`src/views/channels/ChannelsView.tsx`（828 行）、`src/components/modals/usePaletteCommandItems.ts`（784 行）、`src/components/modals/QuickCaptureModal.tsx`（741 行）。
3. 本地 React Doctor 基线仍有 99 条警告（0 errors / 0 security / 0 accessibility）；R25 记录显示其中相当部分为可维护性告警。
4. 持久层增量脚本 `electron/backend/r16..r24-schema.ts` 与 IPC 入口 `electron/ipc/r8..r24-*-ipc.ts` 平铺堆积，`mcp-ipc.ts` 过大；需要在不改通道名与 DDL 的前提下按域归并。
5. 存在待清理死代码与若干既有门禁毛刺（`generate-skill-docs.mjs --check` 未归一 CRLF；R22 测试硬读受保护未跟踪素材；`inferWebWatchSelectors` 重复全文档 DOM 查询）。

## 决策

### 1. 聚类内核合拢到 `src/core/clustering/`

- 新建纯 TS、零 Node/Electron 导入的 `src/core/clustering/{types,ontology,features,scoring,candidate-index,xlingual-engine,category-and-heat,index}.ts`。
- `xlingual-engine.ts` 通过 `configureXlingualLexicon(...)` 注入词典；未注入时跨语分支返回 `null`，桌面端不受影响之外，移动端不打包约 304 KB 离线双语词典。
- `electron/backend/clustering.ts` 与 `clustering-xlingual.ts` 收敛为极薄桌面装配与兼容导出层：加载压缩离线词典并注入，保留既有导出签名供 IPC、任务与测试使用。
- 删除 `src/core/clustering-r22/`，更新 `src/core/sources-bridge.ts` 指向 `./clustering`。
- 移动端只做兼容适配与零退化验收，不新增移动功能；首屏 JS 保持 ≤ 819,200 B 硬线（W1 核对 ≤ 510 KB，触发安全线 > 550 KB 时立即停止）。

### 2. 桌面十大隐形巨文件拆瘦（保留原路径兼容导出）

| 原路径 | 拆分与上限 |
| --- | --- |
| `src/styles/globals.css` | 按 `@layer gn-components` 分域 `@import` 子表；主入口 ≤ 120 行，单子表 ≤ 380 行；严禁顶层未分层通配重置 |
| `src/settings/defaults.ts` | `constants.ts` + 3 个域 sanitizer；`defaults.ts ≤ 420` 行，既有导出与默认值逐字兼容 |
| `electron/mcp/tools-registry.ts` | 拆至 `electron/mcp/registry/*`；`tools-registry.ts ≤ 120` 行；51 Tools / 9 Resources / 7 Prompts 名称与定义逐字一致 |
| `electron/backend/search-index.ts` | ≤ 350 行 |
| `electron/backend/storage-maintenance.ts` | ≤ 350 行 |
| `electron/translation-service.ts` | ≤ 320 行 |
| `src/views/pulse/PulseView.tsx` | ≤ 380 行 |
| `src/views/channels/ChannelsView.tsx` | ≤ 380 行 |
| `src/components/modals/usePaletteCommandItems.ts` | ≤ 280 行 |
| `src/components/modals/QuickCaptureModal.tsx` | ≤ 340 行 |

所有拆分保持原路径导出兼容、既有测试零破坏、`pnpm build` 产物行为一致。

### 3. React Doctor 警告压降

- 清理非可维护性警告并分解高复杂度组件/函数，将本地 React Doctor 警告从 99 压至 **≤ 40**，同时保持 **0 errors / 0 security / 0 accessibility**。
- 统一以 `npx --yes react-doctor@0.9.23 . --yes --no-telemetry --no-supply-chain --no-score` 本地检查；官方外部评分因未授权外发诊断记 `NOT_RUN`。
- `src/components/liquid-glass/` 保持冻结，不由本轮重构触碰。

### 4. Schema 迁移与 IPC 域归并

- 将 `electron/backend/r16..r24-schema.ts` 归并到 `electron/backend/migrations/`；原路径保留极薄 re-export；SQLite v13–v22 → v23 的 DDL 与幂等行为逐字节等价。
- 将 `electron/ipc/` 按业务域整理并拆瘦 `mcp-ipc.ts`；保留兼容 re-export 与 100% 既有 IPC 通道名；`electron/main.ts ≤ 350` 行且不增长堆积业务。
- SQLite 保持 schema v23、Backup 保持 v4、`SettingsV1` 仅允许向后兼容的可选扩展。

### 5. 死代码清理

- 核查并清理全仓真实死代码；`electron/backend/sources/global/reddit.ts` 受 `tests/r3-global-bilingual.test.ts` 契约断言约束，清理前必须核对并不得破坏既有契约。

### 6. 门禁毛刺修复（W0）

- `scripts/generate-skill-docs.mjs`：`--check` 比较前将 `current` 的 `\r\n` 统一为 `\n`，消除 Windows CRLF 检出导致的假失败。
- `tests/r22-sources-and-directory.test.ts`：受保护素材断言改为仅当 `existsSync('docs/assets/social-preview.miora')` 为真时断言非空；主工作树照常保护，干净克隆不报 `ENOENT`。
- `inferWebWatchSelectors`：去除重复全文档 DOM 查询与二次条目提取（复用同一次 `queryAll` 结果与推断阶段提取结果），保持结果哈希一致；不放宽 `P95 ≤ 30ms` 断言。

### 7. 行数棘轮扩展

- 扩展 `scripts/check-core-line-limits.mjs`：保留原 6 个核心文件上限，新增上述 10 个拆瘦文件与 2 个移动入口（`src/mobile/MobileApp.tsx ≤ 350`、`src/mobile/views/MobileReaderView.tsx ≤ 450`）的上限校验。

## 历史资产与冻结边界

- 严禁改动或删除 `release/r16..r25/`、本地 `backup/*` 分支、`D:/GlassNews-mobile` 及其残留 worktree、`docs/assets/social-preview.miora`。
- `src/components/liquid-glass/` 零 diff；R14–R23 红线原句与 `docs/redlines/COVERAGE.md` 原行不得改写。
- 本阶段不生成 `release/r26/` 桌面安装包；严格零 `git push` / `git tag` / Release。

## 后果

- 共享核心与桌面端只保留一套聚类实现；移动端不携带桌面词典，首包体积不受影响。
- 拆分后的模块化文件由棘轮脚本锁死上限，防止再次膨胀；兼容 re-export 保证旧导入路径与全部 IPC 通道名不变。
- 已知代价：兼容 re-export 层会保留少量仅转发导出的薄文件；这是为了同时满足既有测试与渐进迁移。
