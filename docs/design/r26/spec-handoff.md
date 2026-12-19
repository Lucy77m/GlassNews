# R26 交接：决定、边界与波次

唯一施工依据是[已审批实施计划](implementation-plan.md)；本页只用于定位已锁定决策与验收证据边界。起点为本地 `main` 的 `4cb4549`（Mobile A5 W7 并入后的基线），上一阶段实测见 [R25 验收](../r25/acceptance.md)，移动并入状态见 [A5 验收](../mobile-a5/acceptance.md)。

| 决策 | 实施约束 | 验收证据 |
| --- | --- | --- |
| D1 双端边界 | 桌面主战 + 统一 `src/core/` 共享核心；消除 `electron/backend/clustering.ts` 与 `src/core/clustering-r22/` 的双实现分叉；离线双语词典改为依赖注入（桌面侧加载，移动端不打包 304 KB 词典），移动首屏 JS 零膨胀且 ≤ 819,200 B；移动端仅做兼容适配与零退化验收，不扩新功能。 | `src/core/clustering/` 0 Node/Electron 导入；`verify:mobile:a1`–`a5`、`pnpm mobile:sync` 体积与导入扫描；[核心合拢与瘦身 ADR](../../adr/r26-core-unification-and-slimming.md)。 |
| D2 架构瘦身深度 | ① 聚类合拢至 `src/core/clustering/`；② 拆瘦桌面十大隐形巨文件并保留原路径兼容 re-export；③ 本地 React Doctor 警告 99 → ≤ 40（保持 0 errors / 0 security / 0 accessibility）；④ 清理死代码；⑤ `electron/backend/r16..r24-schema.ts` 归并 `electron/backend/migrations/`，`electron/ipc/r8..r24-*-ipc.ts` 按业务域整理并拆瘦 `mcp-ipc.ts`，保留兼容 re-export 与 100% 既有 IPC 通道名。 | 扩展后的 `scripts/check-core-line-limits.mjs`；`verify:skill-sync` 51/9/7；`pnpm build`；React Doctor 本地检查（`--no-telemetry --no-supply-chain --no-score`，官方分 `NOT_RUN`）；[核心合拢与瘦身 ADR](../../adr/r26-core-unification-and-slimming.md)。 |
| D3 既有毛刺与历史资产 | 只修 W0 指定的 3 个代码/门禁毛刺；严禁改动或删除 `release/r16..r25/`、本地 `backup/*` 分支、`D:/GlassNews-mobile` 及其残留 worktree、以及 `docs/assets/social-preview.miora`。 | W0 毛刺修复与回归；发布前哈希比对 `artifacts/r26/release-r16-r25-before.sha256`；W6 卫生核对。 |
| D4 信源体检策略 | 升级多维离线探针与评论实 ID 探针；先修解析器/适配器 Bug（重点 `nikkei-asia` / `meituan-tech` / `dir-kr-hani` 的 `parseableTime=0`）；两轮确认结构性坏源或 >90 天僵尸源执行 1:1 同层/同语/同分类公开源替换；默认纯国内 27 源 / 全球 56 源总数不变；修齐 11 套源包、99 条目录与 12 路评论源；实网 100% 通过后重锁 `tests/fixtures/sources-probe.json`。 | `artifacts/r26/probe-before.json`、`probe-comments-r26.json`、重锁后的 `sources-probe.json`；解析器单测；[信源体检与聚类调优 ADR](../../adr/r26-source-health-and-clustering-tuning.md)。 |
| D5 应用内运行时信源健康 | 修复 `electron/backend/source-quality.ts` 查询不存在的 `last_error_kind` 列（真实列 `error_kind`）与 `SourceHealthCheckupPanel.tsx` 未定义 `global`（应为 `sources.networkMode === 'global'`）；`probeBackendSources` 纳入已启用可选源包、统计 RSS 304 条件请求、返回 `newestItemAgeDays` / `stale(>30d)` / `missingTimeCount`（向后兼容可选字段，不升 SQLite v23）；设置页现有体检面板轻量展示并补齐四语（0 新增 `[data-glass-host]`）。 | 回归单测；`pnpm verify:i18n`；[信源体检与聚类调优 ADR](../../adr/r26-source-health-and-clustering-tuning.md)。 |
| D6 聚类精度调优 | ① Zero-AI 同语与运行时升级：修正 pairwise `staticNewsTermWeight` 与 `CandidateIndex` IDF 口径、削弱 Stratum 2/3 泛实体误并、补齐通用英文不规则动词/新闻词干、去除狭窄硬编码 `ENTITY_ROLES`、`CandidateIndex` 增加抗链式桥接一致性检查与 Top-32 罕见信号候选池、`recluster.ts` 确定性入库排序；② Zero-AI 跨语 `en-zh` 保守高精治理（收紧歧义短别名与单泛实体误并，严守 R24 留出零退化）；③ 真正接通 R21 未调用的 `electron/backend/embedding-reranker.ts` 到 `sync-engine.ts` / `topic-store.ts` / `recluster.ts`（默认 `enabled: false`，仅显式启用时对灰区 `[0.14, 0.36)` 触发，读写 `text_embeddings_cache`，8s 超时/异常静默回退词法分，单次同步调用配额上限，单测全程 Mock，严守 Zero-AI First）。 | `pnpm verify:r16` / `verify:r18:quality` / `verify:r24:quality` 不退化；三轨单测；[信源体检与聚类调优 ADR](../../adr/r26-source-health-and-clustering-tuning.md)。 |
| D7 科学评估与防过拟合防火墙 | 严禁偷看、打印或分析冻结 600 对 validation（`tests/fixtures/r17-corpus/aggregation-pairs.json`）、R24 holdout 70 对（`tests/fixtures/r24-xlingual/`）及 R25 已封存 176/204 留出集的逐对错例；仅允许 `r17 tuning`（128 对）、`r24 dev`（163 对）、`r25 dev`（178 对）与通用 IR/NLP 原理迭代；硬不退化基线与 `WARN_NOT_MET` 如实记账；新增独立 R26 端到端聚题基准（`tests/fixtures/r26-cluster-benchmark/`、`tests/r26-clustering-e2e-benchmark.test.ts`、`scripts/benchmark-r26.mjs`），四向零重叠并 SHA256 锁。 | 冻结集哈希零变动；`pnpm verify:r18:quality`、`verify:r24:quality`；`artifacts/r26/clustering-report.json`；[信源体检与聚类调优 ADR](../../adr/r26-source-health-and-clustering-tuning.md)。 |
| D8 验收与门禁棘轮 | 全套双端自动化 + 40 格视觉矩阵 + 串行桌面实窗 + 离线 Android JVM/Debug 回归校验 + 扩展 `scripts/check-core-line-limits.mjs` 锁死新拆文件上限；不生成 `release/r26/`。 | [验收账本](acceptance.md) 逐项实测；`artifacts/r26/logs/`。 |

