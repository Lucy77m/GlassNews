# R24 验收记录

## W0 · c514065

- typecheck、build 通过。pnpm test 首轮 R20 选择器 P95 31.19 ms 超过 30 ms，原样复测 925 通过、21 跳过。
- probe:sources --json 退出 0，242/244。Trail of Bits 超时，经济观察网 HTTP 200 解析为空，均非默认源。React Doctor 0.9.23 得分 82，错误 0。原始日志置于本地 artifacts/r24。
- 串行实窗 desktop 失败于 verify-r6-desktop.mjs:230 分栏定位超时，R7 8/8，R9 找不到信源体检中心，R10 等待仅保存到本地并更新变化超时。
- 新接口尚无同名基线。隔离库增加 100 万条 64 字符负载，五轮最近秩 P95，使用 VACUUM INTO 加旧迁移、旧完整诊断、旧 90 天清理作为参照。分别为 197.125、137.374、5.471 ms，预算为实测乘 1.10。清理基线无过期来源，另测 10 万来源长跑。

## 后续

W3–W8 NOT_RUN，发布与远端操作禁止。

## W0 实窗补录

R11 Portable 默认指向 R18 旧包并断言 v21，脚本第 51 行失败，未能区分版本、新闻和完整性原因。冷启动五次新临时目录，启动至首个可见 workspace rail，耗时 ms / 主进程 RSS MiB 为 3128 201、3336 198、3662 197、2943 178、2801 156，P95 3662 ms，预算 4028.2 ms。

## W1 · 稳定性与数据健康

SQLite v23。启动检查、升级前两份快照、经确认恢复、设备诊断事件和采样、视图重试、崩溃恢复与安全模式、唤醒错峰、限流和留存预览均接入桌面。设置入口为「高级与诊断 → 本地数据占用与维护」。自动清理默认关闭，启用时默认保留 90 天。备份格式仍为 v4。

| 检查 | 实测 |
| --- | --- |
| pnpm typecheck / build | PASS，首包 1233.06 kB |
| pnpm test | 950 通过，22 跳过 |
| pnpm verify:r24 | 25 通过，1 项性能测试在 benchmark:r24 中单独通过 |
| pnpm verify:i18n / verify:skill-sync | 326 个活跃文件硬编码中文 0，51 / 9 / 7 |
| pnpm probe:sources --json | WARN_NOT_MET，243/244。非默认目录源经济观察网 HTTP 200，parse_empty，structural。未更换默认源或重锁源表 |
| node scripts/verify-r24-recovery.mjs | PASS，临时目录，异常退出提示、健康面板与预览，三次强制崩溃后导航可见且关注与收藏路由保留，434 / 430 / 429 ms，第三次进入安全模式，退出清除哨兵 |
| tests/r24-soak.test.ts | PASS，10 万来源，填满两组历史后假时钟 7 天，每小时更新 50 条，每 15 分钟采样，每日清理，来源 10 万，事件 500，快照 400，RSS 与 DB 增长均在 20% 内 |
| 保护范围 | 基线锁 766 项重算无变化，main.ts 312 行，移动端和玻璃目录无变更 |

### 性能预算

pnpm benchmark:r24 通过，包括既有 24 项。下表单位 ms。五次采样取最近秩 P95。百万行是独立负载表，测量快照与完整迁移成本。健康和预览以 W0 对应旧操作为参照，不代表相同接口的历史耗时。

| 操作 | W0 | 预算 | W1 |
| --- | ---: | ---: | ---: |
| 新目录冷启动到首屏分栏 | 3662 | 4028.2 | 3901 |
| 百万行库含快照迁移 | 197.125 | 216.837 | 187.734 |
| getHealthSummary | 137.374 | 151.111 | 47.982 |
| previewRetention | 5.471 | 6.018 | 2.190 |

首轮长跑 RSS 超标。通过复用查询和只为候选缓存、进度保留关联 URL，减少重复分配。最终先填满历史再模拟完整七天，保留 20% 阈值。冷启动五次主进程 RSS 200、202、201、205、202 MiB。日志和 JSON 位于本地 artifacts/r24，含 cold.json、performance.json、benchmark-legacy.json、check2-window.log、probe-w1.log。

### 续接与边界

- W0 四项旧实窗失败仍待 W8 处理，参见[手动检查](manual-checklist.md)。本轮未打包、未安装、未改远端。
- R23 提供 runAutoBackup 服务，但仓库未发现生产调度调用点。W1 发现已有自动备份时支持确认恢复，无可用备份时以只读方式检查并引导导出数据库副本，随后退出。副本包含本地数据，应妥善保管。W2 接续确认真实备份来源与往返演练。
- NOT_RUN 包括真实设备睡眠、物理断网、磁盘写满、两小时真实长跑、损坏库完整恢复演练、ErrorBoundary 实窗注入和 W2–W8 专项。故障测试使用临时库、模拟时间和异常注入，未操作用户库。

