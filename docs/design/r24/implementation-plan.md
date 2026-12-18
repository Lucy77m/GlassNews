# Stage R24 实施计划 · 稳态自愈 × 跨语同题 × 无障碍 × 欠账清零

> 基线：`c514065`（Stage R23 收官，SQLite v22，Backup v4，51 Tools / 9 Resources / 7 Prompts，`main.ts` 314/350 行）。
> 版本：`0.1.1` 开发态，**严格零发布**（不 `git push` / 不打 tag / 不建 Release；`docs/assets/social-preview.miora` 原样；`plans/` 顶层仅 `SPEC.md` + `CURRENT.md`；`git diff -- src/mobile/` 必须为空；作者/提交者 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`）。
> 执行者：Codex。本计划经用户 `/grill-me` 逐项确认，所有 ✅ 项均为用户已拍板的决策。

---

## 1. 目标与背景

R23 验收报告留下一批明账欠账，且我在代码里实查到若干「之前几轮没想到」的稳定性缺口：

| 欠账 / 缺口 | 证据 |
| --- | --- |
| React Doctor 82/100（目标 ≥92，0 errors） | `artifacts/r23/react-doctor-final.json`：101 warnings / 72 文件，`no-high-complexity-react-function` 60 + `no-giant-component` 24，另 18 条在严禁改动的 `liquid-glass/` |
| 聚类 600 对冻结集 `WARN_NOT_MET`（P0.886 / R0.776） | `en-zh` 召回仅 **0.20**，是最大短板；`zh-zh` 已 1.00/1.00 |
| 实窗 / 便携双轮 `NOT_RUN` | `verify:desktop/r7/r9/r10` 未逐条跑；便携双轮因沙箱网络受限未跑 |
| 6 个外部源 429/timeout | 仅 `google-news-us`（全球默认启用源）被限流 |
| **主进程无崩溃处理** | `electron/` 内 `render-process-gone` / `child-process-gone` / `unresponsive` / `powerMonitor` 命中数均为 **0**（渲染进程崩溃会留白屏；睡眠唤醒不补刷） |
| 无障碍无系统化审计 | 无 axe/自研检查器；`prefers-reduced-motion` / `forced-colors` / 界面缩放 仅零散出现（`setZoomFactor` 0 命中） |

**R24 = 约 65% 还债 + 3 个小而闭环的新能力**（✅ 用户选定：长跑稳定性与数据健康、跨语言同题聚合、无障碍与键盘全覆盖），并补「依赖/安全体检、CI 对齐、备份恢复演练、文档瘦身、README 上手指南」。

## 2. 已确认决策（✅ Grill-me 结论）

| # | 决策 | 结论 |
| --- | --- | --- |
| D1 | 欠账范围 | R23 账本全部（React Doctor / 聚类 / 实窗 NOT_RUN / 源探针） |
| D2 | 阶段性质 | 还债为主 + 少量高价值新能力；不做大主题 |
| D3 | 新能力 | ① 长跑稳定性与数据健康 ② 跨语言同题聚合 ③ 无障碍与键盘全覆盖 |
| D4 | React Doctor 目标 | **≥88/100**；只拆非玻璃的 `no-giant-component` 与高复杂度前列，行为等价，不为凑分拆碎代码；与 ≥92 的差距如实记账；**不改 `liquid-glass/`** |
| D5 | 聚类数据 | 新建独立 **R24 跨语调优集**（≥200 对真实公开 en-zh 同题/非同题，哈希锁定，与冻结 600 对**零重叠**并去重校验）；冻结集只作最终审计，97%/90% 阈值不放宽 |
| D6 | 双语词典 | 开发期一次性生成静态词典（Wikidata CC0 标签 + 项目自有实体抽取，人工校对，约 3000–5000 条、≤400 KB），运行时零网络零外发；写入 `THIRD_PARTY_NOTICES` |
| D7 | 自动留存 | **默认只建议不自动清理**；体检面板预览可回收清单→确认；自动留存需显式开启（默认关）；永远保护选题单/收藏/批注/实体纠偏/离线快照 |
| D8 | 崩溃自愈 | 五层：①崩溃自动重载并恢复视图 ②崩溃循环断路器→安全模式 ③异常退出哨兵文件+一键脱敏诊断包 ④SQLite 完整性失败→提示从最近自动备份恢复（需确认，不静默覆盖）⑤视图级 ErrorBoundary |
| D9 | 无障碍深度 | 自动化审计 + 修复 serious/critical；全局焦点环、弹窗焦点陷阱/还原；`prefers-reduced-motion`；`forced-colors`；界面缩放 90–130% |
| D10 | a11y 工具 | **自研轻量检查器**（零新增依赖，守 MIT 防火墙；axe-core 为 MPL-2.0 不引入），覆盖面略小，如实记账 |
| D11 | 实窗/NOT_RUN | Codex 尽力自跑全部实窗脚本（顺序不并发）；便携双轮若仍受限则产出 `verify:r24:manual` 脚本 + 人工验收清单由用户本机跑并回填；跨不过的记 `NOT_RUN` |
| D12 | 额外工程项 | 依赖与安全体检、CI 对齐、备份恢复演练、文档瘦身、README 中英同步 + 上手指南 |
| D13 | 取舍优先级 | **不可砸**：崩溃自愈/稳定性 → 备份恢复演练 → 实窗验收补齐；**其次**：跨语聚类、React Doctor、a11y；**最先顺延**：文档瘦身、README、CI 对齐 |
| D14 | 持久层 | **升 SQLite v23**：新增 `stability_events`、`health_snapshots`；Backup 保持 v4 且**不导出**这两表 |
| D15 | 稳定性附加 | 升级前自动 DB 快照（滚动 2 份、失败可回退）；睡眠/唤醒与网络切换（`powerMonitor`）；磁盘满/只读/DB 锁等 I/O 异常诚实提示与降级 |
| D16 | 429 处理 | 不换默认源；采集器遵守 `Retry-After` + 指数退避加抖动、同域限流、失败展示上次缓存并标「限流中」；**429 不切换直连/代理通路**（R14 红线）；探针记账区分「结构性失效」与「瞬时限流」 |

> [!NOTE]
> 未选入 R24（如实留作后续）：报道小簇（2 来源 stratum）精度 P0.593 专项、更新通道本地演练、关心词桌面通知中心、信源自愈、后台精读标签 WebContentsView 回收、单实例/深链聚焦实窗回归。R17 真人 30 秒任务、Linux/macOS 实机与签名继续标 `NOT_RUN`。

## 3. 需要用户留意的风险（User Review Required）

> [!WARNING]
> **① 数据集采集依赖外网。** R24 跨语调优集需从公开中英双语媒体抓取成对报道。若 Codex 沙箱网络受限，**必须停下并回报**，由用户在本机运行 `scripts/collect-r24-xlingual.mjs` 采集，**严禁**用合成/伪造样本、或从冻结 600 对集反向拷贝。
>
> **② 界面缩放与 1180×760。** 130% 缩放时 1180 宽窗口的有效 CSS 宽度≈908px，可能低于现有布局下限。要求 Codex **先实测最小可用 CSS 宽度**，把缩放上限按窗口尺寸动态钳制（并在 UI 提示），而不是强行破坏 65/35 或出现横向溢出。
>
> **③ React Doctor 大规模拆分风险。** 每批 ≤8 文件、单批一提交、行为等价；视觉矩阵 40/40 与 E2E 不得退化；连续 3 批分数无提升即止损并记账。
>
> **④ AGENTS.md 重组需你审阅 diff。** 仅「内容守恒的重组」（红线原句进 `docs/`，AGENTS.md 留索引表）；此波排在最后，Codex 须附「红线覆盖对照表」（每条旧红线 → 新位置），用户确认后再合入。

## 4. 架构总览

```mermaid
flowchart TD
  subgraph Main["Electron 主进程（main.ts ≤350，目标 ≤330）"]
    CG["stability/crash-guard.ts\n崩溃监听/断路器/哨兵"]
    PM["stability/power-network.ts\npowerMonitor/在线状态"]
    IO["stability/storage-fault.ts\nI/O 异常分类降级"]
    SN["db-snapshot.ts\n迁移前快照/回退"]
    HS["backend/health-snapshot.ts\n体检快照/趋势"]
    RT["backend/retention-preview.ts\n留存预览(默认只建议)"]
    BK["backoff 429\n采集器 Retry-After"]
  end
  subgraph DB["SQLite v23"]
    SE[("stability_events")]
    HSN[("health_snapshots")]
  end
  subgraph Cluster["聚类跨语对齐"]
    LX["data/bilingual-entities.json\n静态双语词典"]
    XL["clustering-xlingual.ts\n实体/数字/日期/事件动词锚定"]
  end
  subgraph Renderer["渲染进程"]
    EB["视图级 ErrorBoundary"]
    A11Y["a11y: 焦点环/动效/forced-colors/uiScale"]
    PANEL["设置·数据维护：健康面板"]
  end
  CG --> SE
  HS --> HSN
  RT --> PANEL
  SN --> DB
  XL --> LX
  Main -- "electron/ipc/r24-stability-ipc.ts" --> Renderer
