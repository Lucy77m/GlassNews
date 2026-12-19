# Stage R27 实施计划（彻底审阅修复阶段 · 严格零发布）

## 目标与前提

R26 已收口（基线提交 `1fc25bf`，本地 `main`）。R27 把审阅发现全部转成**可验收的修复**：P0/P1/P2 清零、P3 入账。审阅预置条目与 W0 五轨补审结果逐条见[验收账本](acceptance.md)；本计划只定义波次、任务与验收标准。本地 `main` 分波提交（Author `Lucy77m`），不 push、不打 tag、不建 Release，不生成 `release/r27/`。

## 冻结契约（任何波次都不得破坏）

- SQLite schema **v23**、Backup **v4**、MCP **51 Tools / 9 Resources / 7 Prompts**、既有 IPC **通道名**、`SettingsV1` 仅带默认值的可选字段扩展。
- `src/components/liquid-glass/` 零 diff；`[data-glass-host] ≤ 8`；静止/移鼠 WebGL2 绘制 = 0；新 CSS 只进 `@layer gn-components`；不引入纯黑/霓虹/发光边框。
- 冻结聚类语料、R24 holdout、R25 封存集**不偷看不打印不调参**；性能、行数、React Doctor 门禁**不放宽**；计时测试阈值**一字不改**。
- `release/r16..r25/` 顶层哈希零变动；`plans/` 顶层仅 `SPEC.md` 与 `CURRENT.md`；`docs/assets/social-preview.miora` 原样未跟踪；不改 `D:/GlassNews-mobile` 与本地 `backup/*` 分支。
- Android 精确 7 项权限；`src/core/`、`src/mobile/` 零 Node/Electron 导入；移动首屏 JS ≤ 819,200 B。
- 严格零发布；凭据、`.env`、令牌不读取不输出；React Doctor 一律加 `--no-telemetry --no-supply-chain --no-score`，官方分记 `NOT_RUN`。

> [!IMPORTANT]
> **硬停止条件**：①任一冻结契约会被破坏；②需要放宽任何阈值/断言才能通过；③Android 出现第 8 项权限；④SSRF 解析后校验导致默认源探针（`probe:sources`）通过率下降且无法在不放宽规则下消解；⑤修复需要升 schema 或改 MCP 工具集合；⑥W0 发现新的 P0；⑦需要读取/输出任何密钥、令牌、`.env` 或凭据。遇到即停并汇报证据。

## 波次总览

```mermaid
flowchart LR
  W0["W0 补审 + 立账"] --> W1["W1 安全 P1"]
  W1 --> W2["W2 数据/MCP/设置/并发"]
  W2 --> R21["W2.1 五轨复审"]
  R21 --> R22["W2.2 安全复查与修复"]
  R22 --> R23["W2.3 数据与并发复查与修复"]
  R23 --> W3["W3 前端/移动/Android"]
  W3 --> W4["W4 测试/CI/依赖"]
  W4 --> W5["W5 P2 清零 + P3 登记"]
  W5 --> W6["W6 全量门禁收口"]
```

每波：先 `pnpm typecheck` + 该波定向测试 → 先改台账再提交；实窗验证严格串行。

---

## W0 · 补齐审阅并立账（已完成，2026-12-20）

**范围**：新建 `docs/design/r27/{brief,spec-handoff,implementation-plan,acceptance}.md`；按 R26 惯例更新 `AGENTS.md` 索引、`plans/CURRENT.md`、`plans/SPEC.md`（R27 开发态补充）；采集基线快照 `artifacts/r27/w0-baseline.json`（typecheck、测试数、React Doctor 40 条、`pnpm audit` 25 条、包体积、`release/r16..r25` 顶层哈希、行数、冻结哈希）。

**实测**：见[验收账本](acceptance.md) W0 节。`pnpm typecheck` 退出 0；`pnpm test --maxWorkers=2` 229 文件通过 / 4 跳过，1485 用例通过 / 22 跳过，退出 0；React Doctor 本地 40 条警告（2 Performance + 38 Maintainability，0 errors / 0 security / 0 accessibility，官方分 `NOT_RUN`）；官方源 `pnpm audit --prod` 0 漏洞、全量 25 条（21 high / 4 moderate，全部为 `tar` / `minimatch` / `glob` 构建链）；`release/r16..r25` 顶层 64 文件哈希校验全部 OK；冻结语料哈希未变；行数 26 项全在限内（`electron/main.ts` 309/350）；红线守恒、Markdown 链接（167 份 / 602 条 / 0 死链）、四语（469 文件 0 漏译）、技能同步（51/9/7）均 PASS；桌面渲染入口 1,237,279 B，移动首屏 502,699 B。

