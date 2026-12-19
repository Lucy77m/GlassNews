# Stage R26 实施计划（`v0.1.1` 开发态 · 严格零发布）

> **主题**：架构瘦身 × 信源体检 × 聚类精度调优
> **基线提交**：`4cb4549`（本地 `main`；Mobile A5 W7 并入后的基线）
> **持久层与契约**：保持 **SQLite v23**、**Backup v4**、**MCP 51 Tools / 9 Resources / 7 Prompts** 与既有 `SettingsV1` 零破坏（仅允许带默认值的可选扩展，不升数据库版本、不新增 MCP 工具）
> **执行原则**：严格按 W0 → W1 → W2 → W3 → W4 → W5 → W6 在本地 `main` 分波推进；每波先跑本波定向验收与 `pnpm typecheck` 通过后再本地提交（Author 使用仓库既有 `Lucy77m`）；**严格零发布**（禁止 `git push` / `git tag` / GitHub Release；本阶段不生成 `release/r26/` 桌面安装包）

---

## 1. 目标与基线诊断（2026-12-19 实测）

### 1.1 聚类双实现分叉

- 桌面实现：`electron/backend/clustering.ts` 944 行、`electron/backend/clustering-xlingual.ts` 375 行，依赖主进程离线词典与运行时能力。
- 共享核心：`src/core/clustering-r22/` 下 `clustering.ts` 916 行、`clustering-ontology.ts` 547 行、`clustering-features.ts` 347 行（共 1,810 行）。
- 移动端不得依赖 Node/Electron，桌面端需要离线双语词典；两套实现长期并行造成算法与特征口径分叉，同时移动端不得打包约 304 KB 词典。

### 1.2 桌面十大隐形巨文件（基线实测行数）

| 文件 | 基线行数 | 目标 |
| --- | ---: | --- |
| `src/styles/globals.css` | 2,191 | 按 `@layer gn-components` 分域 `@import`；主入口 ≤ 120，单子表 ≤ 380 |
| `src/settings/defaults.ts` | 1,520 | `constants.ts` + 3 个域 sanitizer；`defaults.ts ≤ 420` |
| `electron/mcp/tools-registry.ts` | 1,040 | `electron/mcp/registry/*`；`tools-registry.ts ≤ 120` |
| `electron/backend/search-index.ts` | 961 | ≤ 350 |
| `electron/backend/storage-maintenance.ts` | 909 | ≤ 350 |
| `electron/translation-service.ts` | 925 | ≤ 320 |
| `src/views/pulse/PulseView.tsx` | 907 | ≤ 380 |
| `src/views/channels/ChannelsView.tsx` | 828 | ≤ 380 |
| `src/components/modals/usePaletteCommandItems.ts` | 784 | ≤ 280 |
| `src/components/modals/QuickCaptureModal.tsx` | 741 | ≤ 340 |

此外 `electron/backend/r16..r24-schema.ts` 与 `electron/ipc/r8..r24-*-ipc.ts` 平铺堆积，`mcp-ipc.ts` 需要拆瘦。本地 React Doctor 基线为 **99 条警告**（0 errors / 0 security / 0 accessibility），目标压至 **≤ 40**。

### 1.3 信源与运行时健康

- 离线探针缺少新鲜度/僵尸（>90 天）、时间完整率、导语质量、跳转/域名漂移、Readability 抽样、跨目录重复与两轮结构性/瞬时故障分类；评论探针使用静态样本 ID，0 评论可能被误标 `PASS`。
- 已确认解析器问题：`nikkei-asia`、`meituan-tech`、`dir-kr-hani` 等 `parseableTime=0`；默认源/源包/目录之间存在 37 组重复 URL 与 `sspai` 重复拉取。
- 已确认运行时 Bug：[source-quality.ts](../../../electron/backend/source-quality.ts) 查询不存在的 `last_error_kind` 列（真实列名 `error_kind`）导致失败统计恒空；[SourceHealthCheckupPanel.tsx](../../../src/components/settings/sections/sources/SourceHealthCheckupPanel.tsx) 使用未定义变量 `global`（应为 `sources.networkMode === 'global'`）。
- `probeBackendSources` 尚未纳入已启用可选源包、未统计 RSS 304 条件请求，也未返回停更/缺少发布时间等字段。

