# Stage R27 验收账本

**当前状态：W0–W5 已在本地提交（含 W2.1–W2.3）。W6 的逐项结果、两项收尾修复与未达标门禁见文末；这不是全绿或发布签字。** 起点为本地 `main` 的 `1fc25bf`（R26 W6 收口提交）。原始日志、基线快照与清单位于本地忽略目录 `artifacts/r27/`（非 Git 发布文件）。上一阶段实测见 [R26 验收](../r26/acceptance.md)。

## W0 基线（`1fc25bf`，2026-12-20，修复前）

| W0 项目 | 命令 / 证据 | 实际结果 |
| --- | --- | --- |
| 提交与工作树 | `git rev-parse HEAD`、`git status --porcelain` | HEAD `1fc25bf`；`main`；除受保护未跟踪 `docs/assets/social-preview.miora`（SHA-256 `811206b6…55fd`）外干净 |
| 版本与运行时 | `package.json`、`node -v`、`pnpm -v` | 版本 `0.1.1` 开发态；Electron `45.8.2`；Node `v24.14.1`；pnpm `11.2.2` |
| 契约 | MCP / SQLite / Backup / Android | MCP 51 Tools / 9 Resources / 7 Prompts；SQLite schema v23；Backup v4；Android 精确 7 权限 |
| 类型 | `pnpm typecheck` | PASS，退出 0；日志 `artifacts/r27/logs/w0/typecheck.log` |
| 全量单测（受控并发） | `pnpm test --maxWorkers=2` | PASS，退出 0：229 文件通过 / 4 跳过（233）；1485 用例通过 / 22 跳过（1507）；77.97 s；日志 `artifacts/r27/logs/w0/test-workers2.log` |
| React Doctor 本地 | `npx --yes react-doctor@0.9.23 . --yes --no-telemetry --no-supply-chain --no-score` | 扫描 997 文件：**40** 条警告（Performance 2 + Maintainability 38），**0 errors / 0 security / 0 accessibility**，官方分 `NOT_RUN`；日志 `artifacts/r27/logs/w0/react-doctor.log` |
| 依赖审计（官方源） | `pnpm audit --prod --registry https://registry.npmjs.org`；`pnpm audit --registry https://registry.npmjs.org`（JSON 落盘 `audit-all.json`） | 生产 **0** 漏洞；全量 **25** 条（21 high / 4 moderate），全部为 `tar` / `minimatch` / `glob` 且位于 `electron-builder` 构建链；默认镜像 `registry.npmmirror.com` 无 audit 端点 |
| 构建与包体积 | `pnpm build`、`pnpm build:mobile` | 均退出 0；桌面渲染入口 `out/renderer/assets/index-Dz1X9id6.js` **1,237,279 B** ≤ 1.8 MB；移动首屏 `dist-mobile/assets/index-C7qDttSG.js` **502,699 B** ≤ 819,200 B（8 个 woff2 / 0 woff） |
| 核心行数 | `node scripts/check-core-line-limits.mjs` | PASS：26 项全在限内；`electron/main.ts` 309/350；`storage-maintenance.ts` 348/350；`QuickCaptureModal.tsx` 333/340；日志 `artifacts/r27/logs/w0/core-line-limits.log` |
| 红线守恒 | `node scripts/check-redline-coverage.mjs` | PASS（10 阶段 / 58 原始条目 / 60 句；基线 `51229c8`） |
| Markdown 链接 | `node scripts/check-markdown-links.mjs` | PASS（167 份 / 602 条相对链接 / 0 死链，W0 文档落盘后复跑见下） |
| 技能同步 | `pnpm verify:skill-sync` | PASS（51 tools / 9 resources / 7 prompts） |
| 四语 | `pnpm verify:i18n` | PASS（469 活跃桌面文件 0 硬编码中文） |
| 历史包哈希 | `sha256sum -c artifacts/r26/release-r16-r25-before.sha256`；另存 `artifacts/r27/release-r16-r25-before.sha256` | 退出 0：`release/r16..r25` 顶层 **64** 文件全部 OK；清单 SHA-256 `0a4cd371…ec5fd9`；与 R26 清单文件逐名一致 |
| 冻结语料哈希 | `sha256sum`（`artifacts/r27/logs/w0/frozen-hashes.log`） | R17 600 对 `8c67c6b7…ba27`；R24 `a5a1f47a…a344`；R25 `e252653e…149f`；`docs/design/r25/xlingual-audit-lock.json` `3ea74913…57cb`；`tests/fixtures/sources-probe.json` `881a4c26…5db42`；`social-preview.miora` `811206b6…55fd` |
| 基线快照 | `node artifacts/r27/make-baseline.mjs` | 已生成 `artifacts/r27/w0-baseline.json`（schema `r27-w0-baseline-v1`，含上述全部门禁、行数、64 历史包哈希、冻结哈希与 `liquid-glass` 全文件哈希） |

**W0 未在本地重跑、留待后续波次或 W6 的项目**（W0 只立账，不谎称已测）：`probe:sources --json` / `probe:comments`（联网实探，W1/W6 复跑）、默认并发 `pnpm test` 连续 3 次（W4 后跑）、`verify:r7`/`r9`/`r10`/`r25:shell` 实窗、`test:e2e` / `test:e2e:mobile` / 视觉矩阵、`mobile:sync`（`npx cap sync android`）与 Android Debug/JVM、`check-licenses.mjs`、CI 触发（仅配置，未推送）。以上均为 `NOT_RUN`，不写入通过项。

## W1 安全 P1 实测（2026-12-20，本地提交）

**交付范围**：S-01、S-02、U-01、A-01、A-02、A-03、A-04、A-05（D-13 为核验结论，并入 T1.2）。

- **T1.1 会话权限与下载默认拒绝（S-01）**：新增 `electron/session-permissions.ts`（`installSessionPermissionPolicy`：请求/检查/设备权限处理器 + `will-download` 取消；白名单仅 `fullscreen`、`clipboard-sanitized-write`；同 Session `WeakSet` 幂等）与 `electron/session-policy-runtime.ts`（defaultSession 装配 + 四语提示）。接入 `electron/main.ts`（defaultSession）、`electron/reader-webview.ts`（`persist:reader-web` 分区创建视图处）、`electron/capture-window.ts`（捕获窗口会话）；未读取/改写任何分区 Cookie。新增主进程四语键 `notify.downloadBlockedTitle/Body`、preload `onDownloadBlocked`、平台桥与 `useShellOverlays` toast。`electron/main.ts` 312 行（split 313 ≤ 既有测试 315，≤ 350）。
- **T1.2 解析后 SSRF 与出站加固（S-02、A-01–A-05）**：新增 `electron/backend/dns-guard.ts`（窄口径拦截：`127/8`、`::1`、`169.254/16`、`fe80::/10`、元数据、`0.0.0.0`/`::` 及 IPv4-mapped/compatible；放行 RFC1918、`100.64/10`、`198.18/15`；3 s 超时、60 s 成功缓存、失败不缓存；代理路由与显式 `allowLoopback` 豁免）并接入 `electron/backend/net-client.ts` 的 `getBackendFetch` 统一咽喉；`src/core/http-fetch.ts` 默认改为逐跳 `redirect:'manual'` + `resolveHostGuard`（保持零 Node 依赖）。A-01：两处 PDF 导出 IPC 忽略渲染进程 `filePath`、强制原生保存对话框并对 `kind` 做白名单；A-03：Webhook `redirect:'error'` + 2 KiB 流式截断错误体；A-04：SMTP 主机公网/显式回环校验 + 10 s 连接超时 + 默认传输 DNS 复核；A-05：`src/core/byok-provider-pure.ts`、`electron/translation-llm.ts`、`probeProviderModels` 复用 `checkSafeSelfHostedUrl` + `redirect:'error'` 并保留本机 Ollama 回环豁免。ADR：[docs/adr/r27-dns-guard-and-session-policy.md](../../adr/r27-dns-guard-and-session-policy.md)（含 TOCTOU 残余风险与代理/豁免边界）。
- **T1.3 更新链加固（U-01）**：`electron/updater-service.ts` 三端强制 `autoDownload=false`、`autoInstallOnAppQuit=false`、`allowDowngrade=false`；feed 白名单与 sha512 默认保持；未改 `electron-builder.yml` 签名开关（`win.verifyUpdateCodeSignature: false` 原样）。`docs/CODE_SIGNING.md` 新增 §7 发版前置清单；无签名验证记 **`WARN_NOT_MET`（风险接受）**。
- **测试**：`tests/r27/session-permissions.test.ts`（6）、`tests/r27/dns-guard.test.ts`（10）、`tests/r27/updater-hardening.test.ts`（3）、`tests/r27/outbound-hardening.test.ts`（8）、`tests/r27/export-path-guard.test.ts`（2）；既有 `tests/r7-updater.test.ts` 随决策将 `autoInstallOnAppQuit` 期望由 `true` 改为 `false` 并锁 `allowDowngrade=false`（原断言未放宽其他阈值）。

| W1 项目 | 命令 / 证据 | 实际结果 |
| --- | --- | --- |
| 类型检查 | `pnpm typecheck`（`artifacts/r27/logs/w1/typecheck.log`） | PASS，退出 0 |
| W1 定向单测 | `pnpm exec vitest run tests/r27 --maxWorkers=2` | PASS：**5 文件 / 29 用例**全部通过 |
| 全量单测（受控并发） | `pnpm exec vitest run --maxWorkers=2`（`artifacts/r27/logs/w1/test-workers2-final.log`） | PASS，退出 0：**234 文件通过 / 4 跳过（238）；1514 用例通过 / 22 跳过（1536）**；76.44 s |
| 既有行数约束 | `tests/r23-deeplink-and-local-doc.test.ts`、`node scripts/check-core-line-limits.mjs`（`line-limits.log`） | PASS：`electron/main.ts` 312 行（split 313 ≤ 315）、26 项全部在限内 |
| 四语 | `pnpm verify:i18n`（`i18n.log`） | PASS：469 活跃桌面文件 0 硬编码中文；`session-permissions.test.ts` 校验四语提示键 |
| Markdown 链接 | `node scripts/check-markdown-links.mjs`（`markdown-links.log`） | PASS：172 份 Markdown / 646 条相对链接 / 0 死链 |
| 红线守恒 | `node scripts/check-redline-coverage.mjs`（`redline.log`） | PASS：10 阶段 / 58 原始条目 / 60 句；基线 `51229c8` |
| 构建 | `pnpm build`（`build.log`） | PASS，退出 0（`out/cli/glassnews.mjs` 生成） |
| 评论探针 | `node scripts/probe-comments.mjs --json`（`probe-comments.json`；运行后恢复 `artifacts/r26/probe-comments-r26.json` 原文件） | **12/12 PASS**，fallback 0，zeroComment 0 |
| 信源探针（第一轮） | `node scripts/probe-sources.mjs --json`（`probe-sources.json`） | **240/244**：`pack-cn-cnblogs`、`dir:dir-cn-cnblogs`（12 s 超时）、`dir:dir-cn-woshipm`（`network fetch failed`）、`dir:dir-gl-theregister`（HTTP 200 但站点返回 HTML，`parse_empty`） |
| 信源探针（第二轮） | 同上（`probe-sources-r2.json`） | **239/244**：`cnblogs`/`woshipm` 由超时变 `fetch failed`/超时，另 `hupu` 出现 `network fetch failed`，`theregister` 仍 200 HTML；失败项无一是 `私有网络` 拦截信息 |
| React Doctor 本地 | `npx --yes react-doctor@0.9.23 . --yes --no-telemetry --no-supply-chain --no-score`（`react-doctor.log`） | 1000 文件：**40** 条警告（2 Performance + 38 Maintainability），**0 errors / 0 security / 0 accessibility**，与 W0 持平；官方分 `NOT_RUN` |
| 实窗 r10 | `node scripts/verify-r10-desktop.mjs`（`verify-r10.log`） | PASS，退出 0：14 PASS / 0 FAIL |
| 实窗 r7 | `node scripts/verify-r7-desktop.mjs`（`verify-r7*.log`、`debug-r7c.log`） | **未通过（3/4）**：R7.1–R7.3 PASS，R7.4 等待 `[data-virtual-row]` 15 s 超时（连续 4 次）。隔离诊断显示当前慢网络下首轮同步约 43.7 s 完成后列表才渲染（集群 7 s 内已到 567；页面/控制台零错误），非权限策略或 SSRF 守卫拦截；待网络恢复复跑，不记通过 |

**W1 `WARN_NOT_MET` / `NOT_RUN` 清单**：

- `WARN_NOT_MET`：**无代码签名验证**（`win.verifyUpdateCodeSignature: false` 无 `publisherName`）按用户决策风险接受，见 `docs/CODE_SIGNING.md` §7；更新器已加固以测试锁定。
- `WARN_NOT_MET`：`probe:sources --json` 目标 **244/244 未达**（实测 240/244、239/244）。对照证据：失败行 errorKind 为 `timeout` / `network` / `parse_empty`，无 `私有网络`；`theregister` 在手动逐跳与旧 `manualRedirectGuard:false` 两种模式下均返回同一 200 HTML；原始 Node `fetch` 复测 `cnblogs` 4.5–8 s、`woshipm` 连接超时/偶发 200、`hupu` 302。未放宽拦截规则、未改探针阈值，留 W6 复跑。
- `NOT_RUN`：`verify:r7` 失败待复跑（见上）；人工目视「原貌网页视频全屏可用、`navigator.geolocation` 请求被拒」未做（白名单/拒绝逻辑由 `session-permissions.test.ts` 覆盖；实窗 r10 通过）；React Doctor 与默认并发连续 3 次测试归 W4；E2E/视觉矩阵/移动构建归 W3/W6。

**W1 结论**：P1 S-01/S-02/U-01 与并入 P2 A-01–A-05 代码与定向单测完成；全量受控单测 1514/1514、`probe:comments` 12/12、`verify:r10` 通过；`probe:sources` 244/244 未达、`verify:r7` 3/4 及人工核对未完成，均如实登记，不写成通过。下一波（W2）以 W1 本地提交为基线。

## W2 数据层、MCP/CLI、设置与并发实测（2026-12-20，本地提交）

**交付范围**：M-01、B-03、D-02、D-03、B-04、B-05、B-06（评估后 `WARN_NOT_MET`）、C-01、E-01、C-02、L-01、C-03、C-04、C-05、C-06、C-08、C-10、C-11、C-12。

