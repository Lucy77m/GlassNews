# ADR R26：信源体检、运行时健康与聚类调优治理

**状态：已按用户审批方案记录（2026-12-19，W0 立项）。本地开发态，不发布。**

## 背景

1. 默认信源与源包缺少系统体检维度：没有新鲜度/僵尸判定（>90 天）、时间完整率、导语质量、跳转/域名漂移、Readability 抽样、跨目录重复 URL 审计，也没有两轮结构性故障与瞬时故障分类；评论探针以静态样本 ID 探测，可能把 0 评论误标 `PASS`。
2. 已确认解析器问题：`nikkei-asia`、`meituan-tech`、`dir-kr-hani` 等源 `parseableTime=0`；默认源/源包/目录之间存在 37 组重复 URL 与 `sspai` 重复拉取。
3. 应用内运行时信源健康存在两处现网 Bug：`electron/backend/source-quality.ts` 查询不存在的 `last_error_kind` 列（真实列名为 `error_kind`），导致失败统计恒空；`SourceHealthCheckupPanel.tsx` 使用未定义变量 `global`（应改为 `sources.networkMode === 'global'`）。`probeBackendSources` 也未纳入已启用可选源包、未统计 RSS 304 条件请求，也没有停更/缺少时间信息。
4. 聚类层面存在多处可解释的精度短板：pairwise `staticNewsTermWeight` 与 `CandidateIndex` IDF 口径不一致；Stratum 2/3 泛实体误并；英文不规则动词与新闻词干覆盖不足；`ENTITY_ROLES` 硬编码过窄；缺少抗链式桥接一致性检查与 Top-32 罕见信号候选池；`recluster.ts` 入库顺序不确定；跨语 `en-zh` 存在歧义短别名与单泛实体误并；R21 遗留的 `electron/backend/embedding-reranker.ts` 未被 `sync-engine.ts` / `topic-store.ts` / `recluster.ts` 调用。

## 决策

### 1. 信源体检策略（D4）

- 升级 `scripts/probe-sources.mjs`：新增新鲜度（`newestPublishedAt` / `newestItemAgeDays` / `freshnessStatus`）、导语完整率、单源内部 URL 重复率、重定向/域名漂移、`--sample-readability` 抽样、`--rounds 2` 两轮结构性 vs 瞬时故障分类、跨目录重复 URL 审计；先产出 `artifacts/r26/probe-before.json`。
- 升级 `scripts/probe-comments.mjs`：先从各平台公开只读入口提取 1 条真实最新条目 ID/URL 再探测评论接口；不可达时明确记 `fallback_sample`，不把 0 评论误标 `PASS`；输出至 `artifacts/r26/probe-comments-r26.json`。
- 修复 `electron/backend/feed-parser.ts` 日期解析并补单测；治理默认源/源包/目录间 37 组重复 URL 与 `sspai` 重复拉取。
- 修复损坏适配器；对两轮确认结构性失效或 >90 天僵尸源执行 **1:1 同层/同语/同分类公开源替换**，登记 `expectedDomains` 与 `timePolicy`；**严守默认纯国内 27 源 / 全球 56 源总数不变**，修齐 11 套源包、99 条目录（去重并准确标 `packId`）与 12 路评论源。
- 全部实网 100% 通过后执行 `pnpm probe:sources --write-lock` 重锁 `tests/fixtures/sources-probe.json`。
- 合规红线不变：公开只读、零登录墙绕过、零 Cookie 读取、零侵入式爬虫；GPL/AGPL 源码严禁入仓。

### 2. 运行时信源健康闭环（D5）

- 修复 `electron/backend/source-quality.ts`：`last_error_kind` → 真实列 `error_kind`（失败统计恢复真实），补回归单测。
- 修复 `SourceHealthCheckupPanel.tsx`：`global` → `sources.networkMode === 'global'`。
- 扩展 `src/contracts/r9.ts` 可选健康字段与 `electron/backend/source-health.ts`：`probeBackendSources` 纳入已启用可选源包、把 RSS 304 条件请求计入 `summary.notModified`、返回 `newestItemAgeDays` / `stale` / `missingTimeCount`；向后兼容可选字段，**不升 SQLite v23**；`source-quality.ts` 增加本地停更估算。
- 在 `SourceHealthCheckupPanel.tsx` 与 `SourcesSection.tsx` 轻量展示「停更 >30 天 / 缺少发布时间 / 304 未变更」与单源复测；**0 新增 `[data-glass-host]`**；四语 `src/i18n/locales/*/settings.ts` 100% 同步；补齐 `error_kind` 修复、源包体检、304、停更判定与 `disableFailures()` 双模式行为单测。