### 1.4 聚类精度欠账与未接线能力

- 同语与运行时：pairwise `staticNewsTermWeight` 与 `CandidateIndex` IDF 口径不一致；Stratum 2/3 泛实体误并；英文不规则动词/新闻词干覆盖不足；`ENTITY_ROLES` 硬编码过窄；缺少抗链式桥接一致性检查与 Top-32 罕见信号候选池；`recluster.ts` 入库排序不确定。
- 跨语 `en-zh`：歧义短别名与单泛实体误并造成精损。
- R21 遗留的 `electron/backend/embedding-reranker.ts` 未被 `sync-engine.ts` / `topic-store.ts` / `recluster.ts` 调用，需要真正接线且默认关闭。

### 1.5 既有门禁毛刺（W0 修复）

1. `scripts/generate-skill-docs.mjs --check` 未在比较前将 `current` 的 `\r\n` 归一为 `\n`，Windows CRLF 检出会假失败。
2. [r22-sources-and-directory.test.ts](../../../tests/r22-sources-and-directory.test.ts) 硬读受保护未跟踪素材 `docs/assets/social-preview.miora`，干净克隆报 `ENOENT`。
3. `inferWebWatchSelectors` 存在重复全文档 DOM 查询（基线探针记录同一条目选择器重复查询 4 次、60 条样本二次提取 604 次元素查询），不放宽 `P95 ≤ 30ms` 断言。

---

## 2. 已锁定决策（D1–D8，不得擅自更改）

| 编号 | 决策项 | 已确认方案 |
| --- | --- | --- |
| D1 | 双端边界 | 桌面主战 + 统一 `src/core/` 共享核心；消除 `electron/backend/clustering.ts` 与 `src/core/clustering-r22/` 的分叉；离线双语词典改为依赖注入（桌面侧加载，移动端不打包 304 KB 词典，首包 JS 零膨胀且 ≤ 819,200 B）；移动端只做兼容适配与零退化验收，不扩移动新功能。 |
| D2 | 架构瘦身深度 | 中度全面瘦身——① 聚类合拢至 `src/core/clustering/`；② 拆瘦桌面十大隐形巨文件并保留原路径兼容 re-export；③ 本地 React Doctor 警告 99 → ≤ 40（保持 0 errors / 0 security / 0 accessibility）；④ 清理死代码；⑤ `electron/backend/r16..r24-schema.ts` 归并到 `electron/backend/migrations/`、`electron/ipc/r8..r24-*-ipc.ts` 按业务域整理并拆瘦 `mcp-ipc.ts`（保留兼容 re-export 与 100% 既有 IPC 通道名）。 |
| D3 | 既有毛刺与历史资产 | 只修 3 个代码/门禁毛刺（见 W0），严禁改动或删除 `release/r16..r25/`、本地 `backup/*` 分支、`D:/GlassNews-mobile` 及其残留 worktree、以及 `docs/assets/social-preview.miora`。 |
| D4 | 信源体检策略 | 升级多维离线探针（新鲜度/僵尸 >90d、时间完整率、导语质量、跳转/域名漂移、Readability 抽样、跨目录重复、两轮结构性/瞬时故障分类）与真实 ID 评论探针；先修解析器与适配器 Bug（重点排查 `nikkei-asia` / `meituan-tech` / `dir-kr-hani` `parseableTime=0`），对两轮确认的结构性坏源或 >90 天僵尸源执行 **1:1 同层/同语/同分类公开源替换**，严格守住默认纯国内 27 源 / 全球 56 源总数不变，修齐 11 套源包、99 条目录（去重并准确标 `packId`）与 12 路评论源，经实网 100% 通过后重锁 `tests/fixtures/sources-probe.json`。 |
| D5 | 应用内运行时信源健康 | 修复 `source-quality.ts` `last_error_kind` → `error_kind` 与 `SourceHealthCheckupPanel.tsx` 未定义 `global`；扩展 `probeBackendSources` 纳入已启用可选源包、支持 RSS 304 条件请求计数、返回 `newestItemAgeDays / stale(>30d) / missingTimeCount`（向后兼容可选字段，不升 SQLite v23）；设置页现有体检面板轻量展示并补齐四语（0 新增 `[data-glass-host]`）。 |
| D6 | 聚类精度调优 | 三管齐下——① Zero-AI 同语与运行时升级（修正 pairwise `staticNewsTermWeight` 与 `CandidateIndex` IDF 口径、削弱 Stratum 2/3 泛实体误并、补齐通用英文不规则动词/新闻词干、去除狭窄硬编码 `ENTITY_ROLES`、`CandidateIndex` 增加抗链式桥接一致性检查与 Top-32 罕见信号候选池、`recluster.ts` 确定性入库排序）；② Zero-AI 跨语 `en-zh` 保守高精治理（收紧歧义短别名与单泛实体误并，严守 R24 留出零退化）；③ 真正接通 R21 遗留未调用的 `embedding-reranker.ts` 到 `sync-engine.ts` / `topic-store.ts` / `recluster.ts`（默认 `enabled: false`，仅显式启用时对灰区 `[0.14, 0.36)` 触发，读写 `text_embeddings_cache`，8s 超时/异常静默回退词法分，单次同步调用配额上限，单测全程 Mock，严守 Zero-AI First）。 |
| D7 | 科学评估与防过拟合防火墙 | 严禁偷看/打印/分析冻结 600 对 validation、R24 holdout 70 对及 R25 已封存 176/204 留出集逐对错例；仅允许 `r17 tuning`（128）、`r24 dev`（163）、`r25 dev`（178）与通用 IR/NLP 原理迭代；硬不退化基线与 `WARN_NOT_MET` 如实记账；新增独立 R26 端到端聚题基准（`tests/fixtures/r26-cluster-benchmark/` + `tests/r26-clustering-e2e-benchmark.test.ts` + `scripts/benchmark-r26.mjs`）。 |
| D8 | 验收与门禁棘轮 | 全套双端自动化 + 40 格视觉矩阵 + 串行桌面实窗 + 离线 Android JVM/Debug 回归校验 + 扩展 `scripts/check-core-line-limits.mjs` 锁死新拆文件上限；不生成 `release/r26/`。 |