## 不可违背硬红线与停止条件

1. `src/components/liquid-glass/` 零改动（`git diff -- src/components/liquid-glass/` 必须为空）；同视口 `[data-glass-host] ≤ 8`、双尺寸静止/非玻璃区移鼠 WebGL2 绘制 = 0；新增 CSS 全部落入 `@layer gn-components`，严禁顶层未分层通配重置。
2. SQLite 保持 schema v23、Backup 保持 v4、MCP 保持 51 Tools / 9 Resources / 7 Prompts、`SettingsV1` 仅允许向后兼容的可选扩展、Android 保持精确 7 项权限、`src/core/` 与 `src/mobile/` 0 处 Node/Electron 导入。
3. 严禁修改冻结语料哈希、`docs/design/r25/xlingual-audit-lock.json`、R14–R23 红线原句、`release/r16..r25/` 历史文件与 `docs/assets/social-preview.miora`；严禁调用真实付费模型或上传外部诊断（React Doctor 一律加 `--no-telemetry --no-supply-chain --no-score`，官方分记 `NOT_RUN`）。
4. 遇以下情况立即停止并汇报（禁止猜测或降标绕过）：
   - 实网双轮探针发现多个默认源（含全球源）因本机代理/网络环境大面积超时而无法判断是否为真坏源；
   - 任何聚类改动导致 R24 70 留出或冻结 600 任一子项退化，且 2 轮通用 IR 修正无法消解；
   - 移动端首包 JS 逼近或超出安全线（> 550 KB），或 Android 权限清单出现第 8 项权限。

## 波次顺序

严格按 **W0 账本与毛刺 → W1 聚类内核合拢与清理 → W2 巨文件瘦身与 Schema/IPC 归并 → W3 多维信源探针与 1:1 源表维护 → W4 运行时信源健康闭环 → W5 聚类三轨调优与 Embedding 真接线 → W6 全量双端硬门禁与收口** 在本地 `main` 分波提交（Author `Lucy77m`）。每波先跑本波定向验收与 `pnpm typecheck` 通过后再提交；所有实窗测试严格串行；严格零 `git push` / `git tag` / GitHub Release；证据与未实测项统一登记到[验收账本](acceptance.md)。