**5 轨补审结果**：预置 18 条已逐条复核为实锤（0 P0 / 5 P1 / 8 P2 / 5 P3）；新发现 51 条（0 P0 / 6 P1 / 24 P2 / 21 P3；另 2 项核验结论无风险）。**未发现新的 P0，无需触发硬停止**。新增条目已按台账并入 W1–W5：

- W1 并入：A-01（P1，导出 PDF 路径由渲染进程任意指定）、A-02/A-03/A-04/A-05（P2，出站重定向/响应上限/SMTP 连接校验/BYOK 端点校验，与 S-02 咽喉同批）；D-13 核验结论：Android OkHttp 已有解析后 IP 校验（`BoundHttpClient.checkedLookup`），移动侧不为 T1.2 增改；缺口在桌面 TS 层，由 S-02 覆盖。
- W2 并入：B-03（P1，MCP 写工具连接未开 `foreign_keys` 致级联失效）、C-03/C-04（P1，全量同步与定时晨报/周报无互斥与去重竞态）、B-04/B-05/B-06（P2，风声/实体/搜索 N+1 与 FTS `doc_id` 全表扫描）、C-02/C-05/C-06/C-08/C-10/C-11/C-12（P2 代理缓存错位、本地同步与重算互斥、退出清理、空 catch、未处理拒绝、MCP 路径脱敏）。
- W3 并入：D-04 至 D-16 的前端/移动/Android 条目（P2/P3，见台账），含 5 处模态框焦点陷阱与 Escape 缺口、移动端异步竞态、`GlassNewsMediaService.startForeground` 异常路径。
- W4 并入：E-02/E-03/E-04（P1/P2，Android CI 仍校验 6 权限、缺少 Python 版本与 pnpm 版本、与本地发布脚本口径漂移）、E-05（P2，CI 缺失门禁）、E-07/E-08（P3，缺测试模块与未挂载脚本清单）。
- W5 并入：B-07 至 B-13、A-06 至 A-11、C-07/C-09、RD-01 余量、T-01、CI-02（均 P3，只登记或在顺路时收口）。

**W0 验收**：台账每条含「位置、证据、原因、影响、优先级、拟修复波次」；`pnpm typecheck` 通过；`node scripts/check-markdown-links.mjs` 与 `node scripts/check-redline-coverage.mjs` 通过；`plans/` 顶层仍 2 份。

---

## W1 · 安全 P1（已完成，2026-12-20，本地提交；实测与偏差见[验收账本](acceptance.md) W1 节）

### T1.1 会话权限与下载默认拒绝（S-01，P1）

- **新增** `electron/session-permissions.ts`：`installSessionPermissionPolicy(ses, options)`，注册 `setPermissionRequestHandler`、`setPermissionCheckHandler`、`setDevicePermissionHandler`（全拒）与 `will-download`（`preventDefault` + 日志 + 向渲染层发出可本地化提示）。
- **放行白名单仅**：`fullscreen`、`clipboard-sanitized-write`。其余全部拒绝（含 `media` / 相机 / 麦克风 / 定位 / 通知 / MIDI / HID / USB / 串口 / 剪贴板读 / 外部协议）。
- **应用位置**：`session.defaultSession`、`persist:reader-web` 分区（在 `reader-webview.ts` 创建处）、捕获窗口所在会话。**不得**读取/改写该分区 Cookie。
- **四语**新增提示键（zh-CN / en-US / ja-JP / ko-KR 等价）。
- **测试** `tests/r27/session-permissions.test.ts`：用模拟 session 断言每类权限的允许/拒绝、`will-download` 被取消、白名单外一律 `false`、`media` 被拒。
- **验收**：单测全绿；`verify:r7`、`verify:r10` 串行实窗通过；人工核对原貌网页内视频全屏可用、`navigator.geolocation` 请求被拒；`electron/main.ts ≤ 350`（安装逻辑放新模块，经现有初始化挂载）。