```

**IPC 与文件边界**：全部新 IPC 经 `electron/ipc/r24-stability-ipc.ts` 挂载（初始化协调器注册，`main.ts` 增量 ≤ 10 行）；保留全部既有 IPC 通道；`src/mobile/` 与 `src/components/liquid-glass/` 零改动。

## 5. 波次（Waves）

> 执行顺序按依赖排：W0 → W1 → W2 → W3 → W4 → W5 → W6 → W7 → W8。每波独立提交，提交前 `pnpm typecheck` + 相关 vitest；每波结束更新 `plans/CURRENT.md` 波次勾选。

### W0 · 基线锁与规格（先于一切代码）

- 复制本计划至 `docs/design/r24/implementation-plan.md`；新建 `spec-handoff.md` / `brief.md` / `acceptance.md`（骨架，W8 回填）。
- ADR：`docs/adr/r24-stability-and-recovery.md`、`docs/adr/r24-xlingual-clustering.md`、`docs/adr/r24-a11y-and-motion.md`。
- 复刻 R23 的基线 SHA-256 锁机制（`tests/` 或 `docs/design/r24/baseline-hashes.*`），锁定冻结 600 对集与 R22/R23 基线文件。
- **采基线数据**（只读、不改代码）：`pnpm typecheck`、`pnpm test`、`pnpm probe:sources --json`、`npx --yes react-doctor@0.9.23 . --yes`（存 `artifacts/r24/react-doctor-baseline.json`）、冷启动耗时与内存基线、**R23 已有实窗脚本在改动前的 PASS/FAIL 现状**（隔离「旧问题」与「R24 引入的问题」）。
- 术语表追加：安全模式、崩溃循环断路器、哨兵文件、迁移前快照、跨语同题、双语实体词典、留存预览、界面缩放。
- AGENTS.md / SPEC.md / CURRENT.md 的 R24 红线与状态更新**仅追加**（瘦身放 W7）。

### W1 · 稳定性与数据健康（不可砸①）

**1.1 SQLite v23**（`electron/backend/r24-schema.ts`，`migrateR24Stability(db)`，幂等兼容 v13–v22，`schema_meta.version='23'`）

```sql
CREATE TABLE IF NOT EXISTS stability_events (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN (
    'renderer-gone','child-gone','unresponsive','reader-view-crash','crash-loop',
    'unclean-exit','integrity-failed','io-fault','snapshot-created','snapshot-restored',
    'migration-failed','resume-catchup','retention-run')),
  severity TEXT NOT NULL CHECK (severity IN ('info','warn','error')),
  detail_json TEXT NOT NULL DEFAULT '{}',   -- 入库前硬脱敏，禁止路径/Token
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stability_events_created ON stability_events(created_at DESC);