提交前复核发现默认并发全测有波动。首次 950 通过，最后一次 949 通过、1 失败，R20 选择器 P95 为 57.23 ms，超过 30 ms，与 W0 同一断言。pnpm exec vitest run --maxWorkers=2 复核 950 通过、22 跳过。保留原门禁和全部断言。证据为本地 artifacts/r24/last-test.log 与 limited.log。

## W2 · 备份恢复演练

- `tests/r24-backup-roundtrip.test.ts` 使用临时 SQLite 文件与内存库，覆盖 Backup v1/v2/v3/v4、既有 evidence、dossiers、`data.r20`、`data.r21`、`data.r23` 以及 R21/R22 来源扩展列。每个纳入备份的表在导出、恢复到清库后的目标库、再次导出后执行规范排序的 SHA-256 行哈希对比。
- 排除断言覆盖 `reading_history`、`external_comment_cache`、`text_embeddings_cache`、`stability_events`、`health_snapshots`、`credentials.enc`、离线正文，以及 Webhook、思源、TTS、Search、同步、SMTP 和 Cookie 占位秘密；恢复后的凭据配置状态全部为 false。测试不读取真实用户库或真实凭据。
- v13…v22 各版本移除后续表/列并重放至 v23，既有 feeds、sources、topics、read_items、article_highlights 行哈希不变，重复迁移仍一致。真实 v22 文件通过触发器注入 `ENOSPC`，迁移失败后在两次确认下恢复迁移前快照；原库另有保留副本，恢复后的 v22 完整且可写。
- R23 自动备份已接入现有后台调度的配置完成入口与 60 秒 tick，复用同一零密钥 v4 导出器，重叠 tick 合并，成功后保留其他设置并回写 `lastRunAt`。默认关闭、便携版和测试态跳过规则不变。R21 本地文件夹同步在 v23 回归通过，并补齐 R23 批注 `category` 的同步与旧包 `quote` 缺省。

| 检查 | 实测 |
| --- | --- |
| W2 往返/升级/故障/同步专项 | PASS，18 项 |
| 生产调度所在 `sync-lifecycle` | PASS，10 项（含 1 项新增 v23 自动备份） |
| `pnpm verify:r24` | PASS，43 通过、1 跳过 |
| `pnpm verify:r21` / `verify:r23` | PASS，32+1 跳过 / 70+1 跳过 |
| `pnpm test -- --maxWorkers=2` | PASS，969 通过、22 跳过 |
| `pnpm typecheck` / `pnpm build` | PASS，首包 1233.06 kB |
| 基线与冻结边界 | 766 项 SHA-256 不变；移动端、玻璃目录和 release 零改动 |

本轮未打包、未安装、未改远端。物理磁盘写满、真实损坏库完整恢复与 W0 旧实窗失败仍为 NOT_RUN/遗留项，不由临时库故障注入替代。W3–W8 未启动。

## W3 跨语同题聚合 · WARN_NOT_MET

接续已有采集、标注、词典和评分草稿。修复重复键、无效正则、冲突被原分数覆盖及候选索引缺失。入库和手动重聚合共用本地逻辑，无新增网络请求或历史重算。详见 [W3 决策与复核](../../adr/r24-xlingual-clustering.md)。

| 检查 | 结果 |
| --- | --- |
| pnpm typecheck、聚类与重聚合回归 | 通过，8 个文件 46 项 |
| 原始快照重建及锁定 | 377 条报道、280 对，三份 SHA-256 一致。复用既有标注，未重新逐条核实来源 |
| 词典构建 | 缓存与离线重建均一致，3328 条，297.7 KiB |
| 完整性、开发集、零重叠 | 3 项通过，冻结语料哈希一致，标题和 URL 零重叠 |
| 去交叉后的开发集 | 163 对，TP 44、FP 7、FN 40、TN 72，P 0.8627、R 0.5238。同一企业的不同事件仍有误合并 |

接手前已有 `artifacts/r24/quality-report.json`（2026-12-18 11:33:57 UTC），当时留出集 70 对，P 0.9000、R 0.3000，低于 P 0.95。冻结集 600 对 P 0.8883、R 0.7952，超过 W3 基线 0.8859/0.7762，仍低于 0.97/0.90。中英子集仅 7 对，5 个正例均命中。该报告早于本次改动，缺少源码指纹，不能据此认定当前代码达标。

按实施计划 3.1、3.4，W3 留出与冻结评分已有记录，本轮未重复评分。当前版本留出集、冻结集及同语分组 P/R 均待 W8 一次审计。旧报告与留出样本未改动。未启动 W4–W8，未发布。

## W4 React Doctor 欠账 · WARN_NOT_MET

接续 W0 基线 `artifacts/r24/react-doctor-baseline.json`（82 / 101 warnings / 72 files，sourceRevision `c514065`），按真实高优先级规则先修复再评估。最终 `artifacts/r24/react-doctor-final.json`：**86 / 100（0 errors / 0 security / 0 a11y），99 warnings / 72 files**，低于目标 ≥88，如实记 `WARN_NOT_MET`。完整证据见 `artifacts/r24/react-doctor-w4-report.md`。