### T1.2 解析后 SSRF 复核与出站统一加固（S-02 P1；A-01 P1；A-02/A-03/A-04/A-05 P2）

- **A-01（P1）**：`r23:article-export-pdf`（`electron/ipc/domains/capture-ipc.ts:235-252`）与 `r21:briefing-export-pdf`（`electron/ipc/domains/ecosystem-ipc.ts:341-356`）不得接受渲染进程任意绝对路径：强制走 `showSaveDialog` 或做白名单目录 + 扩展名 + 相对路径防逃逸校验，并补回归单测（W5 的 S-04 发送方校验同时收口）。
- **新增** `electron/backend/dns-guard.ts`：`assertResolvedPublicHost(hostname, { route, allowLoopback })`。字面 IP 直接走现有 `url-safety`；域名用 `dns.promises.lookup(host,{all:true,verbatim:true})`（3 s 超时、成功结果 60 s 缓存、负缓存不缓存）。
- **只拦**：`127.0.0.0/8`、`::1`、`169.254.0.0/16`、`fe80::/10`、元数据地址、`0.0.0.0`/`::`，以及它们的 IPv4-mapped/compatible 形式（`::ffff:127.0.0.1` 等）。**不拦** RFC1918、`100.64/10`、`198.18/15`（兼容 Clash fake-ip/TUN）。
- **接入点**：落在 `electron/backend/net-client.ts`（`getBackendFetch` 统一咽喉）以及每一跳手动重定向处，**不在 20 多个调用点分别添加**。`route===proxy` 或显式 `allowLoopback`（本机 Ollama、本机 TTS、loopback WebDAV）跳过；DNS 失败交给 fetch 报错。
- **A-02**：桌面 `fetchResponseText` 默认 `redirect:'follow'` 改为逐跳 `manualRedirectGuard`（或等价逐跳校验），核实 RSS/文章/GitHub 抓取不受探针退化影响。
- **A-03**：`electron/backend/webhook-dispatcher.ts` 出站加 `redirect:'error'` 与响应体上限。
- **A-04**：`electron/backend/smtp-client.ts` 连接加超时与主机地址护栏（公网/显式回环；CRLF 已核实防护完整）。
- **A-05**：`src/core/byok-provider-pure.ts` 与 `electron/translation-llm.ts` 出站复用 `checkSafeSelfHostedUrl` + `redirect:'error'`，并保留本机 Ollama 豁免。
- **已知残余风险（必须写入 ADR `docs/adr/r27-dns-guard-and-session-policy.md`）**：Chromium 会再次解析，存在 TOCTOU 窗口，`net.fetch` 无法钉 IP；本改动是显著提高门槛，不是密闭防护。
- **移动端**：W0 轨 D 已确认 `BoundHttpClient.java:20-42` 通过 OkHttp `.dns(...)` 钩子 + 拦截器校验解析后地址、`BoundHttpDestination.publicAnswers` 拒绝非公网地址；移动侧不新增改动（仍 7 权限）。
- **测试** `tests/r27/dns-guard.test.ts`：假 resolver 覆盖 `evil.example→127.0.0.1`、`→169.254.169.254`、`→::ffff:127.0.0.1`、混合 A 记录、`→198.18.0.5`（放行）、`→10.0.0.8`（放行）、DNS 失败（不拦，交给 fetch）、代理路径跳过、重定向第二跳解析到环回被拒。
- **验收**：单测全绿；`pnpm probe:sources --json` 仍 **244/244**、`probe:comments` **12/12**（本机 Clash 下不退化）；原 `src/core/url-safety` 既有用例零改动通过。

### T1.3 更新链加固（U-01，P1，不引入签名）

- 核对并修正 `electron/updater-service.ts`：`autoDownload=false`、`autoInstallOnAppQuit=false`（当前为 `!linux`，Windows 为 true 需改）、`allowDowngrade=false`；feed 地址仅 `GLASSNEWS_UPDATE_FEED_URL`（打包态仅 loopback）或 `Lucy77m/GlassNews`；`latest.yml` 的 sha512 校验未被关闭。不满足则修。
- **新增** `tests/r27/updater-hardening.test.ts` 锁定上述选项。
- 在[验收账本](acceptance.md) 与 [docs/CODE_SIGNING.md](../../CODE_SIGNING.md) 增"发版前置清单"：代码签名 + `verifyUpdateCodeSignature: true` 为 **R27 未解决项（`WARN_NOT_MET`，风险接受）**。
- **验收**：单测全绿；文档链接检查通过；不改 `electron-builder.yml` 的签名开关。