---

## 3. 不可违背硬红线与停止条件

1. `src/components/liquid-glass/` 零改动（`git diff -- src/components/liquid-glass/` 必须为空）；同视口 `[data-glass-host] ≤ 8`、双尺寸静止/非玻璃区移鼠 WebGL2 绘制 = 0；新增 CSS 全部落入 `@layer gn-components`，严禁顶层未分层通配重置。
2. SQLite 保持 schema v23、Backup 保持 v4、MCP 保持 51 Tools / 9 Resources / 7 Prompts、`SettingsV1` 仅允许向后兼容的可选扩展、Android 保持精确 7 项权限、`src/core/` 与 `src/mobile/` 0 处 Node/Electron 导入。
3. 严禁修改冻结语料哈希、`docs/design/r25/xlingual-audit-lock.json`、R14–R23 红线原句、`release/r16..r25/` 历史文件与 `docs/assets/social-preview.miora`；严禁调用真实付费模型或上传外部诊断（React Doctor 一律加 `--no-telemetry --no-supply-chain --no-score`，官方分记 `NOT_RUN`）。
4. **硬停止条件（立即停止并汇报，禁止猜测或降标绕过）**：
   - 实网双轮探针发现多个默认源（含全球源）因本机代理/网络环境大面积超时而无法判断是否为真坏源；
   - 任何聚类改动导致 R24 70 留出或冻结 600 任一子项退化，且 2 轮通用 IR 修正无法消解；
   - 移动端首包 JS 逼近或超出安全线（> 550 KB），或 Android 权限清单出现第 8 项权限。

---

## 4. 架构变更总览