| 检查 | 结果 |
| --- | --- |
| 本轮真实修复（提交 `2eece91`） | `HealthPanel` 数组 index key → 稳定键；`EntityArchiveWorkspace` 删除 effect 链 + prop 变更调 state → 渲染期同步。3 条 P2 级违规消除 |
| pnpm typecheck | 通过（web + node） |
| pnpm test | 989 通过 / 22 跳过（133 文件） |
| React Doctor 前后 | 82 → 86，warnings 102 → 99，0 errors |

**≥88 结构性不可达**：用与 CLI 同源的 `react.doctor/api/score` 删减实验证明——仅 `liquid-glass/` 18 条时分数即 85，去其 2 条 P2 才到 88。这 2 条为 `src/components/liquid-glass/controls/shared.ts:12`（no-derived-state，P2）与 `glass-button-group.tsx:196`（jsx-no-constructed-context-values，P2）；该目录受「`git diff -- src/components/liquid-glass/ 必须为空`、严禁修改」硬红线冻结。非玻璃 `no-giant-component`(22)/高复杂度(59) 对分数零影响。

**NOT_DONE（有意不做）**：22 个 non-glass giant + 59 处高复杂度的批量拆分对分数零提升且属「为凑分拆碎代码」，按计划不执行；如需以可维护性为目标可另立工作项。未改 `liquid-glass/`、未改 `src/mobile/`、未放宽任何阈值、未发布。

## W6 · 依赖/安全体检与 CI 对齐

- `pnpm audit`（官方 registry）：**生产依赖 0 漏洞**；全量（含 dev 构建工具链）剩 25 项（21 high / 4 moderate），全部仅存在于 electron-builder 打包工具链（tar / glob / minimatch），其修复均需 **major 跳跃**（tar ≥8.0.0、glob ≥14.0.6、minimatch ≥11.0.8），按 R24「仅补丁级升级、大版本跳跃不做」政策不强制升级，且不随应用产物分发，如实记 `WARN_NOT_MET`（dev-only）。
- 本轮按补丁级处置：`semver` 7.7.4 → 7.8.6（electron-updater 生产链 + app-builder-lib，GHSA-rfgr-cjwv-66j6）；`ejs` 3.1.8 → 3.1.10（electron-builder 构建链）。经 `pnpm-workspace.yaml` overrides 落地，锁文件仅小幅变更；重装后生产审计归零。附带 `electron-winstaller` 的 `@electron/asar` 由 3.2.1 重解到 3.4.1（3.x 内）。
- Electron 补丁核对：装机 45.7.0，官方 45.x 最新 **45.8.2**（45.8.0 含 ANGLE/Chromium/Dawn/PDFium/Skia/V8 安全回补，Chromium 156.0.8078.149/157/159）；现有 `^45.7.0` 范围已允许 45.8.2，建议 W8 隔离打包前升级，本轮不重复下载二进制，记 `RECORDED_NOT_APPLIED`。
- 许可证再扫描（`scripts/check-licenses.mjs`，零新增依赖）：扫描 408 个已安装包，**unknown=0、GPL/AGPL=0**；离线双语词典 CC0/Wikidata 归属已在 `THIRD_PARTY_NOTICES.md` 声明。MPL-2.0（lightningcss）为既有 Tailwind 构建期依赖，不随产物分发。
- CI 对齐（`.github/workflows/ci.yml`，**仅配置、未推送未触发**）：verify-windows 追加 `verify:r23` / `verify:r24` / `verify:i18n` / 行数上限 / 冻结哈希 / 跨语零重叠；新增独立 `verify-a11y` job（Windows）跑 `e2e/r24-accessibility.spec.ts` 并上传 `artifacts/r24/a11y-report.json`。YAML 静态解析通过（4 jobs）。

| 检查 | 实测 |
| --- | --- |
| `pnpm audit --prod` | 0 漏洞 |
| `pnpm audit`（全量） | 25（21 high tar / 4 moderate glob·minimatch·tar，全为 dev 构建链，需 major 跳跃，`WARN_NOT_MET`） |
| `scripts/check-licenses.mjs` | unknown=0 / forbidden=0 / CC0=true，408 包 |
| `scripts/check-core-line-limits.mjs` | 全部达标（main.ts 312/350、backend-service 60/250、App 294/450、ArticleReaderPane 309/500、SourcesSection 292/420、SwarmView 258/380） |
| `scripts/check-frozen-clustering-hash.mjs` | 3 项冻结哈希一致 |
| `scripts/check-r24-xlingual-overlap.mjs` | 377 R24 条目 vs 冻结集零重叠 |
| CI YAML | js-yaml 解析通过，verify-windows 14 步 + verify-a11y job |
| `pnpm typecheck` | 通过 |
| `pnpm test` | 1004 通过 / 22 跳过；唯一失败 r9 聚类基准为 135 并发争抢已知抖动，隔离复跑 115.98 ms < 250 ms 通过 |

未推送、未打 tag、未触发 CI；未改 `src/mobile/`、`src/components/liquid-glass/`。审计原始 JSON 见 `artifacts/r24/audit-prod-after.json`、`audit-full-after.json`、`dependency-audit-summary.json`、`electron-patch-check.json`、`license-scan.json`。