---

## W2 · 数据层、MCP/CLI、设置与并发（已完成，2026-12-20，本地提交；实测与偏差见[验收账本](acceptance.md) W2 节）

### T2.1 MCP/CLI 只读打开与明确错误（M-01 P1；B-03 P1）

- `electron/mcp/core-service.ts` 的 `withDb`：改为返回 `Result`；读工具以 `new DatabaseSync(path,{readOnly:true})` 打开，**移除** `PRAGMA journal_mode=WAL`；读取 `schema_meta.version`，大于 23 返回 `SCHEMA_NEWER_THAN_SUPPORTED`。
- 错误信封新增 `DB_BUSY`、`DB_UNAVAILABLE`；工具/资源/提示数量与名称不变；`pnpm verify:skill-sync` 通过（51/9/7）。
- 写门控工具路径保持原样（不改 <=51/9/7 工具集合），但写连接需开启 `PRAGMA foreign_keys=ON` 以修复 B-03 级联失效造成的孤儿行。
- **测试** `tests/r27/mcp-db-errors.test.ts`：覆盖 ①桌面运行中（WAL 有读写者）②应用已关闭（无 `-shm/-wal`）③WAL 已检查点 ④库不存在 ⑤版本更高 ⑥`SQLITE_BUSY`。**风险**：只读 WAL 连接在 `-shm` 不存在时可能打开失败，需在③④场景实测；若失败，以 `immutable` 回退或"读时临时可写打开但不改 journal_mode"处理，并记录取舍。
- **验收**：上述 6 场景单测通过；既有 MCP 相关用例（`tests/r14*`、`tests/r15-mcp-*`、`tests/r18-mcp-*`、`tests/r19-mcp-*`、`tests/r20-mcp-*`、`tests/r22-mcp-*`）零改动通过。

### T2.2 迁移启动成本与 PRAGMA（D-02、D-03，P2；B-04/B-05/B-06，P2）

- `database.ts`：把 `UPDATE topics SET has_debate=…` 与 `has_swarm=…` 改为只更新**不一致行**（`WHERE has_debate IS NOT (EXISTS …)`），一致时 `changes()==0`，并把版本读取合并为一次。
- PRAGMA 增补：`synchronous=NORMAL`（WAL 下安全）、`wal_autocheckpoint=1000`、`journal_size_limit=67108864`；`temp_store` 保持默认。**不改**迁移结构。
- **测试**：10 万 topics 合成库，记录前后启动迁移耗时；断言一致库上无写入；既有 v13–v22→v23 保真用例零改动通过。
- **B-04/B-05/B-06**：风声列表批量取排除/统计/证据并补排序索引（`rumor-engine.ts`）；实体档案批量取 `topic_sources`（`entity-profile.ts`）；FTS 增量按 `doc_id` 不再整表扫描（评估 `search_index_fts` 检索路径，若改动风险过高则在 W2 记 `WARN_NOT_MET` 并转入 W6 复评）。
- **验收**：耗时只许下降或持平，基线与结果写入台账；R24 备份往返与 `verify:r24` 通过。

### T2.3 设置损坏处理（C-01，P2）

- `settings-service.ts`：解析失败时保留 `.bak.<ts>`，**滚动只留最新 5 份**；写一条 `stability_events`（`settings-corrupt`）并经现有桌面通知提示一次；不改设置结构。
- **测试**：损坏文件→默认值+备份+事件；6 次损坏后只剩 5 份。

### T2.4 读者代理失败不再静默（E-01，P2；C-02，P2）

- `reader-webview.ts`：`lastAppliedProxy` **仅在 `setProxy` 成功后**赋值；失败重试一次，仍失败则上报 `reader-web:state`（`proxy-failed`）并**拒绝打开页面**，给出重试入口（遵守"诚实空态"红线）。**决策：fail-closed**。
- `net-client.ts`（`applyBackendProxyConfig`）与 `updater-service.ts` 的同类"先写缓存后设代理"顺序一并修正。
- **测试**：注入失败的 `setProxy`，断言不早退、会重试、状态上报、不放行直连。