- **T2.1 MCP/CLI 只读打开与明确错误（M-01、B-03、C-12）**：`electron/mcp/core-service.ts` `withDb` 改为返回 `DbResult<T>`（`electron/mcp/handlers/shared.ts` 新增 `DB_BUSY`、`DB_UNAVAILABLE`、`SCHEMA_NEWER_THAN_SUPPORTED` 与 `dbOrThrow`），读工具以 `new DatabaseSync(path,{readOnly:true})` 打开并移除 `PRAGMA journal_mode = WAL`；版本读取一次，`schema_meta.version > 23` 返回 `SCHEMA_NEWER_THAN_SUPPORTED`；文件缺失返回 `DB_UNAVAILABLE`；只读打开失败仅在非锁定时回退可写打开且不改 journal 模式；`SQLITE_BUSY` 按 errcode/消息返回 `DB_BUSY`。全部 handler 改为 `dbOrThrow` 传播错误；写门控工具 `curate_topic_cluster` 以 `{ write: true }` 打开并执行 `PRAGMA foreign_keys = ON`（修复 B-03 级联失效）。`describeCliStatus` 移除 `dataDir`；`electron/mcp/redaction.ts` 在出口脱敏 Windows/POSIX 绝对路径、UNC/file URL 与栈帧路径；MCP 设置解析失败输出可诊断告警；`logger.ts` 写盘失败回退 `console.error`。新增 `tests/r27/mcp-db-errors.test.ts`（8 用例：桌面运行中 WAL、关闭无 `-shm/-wal`、WAL 检查点、库缺失、版本 24 更高、`SQLITE_BUSY`、B-03 合并删除空议题级联无孤儿、CLI 诊断无本机路径）。
- **T2.2 迁移启动成本、PRAGMA 与 N+1（D-02、D-03、B-04、B-05、B-06）**：`electron/backend/database.ts` 版本读取合为一次并随迁移本地推进；`topics.has_debate`/`has_swarm` 改为只更新不一致行（一致库 `total_changes()` 增量为 0）；`getDatabase` 增补 `synchronous=NORMAL`、`wal_autocheckpoint=1000`、`journal_size_limit=67108864`；新增 `idx_topic_rumor_state_timeline(updated_at DESC, topic_id ASC)`（幂等 `CREATE INDEX IF NOT EXISTS`，schema 版本不变）。`rumor-engine.ts` 批量取 `evidence_exclusions`、来源统计与证据 `sources`（分块 ≤300），不再逐行 N+1；`entity-profile.ts` 批量取 `topic_sources`。**B-06 评估结论**：`search_index_fts.doc_id` 为 `UNINDEXED` 且无索引，修复需改 FTS 表结构/新增映射表并重建既有索引，与冻结 schema v23 / 不改迁移结构冲突，按计划记 **`WARN_NOT_MET`**，转入 W6 复评。新增 `tests/r27/db-startup-and-queries.test.ts`（3 用例：PRAGMA 与索引、一致库零写入、10 万 topics 合成库启动迁移与零写入，耗时 2.6 s 内）。基准脚本 `artifacts/r27/w2-benchmark.mjs`（日志 `artifacts/r27/logs/w2/db-benchmark.log`）：10 万 topics 一致库旧全表 `UPDATE` 36.3 ms → 条件 `UPDATE` 14.6 ms / 15.2 ms，`changes` 增量 0（下降，非上升）。
- **兼容扩展（schema 仍 v23）**：`stability_events.kind` 的 CHECK 原仅允许既有 13 类，C-01 的 `settings-corrupt` 与 L-01 的 `uncaught-exception` 会被约束拒绝；`electron/backend/migrations/r24-schema.ts` 扩展 CHECK 名单并新增幂等 `ensureStabilityEventKinds`（仅当旧表缺少新 kind 时重建该表并保留全部既有行），不升 schema 版本、不改 Backup v4/MCP 集合；v13–v23 迁移与 R24 备份往返测试零改动通过。
- **T2.3 设置损坏处理（C-01）**：`electron/settings-service.ts` 解析失败时生成唯一 `.bak.<ts>` 备份、滚动仅保留最新 5 份、写 `stability_events(kind='settings-corrupt', severity='error')`，并经既有桌面通知提示一次（进程内去重；四语 `notify.settingsCorruptTitle/Body` 已补齐）。新增 `tests/r27/settings-corrupt.test.ts`（6 次损坏后仅 5 份备份、通知 1 次、事件 6 条）。
- **T2.4 读者代理失败 fail-closed 与缓存顺序（E-01、C-02）**：`electron/reader-webview.ts` 仅在 `setProxy` 成功后才写 `lastAppliedProxy`，失败重试一次；仍失败则上报 `reader-web:state` error=`proxy-failed` 并拒绝打开（不创建视图、不加载 URL），`reload()` 重试代理成功后自动打开待加载页面。`electron/backend/net-client.ts` `applyBackendProxyConfig` 与 `electron/updater-service.ts` `applyUpdaterProxyConfig` 同样改为 `setProxy` 成功后才写缓存并重试一次（`closeAllConnections` 失败不撤销已生效代理）。新增 `tests/r27/reader-proxy-fail-closed.test.ts`（3 用例：阅读器 fail-closed 与 reload 恢复、后端代理缓存顺序、更新器代理不提前缓存）。
- **T2.5 未捕获异常纳入断路器（L-01）**：`electron/logger.ts` 新增 `handleMainProcessUncaughtException`（日志 + 断路器），`electron/stability/crash-guard.ts` `noteMainProcessUncaughtFault` 写入 `stability_events(kind='uncaught-exception', severity='error')` 并按既有 5 分钟 ≥3 次规则设置 `runtime.safe=true`、写入 `crash-loop` 事件（仅进入安全模式时通知窗口）。新增 `tests/r27/main-fault-breaker.test.ts`（3 次未捕获异常进入安全模式、3 条 uncaught-exception + 1 条 crash-loop、主进程日志留存）。
- **T2.6 后端并发、清理与错误处理（C-03、C-04、C-05、C-06、C-08、C-10、C-11）**：新增 `electron/sync-coordinator.ts`（full/local/recluster 进程内租约与 `runExclusiveSync`）：`backend:sync-all`、MCP `trigger_sync`（agent-actions）、后台定时/托盘同步共用 `full` 租约（并发返回明确 busy 结果，`BackendSyncAllResult` 仅扩展可选 `error?: string`）；本地同步 IPC 与 MCP `trigger_local_sync` 增加恢复/退出/安全模式/任一同步 in-flight 门禁并持 `local` 租约（`LocalSyncRunResult.skippedReason` 仅扩展可选 `in_flight`/`unavailable`）；`backend:recluster-recent` 接入 `ensureWritable()`、同步中拒绝与 `reclusterRecentTopicsWithEmbedding` 全流程（含 embedding await）`recluster` 租约；备份导入与快照恢复互斥补入 `isAnySyncLeaseInFlight()`。`schedule-runtime.ts` `runScheduleTick` 增 in-flight 锁；`schedule-engine.ts` 先 `INSERT OR IGNORE` 原子占位去重键再执行，生成失败删除占位允许重试。新增 `electron/shutdown.ts`、`electron/graceful-quit.ts`（before-quit 等待异步清理任务完成后继续 `app.quit()`），`mcp-ipc` 将 `stopServer` 登记清理任务；`capture-window.ts` 提供 `destroy()` 并入退出清理任务；新增 `electron/backend/export-window-registry.ts`，单篇与大报离屏 PDF 导出窗口登记并在退出清理时统一销毁取消；`main.ts` 仅 313 行（split 314 ≤ 既有 315 测试、≤350）。C-10/C-11：`batch-triage.ts` 停用失败如实返回 `ok:false` 与 error；`dossier-ai-runner.ts` 错误状态写回失败把脱敏诊断写入 `errorMessage`；后台/工作台/自动化离线缓存失败记录 `logger.warn`；`app.whenReady()` 及主窗/捕获窗加载、托盘设置写入失败均有日志/退出处理；`main.ts`/`background-sync.ts` 等不再吞未处理拒绝。新增 `tests/r27/concurrency-and-cleanup.test.ts`（5 用例）与 `tests/r27/exit-cleanup.test.ts`（3 用例：退出等待、导出窗口销毁、清理任务幂等）。`scripts/build-cli.mjs` 的 electron shim 增补 `Notification` 空壳以保持 `pnpm build` 生成 `out/cli/glassnews.mjs`。

| W2 项目 | 命令 / 证据 | 实际结果 |
| --- | --- | --- |
| 类型检查 | `pnpm typecheck` | PASS，退出 0（`tsconfig.web.json` 收录新增的 `sync-coordinator.ts`、`shutdown.ts`、`graceful-quit.ts`） |
| W2 定向单测 | `pnpm exec vitest run tests/r27 --maxWorkers=2`（全量日志见下） | PASS：W1 5 文件 29 用例 + W2 7 文件 24 用例 = **12 文件 / 53 用例**全部通过 |
| 全量单测（受控并发） | `pnpm exec vitest run --maxWorkers=2`（日志 `artifacts/r27/logs/w2/full-test.log`） | PASS，退出 0：**241 文件通过 / 4 跳过（245）；1538 用例通过 / 22 跳过（1560）**；77.66 s；既有 MCP（r14/r15/r18–r23）与 R24 备份往返（18 用例）、迁移、恢复用例零改动通过 |
| R24 备份往返/升级保真 | 全量日志 `tests/r24-backup-roundtrip.test.ts (18 tests)`、`r24-recovery.test.ts (6 tests)`、`r24-stability.test.ts (19 tests)` | PASS（schema 仍为 23，Backup v4 与排除表边界不变） |
| 技能同步 | `pnpm verify:skill-sync` | PASS：`skill docs in sync (51 tools / 9 resources / 7 prompts)` |
| 四语 | `pnpm verify:i18n` | PASS：469 活跃桌面文件 0 硬编码中文 |
| 核心行数 | `node scripts/check-core-line-limits.mjs` | PASS：全部在限内；`electron/main.ts` 313/350（既有 ≤315 断言通过） |
| 构建 | `pnpm build`（日志 `artifacts/r27/logs/w2/build.log`） | PASS，退出 0（`out/cli/glassnews.mjs` 生成，渲染入口约 1,237.58 kB） |
| 数据库基准 | `node artifacts/r27/w2-benchmark.mjs`（日志 `artifacts/r27/logs/w2/db-benchmark.log`） | 10 万 topics 一致库：旧全表 UPDATE 36.3 ms → 条件 UPDATE 14.6 ms（首次）/15.2 ms（再次），两轮 `changes` 增量均为 0 |

**W2 `WARN_NOT_MET` / `NOT_RUN` 清单**：

- `WARN_NOT_MET`：**B-06 FTS `doc_id` 全表扫描**（已评估；修复需 FTS 表结构或映射表并重建既有全量索引，超出冻结 schema v23 / 不改迁移结构边界，转 W6 复评；B-04/B-05 的 N+1 已批量修复并补排序索引）。
- `NOT_RUN`：真实窗口退出流程（graceful-quit 等待 MCP 关闭、捕获窗/离屏导出窗销毁）与 reader 代理失败实窗提示仅单测覆盖，按惯例留 W6 串行实窗/e2e 复跑；CI 触发、发布与 Android 构建不在 W2 范围。
- 未改 `src/components/liquid-glass/`、`release/r16..r25/`、冻结聚类语料与 `docs/assets/social-preview.miora`；未执行 `git push`/`tag`/Release，未生成 `release/r27/`。

**W2 结论**：M-01/B-03、D-02/D-03、B-04/B-05、C-01、E-01、C-02、L-01、C-03/C-04、C-05/C-06、C-08、C-10/C-11/C-12 已完成并有定向单测与全量回归；B-06 按计划评估后如实记 `WARN_NOT_MET` 转 W6；全量单测 1538/1538 通过、typecheck/build/四语/技能同步/行数全部 PASS。追加波次自 W2 本地提交开始，具体顺序见下。

## W2.1 五轨复审（98644f4，2026-12-20）

W2 → W2.1（重做 W0，五轨只读补审与立账）→ W2.2（重走 W1 安全修复与验收）→ W2.3（重走 W2 数据层、MCP/CLI、设置与并发修复及验收）→ W3。本轮仅执行 W2.1。

### W2.1 结论与证据

**复审完成，未发现新 P0。** 本轮追踪 6 条差异（P1 × 1、P2 × 4、P3 × 1），其中 B、C、E 与原条目有关，按下表关联，不把 6 条直接加到 W0 的 69 条上。W1、W2 的历史测试结果保留。W2.2、W2.3 尚未执行，W3 等待 W2.3 完成。没有修改业务、测试、依赖、CI 或冻结数据。

本地快照为 `artifacts/r27/w2.1-baseline.json`，日志在 `artifacts/r27/logs/w2.1/`。起点为本地 main，只有原未跟踪文件。Node 24.14.1、pnpm 11.2.2、应用 0.1.1。

| 复测 | W2.1 实测 | 证据 |
| --- | --- | --- |
| 类型与受控全量单测 | typecheck 退出 0。241 文件通过、4 跳过，1538 用例通过、22 跳过，77.96 s，退出 0 | `typecheck.log`、`test-workers2.log`，沿用 `pnpm test --maxWorkers=2` |
| React Doctor 0.9.23 | 1004 文件，43 警告（性能 5、可维护性 38），未报告错误、安全或无障碍问题。比 W0 多 3，按 W3 ≤40 目标为 WARN_NOT_MET | `react-doctor.log`，关闭遥测、供应链与评分，官方分 NOT_RUN |
| npm 官方源审计 | 生产 0（退出 0），全量 25（退出 1，21 high / 4 moderate，glob、minimatch、tar），与 W0 持平 | `audit-prod.json`、`audit-all.json` |
| 桌面 / 移动构建 | 两项退出 0。入口 1,237,589 B / 502,927 B，比 W0 增 310 B / 228 B，均在限内 | `build.log`、`mobile.log`，快照记录入口文件 |
| 契约与文档 | 26 项行数通过，main.ts 按脚本 313/350。469 文件四语 0 漏译，技能 51/9/7 同步。红线 10 阶段 58 条 60 句通过。plans 顶层仅两份 | `core-line-limits.log`、`i18n.log`、`skill-sync.log`、`redline-coverage.log`、`markdown-links.log` |
| 保护项 | 64 个历史包逐名及哈希相符，6 个保护文件及 22 个玻璃文件与 W0 哈希一致。Android 源清单 76–82 行声明 7 项，排除 remove。core/mobile 静态扫描无 Node/Electron 直接导入 | 快照、`android/app/src/main/AndroidManifest.xml`。未核对最终 APK/AAB |

### 五轨差异台账

下列位置均基于 `98644f4`。隔离检查用 `artifacts/r27/recheck.mjs` 导入租约模块，抽取当前查询、设置方法并注入模拟错误，输出到 `probes.log`。未操作用户数据库或真实设置。静态判断与方法级结果不代表整机复现。