```mermaid
flowchart LR
  subgraph Core["W1 · 纯 TS 共享聚类内核 src/core/clustering/"]
    T["types / ontology / features"]
    S["scoring / candidate-index"]
    X["xlingual-engine\nconfigureXlingualLexicon(...)"]
    C["category-and-heat / index"]
    T --> S --> C
    T --> X --> C
  end
  subgraph Desk["桌面装配与兼容层"]
    D1["electron/backend/clustering.ts\n加载压缩词典并注入"]
    D2["electron/backend/clustering-xlingual.ts"]
    SB["src/core/sources-bridge.ts → ./clustering"]
    D1 --> Core
    D2 --> Core
    SB --> Core
  end
  subgraph Slim["W2 · 瘦身与域归并"]
    CSS["globals.css → @layer gn-components 子表"]
    DEF["defaults.ts → constants + sanitizers"]
    MCP["tools-registry.ts → registry/*"]
    BIG["search-index / storage-maintenance /\ntranslation-service / PulseView /\nChannelsView / palette / QuickCapture"]
    MIG["r16..r24-schema.ts → migrations/"]
    IPC["ipc 按域整理 + 拆瘦 mcp-ipc.ts"]
  end
  subgraph Probe["W3/W4 · 信源体检与运行时健康"]
    PS["probe-sources.mjs / probe-comments.mjs"]
    FP["feed-parser.ts 日期解析修复"]
    SH["source-health.ts / source-quality.ts\nerror_kind 修复 + 304 + 停更字段"]
    UI["SourceHealthCheckupPanel 轻量展示"]
    PS --> FP --> SH --> UI
  end
  subgraph Clus["W5 · 聚类三轨调优与基准"]
    TR1["轨道一 同语/运行时"]
    TR2["轨道二 跨语 en-zh 高精"]
    TR3["轨道三 Embedding 灰区重排\n默认关闭 + 缓存 + 8s 回退"]
    BENCH["r26-cluster-benchmark\nB-Cubed / 稳定性 / 0 桥接误并"]
    TR1 & TR2 --> BENCH
    TR3 --> BENCH
  end
```

---

## 5. 分波次执行清单（W0–W6）

每波结束均须单独提交本地 `main`（Author `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`），提交前至少通过 `pnpm typecheck` 与本波定向验收。桌面实窗测试严格串行，禁止并发开窗。

### Wave W0 · 账本立项、基线同步与 3 项门禁毛刺

1. 同步更新 `plans/CURRENT.md`（修正 A5 已于 `4cb4549` 并入 `main` 的状态并开立 R26 追踪表）、`AGENTS.md`（补 R26 索引与开发态补充）、`plans/SPEC.md`（补 R26 验收样板）；新建 `docs/design/r26/{brief,spec-handoff,implementation-plan,acceptance}.md` 与 `docs/adr/r26-{core-unification-and-slimming,source-health-and-clustering-tuning}.md`。
2. 修复 3 个毛刺：
   - `scripts/generate-skill-docs.mjs` `--check` 比较前将 `current` 的 `\r\n` 统一为 `\n`；
   - `tests/r22-sources-and-directory.test.ts` 受保护素材断言改为仅当 `existsSync('docs/assets/social-preview.miora')` 为真时断言非空（主工作树照常保护，干净克隆不报 `ENOENT`）；
   - 优化 `src/core/web-watch-pure.ts` / `electron/backend/web-watch-engine.ts` 中 `inferWebWatchSelectors` 的重复 DOM 查询（复用同一次候选查询与推断阶段提取结果；不放宽 `P95 ≤ 30ms` 断言）。
3. 留存基线快照至 `artifacts/r26/w0-baseline.json`（含 `artifacts/r26/release-r16-r25-before.sha256`），跑通 `pnpm typecheck`、`pnpm verify:skill-sync`、`pnpm verify:r22`、`pnpm test`、`node scripts/check-redline-coverage.mjs`、`node scripts/check-markdown-links.mjs` 后提交 W0。

### Wave W1 · 聚类内核合拢 `src/core/clustering/` + 实锤 Bug/孤岛清理

1. 拆建纯 TS（0 Node/Electron 导入）`src/core/clustering/{types,ontology,features,scoring,candidate-index,xlingual-engine,category-and-heat,index}.ts`；`xlingual-engine.ts` 通过 `configureXlingualLexicon(...)` 注入词典，未注入时返回 `null`。
2. `electron/backend/clustering.ts` 与 `electron/backend/clustering-xlingual.ts` 改为极薄桌面装配与兼容导出层（加载压缩离线词典并注入）；删除 `src/core/clustering-r22/`，更新 `src/core/sources-bridge.ts` 指向 `./clustering`。
3. 修复 [source-quality.ts](../../../electron/backend/source-quality.ts) 第 90/103 行附近（`last_error_kind` → `error_kind`）与 [SourceHealthCheckupPanel.tsx](../../../src/components/settings/sections/sources/SourceHealthCheckupPanel.tsx) 第 135 行附近（`global` → `sources.networkMode === 'global'`），补回归单测；核查 [reddit.ts](../../../electron/backend/sources/global/reddit.ts)（`tests/r3-global-bilingual.test.ts` 对其有契约断言，勿破坏）及全仓真死代码。
4. 验证：`pnpm typecheck`、`pnpm verify:mobile:a1`–`a5`、`pnpm mobile:sync`（核对首包体积 ≤ 510 KB 且 0 Node 导入）、`pnpm verify:r16`、`pnpm verify:r18:quality`、`pnpm verify:r24:quality`（纯重构阶段分值应与基线逐比特一致），提交 W1。