### T2.5 未捕获异常纳入断路器（L-01，P2）

- `logger.ts` 的 `uncaughtException`：记录 + 写 `stability_event` + 计入 5 分钟 ≥3 次进入安全模式的既有断路器；不改变既有崩溃自愈语义。
- **测试**：模拟 3 次进入安全模式。

### T2.6 后端并发、清理与错误处理（C-03、C-04 P1；C-05/C-06/C-08/C-10/C-11/C-12 P2）

- 全量同步（`backend:sync-all` / `trigger_sync` / 定时）共用一个进程内互斥；定时晨报/周报先原子占位去重键再执行，避免重复生成与重复发信（C-03/C-04）。
- 本地同步（IPC/MCP/自动）接入同一类 in-flight 与恢复门禁；`backend:recluster-recent` 接入 `ensureWritable()` 与 in-flight 标志（C-05/C-06）。
- 退出清理：`mcp:ipc` 关闭等待、捕获窗口与离屏 PDF 窗口纳入退出清理/取消（C-08）。
- 空 catch 与未处理拒绝：`batch-triage` 失败如实返回、`dossier-ai-runner` 恢复写库失败可诊断、`app.whenReady()` 加 `.catch`（C-10/C-11）；MCP 出口不暴露本机绝对路径（C-12）。
- **测试**：并发互斥与定时去重单测（mock 时钟/慢任务）；回归既有 IPC 用例零改动。

**W2 验收**：对应单测 + R24 备份往返/升级保真 + `verify:skill-sync`（51/9/7）通过；`pnpm typecheck` 通过。

---

## W2 后追加波次（2026-12-20 用户确认）

原 W0、W1、W2 的提交与证据保留。三个追加波次均独立记账，沿用原波次硬停止条件与验收标准。已通过项复测，存在缺口才改代码。

| 波次 | 范围与退出条件 |
| --- | --- |
| W2.1 | 以 W2 `98644f4` 重做 W0，重新采集基线、复核预置项、五轨审阅、分级分派。仅文档和本地证据。新 P0 即停。 |
| W2.2 | 完整重走 T1.1–T1.3，核对会话、下载、出站、更新链和本轮安全发现。按 W1 原标准复测，重查信源探针与实窗偏差。 |
| W2.3 | 在 W2.2 提交后完整重走 T2.1–T2.6，处理本轮数据与并发发现，复测 MCP/CLI、SQLite、设置、代理、稳定性和同步。保留 B-06 的 W6 评估要求。 |

2026-12-20 W2.2 追加确认：修复默认拒绝下载影响的全部桌面导出。应用生成的文件走原生保存对话框，成功落盘后才报成功，取消不报成功，网页下载保持默认拒绝。保留既有 IPC 通道、浏览器与移动端行为。

W2.1 已完成。W2.2 已执行，信源全表与签名未达标。[验收账本](acceptance.md) 21-A1 和桌面导出回归已在 W2.2 修复，21-B1、21-C1、21-C2 已在 W2.3 修复（B-06 仍留 W6 复评），21-D1、21-E1 进入 W3。W2.3 完成后才能进入 W3。W3–W6 编号及原验收标准保留。

## W3 · 前端 / 移动 / Android（已完成，2026-12-20，本地提交；实测与偏差见[验收账本](acceptance.md) W3 节）

本波内容以 W0 台账为准，新增条目全部纳入（D-04 至 D-16）：