| 编号 | 位置与证据 | 原因与影响 | 优先级 | 拟处理波次与验收 |
| --- | --- | --- | --- | --- |
| 21-A1 更新校验测试 | `tests/r27/updater-hardening.test.ts:78–87` 测试名含 sha512，断言只覆盖三个开关和签名字段。下载委托见 `electron/updater-service.ts:468` | 测试名超出断言覆盖范围。现有绿灯不能证明摘要不匹配时会拒绝更新，未发现实际校验已关闭的证据 | P2 | W2.2，按 T1.3 补足校验证据，保留签名风险单列 |
| 21-B1 查询错误（重开 M-01 的查询分支） | `electron/mcp/core-service.ts:166–184,242–256`、`electron/mcp/handlers/automation.ts:59–76`。模拟 errcode 5 时 row 返回 undefined，rows 返回空数组 | 内层 catch 截断外层 DB_BUSY 映射。状态工具可能把查询失败报成 0 条。原测试 `tests/r27/mcp-db-errors.test.ts:120–132` 在打开前加锁，未覆盖版本读取成功后才忙的情况 | P1 | W2.3，验证查询阶段忙和不可用能到达工具错误信封，保留旧库兼容 |
| 21-C1 设置恢复（C-01） | `electron/settings-service.ts:484–527`、`electron/i18n-main.ts:92`。模拟读取 EIO、改名失败，仍返回 null 并进入清理、损坏事件和已备份通知分支 | 读失败和解析失败共用处理，改名失败未改变提示。正常文件可能被误判，用户可能依赖不存在的备份 | P2 | W2.3，分测读失败、坏 JSON、改名失败和成功，核对原件与通知 |
| 21-C2 跨任务互斥（C-03/05/06） | `electron/sync-coordinator.ts:13–20,32–43`、`electron/ipc/backend-ipc.ts:69–84,168–187`、`electron/ipc/domains/ecosystem-ipc.ts:225,261`、`electron/ipc/agent-actions.ts:44`、`electron/background-sync.ts:287` | 仅按种类加锁。全量先启动会阻止本地同步和重聚类，反向取得 local 或 recluster 后仍能取得 full，full → full 被拒。入口行为不对称，存在交叠窗口，未证实数据损坏 | P2 | W2.3，核对双向启动及取消、释放，明确允许并行的组合 |
| 21-D1 评论刷新与提炼 | `src/mobile/views/MobileCommentsPanel.tsx:47–69,74–87,146–163,185–189`，刷新只替换 result，提炼独立写 synthesis | 同一文章刷新后旧提炼仍展示，迟到的旧请求也能回填，可能把旧观点归到新评论。与 D-10 的卸载异常分开 | P2 | W3，覆盖先提炼再刷新及请求逆序返回，用测试替身 |
| 21-E1 警告增量（RD-01） | `electron/backend/net-client.ts:110`、`electron/reader-webview.ts:306`、`electron/updater-service.ts:112` 均新增循环内 await 告警 | 三处为失败后再试一次的串行代理配置，无证据表明存在性能退化。W3 距上限差 3 条 | P3 | W3，保持重试顺序及失败语义，按原门禁复测，禁止提高上限 |

### W0 预置 18 项与各轨既有发现复核

| 原编号 | W2 后观察及去向 |
| --- | --- |
| S-01、S-02、U-01 | `electron/session-permissions.ts:70–101` 与默认、阅读、采集三处装配在位。网络入口 `electron/backend/net-client.ts:175–183,314` 已做解析检查。更新器 232–234 行三项关闭。W2.2 复验 A-01–05 与 21-A1。签名仍为 WARN_NOT_MET，W1 信源 240/244、239/244 与 r7 3/4 不改判。 |
| S-03、S-04 | 回环服务及 IPC 发送者核对沿用 W5，W1–W2 未全面收口。A-06–11 沿用 W5，A-11 CPU 影响仍待量化。 |
| M-01、D-02、D-03、B-02 | MCP 优先只读，非忙错误仍有可写回退（core-service.ts:209–226），写连接开启外键。21-B1 待复验。database.ts:365–387,432 已有限定更新及 PRAGMA。github-storage.ts:34 仍拼接内部表名，B-02 留 W5。B-03–05 有回归，B-06 的 FTS 扫描仍 WARN_NOT_MET 留 W6。B-07–13 留 W5，B-13 旧备份关联仍待核。 |
| C-01、E-01、L-01 | 设置正常损坏路径有测试，异常见 21-C1。阅读代理成功后才缓存，失败拒绝打开（reader-webview.ts:306–331），logger.ts:126–146 已接断路器。C-02–06、08、10–12 按 W2.3 重验，含 21-C2。C-04 的占位见 schedule-engine.ts:113–116，C-07/09 仍留 W5。 |
| RD-01 | 原两条性能告警仍在，增量见 21-E1。D-04–12、14–16 留 W3。抽核 ShortcutRecorder.tsx:70–80 成功分支才复位、MobileRumorDeskView.tsx:45–66 无请求序号、GlassNewsMediaService.java:199,234–240 前台启动异常路径仍在。D-13 沿用原核验，未跑 JVM。 |
| Q-01、P-01、T-01、CI-02、N-01 | vitest.config.ts:10 仍无默认双 worker 门禁，审计见上。245 个测试文件中 27 处条件跳过匹配，实跳 22 例。工作流含示例 27 处 uses，Android 工作流 23、40–44、63–94 行仍用 Node 22、缺 A5、按 6 权限检查。E-02–05、07–08 留 W4，E-06 沿用原核验。 |

本轮 NOT_RUN 包括实网源与评论、实窗、E2E、视觉矩阵、默认并发三连、移动同步与 Android 构建/JVM、许可证脚本及 CI。没有重跑 W2 十万库基准或真实模型。原台账中的历史行号、原始优先级和原定波次保留，追加处理以下方波次表及本节为准。

## W2.2 安全复验（2f0de30，2026-12-20）

2026-12-20 W2.2 追加确认：修复默认拒绝下载影响的全部桌面导出。应用生成的文件走原生保存对话框，成功落盘后才报成功，取消不报成功，网页下载保持默认拒绝。保留既有 IPC 通道、浏览器与移动端行为。

**21-A1 已补证，T1.1–T1.3 已复验，信源全目录与代码签名保留 WARN_NOT_MET。** 本轮另修复桌面本地导出回归。原 W1 生产策略继续沿用，未改默认源、超时、更新地址、签名开关、权限、代理或 DNS 规则。W2.3 未开始。以下日志均在本地 `artifacts/r27/logs/w2.2/`。

| 项目 | 结果与可复核证据 |
| --- | --- |
| T1.1 会话与下载 | 默认、原貌阅读、捕获三处装配仍在。权限请求、检查、设备默认拒绝，白名单为 fullscreen 和 clipboard-sanitized-write，下载取消和四语通知用例通过。Windows 源码态，临时 userData、独立会话、串行开窗。 |
| 原貌阅读实窗 | 通过 readerWebOpen 打开由隔离分区提供的 HTTPS 测试页。真实 video 播放画布流，进入全屏且持续播放，截图核对可见第 18 帧。安全上下文定位回调为 PERMISSION_DENIED（1）。见 `reader.mjs`、`reader.log`、`reader.png`。自动实窗和截图核对，未做人手点击或第三方视频站兼容测试。 |
| R7 / R10 | R7 8/8，含 W1 超时的 R7.4、重启恢复、单实例锁和静止/移鼠零绘制。R10 首轮顶栏和主栏同时出现“导入素材”导致严格定位失败，原样复跑 14/14。将 `scripts/verify-r10-desktop.mjs:291` 的定位限定到顶栏工具并精确匹配后再跑 14/14，无断言或超时变更。见 `r7.log`、`r10.log`、`r10-2.log`、`r10-final.log`。追加导出修复后最终构建再跑 R7 8/8、R10 14/14，见 `r7-post.log` 和 `r10-post.log`。 |
| T1.2 出站与导出 | 复核 net-client.ts:175–183、309–322 的解析和重定向检查，假解析器正反例、代理与本机例外、两个 PDF 保存对话框、Webhook、SMTP、BYOK 与翻译回归通过。已知二次 DNS 解析窗口沿用原 ADR。 |
| 信源两轮 | `node scripts/probe-sources.mjs --json --report …`，两轮启用项均 56/56，脚本退出 0。全表 **242/244、239/244**，未达 244/244。两轮 woshipm 超时，The Register 返回 200 但解析为空。第二轮另有 tmtpost 两行、bandcamp 一行超时。均为默认关闭项，无解析后地址拦截报错。见 `source-report.json`、`source-report-2.json`。独立按默认保护路径复查，The Register 返回 text/html 2101 B、0 条，woshipm 在 12000 ms 超时（`source-check.log`）。留 W6 复跑。 |
| 评论 | 12/12，fallback 0，零评论 0。原脚本按相对路径固定写 R26，故将完全相同的脚本复制到本轮日志目录下运行，保存 `comments.log` 与 `artifacts/r26/probe-comments-r26.json`，不覆盖原 R26 证据。 |
| T1.3 更新与 21-A1 | 在 `tests/r27/updater-hardening.test.ts` 单独覆盖摘要异常传播及不触发安装，原静态测试更名以符合断言。新增 `node scripts/verify-r27-updater-checksum.mjs`，构建后单独运行。Windows 源码态实际走 preload、IPC、更新服务与 electron-updater 6.8.11。临时配置和缓存、回环 latest.yml、等长纯文本载荷。首轮不匹配返回 ERR_CHECKSUM_MISMATCH，应用进入 error，无 downloaded 事件。同一元数据换回正确内容后重新请求并进入 downloaded。未执行安装。见 `checksum-final.log`。未验证差分包、其他系统或发布者身份，签名风险仍见 [发版清单](../../CODE_SIGNING.md)。 |
| 回归与保护 | typecheck、build 退出 0，五个 R27 安全测试文件加 R7 更新测试共 44/44。全量 `pnpm test --maxWorkers=2` 242 文件通过、4 跳过，1550 用例通过、22 跳过。行数 26 项（main.ts 313/350）、四语 470 文件、技能 51/9/7、红线通过。64 历史包、6 保护文件、22 玻璃文件与 W2.1 哈希一致。见 `target.log`、`test-final.log`、`limits-final.log`、`hashes.log`。 |
| 追加桌面导出 | 发现 R21 大报下载成功提示被拦截通知替换。原始实窗 11/13，隔离复现收到“已拦截网页下载”（`observe.log`）。另有 R22 首轮 180 s 超时，原样独跑通过，未改 R22。最终 `pnpm test:e2e` **13/13**，R21 只替换系统选路，点击后读回写入隔离目录的 HTML 并检查主题和无脚本。见 `e2e-final.log`。 |
| 追加验证 | `tests/r27/generated-files.test.ts` 11 项与 R8 保险库导出合计 19/19，包含 6 种文本格式、PNG 原始字节、取消、写入失败、无效格式、缺桥与浏览器回退。见 `generated.log`。实际系统文件选择器交互及所有入口逐一手点未测。桌面入口 1,238,616 B。React Doctor 1005 文件 43 警告，与 W2.1 持平，未报告错误、安全或无障碍问题，官方分 NOT_RUN。见 `doctor-final.log`。 |

**W2.2 导出回归（P1，已修）**。原 `DailyBriefingModal.tsx:137–148` 触发 Blob 下载后立即提示成功，但 `electron/session-permissions.ts:101–117` 会取消下载。按用户追加范围，12 个桌面调用文件统一接入 `src/platform/save-generated-file.ts`。包括大报及单篇 HTML、精读 Markdown、高亮 JSON、实体简报、预测记录复制失败回退、设置 JSON、恢复诊断 TXT、两处 OPML、加密迁移包、单张图卡和海报 PNG。文本复用 `dossier:save-text-file`，图片沿用 `dossier:save-png-cards` 并增加可选 singleFile 模式，单张校验 PNG 头再由原生对话框选路、原子写入。旧批量保存目录模式保留。取消不报成功，写入失败走错误提示。未在会话策略中增加下载豁免。浏览器和移动端下载路径保留。

**后续**：W2.3 只接续 T2.1–T2.6 和 21-B1、21-C1、21-C2。全目录信源留 W6 复探，签名仍为发布前置。未运行跨平台安装包、移动端构建、真实付费模型或发布操作。

## W2.3 数据与并发复验（fc9adcf）

**2026-12-20，W2.3 已执行，21-B1、21-C1、21-C2 已修复。** W3 尚未开始。证据目录为 `artifacts/r27/logs/w2.3/`。保留 W2 原始实测，以下为本轮复验。

| 范围 | 改动与证据 |
| --- | --- |
| T2.1 · 21-B1 | `electron/mcp/core-service.ts` 的 row 和 rows 将忙、锁定和不可用错误交给 withDb 返回 DB_BUSY 或 DB_UNAVAILABLE，保留旧库可选表缺失的降级。测试在 schema 检查通过后注入 5、6、11、14、26，另验热点工具、状态资源与 CLI 错误信封。原 WAL、写外键、版本保护与脱敏用例通过。 |
| T2.2 | `node artifacts/r27/w2-benchmark.mjs` 同轮 10 万条一致库 SQL 对照，旧全表更新 30.5 ms，条件更新 13.1 / 12.8 ms，两次写入增量均 0（`bench.log`）。此为更新语句耗时，不代表完整冷启动。R24 80 通过、1 跳过，备份往返和 v13–v23 升级专项 18/18（`r24.log`、`backup.log`）。B-04/05 保留批量查询，B-06 的 `search-documents.ts:58,73,92` 仍按未索引 doc_id 删除，保留 WARN_NOT_MET，按原计划 W6 复评，不改 schema。 |
| T2.3 · 21-C1 | `electron/settings-service.ts` 区分文件缺失、读取失败和 JSON 损坏。读取或备份失败时暂停设置写入，四语提示，不清理旧备份、不宣称备份成功。后续正常读回、确认文件不存在或坏文件已备份后解除保护。模拟 EIO 与改名失败，核对原件、旧备份、事件、拒写及恢复；正常损坏滚动 5 份仍通过。 |
| T2.4 / T2.5 | `reader-proxy-fail-closed.test.ts` 与 `main-fault-breaker.test.ts` 复验代理重试、拒绝打开及恢复、主进程异常计入断路器。未改变原有代理路由、恢复或异常计数策略。 |
| T2.6 · 21-C2 | `electron/sync-coordinator.ts` 统一检查三类任务。全量、本地同步和重聚类在同一主进程内互斥。IPC 和 Agent 的全量同步忙提示同步更新。覆盖 9 种先后组合及异常释放。定时去重、退出清理、错误处理沿用原实现。 |
| 门禁 | typecheck、build、R27 13 文件 77/77、技能 51/9/7、四语 470 文件、26 项行数通过。React Doctor 43 警告，与 W2.2 持平，0 错误，官方分 NOT_RUN。历史包 64、保护文件 6、玻璃文件 22 哈希一致。详见 `target.log`、`doctor.log`、`hashes.log`。 |
| 实窗边界 | Windows 隔离源码态 `e2e/desktop.spec.ts` 1/1，启动、采集、即时搜索和重启通过（`desktop.log`）。退出时 MCP 关闭与离屏窗销毁、代理失败提示仅单测，专项实窗留 W6。本轮未跑全套 E2E、移动构建或发布。 |
| 受控全量 | `pnpm test --maxWorkers=2` 242 文件通过、4 跳过，1562 用例通过、22 跳过，退出 0（`all.log`）。 |

## W3 桌面、移动与 Android（基于 f2ea4c5，2026-12-20，本地提交）

**交付范围**：D-04–D-16、RD-01、21-D1、21-E1；D-16 按 P3 只入账，原门禁不变。