### Wave W2 · 桌面十大隐形巨文件拆瘦 + Schema/IPC 域归并 + React Doctor ≤ 40

1. 拆瘦并保持原路径兼容导出与测试零破坏（上限见 §1.2 表）：
   - `src/styles/globals.css` → 按 `@layer gn-components` 分域 `@import` 子表，主入口 ≤ 120 行、单子表 ≤ 380 行；
   - `src/settings/defaults.ts` → `constants.ts` + 3 个域 sanitizer + `defaults.ts ≤ 420` 行；
   - `electron/mcp/tools-registry.ts` → `electron/mcp/registry/*`，`tools-registry.ts ≤ 120` 行，51/9/7 逐字一致；
   - `electron/backend/search-index.ts`（≤ 350）、`electron/backend/storage-maintenance.ts`（≤ 350）、`electron/translation-service.ts`（≤ 320）；
   - `src/views/pulse/PulseView.tsx`（≤ 380）、`src/views/channels/ChannelsView.tsx`（≤ 380）、`src/components/modals/usePaletteCommandItems.ts`（≤ 280）、`src/components/modals/QuickCaptureModal.tsx`（≤ 340）。
2. 将 `electron/backend/r16..r24-schema.ts` 归并入 `electron/backend/migrations/`（原文件保留极薄 re-export，SQLite v13–v22→v23 DDL 不变）；将 `electron/ipc/` 按域整理并拆瘦 `mcp-ipc.ts`（全部 IPC 通道名不变，`electron/main.ts ≤ 350`）。
3. 清理 React Doctor 非可维护性警告并分解高复杂度组件/函数，将本地 React Doctor 警告压至 **≤ 40**（0 error / 0 security / 0 a11y）。
4. 扩展 `scripts/check-core-line-limits.mjs` 棘轮（保留原 6 核心 + 新增 10 拆瘦文件 + 2 移动入口）。
5. 验证：`pnpm typecheck`、`pnpm build`、`node scripts/check-core-line-limits.mjs`、React Doctor 本地检查、`pnpm verify:skill-sync`、`pnpm verify:i18n`、`node scripts/verify-r21-visual-matrix.mjs`（40/40 且 0 WebGL2 静止绘制），提交 W2。

### Wave W3 · 多维信源与评论探针 + 解析器修复 + 1:1 源表维护重锁

1. 升级 [probe-sources.mjs](../../../scripts/probe-sources.mjs)：新增新鲜度（`newestPublishedAt` / `newestItemAgeDays` / `freshnessStatus`）、导语完整率、单源内部 URL 重复率、重定向/域名漂移检测、`--sample-readability` 抽样、`--rounds 2` 两轮结构性 vs 瞬时故障分类、跨目录重复 URL 审计。先跑出 `artifacts/r26/probe-before.json`。
2. 升级 [probe-comments.mjs](../../../scripts/probe-comments.mjs)：改为先从各平台公开只读入口提取 1 条真实最新条目 ID/URL 再探测评论接口（不可达时明确记 `fallback_sample`，不把 0 评论误标 `PASS`），输出至 `artifacts/r26/probe-comments-r26.json`。
3. 修复 [feed-parser.ts](../../../electron/backend/feed-parser.ts) 日期解析问题（解决 `nikkei-asia`、`meituan-tech`、`dir-kr-hani` 等 `parseableTime=0`）并补单测；治理默认源/源包/目录间 37 组重复 URL 与 `sspai` 重复拉取。
4. 修复损坏适配器或对两轮确认为结构性失效 / >90 天僵尸的源做 **1:1 同层替换**（严守纯国内 27 / 全球 56 默认数不变，登记 `expectedDomains` 与 `timePolicy`）；全部实网 100% 通过后执行 `pnpm probe:sources --write-lock` 重锁 `tests/fixtures/sources-probe.json`。
5. 验证：实网探针全绿 + 信源/评论/目录全套单测通过，提交 W3。