- 前端：`ShortcutRecorder` 保存按钮失败后永久 loading（D-04）；`DailyBriefingModal` 异步卸载让位/拒绝捕获（D-05）；`RumorDeskWorkspace`、`ReadingHistoryPane`、`ReadingStatsCard`、`SourceQualityPanel`、`use-article-highlights` 请求序号/取消/卸载守卫（D-06/D-07/D-08）。
- a11y：`RuleEditorModal`、`WebhookChannelModal`、`WebWatchPickerModal`、`SourceConnectivityDialog`、`AudioQueueDrawer` 补齐焦点陷阱、Escape 关闭与焦点还原（D-12）；检查器扩到 W1 提示与 W2 通知。
- 移动端：`MobileRumorDeskView`、`MobileCommentsPanel`、`MobileDossierView`、`MobileAudioQueueSheet`、`MobileLanTransferSheet` 的 `void` 未捕获拒绝与异步竞态（D-09/D-10/D-11）。
- Android：`GlassNewsMediaService.onStartCommand` 的 `startForeground` 异常与无效状态路径（D-14）；`GlassNewsShareTargetPlugin.dispatchIntent` 判空与保护（D-15）；共享插件线程阻塞评估（D-16，P3 登记）。
- 压低 React Doctor 警告：目标 **≤ 40 不增、争取 ≤ 30**，修 `topic-store.ts:192` 循环内 await、`scoring.ts:406` 循环内数组查找（RD-01）；0 errors / 0 security / 0 accessibility 不退化。

**验收**：`verify:i18n` 0 漏译；首屏 JS ≤ 819,200 B；`test:e2e` 13/13、`test:e2e:mobile` 17/17；视觉矩阵 40/40；行数门禁通过；`build-android-debug.ps1 -RunTests` 通过并精确 7 权限。

**实测（2026-12-20）**：D-04–D-15、21-D1、21-E1、RD-01 已落地，D-16 按 P3 仅入账；React Doctor 38 条警告（≤ 40 不增，「争取 ≤ 30」记 `WARN_NOT_MET`；0 errors / 0 security / 0 accessibility，官方分 `NOT_RUN`）；R27 定向 17 文件 / 85 用例与全量 1570 通过、`verify:i18n` 471 文件 0 漏译、行数 26 项、桌面 E2E 13/13、移动 E2E 17/17、视觉矩阵 40/40、移动 A1–A5 23/26/35/36/237、首屏 503,782 B、Android 合并清单与 aapt2 精确 7 权限且 JVM 13 类 / 60 用例全通过。信源/评论探针与人工键盘走查留 W6，详见[验收账本](acceptance.md) W3 节。

---

## W4 · 测试、CI 与依赖（Q-01、P-01 P1；E-02/E-03 P1；E-04/E-05 P2；CI-02/N-01/T-01/E-07/E-08）

### T4.1 计时测试拆分（Q-01，P1）

- `vitest.config.ts`：默认 `maxWorkers: 2`；新增 project `perf-serial`（`maxWorkers: 1`，`fileParallelism: false`），把 r9/r11/r20 的计时敏感用例迁入（**断言与阈值逐字不变**，只改文件归属或 project 归属）。
- 新增契约测试 `tests/r27/perf-assertions-locked.test.ts`：对迁移前后被锁定的断言文本做哈希，防止被删改。
- 新增脚本 `pnpm test:perf`。
- **验收**：连续 3 次默认 `pnpm test` 全绿；`pnpm test:perf` 通过；阈值哈希契约通过。

### T4.2 CI 补全（Q-01 P1；E-02/E-03 P1；E-04/E-05 P2；CI-02 P3）

- `ci.yml` 增加：`verify:r17`–`r22`、R26 基准单测、`verify:mobile:a1`–`a5`、`test:perf`、`check-redline-coverage`、`check-markdown-links`、`audit:prod`；E2E（Windows，`GLASSNEWS_DISABLE_TRAY=1`）与移动构建任务（Node 24）。
- `android-debug.yml`：权限校验改为精确 **7 项**（含 `ACCESS_LOCAL_NETWORK` 仅按需申请说明与禁止项清单核对）、补 `verify:mobile:a5`、显式 `pnpm` 版本或 `packageManager`，Node 24（E-02/E-03/E-04）。
- 新增 `workflow_dispatch` 的基准任务运行 9 个 `GLASSNEWS_R1x_BENCHMARK=1` 用例（**不设定时任务**；T-01）。
- 所有 `uses:` 固定到提交 SHA 并保留注释标签；无网络核对 SHA 时记 `NOT_RUN`，不得编造（CI-02）。CI 仅配置、未推送、未触发，如实记账。

### T4.3 审计与构建链（P-01，P2）