- **桌面异步守卫（D-04–D-08）**：新增 `src/lib/use-request-scope.ts`（请求作用域：挂载状态、请求序号、丢弃过期响应、卸载后不写状态），接入 `ShortcutRecorder`（D-04：录制与「恢复默认」共用提交路径，IPC 拒绝或抛错时解除 loading、显示失败并允许重试）、`DailyBriefingModal`（D-05：晨报/周报加载 `catch` + `role="alert"` 失败提示 + 过期响应丢弃；保存/写入/导出/发信按钮 `.catch` 统一提示）、`RumorDeskWorkspace`（D-06：按筛选/搜索重建作用域、失败提示与重试、覆盖写 busy 锁与 catch）、`ReadingHistoryPane`（D-07：查询作用域 + 防抖未就绪早退 + catch）、`ReadingStatsCard` / `SourceQualityPanel` / `use-article-highlights`（D-08：7/30 天切换、桥接重载与高亮订阅/写入的过期与卸载守卫）。新增 `tests/r27/shortcut-rejection.test.ts`（1）。
- **模态框焦点与 a11y（D-12）**：`src/lib/use-dialog-focus.ts` 新增 `useDialogFocus`（对话框栈、初始焦点、Tab/Shift+Tab 焦点陷阱、Escape 关闭、关闭后焦点还原），接入 `RuleEditorModal`、`WebhookChannelModal`、`WebWatchPickerModal`、`SourceConnectivityDialog`、`AudioQueueDrawer`（补 `aria-modal="true"`）；`e2e/helpers/a11y-checker.ts` 新增 `auditNativeNotice`，把检查扩到 W1 下载拦截提示与 W2 设置损坏通知（四语）。新增 `tests/r27/dialog-focus.test.ts`（1）与 `tests/r27/notice-a11y.test.ts`（5）。
- **移动端异步与未处理拒绝（D-09–D-11、21-D1）**：`MobileRumorDeskView`（作用域化加载、失败提示与重试、`applyOverride` 的 busy 锁与 catch）；`MobileCommentsPanel`（21-D1：刷新即清空旧提炼/译文并使迟到请求失效，刷新期间禁用提炼；加载/翻译/外链 catch；新增 `tests/r27/comments-refresh.test.ts` 覆盖先提炼再刷新与逆序迟到回包）；`MobileDossierView`（`reload` 作用域化与 `Promise.all`，确认删除/移除/重排/备注及导出均为带 catch 的受控路径，切换选题单时重置 busy）；`MobileAudioQueueSheet`（拆出 `useAudioQueue` 并守卫队列读写）；`MobileLanTransferSheet`（历史加载守卫、各操作 catch 与 `finally` 内安全刷新）。四语新增 `mobile.operationFailed` 键。
- **Android 生命周期（D-14、D-15、D-16）**：`GlassNewsMediaService.onStartCommand` 无效状态先完成 `startForeground` 握手再退场，`startForeground`/元数据更新统一 `try/catch RuntimeException` 并安全 `stopForegroundAndSelf`；`GlassNewsShareTargetPlugin.dispatchIntent` 下发前判空 Bridge/Activity 及存活状态、捕获 `RuntimeException` 回退为待领取分享；D-16（共享插件线程同步阻塞）按 P3 只入账，不新增 executor。
- **React Doctor / 21-E1（RD-01）**：新增 `electron/backend/proxy-retry.ts`（`retryProxyOnce`），`net-client.ts`、`reader-webview.ts`、`updater-service.ts` 保留「失败仅重试一次、成功后才写缓存、第二次失败保留原错误语义」的串行重试并消去循环内 `await`；`topic-store.ts` 用 `visitSerially` 串行消费配额，`scoring.ts` 用 Set 查找替代循环内数组查找。React Doctor 本地警告由 W2.1 的 43 条降至 **38** 条（0 errors / 0 security / 0 accessibility，无 Bugs；官方分 `NOT_RUN`）。