### Wave W4 · 应用内运行时信源健康闭环与设置页轻量增强

1. 扩展 [r9.ts](../../../src/contracts/r9.ts) 可选健康字段与 [source-health.ts](../../../electron/backend/source-health.ts)：纳入已启用可选源包、支持 RSS 304 条件请求计入 `summary.notModified`、输出 `newestItemAgeDays` / `stale` / `missingTimeCount`；同步在 `source-quality.ts` 增加本地停更估算。
2. 在 [SourceHealthCheckupPanel.tsx](../../../src/components/settings/sections/sources/SourceHealthCheckupPanel.tsx) 与 `SourcesSection.tsx` 轻量展示「停更 >30 天 / 缺少发布时间 / 304 未变更」与单源复测（0 新增玻璃宿主），四语 `src/i18n/locales/*/settings.ts` 100% 同步。
3. 补齐单元测试覆盖 `error_kind` 修复、源包体检、304、停更判定与 `disableFailures()` 双模式行为；跑通 `pnpm typecheck`、`pnpm verify:i18n` 与相关单测后提交 W4。

### Wave W5 · 聚类三轨调优 + Embedding 真接线 + R26 端到端基准

1. 严格遵守防过拟合防火墙（D7），仅基于 `r17 tuning` / `r24 dev` / `r25 dev` 与通用 IR 原理在 `src/core/clustering/` 实施 D6 轨道一（同语与运行时抗桥接/IDF/词干/Top-32/顺序稳定）与轨道二（跨语高精度治理），确保 `tests/r9-clustering-benchmark.test.ts` 默认并发稳定远低于 250ms。
2. 实施轨道三：在 `CandidateIndex` 增加灰区候选接口，将 [embedding-reranker.ts](../../../electron/backend/embedding-reranker.ts) 真正接入 [topic-store.ts](../../../electron/backend/topic-store.ts) / [sync-engine.ts](../../../electron/backend/sync-engine.ts) / [recluster.ts](../../../electron/backend/recluster.ts)（默认关闭、仅灰区触发、SQLite 缓存 `text_embeddings_cache`、8s 超时回退、调用配额上限、凭据严格隔离），补充完整 Mock 单测。
3. 新建 `tests/fixtures/r26-cluster-benchmark/`（四向零重叠并 SHA256 锁）、`tests/r26-clustering-e2e-benchmark.test.ts` 与 `scripts/benchmark-r26.mjs`，验证 B-Cubed、5x 入库顺序稳定性 ≥ 0.92、0 桥接/早报误并、Mock Embedding 收益与回退，报告落盘 `artifacts/r26/clustering-report.json`。
4. 验证：`pnpm verify:r16`、`pnpm verify:r18:quality`、`pnpm verify:r24:quality`、`vitest run tests/r26-clustering-e2e-benchmark.test.ts tests/r9-clustering-benchmark.test.ts tests/r21-clustering-and-mcp.test.ts`、`node scripts/benchmark-r26.mjs`（含既有 R18–R24 压测零回归），提交 W5。

### Wave W6 · 全量双端硬门禁、串行实窗、离线 Android 回归与收口

按顺序完整实测以下全部项，原始日志落盘 `artifacts/r26/logs/`，并在[验收账本](acceptance.md)与 `plans/CURRENT.md` 如实记账（未跑项记 `NOT_RUN`，软目标未达记 `WARN_NOT_MET`）：