- 新增 `scripts/audit-prod.mjs` 与 `pnpm audit:prod`：强制 `--registry https://registry.npmjs.org`；失败码区分"端点不可用"与"发现漏洞"。
- 尝试升级 `electron-builder` 到修复 `tar/glob/minimatch` 的版本；`pnpm exec electron-builder --win --dir --config.directories.output=<临时目录>` 与 Linux `--dir` 校验配置不坠；失败回退 `package.json`/`pnpm-lock.yaml` 并记 `WARN_NOT_MET`。**不生成** `release/r27/`，不发布。
- 运行 `pnpm audit:prod`：生产 0；全量条数前后对比写入台账。
- **验收**：回退或升级二选一，台账有证据；`pnpm build`、`package:win:dir`（临时目录）通过后清理临时目录。

### T4.4 引擎与版本前置检查（N-01，P3→顺手）

- 新增 `scripts/check-node-version.mjs`，`mobile:sync`/`build:mobile:release` 前置：Node < 24 时明确报错并退出。`engines` 不变。`mobile:sync` 使用本地 `pnpm exec cap` 避免解析回退网络。

### T4.5 缺测试与未挂载脚本登记（E-07/E-08，P3）

- 台账登记高风险无直接测试模块清单与未挂载脚本清单；W6 前优先补 `storage-protection.ts`、`search-rebuild.ts`、`backup-import-r16-r20.ts` 的基础回归（如时间允许）。

---

## W5 · P2 清零与 P3 登记

- **S-03 回环 MCP**：`loopback-server.ts` 增 `Host` 白名单（`127.0.0.1:<port>`、`localhost:<port>`）、鉴权失败限速（滑动窗口，超限 429 并短延迟）、500 改通用文案（详情只进日志）。`/health` 保持不变。测试覆盖 Host 伪造、限速、错误体不含 `error.message`；R14/R20 既有回环用例零改动通过。
- **S-04 IPC 发送方校验**：新增 `electron/ipc/trusted-sender.ts`，在 `registerAllIpcHandlers` 入口一次性包装 `ipcMain.handle/on`，校验 `event.senderFrame` 属于主窗口/捕获窗口且 URL 为本应用来源；**通道名与各 handler 签名不变**。`reader-web` 视图的内容不得调用 IPC。测试：伪造 sender 被拒；`stability:state` 的 `sendSync` 路径不受影响；实窗串行回归。
- **B-02**：把表名/列名拼接处改为常量允许列表并加断言（`ensureColumn`、`github-storage`、`storage-maintenance`、`storage-stats`、`r23-curation`、`backup-mobile-subset`）。
- **P3 只入账**（除非顺路）：RD-01 余量、T-01 的 22 个 skip 结论（9 基准门控 + 11 Linux + 1 LAN + 1 动态环境）、CI-02 无网络核对遗留、B-07 至 B-13、A-06 至 A-11、C-07/C-09、E-07/E-08（W3 的 D-08/D-11/D-15/D-16 已随 W3 登记）。

---

## W6 · 全量门禁与收口

按 R26 W6 清单全量重跑并保存日志到 `artifacts/r27/logs/w6/`：`pnpm typecheck`、`pnpm build`、`pnpm mobile:sync`（Node 24）、行数门禁、红线守恒、Markdown 链接、`verify:i18n`、`verify:skill-sync`、`pnpm test`（默认并发 3 次）+ `pnpm test:perf`、`verify:r17`–`r25`、`verify:mobile:a1`–`a5`、`verify:r18:quality`、`verify:r24:quality`、R26 基准、`probe:sources --json`（244/244）、`probe:comments`（12/12）、`test:e2e` 13/13、`test:e2e:mobile` 17/17、视觉矩阵 40/40、串行实窗 `verify:r7`→`r9`→`r10`→`verify:r25:shell`、`build-android-debug.ps1 -RunTests`、React Doctor 本地（`--no-telemetry --no-supply-chain --no-score`）、`pnpm audit:prod`、`node scripts/check-license-notes`（如新增）。

**最终卫生**：`liquid-glass` 0 diff；`plans/` 顶层 2 份；`release/r16..r25` 顶层 64 文件哈希零变动；冻结语料哈希未变；`social-preview.miora` 原样；零 push/tag/Release；无 `release/r27/`；schema 23 / Backup v4 / MCP 51-9-7 / 7 权限不变；`src/core/` 与 `src/mobile/` 0 Node/Electron 导入。

---

## 优先级与责任范围汇总