| W3 项目 | 命令 / 证据 | 实际结果 |
| --- | --- | --- |
| 类型检查 | `pnpm typecheck`（`artifacts/r27/logs/w3/final-typecheck.log`） | PASS，退出 0 |
| W3/R27 定向单测 | `pnpm exec vitest run tests/r27 --maxWorkers=2`（`final-r27.log`） | PASS：**17 文件 / 85 用例** |
| 全量单测（受控并发） | `pnpm test --maxWorkers=2`（`final-test.log`） | PASS，退出 0：**246 文件通过 / 4 跳过（250）；1570 用例通过 / 22 跳过（1592）**；78.16 s |
| 四语 | `pnpm verify:i18n`（`final-i18n.log`） | PASS：471 活跃桌面文件 0 硬编码中文 |
| 技能同步 | `pnpm verify:skill-sync`（`final-skill-sync.log`） | PASS：51 tools / 9 resources / 7 prompts |
| 核心行数 | `node scripts/check-core-line-limits.mjs`（`final-limits.log`） | PASS：26 项全在限内（`electron/main.ts` 313/350） |
| React Doctor 本地 | `npx --yes react-doctor@0.9.23 . --yes --no-telemetry --no-supply-chain --no-score --no-cache`（`final-doctor.log`） | 1007 文件：**38** 条警告（25 高控制流复杂度 + 13 巨型组件），0 errors / 0 security / 0 accessibility，无 Bugs；官方分 `NOT_RUN` |
| 构建与入口体积 | `pnpm build`（`final-build.log`） | PASS，退出 0；桌面渲染入口 `index-B_xHrlpD.js` **1,240.23 kB**（≤ 1.8 MB）；生成 `out/cli/glassnews.mjs` |
| 桌面 E2E | `pnpm test:e2e`（`final-e2e-desktop-2.log`；波动见下） | PASS：**13/13**（2.8 m） |
| 移动 E2E | `pnpm test:e2e:mobile`（`final-e2e-mobile.log`） | PASS：**17/17**（1.4 m） |
| 视觉矩阵 | `node scripts/verify-r21-visual-matrix.mjs`（`final-visual-matrix.log`） | PASS：**40/40**（hosts=4、overflow=0、idle=0、move=0） |
| 移动单测 | `pnpm verify:mobile:a1`–`a5`（`final-mobile-a{1..5}.log`） | PASS：23 / 26 / 35 / 36 / 237 |
| 移动首屏 JS | `pnpm build:mobile`（`final-android.log`） | 入口 `dist-mobile/assets/index-msKtc9Hl.js` **503,782 B** ≤ 819,200 B |
| Android Debug + JVM | `pwsh.exe -NoProfile -File scripts/build-android-debug.ps1 -RunTests`（`final-android.log`）；`:app:testDebugUnitTest --rerun-tasks`（`final-android-junit.log`） | PASS：构建退出 0；合并清单与 aapt2 均核实精确 7 权限（`INTERNET`、`ACCESS_NETWORK_STATE`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`、`RECEIVE_BOOT_COMPLETED`、`ACCESS_LOCAL_NETWORK`）；新鲜重跑 **13 类 / 60 用例全部通过**（0 失败 / 0 错误 / 0 跳过） |

**波动、`WARN_NOT_MET` 与 `NOT_RUN` 如实登记**：

- `WARN_NOT_MET`：React Doctor「争取 ≤ 30」未达（实测 38 条，满足 ≤ 40 不增）；D-16 共享插件线程阻塞按 P3 仅入账（未拆 executor）；React Doctor 官方分 `NOT_RUN`（禁用遥测/供应链/评分）。
- 实窗波动：W3 前段一次桌面全量（与 Android/移动构建并行）`r17-front-page` 等待「刷新头版」30 s 超时，串行复跑通过；最终串行全量首轮 `r22-navigation-sources-comments` 触及自身 180 s 测试上限，单跑 19.4 s 通过，原样全量复跑 **13/13**（与 W2.2 记录的 R22 同类波动，未改断言或超时）。Android 前段一次并发 Gradle 测试执行器退出码 5 失败，独立重跑与最终 `--rerun-tasks` 新鲜重跑均通过。
- `NOT_RUN`：人工逐项键盘走查、真机/模拟器 Android 仪器测试与签名发布不在 W3 范围（焦点/Escape 由 `dialog-focus.test.ts` 与 E2E a11y 覆盖）；`probe:sources` / `probe:comments` 留 W6；React Doctor 官方分 `NOT_RUN`。
- **未改** `src/components/liquid-glass/`（0 diff）、`release/r16..r25/`（64 文件 SHA-256 全部 OK）、冻结语料与 `docs/assets/social-preview.miora`；`plans/` 顶层仍 2 份；未生成 `release/r27/`；未执行 `git push` / `tag` / Release。

## W0 补审结果概览

| 来源 | P0 | P1 | P2 | P3 | 合计 |
| --- | --- | --- | --- | --- | --- |
| 预置条目（复核） | 0 | 5 | 8 | 5 | 18 |
| 新发现（轨 A–E） | 0 | 6 | 24 | 21 | 51 |
| 合计 | **0** | **11** | **32** | **26** | **69** |

- **硬停止检查**：未发现新的 P0，不触发硬停止；继续按 W0 范围收口。
- 已核实项与「待核实」项在台账中逐条标注；未核实不算结论。冻结语料未读取逐对错例、未调参；未读取任何 `.env`/凭据/令牌。
- 预置条目优先级沿用审阅报告（W0 复核未改变其定级）；新发现优先级由 W0 复核给出。

## 一、预置条目复核（18 条，均已核实为实锤）

| ID | 位置（文件:行号） | 证据 | 原因 / 影响 | 优先级 | 波次 |
| --- | --- | --- | --- | --- | --- |
| S-01 | `electron/` 全域 | `setPermissionRequestHandler` / `setPermissionCheckHandler` / `setDevicePermissionHandler` / `will-download` grep 命中 **0**；主窗/采集窗/阅读器均 `sandbox:true`+`contextIsolation:true`+`nodeIntegration:false`（`main-window-lifecycle.ts:40-42`、`capture-window.ts:44-46`、`reader-webview.ts:16-19`） | 无权限/下载处理器，Electron 默认放行远程页面的相机/麦克风/定位/通知/剪贴板/设备权限与下载 | P1 | W1 |
| S-02 | `src/core/url-safety.ts:89-109`、`src/core/http-fetch.ts:176-179` | `electron/` 与 `src/core/` 中 `dns.lookup`/`dnsPromises`/`node:dns` 命中 **0**；所有出站仅做主机名字面校验（`watch-net-pure.ts:31-60`、`image-proxy.ts:9-13`、`webhook-url.ts:33-82`、`tts-service.ts:64-88`、`feed-sync-protocols-pure.ts:86`、`webdav-client-pure.ts:86` 等） | 恶意域名（nip.io 类）解析到 `127.0.0.1`/`169.254.169.254` 可绕过字面校验 | P1 | W1 |
| U-01 | `electron-builder.yml:43`、`electron/updater-service.ts:222-223`、`electron/release-config.ts:44-55,68-74` | `verifyUpdateCodeSignature: false` 且无 `publisherName`；`autoDownload=false`，但 `autoInstallOnAppQuit = !linux`（Windows 为 true）；`allowDowngrade` 全仓未设置 | 未签名安装包不做发布者校验，仅剩 HTTPS + `latest.yml` sha512；退出即静默安装扩大触发面。本阶段不引入签名，记 `WARN_NOT_MET`（风险接受） | P1 | W1 |
| M-01 | `electron/mcp/core-service.ts:120-142` | `new DatabaseSync(dbPath)`（125）默认读写打开；每次 `PRAGMA journal_mode = WAL`（128）；`catch { return fallback }`（133-135） | 库忙/版本更新/表缺失时 Agent 拿到空列表而非错误；只读工具可能抢 WAL 写锁 | P1 | W2 |
| Q-01 | `.github/workflows/ci.yml:17-214`、`vitest.config.ts:10-14` | CI 直接跑默认并发 `pnpm test`；遗漏 `verify:r17`–`r22`、移动 A1–A5、E2E、红线/链接、audit、R26 基准 | 计时断言在并发下偶发超标致随机红；门禁缺口 | P1 | W4 |
| S-03 | `electron/mcp/loopback-server.ts:26-29,93-97,100-132,116-123` | 仅拒 `Origin`，无 `Host` 白名单（100-114）；鉴权失败无限速（125-132）；500 回显内部 `error.message`（94-96）；`/api/v1/health` 免鉴权返回 version/port（116-123）。正向：仅绑 `127.0.0.1`、常量时间 Token、1 MB 体上限 | DNS rebinding/本机恶意页可触达 health 与暴力猜 token；500 泄露路径/依赖细节 | P2 | W5 |
| S-04 | `electron/ipc/**`；`electron/ipc/desktop-ipc.ts:122`、`settings-ipc.ts:90`、`domains/stability-ipc.ts:42,47,60,77` | `ipcMain.handle` 264 + `ipcMain.on` 2 = **266** 处；仅 3 个文件/6 处校验 `senderFrame`（另含 `flush-window.ts:21` `on`） | 约 260 个特权 handler 无统一 sender/frame 校验；与 A-01 叠加可成任意写链 | P2 | W5 |
| E-01 | `electron/reader-webview.ts:382-405` | `lastAppliedProxy = normalized`（388）早于 `setProxy`（394/400）；`sessionMod` 分支（390）与 `catch {}`（403-405）不回滚；后续同值在 387 提前 return | 代理应用失败后永不重试，静默失效 | P2 | W2 |
| D-02 | `electron/backend/database.ts:367,375-383,46-360` | 每次启动无条件 `UPDATE topics SET has_debate=EXISTS(...)`（367）与 `UPDATE topics SET has_swarm = CASE ...`（375-383）全表写；一次迁移分 17 次读取 `schema_meta.version` | 启动成本随 topics 增长并放大 WAL | P2 | W2 |
| D-03 | `electron/backend/database.ts:422` | 仅 `PRAGMA busy_timeout=5000; journal_mode=WAL; foreign_keys=ON`；全仓无 `synchronous`/`wal_autocheckpoint`/`journal_size_limit` | WAL 默认 FULL 同步增加写 IO；WAL 无上限增长（`storage-stats.ts:90`） | P2 | W2 |
| C-01 | `electron/settings-service.ts:453-467` | `JSON.parse` 失败后 `renameSync(path, path.bak.<ts>)`（461）并 `return null`（465）；无日志、无提示、备份不限量 | 用户配置静默丢失、`.bak` 无限累积 | P2 | W2 |
| L-01 | `electron/logger.ts:118-134`、`electron/stability/crash-guard.ts:12-19,49,60-87` | `uncaughtException`/`unhandledRejection` 只写日志后吞掉（127-132）；断路器仅统计 `render-process-gone`（63-87） | 主进程异常后带病继续运行且不计入 5 分钟 ≥3 次安全模式断路器 | P2 | W2 |
| P-01 | `package.json:138`、`pnpm-lock.yaml:111,1400,3545,3551,4110-4112`、全局 registry | 无根 `.npmrc`，本机 registry 为 `https://registry.npmmirror.com`（无 audit 端点）；`electron-builder@26.18.0` → `app-builder-lib` → `tar@7.5.24`、`minimatch@10.2.6` 及旧 `glob@7.2.0`/`minimatch@3.1.5`；官方源实测生产 0、全量 25（21 high / 4 moderate） | 审计命令默认跑不通；构建链旧依赖漏洞未修复 | P2 | W4 |
| B-02 | `backup-mobile-subset.ts:44-51`、`github-storage.ts:33-46`、`storage-maintenance.ts:162-166`、`storage-stats.ts:63-65`、`mcp/handlers/r23-curation.ts:14` | 5 处 SQL 标识符拼接来源经逐一确认均为静态字面量/`as const`/编译期联合；无外部输入污染；`github-storage.ts` 仅编译期约束，无运行期白名单 | 防御性缺口：未来重构若引入外部值将直接注入 | P3 | W5 |
| T-01 | `tests/`（27 处条件跳过） | 基准门控 9（`r16-performance.test.ts:10` 至 `r24-performance.test.ts:12`）；Linux `runIf` 11；Windows `runIf` 4；环境能力 3（`mobile-a4-desktop-lan-server.test.ts:192`、`w5-public-workload-contract.test.ts:13,17`）；Windows 默认跳过 22 = 9 基准 + 11 Linux + 1 LAN + 1 动态 | 22 个 skip 均为合理平台/基准门控，但 9 个基准永不在 CI 运行 | P3 | W4 |
| CI-02 | `.github/workflows/*.yml`（`ci.yml` 13、`android-debug.yml` 7、`signpath-release.yml.example` 7） | 27 处 `uses:` 全部为 `@v4`/`@v3`/`@v1` 浮动标签，固定 SHA 数 **0**；全仓无 `pull_request_target` | 供应链标签漂移风险 | P3 | W4 |
| N-01 | `package.json:17-19,41,96`、`android-debug.yml:23` | `engines.node >=22.14.0`；`node_modules/@capacitor/cli/package.json:30` 要求 `node >=24.0.0`；CI 桌面用 Node 24，Android 用 Node 22；`mobile:sync` 无版本前置检查且依赖 `npx cap` | engines 与事实不符；低版本 Node 下移动同步失败且无明确报错 | P3 | W4 |
| RD-01 | `artifacts/r27/logs/w0/react-doctor.log`、`electron/backend/topic-store.ts:192`、`src/core/clustering/scoring.ts:406` | 40 条警告：Performance 2（`async-await-in-loop` @ `topic-store.ts:192`；`js-set-map-lookups` @ `scoring.ts:406`）+ Maintainability 38（高复杂度函数 ×25、巨型组件 ×13）；0 error / 0 security / 0 accessibility | 可维护性结构债；官方分 `NOT_RUN` | P3 | W3（部分）/W5 |

## 二、补审轨 A · 安全 / IPC（新发现 11 条）

| ID | 位置（文件:行号） | 证据 | 原因 / 影响 | 优先级 | 波次 |
| --- | --- | --- | --- | --- | --- |
| A-01 | `electron/ipc/domains/capture-ipc.ts:235-252` → `electron/backend/single-article-exporter.ts:46,86-93`；`electron/ipc/domains/ecosystem-ipc.ts:341-356` → `electron/backend/broadsheet-html-exporter.ts:416,448-453` | 两处导出 PDF 接受渲染进程传入的 `filePath`，非空即跳过 `showSaveDialog`；导出器 `mkdirSync(dirname,{recursive:true})` + `writeFileSync(filePath)` 任意路径写 | 无目录白名单/扩展名限制；渲染层可覆盖任意可写文件（如 `settings.json`），与 S-04 叠加为高危链 | **P1** | W1 |
| A-02 | `src/core/http-fetch.ts:176-179,238-244,247-248`；`src/mobile/engine/reader-service.ts:205`、`sync-service.ts:480` | 桌面默认 `redirect: options.redirect ?? 'follow'`，仅初址与终址 `guardUrl`；`manualRedirectGuard` 仅移动端启用，桌面 0 处 | 302 可把桌面抓取引向内网/元数据地址（盲 SSRF） | P2 | W1 |
| A-03 | `electron/backend/webhook-dispatcher.ts:179,187-195,200-204` | 未传 `redirect:'error'`；`await response.text()` 无 `maxBytes`；有 `AbortController` 超时（180-185），URL 仅初址校验（330） | 合法 webhook 302 到内网 + 超大响应内存占用 | P2 | W1 |
| A-04 | `electron/backend/smtp-client.ts:106-120,82`、`src/contracts/r21-settings.ts:63` | `tlsConnect/netConnect({host,port})` 无 SSRF/回环/私网校验与连接超时（仅 `readLine` 15s）；CRLF 注入已核实完整防护（244-261；正文 base64 155-190） | 设置被改写时可探测内网 SMTP/挂起连接 | P2 | W1 |
| A-05 | `src/core/byok-provider-pure.ts:272-277`、`electron/translation-llm.ts:33,95,109,174`、`electron/settings-service.ts:775-800` | BYOK fetch 无 `redirect:'error'`；LLM 仅 `isValidHttpUrl` 即携 `Authorization`/`x-api-key` 发请求；模型探测仅要求 https（或本机 http） | 任意公网/内网 https 可代发请求并带回模型列表；重定向仍跟随 | P2 | W1 |
| A-06 | `electron/backend/embedding-reranker.ts:225,222,181-191,191` | 默认 `globalThis.fetch`（绕过 `getBackendFetch` 代理分区）；已有 `checkSafeSelfHostedUrl`、`redirect:'error'`、超时；`response.json()` 无体积上限 | 代理设置不生效、响应体无上限（SSRF 护栏在位） | P3 | W5 |
| A-07 | `src/core/webdav-client-pure.ts:42-54,86,91,118`、`src/core/feed-sync-protocols-pure.ts:95,102,185,374,21,168,357` | 均 `await response.text()` 无 `maxBytes`；均 `redirect:'error'` + `assertSafeSelfHostedUrl` + 10–15 s 超时 | 异常自托管服务超大文本致主进程内存压力 | P3 | W5 |
| A-08 | `electron/backend/lan-transfer-server.ts:423-429`、`src/core/lan-transfer-protocol-pure.ts:1154-1204,1206-1218,1237-1290`、`android/.../LanPinningVerifier.java:146,162,260` | `sentAt` 仅存在时校验 ±5 分钟，缺省跳过；客户端 `requestId`（`lan-transfer-client-service.ts:188-192`）服务端未去重；KDF PBKDF2-SHA256 120k + salt=certFp 前 16B + AAD、随机 12B IV、AES-GCM tag、TLS 指纹 pinning 均已核实到位 | `autoCloseOnFirstSync` 下窗口很短且合并幂等；关闭自动关闭后可重放旧密文 | P3 | W5 |
| A-09 | `electron/backend/image-proxy.ts:29-31,17,9-13` | `await response.arrayBuffer()` 之后才判 >8 MB，无 `content-length` 预检；有逐跳 `safeImageUrl`、`redirect:'manual'`、15 s 超时 | 超大图片瞬时内存占用 | P3 | W5 |
| A-10 | `electron/ipc/domains/ecosystem-ipc.ts:168-181`、`electron/backend/local-sync-engine.ts:162,208,221` | `folderPath` 由渲染层直接写入设置，无目录对话框/白名单；仅写 `<folderPath>/glassnews-sync/` 固定文件名 | 可向任意目录落盘 `glassnews-sync/` 子目录；风险低于 A-01 | P3 | W5 |
| A-11 | `src/lib/selector-infer.ts:562-570,72-75` | 允许最长 240 字符任意 CSS 选择器交给 linkedom `querySelector(All)`；极端选择器/畸形 DOM CPU 消耗未定量（**待核实**） | ReDoS/CPU 风险未量化（其余动态 RegExp 已核实全为常量/转义，无灾难回溯） | P3 | W5 |
| D-13（核验结论） | `android/.../BoundHttpClient.java:20-28,33,34-42`、`BoundHttpDestination.java:41-60,89-99`；`src/core/url-safety.ts:294-315`、`http-fetch.ts:204,234,251-252` | Android OkHttp 已用 `.dns(checkedLookup)` 钩子 + 网络拦截器复核 `socket().getInetAddress()`，`publicAnswers` 拒绝非公网地址；TS 核心 `assertSafePublicUrl` 仍只做字面校验 | 移动侧无需为 T1.2 新增 `Dns` 钩子（仍 7 权限）；桌面 TS 层的解析后复核缺口由 S-02/T1.2 覆盖 | —（并入 S-02） | W1 |

**轨 A 已核查无问题（不改动）**：`dossier:save-text-file`/`save-png-cards`/`vault:save-as-markdown`/`backup:import-file` 均走原生对话框（`vault-export-service.ts:328-444`、`backup-service.ts:103-151`）；`vault:export-markdown` 经 `sanitizeVaultSubdir`+`resolveSafeVaultPath` 防逃逸（`vault-export-service.ts:101-139`）；`r23:local-docs-import` 只收 `{fileName,content}` 不读盘、500 万字节上限（`capture-ipc.ts:119-125`、`local-doc-importer.ts:14,293-308`）；备份导入 50 MB 上限 + `validateBackupPayload` + 日志 `dirname` 校验（`backup-service.ts:115-123`、`backup-import.ts:79-130,384`）；deeplink 仅 `glassnews://`、拒凭据/IPv6/私网/非标端口/点段编码斜杠、`id` 白名单 `^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`（`deep-link-service.ts:24-176`、`deep-link-format.ts:8-14`）；`watch-net-pure.ts:127-183` 逐跳 manual + 跨域剥离鉴权 + ≤5 MB + ≤30 s；`tts-service.ts:208-224` 有 `redirect:'error'`+超时+15 MB 上限；`external-links.ts:4-13` 仅 http(s) 且无凭据；`siyuan-exporter.ts:35-49,92-97` 仅 http 回环 + `redirect:'error'` + 超时；`feed-parser.ts:22-175` / `deep-link-service.ts:88,105,183` / `translation-deepl.ts:32` 动态 RegExp 来源均为常量或已转义。

## 三、补审轨 B · 数据库 / 查询（新发现 11 条 + 1 条待核实）

| ID | 位置（文件:行号） | 证据 | 原因 / 影响 | 优先级 | 波次 |
| --- | --- | --- | --- | --- | --- |
| B-03 | `electron/mcp/core-service.ts:125`、`electron/mcp/handlers/r23-curation.ts:122`、`electron/backend/topic-curation.ts:108-111,186,267,319`、`electron/backend/database.ts:45,224-259` | MCP 写工具 `curateTopicCluster` 经 `withDb` 打开连接未设 `foreign_keys=ON`；`deleteEmptyTopic` 直接 `DELETE FROM topics`；子表（`topic_sources`、`debate_runs`、`topic_rumor_state`、`report_revisions` 等）依赖 FK 级联 | MCP 开启 allowWrites 后拆分/撤销删空议题会留孤儿子行 | **P1** | W2 |
| B-04 | `electron/backend/rumor-engine.ts:200-211,241-270`、`electron/backend/migrations/r18-schema.ts:39-40` | 列表最多 400 行，循环内每行执行 exclusions（243）+ 证据查询×2（246-247）+ stats（270），最坏约 1600 次同步查询；主查询过滤/排序列与索引前导列不匹配 | 风声观察室主列表明显阻塞主进程 | P2 | W2 |
| B-05 | `electron/backend/entity-profile.ts:304-317,168-170` | 每个 topic 循环内 `SELECT source_id FROM topic_sources WHERE topic_id=?`；`computeCoverage` 对最多 `MAX_COVERAGE_SCAN` 个 topic 逐个调用 | 实体档案查询数随命中议题数线性放大（N+1） | P2 | W2 |
| B-06 | `electron/backend/database.ts:195-201`、`electron/backend/search-documents.ts:58,73,92`、`electron/backend/search-rebuild.ts:35` | `search_index_fts.doc_id` 为 `UNINDEXED` 且无索引；所有按 `doc_id` 的 DELETE 退化为整表扫描 | FTS 语料增长后增量索引与单文档更新线性变慢 | P2 | W2 |
| B-07 | `electron/backend/search-query.ts:96`、`electron/backend/migrations/r22-schema.ts:23-24`、`electron/backend/database.ts:193` | 评论过滤 `EXISTS` 仅按 `target_id` 查询，索引 `(scope_kind,target_id)` 前导不匹配；`search_index_docs` 的 `url/entity_id` 无索引 | 评论类检索与关联子查询放大 | P3 | W5 |
| B-08 | `electron/backend/topic-store.ts:161-167,174` | `reconcileEmbeddingReranks` 在唯一 ID 循环内每次重新 `prepare` 与查计数（默认 embedding 关闭不执行） | 启用灰区重排时额外编译/查询开销 | P3 | W5 |
| B-09 | `electron/backend/recluster.ts:73-75,79`、`electron/backend/topic-store.ts:405-410` | `affectedTopics` 循环逐议题调用 `updateMetrics`（内部再查 topics + sourcesForTopic）；每次重算整库 `rebuildSearchIndex` | 重算耗时随议题数增长、全量检索重建耦在重算中 | P3 | W5 |
| B-10 | `electron/backend/dossier-store.ts:508-539` | `sourceExtraStmt`/`highlightStmt` 已 prepare 但仍在 items/timeline 内层循环逐条 `.get()` | 选题单包构建 N 次点查 | P3 | W5 |
| B-11 | `electron/backend/storage-maintenance.ts:212-234` | 孤儿检索文档清理仅覆盖 `kind IN ('source','topic','article')`，未覆盖 `highlight`/`dossier`/`comment`/`local_doc`/`saved` | 源表多为受保护用户资产，影响仅限索引残留 | P3 | W5 |
| B-12 | `electron/backend/database.ts:113,120,349,364`、`r17-schema.ts:3-9`、`r21-schema.ts:8-10`、`r22-schema.ts:8-9`、`r23-schema.ts:8,75`、`database.ts:43` | `if (v21Check < 23)` 复用 r22 前的版本变量；v7/v8 复用 `v6Check`、`v14Check` 复用判 r16/r17；按 v0→v23 逐版推演当前结果正确；r16–r24 全 `IF NOT EXISTS`+`ensureColumn` 且包在 `BEGIN` 内 | 当前无缺陷、重复执行幂等；未来插入相邻版本迁移极易漏跑/重跑 | P3 | W5 |
| B-13 | `electron/backup-import.ts:423-444,430,439,525,609` | `DELETE FROM feeds` 经 CASCADE 清空 `feed_sources`，仅当备份含 `evidence` 时由 439 回填（**待核实**：需结合 Backup v4 导出结构确认旧备份是否丢 RSS 关联映射） | 旧版备份导入后 RSS↔source 映射可能丢失 | P3 | W5 |

**轨 B 已核查无问题**：FTS 触发器仅覆盖 topics/sources/debate_runs/github_tracked_repos（`database.ts:386-394`），与 pending 过滤范围一致；消费者 `search-query.ts:18`、`background-sync.ts:303`、`backend-ipc.ts:161,178`、`agent-actions.ts:36` 在位，`search-rebuild.ts:303` 最终清空 `index_pending`（无只增不减）；留存/重算/恢复孤儿：`storage-protection.ts:148,160` 保护含 debate/swarm 的议题，`recluster.ts:55-58` 删空议题前取保护集，`backup-import.ts:423-426,534,577` 清子表 + `foreign_key_check` + 失败回滚快照（除 B-03 外未见新增孤儿）。迁移 gate 链 v0–v23 单调成立、DDL 与移动 schema v4 导入列一致。

## 四、补审轨 C · 后端并发 / 错误（新发现 11 条）

| ID | 位置（文件:行号） | 证据 | 原因 / 影响 | 优先级 | 波次 |
| --- | --- | --- | --- | --- | --- |
| C-02 | `electron/backend/net-client.ts:94-123`、`electron/updater-service.ts:95-96,99-123` | `lastAppliedProxyUrl`（100）与 `lastAppliedUpdaterProxy`（96）均早于 `setProxy`（109/115、108-120）；失败仅 `console.warn`/`catch {}` 且不回滚 | 与 E-01 同类：切换失败后同 URL 提前 return，后端与更新通道一直用旧代理 | P2 | W2 |
| C-03 | `electron/ipc/backend-ipc.ts:151-167`、`electron/ipc/agent-actions.ts:31-38`、`electron/background-sync.ts:102,280-324`、`electron/backend/sync-engine.ts:78-88`、`workbench-ipc.ts:193`、`stability-ipc.ts:60` | `backend:sync-all`/`trigger_sync` 直接 `await syncBackendAll`，只查 `backupRestoreInFlight`，不查 `backgroundSyncInFlight`；`once()` 仅按 `revision:sourceKey` 合并单源 | 定时同步、手动 IPC、MCP 可并发跑两轮：重复请求、写库交错、Webhook/告警重复触发 | **P1** | W2 |
| C-04 | `electron/schedule-runtime.ts:15-55`、`electron/backend/schedule-engine.ts:111-117,121-136,142`、`electron/background-sync.ts:308,337-343` | 先查去重键（112-117），等晨报/周报生成与 `await sendEmail`（121-136）后才写去重键（142）；`runScheduleTick` 无 in-flight 锁 | 同一分钟内两次触发或 SMTP 跨 tick 时双份生成、重复发信且无法撤回 | **P1** | W2 |
| C-05 | `electron/ipc/domains/ecosystem-ipc.ts:216-279`、`electron/ipc/agent-actions.ts:226-271`、`electron/backend/local-sync-engine.ts:256-360`、`workbench-ipc.ts:193` | `r21:local-sync-sync-now` 与 MCP `trigger_local_sync` 无 in-flight/`backupRestoreInFlight`/`isQuitting` 检查；WebDAV 路径多次 `await` 后写 device/manifest；`hasRunningSync()` 只统计 feed sync（`sync-engine.ts:88`） | 双击或 IPC/MCP 并发会重复写同一 device/manifest、交错合并；恢复期间可并发写库 | P2 | W2 |
| C-06 | `electron/ipc/backend-ipc.ts:67`、`electron/backend/recluster.ts:22-85,96-121` | `backend:recluster-recent` 未调 `ensureWritable()`、未查 `backupRestoreInFlight`；`reclusterRecentTopicsWithEmbedding` 在 `await reconcileEmbeddingReranks`（113）后仍写库，无重入锁 | 与同步、恢复或另一重聚类交错，恢复期间可污染恢复后库 | P2 | W2 |
| C-07 | `electron/background-sync.ts:114-122,336,342`、`electron/auto-backup-service.ts:139-141`、`workbench-ipc.ts:189` | `runDueAutoBackup` 无 in-flight 标记（60 s 定时器与启动均 `void`）；`lastRunAt` 回写失败被空 catch 吞（139-141） | 慢盘/大库重复备份与滚动裁剪竞态；回写失败会每分钟重复备份 | P3 | W5 |
| C-08 | `electron/main.ts:165-168,290-304`、`electron/ipc/mcp-ipc.ts:160-162`、`electron/capture-window.ts:29`、`broadsheet-html-exporter.ts:418-464`、`single-article-exporter.ts:56-104` | `will-quit` 已清背景同步/通知/窗口状态/更新器/托盘/快捷键/reader 控制器/后端（已核实到位）；缺口：`before-quit` 只设标志与 flush（165-168）；`mcp:ipc` `void stopServer()` 未 await（160-162）；捕获窗口不在 `will-quit` 销毁列表；离屏 PDF 窗口仅靠 `finally` 销毁 | 退出瞬间本地同步/MCP/PDF 打印可能拖尾或与 `closeBackend()` 交错 | P2 | W2 |
| C-09 | `electron/backend/domain-limit.ts:10-11,21-23`、`electron/mcp/core-service.ts:72`、`mcp/webhook-push.ts:46` | `cooldown` Map 仅在 `size>256` 时清理 15 分钟前条目；MCP 两个 Map 按 channelId 增长且从不清理 | 高并发异源窗口内膨胀 / 配置渠道数增长；受配置约束，**无 P0/P1 级无界泄漏**（`translation-cache`、`reader-bilingual`、singleflight 等均已核实有上限或 finally 清理） | P3 | W5 |
| C-10 | `electron/backend/batch-triage.ts:201-203,216-218`（+219）、`dossier-ai-runner.ts:586-588,742-744`、`mcp/core-service.ts:91-95`、`logger.ts:91-93`、`auto-backup-service.ts:139-141` | 停用失败两处 `// ignore` 后仍 `return { ok: true, disabled }`；草稿错误恢复写库失败被吞（可能永久 `running`）；MCP 设置解析失败静默 `{}`；日志写盘失败静默丢弃 | 失败被报告为成功、草稿卡死、MCP 无配置诊断、排障日志丢失 | P2 | W2 |
| C-11 | `electron/main.ts:139,170,106,108`、`capture-window.ts:60,62`、`background-sync.ts:163-165,219-222`、`workbench-ipc.ts:156-158`、`mcp-ipc.ts:160-162` | `app.whenReady().then(async () => {...})` 无 `.catch`；`void loadURL/loadFile` 无 catch；离线缓存 `.catch(() => {})`；`mcp-ipc` 关闭不等待；写设置 `.catch(() => {})` | 启动阶段异常静默半初始化（IPC/托盘可能未注册）；加载失败无提示 | P2 | W2 |
| C-12 | `electron/mcp/loopback-server.ts:10,45-67`、`handlers/shared.ts:92-105`、`mcp/protocol.ts:212-213`、`core-service.ts:213,233,248,286`、`mcp/redaction.ts:30-61,67-87` | loopback 1 MB 体上限与多数 handler 的 `clampInt`/截断在位；stdio `readline` 无单行/批数组上限；`describeCliStatus` 显式输出 `dataDir`，错误仅取 `error.message`；redaction 覆盖凭据/Cookie/vault 前缀但**不脱敏绝对路径/栈帧/主目录** | FS/SQLite 错误带本机绝对路径外泄；stdio 超大行内存压力 | P2 | W2 |

**轨 C 已核查无问题**：`backgroundSyncInFlight` 仅在 `background-sync.ts:102,281,322` 使用；`workbench-ipc.ts:191-236` 备份导入已检查 `hasActiveInterview`/`backgroundSyncInFlight`/`hasRunningSync`/推演运行中并 finally 复位；`stability-ipc.ts:58-75` 快照恢复有背景同步/恢复互斥；`workbench-ipc.ts:43-54` 与 `stability-ipc.ts:46-56` 清理入口已挡 `runtime.safe`/`backupRestoreInFlight`；CRLF 防护、SMTP TLS/STARTTLS 已在既有测试覆盖。

## 五、补审轨 D · 前端 / 移动 / Android（新发现 13 条，其中 1 条为核验结论）

> 编号说明：预置条目已占用 `D-02`/`D-03`（数据库），轨 D 新发现从 `D-04` 起编号；`D-13` 为 Android OkHttp SSRF 核验结论，已列在轨 A 表末。

| ID | 位置（文件:行号） | 证据 | 原因 / 影响 | 优先级 | 波次 |
| --- | --- | --- | --- | --- | --- |
| D-04 | `src/components/settings/controls/ShortcutRecorder.tsx:70-76` | `setSaving(true); void commitShortcut(next).then(...)` 无 `.catch/.finally` | IPC 拒绝时 `setSaving(false)` 不执行：保存按钮永久 loading + 未处理 Promise 拒绝 | P2 | W3 |
| D-05 | `src/components/briefing/DailyBriefingModal.tsx:74-102,104-123` | `loadBriefing`/`loadWeekly` try/finally 无 catch、无 `active`/取消标记，`void` 触发 | 卸载后 `setState`、IPC 失败产生未处理拒绝且无人处理 | P2 | W3 |
| D-06 | `src/views/pulse/RumorDeskWorkspace.tsx:38-57` | `load()` 无请求序号/取消；按 `domain/stateFilter/query` 触发，`void load()` 未捕获拒绝 | 快速切换筛选时旧响应覆盖新结果、卸载后 `setState` | P2 | W3 |
| D-07 | `src/views/watchlist/ReadingHistoryPane.tsx:82-116` | `reload()` 无 `active`/序号；搜索 debounce 变化时旧查询可晚到覆盖；`void reload()` | 结果串屏、卸载后更新状态 | P2 | W3 |
| D-08 | `src/components/watchlist/ReadingStatsCard.tsx:20-37`、`src/components/settings/sections/sources/SourceQualityPanel.tsx:24-35`、`src/lib/use-article-highlights.ts:30-51` | 三处 `load/reload` 无卸载/竞态守卫（7/30 天切换可乱序；高亮订阅回调可覆盖新列表） | 旧响应覆盖新数据 | P3 | W3 |
| D-09 | `src/mobile/views/MobileRumorDeskView.tsx:45-68,241-250` | `reload()` 无取消/序号，`void reload()`；`applyOverride` 无 catch 且无 busy 锁 | 移动端筛选竞态、拒绝未处理、重复点击并发覆盖 | P2 | W3 |
| D-10 | `src/mobile/views/MobileCommentsPanel.tsx:50-110`、`src/mobile/views/MobileDossierView.tsx:71-99,200-226` | `handleSynthesis`/`loadComments`/`handleTranslateComment` 与 Dossier reload/删除/重排/备注仅 finally 或无 catch、无 `active` 守卫、`void` 调用 | 原生桥/存储拒绝产生未处理拒绝；卸载后 `setState` | P2 | W3 |
| D-11 | `src/mobile/views/MobileAudioQueueSheet.tsx:48-59,75-125`、`src/mobile/views/MobileLanTransferSheet.tsx:105-122` | `reloadQueue` 无卸载守卫；LAN 各 handler `finally` 内 `await reloadHistory()` 失败会逃逸为未处理拒绝 | 快速关闭/卸载后仍写状态、未处理拒绝 | P3 | W3 |
| D-12 | `src/components/settings/sections/RuleEditorModal.tsx:106`、`WebhookChannelModal.tsx:176`、`sources/WebWatchPickerModal.tsx:313`、`sources/SourceConnectivityDialog.tsx:165`、`src/components/audio/AudioQueueDrawer.tsx:260` | 均为 `<dialog aria-modal="true">`，前四处无焦点陷阱/Escape/焦点还原，仅 AudioQueueDrawer 有 Escape | 键盘/读屏用户可 Tab 逃出模态层、Esc 无法关闭；违反 R24 a11y 门禁 | P2 | W3 |
| D-14 | `android/app/src/main/java/com/glassnews/app/mobile/GlassNewsMediaService.java:190-200,234-240,64-72` | `onStartCommand` 无条件 `startForegroundWithNotification` 无 try/catch；`startOrUpdate` 只捕 `startForegroundService`；无效 state 走 `stopForegroundAndSelf` 未先 `startForeground` | Android 12+ 后台启动 FGS/权限异常可在 `startForeground` 崩溃；API 26+ 可能触发 `RemoteServiceException`/ANR | P2 | W3 |
| D-15 | `android/app/src/main/java/com/glassnews/app/mobile/GlassNewsShareTargetPlugin.java:78-83` | `dispatchIntent` 在 `MainActivity.onCreate/onNewIntent` 主线程直接 `notifyListeners`，无 `getActivity/getBridge` 判空与 try/catch（对比 `GlassNewsAppShortcutsPlugin.java:52-69`、`GlassNewsWidgetPlugin.java:57-70` 均有保护） | 冷/热启动分享在 Bridge 销毁竞态下可能崩溃 | P3 | W3 |
| D-16 | `GlassNewsVaultPlugin.java:37-120`、`GlassNewsBgSyncPlugin.java:58-119`、`GlassNewsTtsPlugin.java:222-240` | Keystore/SharedPreferences/AtomicFile/TextToSpeech 初始化均同步阻塞，运行在 Capacitor 共享单线程 HandlerThread（非主线程，但串行阻塞其他插件调用） | 慢调用时其他桥调用排队；无独立 executor | P3 | W3 |

**轨 D 已核查无问题**：桌面全部 `window.glassNewsDesktop.on*` 订阅（`useDesktopWorkspace.ts:58,73`、`useGlobalShortcuts.ts:215,244`、`useBackendSync.ts:362`、`useSwarmRunner.ts:229`、`useCapturePanel.ts:111`、`ReaderFindLayer.tsx:35`、`WindowControls.tsx:90,93`、`useReaderWebHost.ts:59`、`use-alerts.ts:18`、`use-app-updater.ts:27`、`useDeepLinkRouting.ts:89`）均在 cleanup 退订；定时器均有 clear；`GlassNewsMediaService.java:118-170,207-219` `becomingNoisyReceiver` 注册/注销配对（API33 `RECEIVER_NOT_EXPORTED`）；`MainActivity.java` 无长生命周期 Handler/静态 Context 泄漏；`AndroidManifest.xml:65-72` FileProvider `exported=false`、`grantUriPermissions=true`，`file_paths.xml` 仅 `cache-path exports/`。

## 六、补审轨 E · 依赖 / CI / 测试（新发现 6 条 + 2 项核验结论）

| ID | 位置（文件:行号） | 证据 | 原因 / 影响 | 优先级 | 波次 |
| --- | --- | --- | --- | --- | --- |
| E-02 | `.github/workflows/android-debug.yml:17-23,38-44,63-94` | 权限校验要求 6 项（72、90 行 `-eq 6` 与 73/91 名单），但清单已有第 7 项 `ACCESS_LOCAL_NETWORK`（`AndroidManifest.xml:82`，`scripts/build-android-debug.ps1:178` 已核对 7 项）；仅跑 `verify:mobile:a1`–`a4`（未含 a5） | 工作流一旦触发必然失败；缺 a5 门禁 | **P1** | W4 |
| E-03 | `.github/workflows/android-debug.yml:17-18,23`、`package.json`（无 `packageManager`） | `pnpm/action-setup@v4` 未传 `version`（对比 `ci.yml:26-28` 显式 `11.2.2`）；`node-version: 22` 低于 Capacitor CLI 要求 ≥24 | Android CI 无法确定 pnpm 版本而失败；Node 版本不受支持 | **P1** | W4 |
| E-04 | `scripts/build-android-release.ps1:11-19` 与 `.github/workflows/android-debug.yml:59-94` | 本地发布脚本期望 7 权限（含 `ACCESS_LOCAL_NETWORK`），CI 合成清单/aapt2 仍只校验 6 项；CI 未执行 `verify-android-notices.ps1` 与 `android-unsigned-gate.ps1` 对应门禁 | 本地通过/CI 失败的双口径漂移；许可材料与未签名门禁未纳入 CI | P2 | W4 |
| E-05 | `.github/workflows/ci.yml:23-214` | 未挂载 `verify:r17`–`r22`、`verify:mobile:a1`–`a5`、`test:e2e`、`check-redline-coverage.mjs`、`check-markdown-links.mjs`、`check-licenses.mjs`、`check-r26-cluster-overlap.mjs`、`benchmark:r17`–`r26`（与 Q-01 部分重叠，细项以此为准） | 多道既有门禁在 CI 不运行 | P2 | W4 |
| E-07 | `electron/backend/storage-protection.ts`（`storage-maintenance.ts:5` 引用）、`search-rebuild.ts`（`search-index.ts:1`、`search-query.ts:5`）、`backup-import-r16-r20.ts`（`backup-import.ts:66` 等）、`mobile-workspace-interop.ts`（`lan-transfer-server.ts:273`、`backup-mobile-subset.ts:6`）、`external-watch-ingest.ts`（`feed-sync-engine.ts:17` 等）、`electron/atomic-file.ts`（5 导入者）、`electron/workspace-service.ts`（8 导入者） | 以上模块被多入口引用但 `tests/` 直接引用为 0（反向统计） | 清理/留存、FTS 重建、备份恢复、跨端导入、原子写底座缺直接回归 | P3 | W4 |
| E-08 | `scripts/`（24 个未被 `package.json`/CI/源码引用） | 其中 `check-licenses.mjs`、`check-markdown-links.mjs`、`check-redline-coverage.mjs`、`check-r26-cluster-overlap.mjs`、`benchmark-r26.mjs`、`verify-android-notices.ps1` 为合规/质量门禁缺口；其余为平台/设备/手动专用脚本（`verify-r21-visual-matrix.mjs`、`verify-android-device.ps1`、A5 系列等） | 门禁脚本存在但无人执行 | P3 | W4 |
| E-06（核验结论） | `node_modules/@ui-sdk/core/package.json`、`@ui-sdk/react/package.json`、`THIRD_PARTY_NOTICES.md:22` | 两包 `license` 均为 `Apache-2.0`（vercel-labs/ui 0.1.0-beta.13），许可文件与 notice 一致，`pnpm-lock.yaml:1005-1011` integrity 完整 | **非未知许可证，合规**；`scripts/check-licenses.mjs` 未挂 CI 的缺口并入 E-05/E-08 | — | W4 |
| T-01（复核补充） | 见预置表 | 27 条跳过指令：9 基准门控 + 15 平台门控 + 3 环境能力；Windows 默认 22 跳过与之吻合 | 入账，不新增条目 | P3 | W4 |

## 七、优先级与波次汇总

| 波次 | 进入本波的条目 |
| --- | --- |
| W1 | S-01、S-02、U-01、A-01、A-02、A-03、A-04、A-05（D-13 为核验结论，并入 T1.2） |
| W2 | M-01、B-03、C-03、C-04、D-02、D-03、B-04、B-05、B-06、C-02、C-05、C-06、C-08、C-10、C-11、C-12、C-01、E-01、L-01 |
| W3 | D-04、D-05、D-06、D-07、D-08、D-09、D-10、D-11、D-12、D-14、D-15、D-16、RD-01（部分） |
| W4 | Q-01、P-01、E-02、E-03、E-04、E-05、E-07、E-08、N-01、T-01、CI-02、E-06（仅登记） |
| W5 | S-03、S-04、B-02、B-07、B-08、B-09、B-10、B-11、B-12、B-13、A-06、A-07、A-08、A-09、A-10、A-11、C-07、C-09、RD-01（余量） |

**未修复项（P0/P1/P2）清零目标**：P1 共 11 条（预置 5 + 新 6）；P2 共 32 条（预置 8 + 新 24）；P3 共 26 条（预置 5 + 新 21）只登记或顺路处理。`U-01` 的"无代码签名验证"按用户决策记 **`WARN_NOT_MET`（风险接受）**，在 W1 写入 [docs/CODE_SIGNING.md](../../CODE_SIGNING.md) 发版前置清单。

## 八、W0 未实测项（NOT_RUN / 待后续波次）

| 项目 | 状态 | 原因 / 计划 |
| --- | --- | --- |
| `probe:sources --json`、`probe:comments` | `NOT_RUN`（W0） | W0 只核静态基线；W1 T1.2 与 W6 复跑 244/244 与 12/12 |
| 默认并发 `pnpm test` 连续 3 次 | `NOT_RUN`（W0） | W0 仅跑受控 `--maxWorkers=2` 基线（退出 0）；W4 拆分 perf-serial 后连跑 3 次 |
| `verify:r7`、`verify:r9`、`verify:r10`、`verify:r25:shell` 实窗 | `NOT_RUN`（W0） | 实窗严格串行，留 W1/W3/W6 执行 |
| `test:e2e`、`test:e2e:mobile`、40 格视觉矩阵 | `NOT_RUN`（W0） | W3/W6 重跑 |
| `mobile:sync`、Android Debug/JVM 构建 | `NOT_RUN`（W0） | W0 只跑 `pnpm build:mobile`（502,699 B）；W3/W6 跑 `build-android-debug.ps1 -RunTests` 并核对 7 权限 |
| `scripts/check-licenses.mjs`、`report-r11-resources.mjs` | `NOT_RUN`（W0） | 仅核对 `@ui-sdk/*` 为 Apache-2.0；W4/W6 按需运行 |
| CI 推送与触发 | `NOT_RUN` | CI 仅本地配置，严格零 push / 零触发 |
| React Doctor 官方分 | `NOT_RUN` | 禁用遥测/供应链/评分，只记本地 40 条警告（0 error/security/a11y） |
| R17 独立真实样本/真人对照、真实设备睡眠/断网/长跑、Linux/macOS 实机与签名 | `NOT_RUN` | 沿用 R24/R25/R26 既有未实测项，不因 W0 改变 |

## W0 收口实测（2026-12-20，文档落盘后）

| 项目 | 命令 / 证据 | 结果 |
| --- | --- | --- |
| Markdown 相对链接（收口复核） | `node scripts/check-markdown-links.mjs` | PASS（**171** 份 / **633** 条相对链接 / 0 死链；含新增 R27 四份文档与索引；日志 `artifacts/r27/logs/w0/final-markdown-links.log`） |
| 红线守恒（收口复核） | `node scripts/check-redline-coverage.mjs` | PASS（10 阶段 / 58 原始条目 / 60 句；基线 `51229c8`；日志 `artifacts/r27/logs/w0/final-redline.log`） |
| `plans/` 顶层 | `ls plans/` | 仅 `CURRENT.md`、`SPEC.md`（`archive/` 为既有目录） |
| 工作树 | `git status --short` | 仅修改 `AGENTS.md`、`plans/CURRENT.md`、`plans/SPEC.md` 与新增 `docs/design/r27/`；`docs/assets/social-preview.miora` 保持唯一未跟踪文件；`src/components/liquid-glass/`、`release/r16..r25/`、冻结语料、`artifacts/` 未被 Git 纳入 |
| 基线快照 | `artifacts/r27/w0-baseline.json` | 已生成（schema `r27-w0-baseline-v1`，`pnpm typecheck` 退出 0；全量单测受控并发 229/4 文件、1485/22 用例；React Doctor 40；audit 生产 0 / 全量 25；桌面 1,237,279 B；移动 502,699 B；行数 26 项；64 历史包哈希；冻结哈希；`liquid-glass` 22 文件哈希） |

**W0 结论**：四份 R27 文档、`AGENTS.md` 索引与 R27 开发态补充、`plans/SPEC.md` Stage R27 验收样板、`plans/CURRENT.md` R27 进度与基线快照已落盘并本地提交；5 轨补审台账 69 条（预置 18 条实锤 + 新发现 51 条，另有 2 项核验结论）逐条带位置、证据、原因、影响、优先级与拟修复波次；W0 阶段**未发现新 P0**，硬停止条件未触发。W1 起按台账执行。

## 波次状态

| 波次 | 需要的实测结果 | 当前 |
| --- | --- | --- |
| W0 补审与立账 | 四份文档、AGENTS/SPEC/CURRENT 索引、`artifacts/r27/w0-baseline.json`、5 轨台账 69 条、typecheck/links/redline/plans 顶层 2 份 | **已完成（本地提交；收口复核 MARKDOWN 171 份 633 链接 0 死链、红线 PASS、`plans/` 顶层 2 份）** |
| W1 安全 P1 | S-01/S-02/U-01 单测；`probe:sources` 244/244；`probe:comments` 12/12；`verify:r7`/`verify:r10` 串行实窗；`main.ts ≤ 350` | **已完成（本地提交；5 文件/29 单测、全量 1514 通过、`probe:comments` 12/12、`verify:r10` 14/14 通过；`probe:sources` 240/244 与 239/244 未达 244（站点超时/外部 HTML，非守卫拦截）、`verify:r7` 3/4（慢网络同步时序，待复跑）、人工核对 NOT_RUN；U-01 无签名 `WARN_NOT_MET`）** |
| W2 数据/MCP/设置/并发 | MCP 6 场景单测；10 万库启动耗时对比；设置损坏滚动与事件；代理 fail-closed；3 次未捕获→安全模式；并发互斥单测；R24 备份往返；`verify:skill-sync` 51/9/7 | **已完成（本地提交；7 文件 24 新用例、全量 241 文件 / 1538 用例通过 / 22 跳过、typecheck/build/四语/技能同步/行数 PASS、R24 备份往返 18 用例 PASS；B-06 记 `WARN_NOT_MET` 转 W6，实窗退出与 reader 提示 `NOT_RUN` 留 W6）** |
| W2.1 五轨复审 | W0 基线复测、预置 18 项、五轨差异与分派 | 已完成，6 条差异，未发现新 P0 |
| W2.2 安全复验与修复 | W1 全部任务及原验收，含 21-A1 与追加桌面导出 | 已执行，21-A1 与导出回归已修，信源全表与签名 WARN_NOT_MET |
| W2.3 数据与并发复验及修复 | W2 全部任务及原验收，含 21-B1、21-C1、21-C2 | 已完成，B-06 留 W6 复评 |
| W3 前端/移动/Android | 台账 D 条目及 21-D1、21-E1；React Doctor ≤ 40（争取 ≤ 30）；`verify:i18n`；首屏 JS ≤ 819,200 B；E2E 13/13 + 移动 17/17；视觉矩阵 40/40；Android 7 权限 | **已完成（本地提交；R27 17 文件 / 85 用例、全量 1570 通过 / 22 跳过、typecheck/build/i18n/行数/技能同步 PASS、React Doctor 38 条警告 0 错误、桌面 E2E 13/13、移动 E2E 17/17、视觉矩阵 40/40、移动 A1–A5 23/26/35/36/237、首屏 503,782 B、Android 精确 7 权限与 JVM 60/60；≤ 30 未达记 `WARN_NOT_MET`，D-16 仅入账）** |
| W4 测试/CI/依赖 | 默认 `pnpm test` 3 次全绿；`test:perf`；断言哈希契约；`audit:prod`；electron-builder 升级或回退证据；CI 配置 | 已执行，升级 WARN_NOT_MET，远端 CI NOT_RUN |
| W5 P2 清零 | S-03/S-04 单测与实窗；B-02 允许列表；P3 入账 | 已执行，原用例超时及复跑证据见 W5 |
| W6 全量门禁与收口 | 全量双端门禁、串行实窗、最终卫生与零发布核对 | 见文末原始结果、最终产品复验与保留项；不以局部重试覆盖首轮失败 |

未实测项一律记 `NOT_RUN`，未达标如实记 `WARN_NOT_MET`；不得用局部通过或历史阶段结果代替本轮实测。

## W4 测试、CI 与依赖（2026-12-20）

基线 33a871f。按 T4.1–T4.5 执行，保留计时断言，构建仅临时目录，CI 仅配置。

本机证据均在 `artifacts/r27/`，以下文件名相对该目录。无推送、标签、发布或安装包。

- **Q-01** 默认 2 workers，R9/R11/R20 原计时文件独立串行，按 LF 归一后锁定整文件 SHA-256。三个 A5 隔离配置显式清除继承的 projects，避免覆盖专用 include。默认 `pnpm test` 连续 3 次每次 248 文件通过、4 文件跳过，1576 用例通过、22 跳过（85.86 / 78.09 / 76.45 秒，`w4-test1.log` 至 `w4-test3.log`）。`test:perf` 5 通过、1 项受 R20 基准开关控制跳过。哈希与新增回归 6/6。类型检查通过。见 `w4-target.log`、`w4-final-*.log`。
- **E-02–05、CI-02、T-01** 两份 YAML 已解析，7 个 Action 的完整 SHA 均由上游 GitHub API 核对（`w4-sha.txt`）。Node 24、pnpm 11.2.2、Android Python 3.12，合并清单及双 APK 精确 7 权限，AAB 走独立 Gradle 校验，接入未签名与许可材料检查。权限模拟覆盖缺项、禁项、额外权限和正常双 APK（`w4-check.py`）。主 CI 增补 R17–22、R26、移动 A1–5、构建、串行 Windows E2E、审计和文档等检查。手动基准由 R16、R17 和 R26 脚本覆盖 R16–24 九个开关，无定时任务。其余跳过沿用 W0 分类。远端 CI、手动基准、Android 实包及 E2E 本波 `NOT_RUN`。
- **P-01** 官方 npm 源生产审计 0，发现漏洞退出 1，端点或报告异常退出 2（模拟见 `w4-check.mjs`）。全量审计原 26.18.0 为 21 high、4 moderate。隔离锁文件尝试 26.18.1 后为 21 high、5 moderate，仍含 tar 7.5.24、glob 7.2.0、minimatch 10.2.6。升级 `WARN_NOT_MET`，舍弃候选，仓库依赖及锁文件不变，最终仍 25 项。见 `w4-before.json`、`w4-deps/after.json`。未用候选打包。保留版本执行 build、Windows --dir 通过。Linux 首次误用 Windows electronDist 失败，仅在临时配置移除此项，下载对应 Linux Electron 后 --dir 通过，未运行 Linux 应用。见 `w4-build.log`、`w4-win.log`、`w4-linux*.log`。临时打包目录已清理。
- **N-01** Node 24.14.1 通过 mobile:sync，模拟 23 退出 1。未执行发布构建。**E-06** 扫描初次误判 JSZip 双许可，已登记 MIT 选择及完整声明，校验精确版本、OR 表达式、随包授权文件摘要与归属。GPL 单许可、AND、缺失归属模拟均拒绝。复扫 481 包，未知及禁止项均 0，CC0 归属通过。R26 重叠检查通过。
- **E-07/E-08** 以 W0 同编号清单为准。新增 storage-protection URL 保护、search-rebuild 空队列及故障、backup-import-r16-r20 旧版阅读进度回归。其余四模块保留 P3。六项缺挂门禁已接入，设备、视觉矩阵、A5 专项脚本继续手动运行。

## W5 回环、IPC 与 SQL 标识符（2026-12-20）

基线 772b963。S-03、S-04、B-02 按实施计划执行，其余 P3 登记。

### W5 实施边界与 P3 登记

- S-03 仅放行实际监听端口的 127.0.0.1 与 localhost，拒绝缺失、重复或不匹配的 Host。两个别名共用一个 60 秒滑动窗口，10 次失败后受保护请求延迟 100 ms 并返回 429 和 Retry-After，直到窗口腾出空位。期间有效凭据也需等待。合法 Host 的 GET /api/v1/health 仍免鉴权。内部异常仅交主进程日志，500 固定通用文案。
- S-04 在同步注册期间统一包装 264 处 handle 和 1 处 on，结束即还原注册方法。调用时重新读取主窗口和捕获窗口，仅接受当前顶层 frame 与应用入口文件（允许 hash）或开发服务同源页面。reader-web、子框架和已失效窗口均拒绝。stability:state 保持 sendSync。独立的 storage:flushed 仍按既有窗口身份和单次 UUID 校验。对照 772b963，266 个通道的名称和注册方式均一致，未修改原有测试。
- B-02 主库与 R21–R23 迁移共用表、列和 DDL 组合校验。GitHub 缓存读写及清理、存储统计、MCP 诊断按域限定表名，移动子集导入从固定表映射取列。9 组列顺序与基线一致。未改变 SQLite v23、Backup v4。
- P3 仅登记，详见本页 W0 原条目。A-06–11 涉及代理、响应上限、LAN 重放、目录与选择器。B-07–13 涉及索引、重复查询、孤儿文档、迁移版本和备份关联。C-07/C-09 涉及备份并发与缓存清理。RD-01 沿用 W3 本地 38 条警告，D-08/11/15/16 沿用 W3 结论。T-01 默认跳过分为 9 项基准、11 项 Linux、1 项 LAN 和 1 项动态环境。CI-02 已按 W4 核对生效工作流 SHA，远端未运行。E-07/08 余项见 W4。

### W5 验证证据

本地日志目录为 `artifacts/r27/logs/w5/`。类型检查、构建、核心行数、`verify:skill-sync`（51 Tools、9 Resources、7 Prompts）通过。全量 `pnpm test` 249 个文件通过、4 个文件跳过，1581 项通过、22 项跳过（`unit.log`）。新增 5 项覆盖伪造 Host、错误体脱敏、滑动限速、伪造 sender、同步应答、开发来源及迁移与缓存标识符。R14、R20 和协议原测试保持不变。静态兼容核对见 `compat.log`。

桌面使用独立 userData，单 worker 串行。两轮 12/13（`e2e.log`、`e2e-final.log`），再跑 11/13（`e2e-serial.log`）。R22 第三轮触及 180 秒上限，定向复跑通过（`target-e2e.log`）。主窗口、捕获、重启、稳定性、安全模式等均通过。本波未测安装版、便携版及 Linux 实窗。

R17 原用例在 `e2e/r17-front-page.spec.ts:79` 等待「刷新头版」30 秒多次超时。W4 隔离基线与 W5 均观察到首次同步期间尚无按钮，W4 一次在总计 35.2 秒内通过。W5 诊断窗口确认 `stability:state` 同步应答与 `settings:get` 正常，超时当刻 `backend:clusters` 返回 10 行，界面仍处于同步状态。仅在独立诊断副本继续观察，41.1 秒时按钮可操作，后续头版、证据和返回断言完成。见 `diag-base.log`、`diag-current.log`、`observed.log`、`post-failure.log`。诊断不计作原门禁通过。对应路径为 `useBackendSync.ts:160–165,345–347` 和 `PulseView.tsx:148–158`。未改信源、同步逻辑、原用例或原超时。

R17 原用例以 `pnpm exec playwright test e2e/r17-front-page.spec.ts --trace on` 串行复跑通过（15.5 秒，`r17-trace.log`）。

最后一轮 `pnpm test:e2e --trace retain-on-failure` 为 11/13（`e2e-trace.log`）。R17 同一位置超时，R21 在 `r21-ecosystem-and-polish.spec.ts:256` 的首次文件夹同步返回 ok=false，未记录具体原因，不能据此断定是并发互斥。R21 前三轮通过，原样单独复跑 7.9 秒通过（`r21-retest.log`）。**W5 定向验证通过，桌面整套单轮 13/13 为 WARN_NOT_MET**。W6 复核 R17 首次同步等待、R21 同步状态与 R22 执行时长。保留原标准，不将分项拼成全绿。

## W6 全量门禁与收口（本地验收）

以 c6bfd85 为本轮基线。原始证据存于 artifacts/r27/logs/w6/。

### W6 原始双端验证记录（基于 `c6bfd85`）

本地 Windows、Node 24.14.1、pnpm 11.2.2，以下日志相对 `artifacts/r27/logs/w6/`。仅使用本地源码构建和隔离验收环境。R25 封存审计未重跑。

| 门禁 | 实测结果 | 日志 |
| --- | --- | --- |
| 类型、构建、移动同步 | PASS，移动首屏 503,782 B，限额 819,200 B | typecheck.log、build.log、mobile-sync.log |
| 默认测试 | PASS，连续 3 轮每轮 249 文件通过、4 文件跳过，1581 项通过、22 项跳过 | unit-1.log 至 unit-3.log |
| 独立串行计时 | PASS，5 项通过，1 项由 R20 基准开关控制 | test-perf.log |
| R17–R25 | 9 条命令均 PASS，通过数依次为 33、19、15、31、32、70、70、80、71。R20–R24 各 1 项基准门控跳过 | verify-r17.log 至 verify-r25.log |
| A1–A5 | 5 条命令均 PASS，分别 23、26、35、36、237 项通过 | verify-mobile-a1.log 至 verify-mobile-a5.log |
| 质量 | R18 1/1，R24 4/4。冻结 600 对 P/R 为 0.8883/0.7952，zh-zh 和 en-zh 均 1/1，en-en 0.8844/0.7887。R24 留出集 P/R 为 0.9091/0.3333，TP 10、FP 1、FN 20。达到 W6 底线。历史整体 0.97/0.90 与留出精度 0.95 目标仍为 WARN_NOT_MET | verify-r18-quality.log、verify-r24-quality.log、quality-summary.json |
| 静态与合规 | 行数、红线、链接、冻结哈希、R24/R25/R26 重叠核对均 PASS。四语扫描 471 文件，硬编码中文 0。MCP 51/9/7。生产依赖审计 0，许可证 481 包、未知及禁止项均 0 | results.txt、verify-i18n.log、verify-skill-sync.log、audit-prod.log、licenses.log |
| 源、评论（同一机器，原命令） | **WARN_NOT_MET**：第一轮 236/244、默认 53/56（国内默认 24/27）；第二轮 238/244、默认 54/56（国内 25/27）。两轮各处理 207 个唯一请求；不合并计算。评论 12/12，后备样本 0 | sources.log、sources-retry-20261220T183641.log、comment-probe.json |
| 端到端、视觉与实窗 | 初轮桌面 13/13（单次、1 worker、130 s）、移动浏览器 17/17、矩阵 40/40（4–5 个宿主，越界/静止/移鼠绘制 0）。R7 到列表首行超时，两轮都只记录到 3/4；R9 八项通过；R10 初轮要求 1440×900 时读到 1520×980，同构建独立复验 14/14；R25 Windows 壳 3/3（dev/既有 unpacked/既有 portable） | e2e.log、mobile-e2e.log、matrix.log、r7.log、r9.log、r10.log、r25-shell.log、dot-original-desktop-review.md |
| Android | 原 `build-android-debug.ps1 -RunTests` 成功；单独强制重跑 JVM 13 套/60 项，0 失败/跳过。合并清单与真实 Debug APK 的 aapt2 均为 7 项 uses-permission；额外 `permission` 定义不是第 8 个请求。首屏 503,782 B。Web 构建中的 87 个文件与 assets 副本、APK 内文件逐个 SHA-256 一致 | android.log、android-jvm.log，Gradle XML、aapt2、APK/前端文件实物复核 |
| R26、R24 独立基准 | R26 B³ P/R/F1 = 0.9368/0.9415/0.9392，5 次顺序扰动最差 F1 = 0.9882；独立 R24 冷启动 P95 2,954 ms（上限 4,028.2 ms），2/2、退出 0。这两项不是冻结 600 对质量测试 | benchmark-r26.log、benchmark-r24.log、results.txt |
| 卫生 | 最终清单通过：历史发布 64/64、冻结语料 3/5/5 文件、液态玻璃 22 文件、266 个 IPC 注册、schema 23/Backup 4、`plans/` 顶层 2 份、核心与移动共 43+139 个模块零 Node/Electron 导入。初次核验脚本在导入解析库时异常（不是产品失败），更正检具后再跑通过，两个回执都保留 | hygiene.log、hygiene-final.log、results.txt |

**源探测如何判读。** 两轮失败项不相同：掘金、金十、NPR 在第二轮恢复，财联社在第二轮 `fetch failed`；虎扑两轮均曾收到 HTTP 200 后超时；The Register 返回 200 但没有可解析条目；博客园两行共用一次请求。没有明确记录指向解析后的网络保护规则，也没有证据把所有失败归为“外网问题”。不豁免防护、不替换默认源、不用历史 R26 的 244/244 充当本轮结果。

### 验收发现的两项产品修复

1. **本地服务设置抢先报成功。** 原 `focused.log` 中代理失败提示通过，但正常退出场景止于 `running=false`：保存设置忽略异步原子写，生命周期立即读磁盘旧值。修复为 `electron/ipc/agent-settings.ts` 返回写盘 Promise，`mcp-ipc.ts` 等完成后再重读；原设置写失败由同一 IPC 报失败，不变更服务权限、端口范围或协议。`tests/r27/agent-config-save-order.test.ts` 以合成延迟写复现修前提前返回；修后成功/失败 2/2。原退出场景用全新隔离配置实测：应用退出前释放捕获/导出窗，回环健康服务由 200 转为不可达（`20261220-183335-114-dot-focused-quit.log`）。
2. **空库首次同步时，已入库热点要等最慢信源才显示。** R7 原断言先确认后台已有专题，再给前端 15 s；原构建两次都等不到第一行。W1 诊断日志曾观测 7.2 s 已有 567 个专题、40.7 s 仍 0 行、43.7 s 才绘出。新 `src/app/hooks/first-local-page.ts` 只在 Electron 空库自动同步期间，以串行退避查询本地已提交专题（最多 14 次、每次至多 32 条，首次有结果即停）。不发额外联网请求，不提前标记已同步；正式刷新、用户新操作、代次变化或卸载不会被迟到数据覆盖。修前可控慢源用例稳定返回空列表，修后 6 项覆盖慢/快同步、已有缓存、迟到结果、并发与取消（`tests/r27/cold-start-preview.test.ts`）；没有加长 R7/Playwright 等待或更改性能门槛。

### 同一最终产品修订的再验

- 新增 8 项业务回归；两项修复各自保留修前失败和修后通过的回执。类型检查、构建与 26 项核心行数门禁通过，桌面主入口 1,241,864 B（上限 1.8 MB）。四语扫描 472 个桌面文件、硬编码中文 0；技能同步仍为 51/9/7。
- 默认 `pnpm test` 连续三次均 251 个测试文件通过、4 个文件跳过；**每轮 1,589 项通过、22 项跳过**，79.79 / 78.80 / 78.13 s。独立 `pnpm test:perf` 为 3 个文件、5 项通过、1 项按既有开关跳过（3.64 s）。日志 `20261220-183635-037-dot-unit1.log`、`20261220-184521-664-dot-unit2.log`、`20261220-184643-973-dot-unit3.log`、`20261220-184806-597-dot-perf.log`。
- React Doctor 本地终版检查 1,010 个文件：38 条均为可维护性提示（25 条复杂度、13 条组件过大），错误/安全/无障碍类均为 0。硬线 ≤40 通过，争取 ≤30 的目标为 **WARN_NOT_MET**；官方评分 **NOT_RUN**。关闭遥测、供应链扫描及评分，日志 `20261220-184814-536-dot-doctor.log`。
- 原 Windows 实窗按要求串行，**R7 8/8 → R9 8 项 → R10 14/14 → R25 壳 3/3**。R7 在原首行 15 s 门槛下整套 12.720 s 通过，未改任何断言；R10 原两种视口均过。原桌面 E2E 单 worker、一次 **13/13**（157.06 s）：R17 5.2 s、R21 9.4 s、R22 约 1.4 min。真实四项和 E2E 独立回执为 `dot-final-desktop-*/receipt.json`。
- 最终 40 格真实 WebGL 视觉矩阵 **40/40**（43.449 s；宿主 4–5、无溢出/静止绘制/移鼠绘制/错误）。在同一产品指纹上只选正常退出原用例，**1/1**（4.135 s，捕获与离屏导出窗先销毁，健康检查由 200 转为不可达）；七项各有独立回执并按顺序释放窗口，不与源探测同跑。
- 七次运行的命令和时间戳索引见 `dot-final-desktop-receipt.md`。终版卫生复验（`*-dot-hygiene.log`）再次通过：64 个历史发布文件、冻结语料摘要、22 个液态玻璃文件、266 个 IPC 注册不变；未跟踪预览文件在这次只检查 Git 状态、不再读取原件。核心/移动无 Node/Electron 导入，未出现新发布目录。
- 区分三个修订：W5 基线的 W6 首轮单次 13/13；只含 MCP 修复的中间构建 12/13（R17 等刷新头版超时，`20261220-183342-765-dot-e2e.log`）；含两项产品修复的最终构建单次 13/13。没有凭单个用例或不同轮次汇集成 13/13。

### 已知缺口与边界

- **B-06 / P2 未关闭。** 10 万行合成 FTS5 库：按 doc_id 单删与批删都扫描，5 次中位 7.723 / 8.012 ms；已知 rowid 的对照为 0.005 ms，不是可直接替换的生产参数（`fts.log`）。现有文档 ID 无经验证的 FTS rowid 映射；猜测 rowid 或只缓存一个会漏旧重复行，不能为此重建所有旧索引或悄悄改 schema。仅将多次扫描合并成一次也不能宣称单文档问题解决。
- **风险和目标分开。** 无代码签名为既有明确接受的 `WARN_NOT_MET`，不是“已签名”。生产依赖审计 0 不抵消 W4 开发/打包链依赖的 25 项（21 high、4 moderate；候选升级更差，已回退）。质量底线已达不等于历史理想目标已达。W0 未发现新 P0；P3 为登记，不据此宣称 P1/P2 风险全部消失。
- **本轮修复的范围。** MCP 的实窗退出覆盖正常单次设置、服务与窗口的实际生命周期；不是所有窗口并发修改完整 settings 快照的合并保证。首屏预览单次限制为 32 个专题而非 32 条来源；本地查询复用现有两条 SELECT，来源筛选/排序与最终全量刷新仍走原路径。
- **移动端证据不是桌面改动后的重测。** 对最终桌面改动做移动入口依赖对照：389 个本地文件、822 条运行时/样式依赖、26 个字面量动态导入，均未引用所改桌面文件；新增的四个 Tailwind 候选均不产生规则。12 月 20 日北京时间 17:40:58 再次对先前 Debug APK 核对 87/87 个资源一致，SHA-256 为 `89884cd7dcffebd5e708aaa9a478d061b47eb156c8eabb918ce5ad1b5ebf8da6`，不冒称重新构建或实机测试。
- **NOT_RUN：** 远端 CI、官方 React Doctor 评分、真实设备/系统睡眠/辅助技术、安装卸载、Linux/macOS 真机及签名发布；本地 Android Debug、Windows 已有壳验收不能代替这些。人工核对网站原貌视频全屏或地理定位拒绝仍无本次实窗证据；封存 R25 仅核完整性，不打开逐对评判。没有打新发布包，没有 push、tag 或 Release。