1. `pnpm typecheck`、`pnpm build`、`pnpm mobile:sync`（核对移动首包 ≤ 819,200 B 且无 Node 导入）
2. `node scripts/check-core-line-limits.mjs`、`node scripts/check-redline-coverage.mjs`、`node scripts/check-markdown-links.mjs`、`pnpm verify:i18n`、`pnpm verify:skill-sync`
3. `npx --yes react-doctor@0.9.23 . --yes --no-telemetry --no-supply-chain --no-score`（0 error/0 security/0 a11y，warnings ≤ 40）
4. `pnpm test`（默认并发 + `--maxWorkers=2` 分列记录）、`pnpm verify:r17`–`r25`、`pnpm verify:mobile:a1`–`a5`
5. `pnpm verify:r18:quality`、`pnpm verify:r24:quality`、`vitest run tests/r26-clustering-e2e-benchmark.test.ts`、`pnpm benchmark:r24`、`node scripts/benchmark-r26.mjs`
6. `pnpm probe:sources --json`、`pnpm probe:comments`
7. `pnpm test:e2e`、`pnpm test:e2e:mobile`、`node scripts/verify-r21-visual-matrix.mjs`（40/40）
8. 严格串行桌面实窗：`pnpm verify:r7` → `pnpm verify:r9` → `pnpm verify:r10` → `pnpm verify:r25:shell`
9. 离线 Android 回归：`pwsh.exe -NoProfile -File scripts/build-android-debug.ps1 -RunTests`（JVM 60/60、精确 7 权限、安全标志校验）
10. 最终卫生核对：`git diff -- src/components/liquid-glass/` 为空、`plans/` 顶层仅 2 份、`release/r16..r25/` 历史顶层文件 SHA-256 零变动、`docs/assets/social-preview.miora` 原样未跟踪、严格零 `push`/`tag`/Release；提交 W6 收口并汇报逐项前后对比表与全部实测证据路径。

---

## 6. 验证矩阵

| 类别 | 命令 / 证据 | 验收标准 |
| --- | --- | --- |
| 类型与构建 | `pnpm typecheck` / `pnpm build` | 0 错误；首包 `index-*.js ≤ 1.8 MB` |
| 移动端零退化 | `pnpm verify:mobile:a1`–`a5` / `pnpm mobile:sync` / `pnpm test:e2e:mobile` | 全绿；首屏 JS ≤ 819,200 B（W1 核对 ≤ 510 KB；> 550 KB 触发硬停），0 Node 导入 |
| 行数与红线 | `node scripts/check-core-line-limits.mjs` / `node scripts/check-redline-coverage.mjs` / `node scripts/check-markdown-links.mjs` / `pnpm verify:i18n` / `pnpm verify:skill-sync` | 全部 PASS；MCP 51/9/7；0 漏译；0 死链 |
| 健康门禁 | React Doctor 0.9.23 本地（`--no-telemetry --no-supply-chain --no-score`） | 0 errors / 0 security / 0 accessibility；warnings ≤ 40；官方分 `NOT_RUN` |
| 全量单测与阶段门禁 | `pnpm test`（默认并发 + `--maxWorkers=2` 分列）/ `pnpm verify:r17`–`r25` | 分列记录，不混写；既有跳过如实保留 |
| 聚类质量 | `pnpm verify:r18:quality` / `pnpm verify:r24:quality` / `vitest run tests/r26-clustering-e2e-benchmark.test.ts` / `pnpm benchmark:r24` / `node scripts/benchmark-r26.mjs` | 冻结 600 对整体 ≥ P 0.8883 / R 0.7952（`zh-zh` 与 `en-zh` 1.00/1.00、`en-en ≥ 0.8844/0.7887`）；R24 70 留出 ≥ P 0.9000 / R 0.3000；R26 基准 B-Cubed、5x 顺序稳定性 ≥ 0.92、0 桥接/早报误并、Mock Embedding 收益与回退；未达 97%/90% 记 `WARN_NOT_MET` |
| 信源实网 | `pnpm probe:sources --json` / `pnpm probe:comments` | 默认纯国内 27 / 全球 56；11 源包 + 99 目录 + 12 评论源 100% 实网通过后重锁 |
| E2E 与视觉 | `pnpm test:e2e` / `node scripts/verify-r21-visual-matrix.mjs` | 全绿；40/40 组合、`[data-glass-host] ≤ 8`、静止/移鼠 WebGL2 绘制 0 |
| 实窗与 Android | `verify:r7` → `verify:r9` → `verify:r10` → `verify:r25:shell`；`scripts/build-android-debug.ps1 -RunTests` | 严格串行全绿；JVM 60/60；精确 7 权限 |
| 卫生与零发布 | `git diff -- src/components/liquid-glass/`、`plans/` 顶层、`release/r16..r25/` SHA-256、`docs/assets/social-preview.miora` | 全部为零变动/原样；无 `push` / `tag` / Release；无 `release/r26/` |