| ID | 优先级 | 波次 | 责任范围（主要文件/模块） | 验收摘要 |
| --- | --- | --- | --- | --- |
| S-01 | P1 | W1 | `electron/session-permissions.ts`(新)、`reader-webview.ts`、i18n | 权限默认拒绝、下载取消、实窗核对 |
| S-02 | P1 | W1 | `electron/backend/dns-guard.ts`(新)、`net-client.ts` | 假 resolver 全覆盖；探针 244/244、12/12 不退化 |
| U-01 | P1 | W1 | `updater-service.ts`、文档 | 选项被测试锁定；签名缺口入风险账本 |
| A-01 | P1 | W1 | `capture-ipc.ts`、`ecosystem-ipc.ts`、导出器 | 渲染进程不能任意路径写文件 |
| A-02–A-05 | P2 | W1 | `http-fetch.ts`、`webhook-dispatcher.ts`、`smtp-client.ts`、`byok-provider-pure.ts`、`translation-llm.ts` | 重定向/体积/SMTP 连接/端点校验 |
| M-01 | P1 | W2 | `electron/mcp/core-service.ts` | 6 场景错误语义；51/9/7 不变 |
| B-03 | P1 | W2 | `mcp/core-service.ts`、`topic-curation.ts` | 写连接 FK 开启、无孤儿子行 |
| C-03/C-04 | P1 | W2 | `backend-ipc.ts`、`schedule-engine.ts`、`background-sync.ts` | 同步互斥与晨报去重竞态修复 |
| D-02/D-03 | P2 | W2 | `backend/database.ts` | 一致库无写入；启动耗时不增 |
| B-04–B-06 | P2 | W2 | `rumor-engine.ts`、`entity-profile.ts`、`search-index*` | N+1 与 FTS 全表扫描 |
| C-01/C-02/E-01/L-01 | P2 | W2 | `settings-service.ts`、`reader-webview.ts`、`net-client.ts`、`logger.ts` | 备份滚动 5 份+事件通知；代理 fail-closed；3 次未捕获→安全模式 |
| C-05/C-06/C-08/C-10/C-11/C-12 | P2 | W2 | `local-sync-engine.ts`、`recluster.ts`、`main.ts`、`mcp/` | 互斥/清理/空 catch/路径脱敏 |
| Q-01 | P1 | W4 | `vitest.config.ts`、`ci.yml` | 3 次默认全绿；阈值哈希锁定；CI 补全 |
| E-02/E-03 | P1 | W4 | `.github/workflows/android-debug.yml` | 7 权限校验、Node 24、pnpm 版本 |
| P-01 | P2 | W4 | `scripts/audit-prod.mjs`、`electron-builder` | audit:prod 可跑；升级或如实回退 |
| E-04/E-05 | P2 | W4 | `ci.yml`、Android 工作流与发布脚本 | 口径一致、缺门禁补齐 |
| S-03/S-04 | P2 | W5 | `loopback-server.ts`、`ipc/trusted-sender.ts` | 伪造 Host/sender 被拒；既有用例零改 |
| B-02 | P3→P2 | W5 | 6 处 SQL 拼接 | 允许列表 + 断言 |
| D-04–D-14 | P2 | W3 | 前端组件/移动视图/Android 原生 | 清理、竞态、a11y、FGS 异常路径 |
| RD-01、T-01、CI-02、N-01、B-07–B-13、A-06–A-11、C-07/C-09、D-15/D-16、E-07/E-08 | P3 | W3/W4/W5 | 见台账 | 入账；N-01 顺手加版本检查 |

## 需要确认的点

> [!WARNING]
> - **E-01 采用 fail-closed**（代理配置失败就不开网页并提示重试），而不是回退直连。这与 R14"仅传输故障可单次换路"并不冲突，但会改变失败时的体验。
> - **S-02 有 TOCTOU 残余风险**：Electron `net.fetch` 无法钉 IP，已写进 ADR，不能宣称"彻底防住 DNS rebinding"。
> - **U-01 不做签名**：这是 `WARN_NOT_MET`（风险接受），不是修复完成。
> - W0 补审**未发现新 P0**（新 P1 6 条、新 P2 24 条已并入 W1–W4/W5）；若后续波次出现与冻结契约冲突，按硬停止条件停下汇报。