### 3. 聚类三轨调优（D6）

**轨道一 · Zero-AI 同语与运行时聚题升级**

- 修正 pairwise `staticNewsTermWeight` 与 `CandidateIndex` IDF 口径。
- 削弱 Stratum 2/3 泛实体误并。
- 补齐通用英文不规则动词与新闻词干。
- 去除狭窄硬编码 `ENTITY_ROLES` 列表，改用通用语言学规则。
- `CandidateIndex` 增加抗链式桥接一致性检查与 Top-32 罕见信号候选池。
- `electron/backend/recluster.ts` 实现确定性入库排序。

**轨道二 · Zero-AI 跨语 `en-zh` 保守高精治理**

- 收紧歧义短别名与单泛实体误并；严守 R24 留出零退化与冻结 600 对中 `zh-zh 1.00/1.00`、`en-zh 1.00/1.00`、`en-en` 不退化。

**轨道三 · 真正接通 Embedding 重排（默认关闭）**

- 将 R21 遗留、尚未被调用的 `electron/backend/embedding-reranker.ts` 接入 `sync-engine.ts` / `topic-store.ts` / `recluster.ts`。
- 默认 `enabled: false`；仅在用户显式启用时对词法灰区 `[0.14, 0.36)` 触发；读写 `text_embeddings_cache`。
- 8s 超时或异常静默回退词法分；单次同步设调用配额上限；凭据严格隔离（仅存 `safeStorage`，不写入 `settings.json`、SQLite 明文、日志或备份）。
- `CandidateIndex` 增加灰区候选接口；单测全程 Mock，不调用真实付费模型；严守 Zero-AI First（未启用时零网络、零额外调用）。
- 保持 `tests/r9-clustering-benchmark.test.ts` 默认并发稳定且远低于 250ms 门槛。

### 4. 科学评估与防过拟合防火墙（D7）

- **严禁偷看、打印或分析**：冻结 600 对 validation（`tests/fixtures/r17-corpus/aggregation-pairs.json`）、R24 holdout 70 对（`tests/fixtures/r24-xlingual/`）、R25 已封存 176/204 留出集的逐对错例；严禁修改冻结语料哈希与 `docs/design/r25/xlingual-audit-lock.json`。
- **仅允许使用**：`r17 tuning`（128 对）、`r24 dev`（163 对）、`r25 dev`（178 对）与通用 IR/NLP 原理迭代；严禁特化样本或放宽阈值。
- **硬不退化基线**：冻结 600 对整体不低于 `P 0.8883 / R 0.7952`（`zh-zh 1.00/1.00`、`en-zh 1.00/1.00`、`en-en ≥ 0.8844/0.7887`）；R24 70 留出不低于 `P 0.9000 / R 0.3000`；R16 300 派生用例与 R18 315 变化对全绿；未达旧 97%/90% 门槛如实记 `WARN_NOT_MET`。
- **新增 R26 端到端聚题基准**：独立公开多源快照落盘 `tests/fixtures/r26-cluster-benchmark/`（与 R17/R24/R25 四向零重叠并 SHA256 锁），配 `tests/r26-clustering-e2e-benchmark.test.ts` 与 `scripts/benchmark-r26.mjs`；实测 Cluster-level B-Cubed P/R/F1、5 次随机入库顺序稳定性 ≥ 0.92、早报黑洞与链式桥接 0 误并、Mock Embedding 灰区收益与超时回退；报告落盘 `artifacts/r26/clustering-report.json`。

## 硬停止条件

1. 实网双轮探针发现多个默认源（含全球源）因本机代理/网络环境大面积超时而无法判断是否为真坏源。
2. 任何聚类改动导致 R24 70 留出或冻结 600 任一子项退化，且 2 轮通用 IR 修正无法消解。
3. 移动端首包 JS 逼近或超出安全线（> 550 KB），或 Android 权限清单出现第 8 项权限。

## 后果

- 信源表维护有可复跑的离线探针与两轮故障分类证据，替换严格 1:1 且不改变默认源总数；运行时健康面板展示真实停更、缺时间与 304 计数。
- 聚类精度调优只在允许集上进行，冻结集与留出集只做只读回归断言；Embedding 重排仅作为默认关闭的可选增强，不进入 Zero-AI 默认路径。