CREATE TABLE IF NOT EXISTS health_snapshots (
  id TEXT PRIMARY KEY,
  taken_at TEXT NOT NULL,
  db_bytes INTEGER NOT NULL, wal_bytes INTEGER NOT NULL,
  row_counts_json TEXT NOT NULL DEFAULT '{}',
  rss_mb REAL, heap_mb REAL, startup_ms INTEGER, last_sync_ms INTEGER
);
CREATE INDEX IF NOT EXISTS idx_health_snapshots_taken ON health_snapshots(taken_at DESC);
```

- 容量上限：`stability_events` ≤ 500、`health_snapshots` ≤ 400（滚动清理，纳入 `storage-maintenance.ts`）。
- **Backup v4 不导出**这两表（与 `reading_history` 同类，设备本地诊断数据）；`backup-sanitize` 与恢复测试加断言。
- **所有断言 21/22 → 23 的位置**由 Codex 全仓 `rg` 搜出同步（`tests/r23-migration-v22.test.ts` 保留 v22 迁移断言并新增 v23 链路；`scripts/verify-r9-desktop*.mjs` 打包态 SQLite 期望值→23；文档同步）。

**1.2 迁移前快照**（`electron/db-snapshot.ts`）：检测到旧版本 <23 且需迁移时，先 `wal_checkpoint(TRUNCATE)` + `VACUUM INTO`（或安全复制）到 `userData/db-snapshots/pre-v23-<ts>.db`，滚动保留 2 份；迁移事务失败自动保留原库并弹「迁移失败·可恢复」对话（含一键回退，回退需确认且先备份当前库）。

**1.3 崩溃自愈**（`electron/stability/crash-guard.ts`）

- 监听 `app` `render-process-gone` / `child-process-gone`、`webContents` `unresponsive`/`responsive`、reader `WebContentsView` 崩溃；记 `stability_events`；**自动重载并恢复上次视图**（视图路由/选中条目经现有持久化或轻量 sessionStorage 写回）；重载 ≤3 s。
- **崩溃循环断路器**：5 分钟内 ≥3 次 → **安全模式**：本次会话不自动同步、不启 TTS/网页监测/外部评论、不加载重视图（雷达/实体档案懒加载页），顶部常驻可关闭横幅「已进入安全模式（原因）· 导出诊断 · 正常重启」。**安全模式不删除任何数据**。
- **哨兵文件** `userData/.session-running`：启动写入、正常退出删除；下次启动发现残留→一次性提示「上次异常退出」+ 一键生成脱敏诊断包（复用 R23 `diagnostic-bundle.ts`）。
- **SQLite 完整性**：启动 `PRAGMA quick_check`（便宜）；失败→弹窗列出最近自动备份（R23 `auto-backup-service`），用户确认后恢复（恢复前自动再留一份当前库副本），**绝不静默覆盖**；无备份则只读打开并引导导出。完整 `integrity_check` 仍走既有体检按钮。
- **视图级 ErrorBoundary**：`ActiveViewRouter` 每视图一层边界，fallback 含「重试 / 复制诊断 / 回到实时热点」；单视图崩不拖全窗。

**1.4 睡眠/唤醒与网络**（`electron/stability/power-network.ts`）

- `powerMonitor` `suspend`：暂停同步调度与听读；`resume`：按陈旧度补刷（>15 min 才刷，错峰抖动，单次最多并发 N 源）；`net` 在线→离线→在线：恢复后分批错峰重试，不雪崩；离线诚实空态不变。

**1.5 I/O 异常**（`electron/stability/storage-fault.ts`）：分类 `ENOSPC / EACCES / EROFS / SQLITE_BUSY / SQLITE_FULL / SQLITE_READONLY`；降级策略：缓存类写入（评论缓存、向量、图片缓存）暂停，**用户资产写入（笔记/批注/选题单）优先重试并明确失败提示、不静默丢**；全局可关闭横幅 + 四语文案；确认 `busy_timeout` 生效。

**1.6 429/限流稳健**（采集器）：每域 `Retry-After` 遵守 + 指数退避 + 抖动 + 同域并发限流；失败回退展示上次缓存并在源健康标「限流中」；**429/5xx/4xx 不切换直连/代理**（R14）；`probe-sources.mjs` 记账区分 `structural`（解析空/域名失效/404）与 `transient`（429/timeout）；不改默认 27/56 源。

**1.7 健康面板与留存预览**（设置 → 数据维护，复用现有 SQLite 体检区，无新导航、无玻璃宿主）

- 展示 DB/WAL 体积、各表行数、`health_snapshots` 趋势（内联 SVG，零图表库）、最近 `stability_events`、可回收空间估算。
- `maintenance.autoRetention`：`{ enabled:false, keepDays:90 }` 可选字段（默认关）；`retention-preview.ts` 干跑生成「将删除清单」，用户确认后执行；复用 `storage-maintenance.ts` 既有保护集（选题单/收藏/批注/实体纠偏/离线快照/本地导入文档）并新增保护单测。

**1.8 Soak/性能基准**（`scripts/benchmark-r24.mjs`、`tests/r24-soak.test.ts`）

- 加速模拟：10 万来源库 × 模拟 7 天同步周期（假时钟）；断言 RSS 稳态增长 ≤20%（预热后）、DB 增长与留存策略一致、`stability_events/health_snapshots` 滚动上限生效。
- 预算（**以 W0 实测基线为准，不得回退 >10%**）：冷启动到首屏、v22→v23 迁移（1M 行库）、`getHealthSummary`、`previewRetention` 各设 P95 预算并写入验收报告；R18–R23 既有 24 项基准零回归。
- 可选真实长跑：`pnpm soak:r24 --hours 2`（手动，结果记账，不进 CI）。

**IPC**：`electron/ipc/r24-stability-ipc.ts`（`stability:get-health` / `stability:preview-retention` / `stability:run-retention` / `stability:list-snapshots` / `stability:restore-snapshot` / `stability:enter-normal-mode`…，沿用既有 preload 白名单与类型）。设置新增可选字段（带默认值，旧 `settings.json` 与备份 v4 必须继续可读）：`maintenance.autoRetention`、`stability.crashRecovery`（默认 true）。四语 `src/i18n/*/r24.ts`。

### W2 · 备份恢复演练（不可砸②）

- `tests/r24-backup-roundtrip.test.ts`：对 Backup v1/v2/v3/v4 夹具（既有夹具 + 程序化生成）及 `data.r16…r23` 全可选扩展做「导出→清库→导入→**逐表行哈希对比**」。
- 明确**不应出现**的清单并断言：`reading_history`、`external_comment_cache`、`text_embeddings_cache`、`stability_events`、`health_snapshots`、凭据（`credentials.enc` 全键）、Webhook/思源/TTS/Search/同步/SMTP 秘密、离线正文、Cookie。
- 升级链：构造 v13…v22 真实形态库→迁移至 v23→核对行哈希未变；迁移失败注入（模拟 ENOSPC）→快照可回退；回退后 v22 可用。
- 本地同步（R21）与自动备份（R23）在 v23 下回归。

### W3 · 跨语言同题聚合（其次①）

**3.1 数据集**（`tests/fixtures/r24-xlingual/`）

- ≥200 对真实公开 en-zh 标题+导语对（≈50% 同题正例、≈50% 难负例：同公司不同事件、同人物不同时间、型号/年份差异），带来源 URL、采集日期、语言、人工标注与标注依据；`SHA256SUMS` 锁定。
- 切分 **dev 70% / holdout 30%**：调参只许用 dev；holdout 仅在 W3 末与 W8 各跑一次，不得用于调参。
- **与冻结 600 对零重叠**：脚本 `scripts/check-r24-xlingual-overlap.mjs` 按规范化标题/URL 哈希比对，CI 化。
- 采集脚本 `scripts/collect-r24-xlingual.mjs`（可由用户本机运行）；沙箱无网络→**停下回报**（见 §3 风险①）。

**3.2 双语实体词典**（`scripts/build-entity-lexicon.mjs`，开发期一次性）

- 来源 Wikidata CC0 标签（人物/组织/公司/产品/地名/国家/机构/技术名词）+ 项目既有实体抽取结果；输出 `electron/backend/data/bilingual-entities.json`（`{qid?, type, en:[…], zh:[…]}`，≤400 KB，3000–5000 条，稳定排序可复现）；人工校对记录入 ADR；`THIRD_PARTY_NOTICES` 写 CC0 归属。
- 另备小型**事件动词双语表**（约 300 对：发布/release、收购/acquire、起诉/sue、裁员/layoff、融资/raise …）。
- 运行时**零网络、零外发标题、零 Key**。

**3.3 确定性跨语对齐**（`electron/backend/clustering-xlingual.ts`，接入 `clustering-features.ts`）

- 语言检测（脚本占比）→ 仅当两条目语种不同才启用跨语特征，**`zh-zh` / `en-en` 路径逐比特不变**（回归断言：zh-zh P/R 保持 1.00/1.00，en-en 不低于基线）。
- 特征：共享规范实体 ID 的加权 Jaccard、数字+单位归一（万/亿/million/billion/％/币种）、明确日期锚定、事件动词对齐、否定/传闻词（网传/rumor/leak）一致性；**数字或型号/年份冲突→强否决**。
- 不放宽任何阈值；不引入模型/向量（可选 Embedding 重排仍默认关闭、与本波无关）。
- **不自动重算历史聚类**：仅作用于新入库与用户手动「重新聚合」（沿用 R9 `recluster` 保护：选题单、实体纠偏 `topic_curation_overrides`、本地导入文档保真）。

**3.4 门禁与如实记账**

- `tests/r24-xlingual-clustering.test.ts` + `pnpm verify:r24:quality`：dev/holdout 指标；冻结 600 集哈希不变，审计一次。
- 目标：holdout en-zh **P≥0.95**，冻结集 en-zh **R 从 0.20 提升≥+0.15**，整体 P/R **不低于 0.8859 / 0.7762**。未达→如实 `WARN_NOT_MET`，**严禁**特化规则、改冻结集、放宽阈值、拿冻结集调参。

### W4 · React Doctor 欠账（其次②）

- 以 W0 基线 JSON 为准，按「非玻璃 `no-giant-component`(24) → 高复杂度前列」排序，**每批 ≤8 文件、每批一提交**；纯提取 hook / 子组件 / 纯函数，**行为与 DOM 结构等价**（保持 `data-testid`、`data-glass-*`、class 名，视觉矩阵不得变）。
- 每批门禁：`pnpm typecheck` + 相关 vitest + `pnpm test:e2e`（受影响规格）；每 3 批跑一次 5×4×2 视觉矩阵抽样（完整矩阵于 W8）。
- 核心文件行数上限不得涨：`main.ts ≤350` / `backend-service ≤250` / `App.tsx ≤450` / `ArticleReaderPane ≤500` / `SourcesSection ≤420` / `SwarmView ≤380`。
- **止损**：分数达 ≥88 即停；连续 3 批无提升即停并记账；0 errors / 0 security / 0 a11y 不得退化。

### W5 · 无障碍与键盘（其次③）

**5.1 自研检查器**（`e2e/helpers/a11y-checker.ts`，注入 `page.evaluate`，纯测试期代码，不进应用包、零新增依赖）

- 规则：可交互元素可访问名称、`img` alt、对比度（正文 ≥4.5:1，大字 ≥3:1；半透明/玻璃背景无法确定时标 `indeterminate` 并统计，不静默通过）、`:focus-visible` 可见、Tab 循环/键盘陷阱检测、地标（`main`/`nav`）、`aria-*` 合法性（引用 id 存在、`aria-hidden` 内无可聚焦元素）、`tabindex>0` 禁止、`html lang` 与界面语言一致、弹窗 `role=dialog` + 焦点陷阱/Esc 关闭/焦点还原。
- 严重度：`critical/serious`（门禁必须 0）/ `moderate/minor`（记账不阻断）。
- 自检：检查器自身带正反例单测（确保能抓到故意造的违规）。

**5.2 审计矩阵** `e2e/r24-accessibility.spec.ts`：5 纸面 ×（实时热点/平台与频道/GitHub/关注与收藏/AI 研判台/设置/`Ctrl+K`/QuickCapture/`?` 帮助/风声与传闻）× 1440×900 + 1180×760；输出 `artifacts/r24/a11y-report.json`。

**5.3 修复与能力**

- 全局焦点环 token（`--focus-ring`，各纸面 AA，`charcoal-ink` 不出现纯黑/霓虹），样式全部落入 `@layer gn-components`，**不写未分层全局重置**。
- `appearance.motion: 'system'|'reduce'|'full'`（默认 `system`）：`@media (prefers-reduced-motion: reduce)` 关闭回顶进度环/骨架/滚动平滑/过渡；**不改 `liquid-glass/`**（玻璃静止时本就 0 绘制，保持）。
- `@media (forced-colors: active)`：边框/焦点/按钮/选中态用系统色，玻璃宿主走既有 `data-glass-fallback` 降级路径。
- `appearance.uiScale` 90–130%（步进 5，默认 100）：主进程 `webContents.setZoomFactor`；`Ctrl+=` / `Ctrl+-` / `Ctrl+0` 快捷键（先核对 `shortcuts.keymap` 与阅读器 `Ctrl+F` 无冲突）；**按窗口宽度动态钳制**（见风险②），UI 说明；1440×900 / 1180×760 在各档位无横向溢出、65/35 保持。
- 四语 `r24.ts`；`pnpm verify:i18n` 0 漏译。
- 门禁：双尺寸 `[data-glass-host] ≤ 8`、静止/非玻璃区移鼠 WebGL2 绘制 = 0 不得放宽；新增 `[data-glass-host]` = 0。

### W6 · 依赖/安全体检、CI 对齐

- `pnpm audit --prod`（及全量）：高危/严重必须处置；**仅补丁级**升级，大版本跳跃不做；Electron 45.x 补丁级别核对官方安全公告并记账；`node scripts/report-r11-resources.mjs release/r24` 未知许可证 0；新增词典 CC0 归属核对。
- `.github/workflows/ci.yml` 追加（**仅配置，不推送、不触发**）：`verify:r23`、`verify:r24`、`verify:i18n`、`verify:skill-sync`、行数上限检查、聚类冻结哈希检查、跨语重叠检查；a11y E2E 作为单独 job。本地用 `act`/静态 YAML 校验保证语法正确。

### W7 · 文档与 README（最先顺延）

- **文档瘦身**：AGENTS.md 红线 R14–R23 重组为「红线索引表（编号/主题/一句话硬规则/详情链接）」，详情逐字下沉到 `docs/redlines/`（按阶段分文件）；**内容守恒**：附 `docs/redlines/COVERAGE.md` 对照表（旧红线每一句 → 新位置），并以脚本校验无句子丢失。SPEC.md 保持稳定仅追加 R24 验收样板。本波产出独立提交，等待用户审阅。
- **README 中英同步**到 R24 状态；新增「安装 → 首次启动 → 主要功能」快速上手（截图用既有视觉矩阵产物，不含隐私）；CHANGELOG 追加 R24。
- 全仓 Markdown 相对链接 0 死链；`plans/` 顶层仅两份；`sweep-workbench.ps1` 0 告警。

### W8 · 验收收口与实窗补齐（不可砸③）

- 全量：`pnpm typecheck`、`pnpm test`、`verify:r17`…`verify:r24`、`verify:r18:quality`、`verify:r24:quality`、`verify:i18n`、`verify:skill-sync`、`benchmark:r18…r24`、`pnpm build`（首包 `index-*.js` ≤1.8 MB，不得显著回涨）、`pnpm test:e2e`（含新 `e2e/r24-stability-and-a11y.spec.ts`）、5×4×2 视觉矩阵 40/40。
- 崩溃自愈 E2E：`webContents.forcefullyCrashRenderer()` → ≤3 s 恢复且视图还原；连续 3 次 → 进入安全模式；哨兵文件异常退出提示；quick_check 失败注入 → 恢复对话；视图级 ErrorBoundary 注入。
- **实窗脚本顺序执行（禁止并发）**：`verify:desktop` → `verify:r7` → `verify:r9` → `verify:r10`，再 `verify:r11:portable` 双轮；受限则交付 `scripts/verify-r24-manual.ps1`（`pnpm verify:r24:manual`）与 `docs/design/r24/manual-checklist.md`，由用户本机跑并回填。
- 隔离打包 `release/r24/`（NSIS + Portable + Skill zip + blockmap + latest.yml + `SHA256SUMS`），`release/r16…r23` 哈希零变动；打包态 `verify-r9-desktop --packaged` **SQLite 23 PASS**。
- React Doctor 终测写入 `artifacts/r24/react-doctor-final.json`（目标 ≥88；未达如实 `WARN_NOT_MET`）。
- 回填 `docs/design/r24/acceptance.md`（门禁实测、基准、聚类如实账本、a11y 报告、稳定性演练、`NOT_RUN` 清单、`release/r24/` SHA-256）；更新 `plans/CURRENT.md`、`SPEC.md`、门面文档、CHANGELOG。

## 6. R24 新增红线（拟写入 AGENTS.md / SPEC.md）

1. **自愈不静默改数据**：任何从快照/备份恢复必须经用户确认并先留当前库副本；安全模式只关停功能、不删任何数据。
2. **稳定性数据隔离**：`stability_events` / `health_snapshots` 不进 Backup v4、不进 MCP 输出；诊断包经硬脱敏，不含路径、Token、Cookie。
3. **跨语零作弊**：冻结 600 对集只读；holdout 不参与调参；词典静态离线、运行时零外发标题；未达标如实 `WARN_NOT_MET`；`zh-zh`/`en-en` 路径不得退化。
4. **a11y 与光学护栏**：检查器零新增依赖；`liquid-glass/` 零改动；`[data-glass-host] ≤ 8`、静止/移鼠 WebGL2 绘制 = 0；新样式全入 `@layer gn-components`；不引入纯黑/霓虹/发光边框。
5. **429 不换通路**：沿用 R14；退避只影响频率，不改路由、不改用户已保存代理模式。
6. **门面行数与零发布**：`main.ts ≤350`；零 push/tag/Release；`plans/` 顶层 2 份；`src/mobile/` 零改动；MCP 保持 **51 Tools / 9 Resources / 7 Prompts**（本阶段不新增 MCP 工具，避免 skill-sync 抖动）。

## 7. 验证计划

### 7.1 自动化命令

```powershell
pnpm typecheck
pnpm test
pnpm verify:r17; pnpm verify:r18; pnpm verify:r18:quality
pnpm verify:r19; pnpm verify:r20; pnpm verify:r21; pnpm verify:r22; pnpm verify:r23
pnpm verify:r24            # 新增：迁移v23、崩溃守卫、快照回退、留存、I/O降级、备份往返、跨语、a11y检查器自检
pnpm verify:r24:quality    # 新增：跨语 dev/holdout + 冻结集审计 + 零重叠
pnpm verify:i18n; pnpm verify:skill-sync
pnpm benchmark:r18; pnpm benchmark:r19; pnpm benchmark:r20; pnpm benchmark:r21; pnpm benchmark:r22; pnpm benchmark:r23; pnpm benchmark:r24
pnpm probe:sources --json
pnpm build
pnpm test:e2e
npx --yes react-doctor@0.9.23 . --yes
git diff -- src/mobile/ src/components/liquid-glass/   # 必须为空
```

### 7.2 手动验收（用户本机）

1. 任务管理器结束渲染子进程 → 应 ≤3 s 自动恢复且回到原视图。
2. 连续 3 次崩溃 → 安全模式横幅；「正常重启」后恢复正常。
3. 强杀主进程后重启 → 提示异常退出并可生成诊断包。
4. 笔记本合盖/睡眠 15 分钟后唤醒 → 自动补刷，不卡死不雪崩。
5. 设置→数据维护：健康面板趋势、留存预览（默认不自动清理）。
6. 系统开启「减少动态效果」「高对比」→ 界面正确降级；`Ctrl+=` / `Ctrl+-` / `Ctrl+0` 缩放；1180×760 无横向溢出。
7. 英文标题与对应中文报道在新入库后是否合并为同一话题（抽查若干公开大新闻）。
8. 运行 `pnpm verify:r24:manual`（若 Codex 沙箱未能跑便携双轮）并回填。

## 8. 范围外 / 保持 `NOT_RUN`

R17 真人 30 秒任务与竞品对照；可选 Embedding 重排真实提供方；Linux/macOS 实机与代码签名；12 路评论 Provider 逐一线上人工抽检；报道小簇 P0.593 专项；更新通道本地演练；桌面通知中心；信源自愈；`src/mobile/` 继续冻结。

## 9. 回滚与止损

- 每波独立提交；任一波门禁失败不得带病进入下一波。
- v23 迁移有迁移前快照与一键回退；跨语特征用开关 `clustering.xlingual`（内部常量，默认开）便于故障时关闭而不改数据。
- 若上下文/时间不足，按 D13：优先保 W1→W2→W8（实窗），其后 W3→W4→W5，最后 W6/W7；被砍波次须在 `acceptance.md` 与 `CURRENT.md` 如实标注 `NOT_DONE` 并给出续接点。
