# GlassNews 阶段总归档 · R12–R27 / 移动 A1–A5

这里是历史索引，不是当前指令。现行进度见 [CURRENT](../CURRENT.md)，产品与验收底线见 [SPEC](../SPEC.md)，更早的里程碑见 [R0–R11](HISTORY_R0_R11.md)。R28 收拢前的逐波原账本仍可用 `git show 582673cbb37aaedafa3c29f3e9750ea3255201ad:plans/CURRENT.md` 找回。下面的通过数字只代表当时、对应构建和环境，不当作 v0.1.1 的发布凭证。

## 桌面里程碑

| 阶段 | 交付和主要边界 | 原始依据 |
| --- | --- | --- |
| R12 | v0.1.0 发布前精修：Windows AUMID 与 Portable 恢复、搜索及捕获不受第一屏分页限制、同步/关注/阅读与打包维护。这里是发布前收口，不是发布本身。 | [路线与验收](../../docs/roadmap.md)，收口 `b86f275` |
| R13 | 上线 v0.1.0 Windows 公测；GitHub 更新源、双语门面、下载资产与项目治理入口落地。保留原标签与完整历史。 | [v0.1.0 更新记录](../../CHANGELOG.md)，发布记账 `3566f9f` |
| R14 | 打包/签名准备、四语界面与网页原貌双语，Agent Skill 与 CLI/MCP 能力对齐。开发态未以签名准备代替真实签名或正式发布。 | [R14 红线](../../docs/redlines/r14.md) · [签名文档](../../docs/CODE_SIGNING.md) |
| R15 | 暖炭夜间纸面、热点双态、If-Then 与可选源包；生命周期、四语与 MCP 扩展沿用本地数据和凭据边界。 | [R15 红线](../../docs/redlines/r15.md) |
| R16 | 阅读回访、记录与继续阅读等闭环，保留真实数据及不把轨迹放进可分享备份的区别。 | [R16 验收](../../docs/design/r16/acceptance.md) |
| R17 | 每日头版、重要变化和历史快照；冻结同题质量语料，不用看过的留出数据调参。 | [R17 验收](../../docs/design/r17/acceptance.md) |
| R18 | 信息溯源、证据片段与风声观察室；区分事实、传闻状态及本地人工覆写。 | [R18 验收](../../docs/design/r18/acceptance.md) |
| R19 | 创作者工作台、选题单、引用/图卡与导出；可选 AI 输出必须回指真实来源。 | [R19 验收](../../docs/design/r19/acceptance.md) |
| R20 | 精读及多标签阅读、听读、副驾驶、网页监测/Search Watch；不把读新闻的核心链路绑到 Key。 | [R20 验收](../../docs/design/r20/acceptance.md) |
| R21 | Local-First 互联与同步、大报出版、播客与统计、聚类双轨；离线/协议信息各自记录。 | [R21 验收](../../docs/design/r21/acceptance.md) |
| R22 | 置顶/回位、键盘速览、双轨源包与 99 条报刊目录；12 路公开外部评论，不碰登录墙，空/失效据实显示。 | [R22 验收](../../docs/design/r22/acceptance.md) |
| R23 | 深链、快捕和工作台的真实闭环，主体精修与工程预算；定向基准可重建，并非输入数据源。 | [R23 验收](../../docs/design/r23/acceptance.md) |
| R24 | 启动自愈与迁移前快照、SQLite v23/Backup v4、跨语同题、焦点/动效与辅助检查。历史基线凭据仍在 Git，不用旧安装包证明新版本。 | [R24 验收](../../docs/design/r24/acceptance.md) · [基线出处](../../docs/design/r24/spec-handoff.md) |
| R25 | Windows HWND、签名未就绪时的发布边界、受控打包与硬件演练。实验聚类与稳定产品分开；稳定源码 `ebd2cb9`，拆分 `91f514f`，本地结果 `c17fed5`。 | [R25 验收](../../docs/design/r25/acceptance.md) |
| R26 | 瘦身和核心入口收拢、信源质量、可选向量重排与跨语改良；落地 R26 专用基准，不能拿该基准代替冻结 600 对或盲测。 | [R26 验收](../../docs/design/r26/acceptance.md) |
| R27 | 五轨补审与修复；设置落盘顺序、首次同步本地已入库热点的迟显、窗口收口。W4 `772b963`，W5 `c6bfd85`，终版 `897fec4`。 | [R27 验收](../../docs/design/r27/acceptance.md) |
| R29 | 本地收口 `1e2a0a7`，6 次本地提交、零发布。核心文档同口径减 80.48%；真实旧 v13→v24、B-06 十万条 FTS 路径；25 条痛点有分层证据，Windows E2E 26/26、视觉 40/40、单测 1716/22 跳过。原仓 Doctor 历史检具另列，干净源码 37 纯维护、无错误；不代表其它平台已测或发布。 | [R29 验收](../../docs/design/r29/acceptance.md) |
| R30 | 本地收口 `942a5d2`，W0–W6 七次本地提交、零发布。Windows 纸面右键、安全拖放、托盘与任务栏入口，可撤销的个人规则，深视图与跨日续读，同步软时限与信源健康面板，数据库与局域网底座维护。单测 1886 过/23 跳过，E2E 34/34、视觉 40/40、R7 8/8、R9 8/8、R10 14/14，125%/150% 五视图通过；干净源码 Doctor 桌面 1/移动 7。公网信源两轮 238/244、242/244 与原仓 Doctor 记 `WARN_NOT_MET`；系统级 DPI、实体外设、实网 LAN 与真实付费模型 `NOT_RUN`。 | [R30 验收](../../docs/design/r30/acceptance.md) |

## 移动伴侣版本

| 阶段 | 里程碑 | 原始依据 |
| --- | --- | --- |
| A1 | 纯 TS 核心与 Android Capacitor 的 4 Tab 阅读闭环；本地存储与桌面环境隔离。 | [A1 验收](../../docs/design/mobile-a1/acceptance.md) |
| A2 | 外部公开热议、WebDAV、原生 TTS/播客、Vault 与移动质感。 | [A2 验收](../../docs/design/mobile-a2/acceptance.md) |
| A3 | 晨报统计、BYOK 选题单/情报、生态订阅、平板/折叠屏适配、SQLite v3、原生媒体/快捷方式。 | [A3 验收](../../docs/design/mobile-a3/acceptance.md) |
| A4 | SQLite v4、智能频道与 If-Then、后台摘要、局域网配对与 `.gnxfer`、离线缓存和小组件；当时未覆盖的真机项目不能靠模拟器补名。 | [A4 验收](../../docs/design/mobile-a4/acceptance.md) |
| A5 | 双端合并与兼容；只对明确前台 LAN 操作按需请求第 7 项权限，离线 Android 的未签名候选与签名/实机分开。移动 `51a7213` 已普通合入桌面 `main` 的 `4cb4549`；留痕以原验收为准。 | [A5 验收](../../docs/design/mobile-a5/acceptance.md) · [发布交接](../../docs/design/mobile-a5/release-handoff.md) |

## 带入 R28 的未关闭事项

- R27 B-06：FTS 以文档 ID 删除仍有扫描，不改 schema 假装消除；P-01：开发/打包链审计 25 项（生产依赖审计为 0）；React Doctor 本地 38 条维护提示、26 条 P3。详见 [原实测](../../docs/design/r27/acceptance.md)。
- 历史打包态、模拟器、浏览器实测、Debug APK、真实设备与签名 Release 是不同证据。R25 试验模型未成为稳定版默认，R27 的本地绿灯也不等于远端 CI 或发行。
- 与产品独立的 [开发工具轨](../../tooling/agents/README.md) 前测基线 `200bfd4`，历史实验不计入产品波次，不修改其回归阈值。

---

## R24–R27 开发态历史补充（逐字迁自 AGENTS.md，2026-12-21 R29 W0）

> 以下为历史阶段约束与记录，不是 R29 授权或实测回执；链接已按归档位置改写相对路径。

## R24 延续约束（SQLite v23，Backup v4）

1. **自愈不静默改数据**：任何从快照/备份恢复必须经用户确认并先留当前库副本；安全模式只关停功能、不删任何数据。
2. **稳定性数据隔离**：`stability_events` / `health_snapshots` 不进 Backup v4、不进 MCP 输出；诊断包经硬脱敏，不含路径、Token、Cookie。
3. **跨语零作弊**：冻结 600 对集只读；holdout 不参与调参；词典静态离线、运行时零外发标题；未达标如实 `WARN_NOT_MET`；`zh-zh`/`en-en` 路径不得退化。
4. **a11y 与光学护栏**：检查器零新增依赖；`liquid-glass/` 零改动；`[data-glass-host] ≤ 8`、静止/移鼠 WebGL2 绘制 = 0；新样式全入 `@layer gn-components`；不引入纯黑/霓虹/发光边框。
5. **429 不换通路**：沿用 R14；退避只影响频率，不改路由、不改用户已保存代理模式。
6. **门面行数与零发布**：`main.ts ≤350`；零 push/tag/Release；`plans/` 顶层 2 份；MCP 保持 **51 Tools / 9 Resources / 7 Prompts**（本阶段不新增 MCP 工具，避免 skill-sync 抖动）。

## R25 开发态补充（Windows 桌面精修，严格零发布）

1. 开工读[锁定计划](../../docs/design/r25/implementation-plan.md)、[D1–D13 与波次](../../docs/design/r25/spec-handoff.md)及[用户确认的稳定版范围](../../docs/adr/r25-windows-stability-scope.md)。先记账后改代码；只在本地 main 分波提交。
2. R14–R23 归档和 COVERAGE 对应既有行逐字保持不变，守恒门禁以基线 51229c8 校验；R24 的自愈、备份、光学、离线跨语与数据边界继续适用。
3. Windows 快捷方式只操作确属本应用的目标，自动测试隔离；所有实窗验证串行。故障演练不改真实用户库，不用物理满盘或系统断网冒充受控注入。
4. R25 生产沿用 R24 跨语逻辑和原门禁，保留冻结集、R24 数据和测试断言。仅实验可用开发集调参；已审计留出集永远不作为调参输入或重跑对象。实验对稳定版生产门禁为 NOT_APPLICABLE；未实测记 NOT_RUN，不能记 PASS。
5. 保留 SQLite v23、Backup v4、MCP 51/9/7；主入口不超过 350 行。签名、发布、改远端、改设置结构和新增 MCP 工具均不在本轮范围。

## R26 开发态补充（架构瘦身 · 信源体检 · 聚类精度调优，严格零发布）

1. 开工先读[R26 简报](../../docs/design/r26/brief.md)、[交接](../../docs/design/r26/spec-handoff.md)、[实施计划](../../docs/design/r26/implementation-plan.md)、[验收账本](../../docs/design/r26/acceptance.md)与两篇 ADR（[核心合拢与瘦身](../../docs/adr/r26-core-unification-and-slimming.md)、[信源体检与聚类调优](../../docs/adr/r26-source-health-and-clustering-tuning.md)）。先改账本再动代码；按 W0 → W6 在本地 `main` 分波提交（Author `Lucy77m`），每波先通过 `pnpm typecheck` 与定向验收；严格零发布（不 push、不打 tag、不建 Release），不生成 `release/r26/` 桌面安装包。
2. 双端边界与瘦身：聚类内核合拢至 `src/core/clustering/`，`xlingual-engine.ts` 词典依赖注入、未注入返回 `null`；`electron/backend/clustering.ts` 与 `clustering-xlingual.ts` 仅作极薄桌面装配与兼容导出；删除 `src/core/clustering-r22/` 并更新 `src/core/sources-bridge.ts`；十大桌面巨文件拆瘦并保留原路径兼容导出；Schema 归并 `electron/backend/migrations/`、IPC 按域归并并拆瘦 `mcp-ipc.ts`，100% 既有 IPC 通道名不变；`src/components/liquid-glass/` 零改动；`release/r16..r25/`、本地 `backup/*` 分支、`D:/GlassNews-mobile` 及其残留 worktree、`docs/assets/social-preview.miora` 严禁改动或删除。
3. 本地 React Doctor 警告压至 ≤ 40（0 errors / 0 security / 0 accessibility），一律加 `--no-telemetry --no-supply-chain --no-score`，官方分记 `NOT_RUN`；扩展 `scripts/check-core-line-limits.mjs` 棘轮覆盖 10 个拆瘦文件与 2 个移动入口。
4. 信源体检与运行时健康：升级离线探针与真实 ID 评论探针；先修解析器（`nikkei-asia` / `meituan-tech` / `dir-kr-hani` 等 `parseableTime=0`）；两轮确认结构性坏源或 >90 天僵尸源只做 1:1 同层/同语/同分类公开源替换，守住默认纯国内 27 源 / 全球 56 源、11 套源包、99 条目录、12 路评论源，实网 100% 通过后再重锁 `tests/fixtures/sources-probe.json`；运行时修复 `source-quality.ts` 的 `error_kind` 列名与 `SourceHealthCheckupPanel.tsx` 的 `sources.networkMode === 'global'`，新增健康字段均为向后兼容可选字段，不升 SQLite v23，0 新增 `[data-glass-host]`，四语同步。
5. 聚类调优与防过拟合防火墙：严禁偷看、打印或分析冻结 600 对 validation（`tests/fixtures/r17-corpus/aggregation-pairs.json`）、R24 holdout 70 对（`tests/fixtures/r24-xlingual/`）及 R25 已封存 176/204 留出集的逐对错例；仅允许使用 r17 tuning（128 对）、r24 dev（163 对）、r25 dev（178 对）与通用 IR/NLP 原理迭代；硬不退化基线为冻结 600 对整体 ≥ P 0.8883 / R 0.7952（`zh-zh`、`en-zh` 均 1.00/1.00，`en-en ≥ 0.8844/0.7887`）、R24 70 留出 ≥ P 0.9000 / R 0.3000、R16 300 派生与 R18 315 变化对全绿，未达旧 97%/90% 门槛如实记 `WARN_NOT_MET`。Embedding 重排默认 `enabled: false`，仅显式启用时对灰区 [0.14, 0.36) 触发，读写 `text_embeddings_cache`，8s 超时或异常静默回退词法分，单次同步调用配额上限，单测全程 Mock，严守 Zero-AI First；新增独立 R26 端到端聚题基准（四向零重叠并 SHA256 锁）。
6. 保持 SQLite v23、Backup v4、MCP 51/9/7、`SettingsV1` 仅可选兼容扩展、Android 精确 7 权限、`src/core/` 与 `src/mobile/` 0 处 Node/Electron 导入、`src/components/liquid-glass/` 零 diff、同视口 `[data-glass-host] ≤ 8` 与静止/移鼠 WebGL2 绘制 0；新增 CSS 全部落入 `@layer gn-components`。
7. 硬停止条件（立即停止并汇报，禁止猜测或降标绕过）：实网双轮探针发现多个默认源（含全球源）因本机代理/网络环境大面积超时而无法判定真坏源；任何聚类改动导致 R24 70 留出或冻结 600 任一子项退化且 2 轮通用 IR 修正无法消解；移动端首包 JS 逼近或超出 550 KB 安全线，或 Android 权限清单出现第 8 项权限。

## R27 开发态补充（彻底审阅修复 · 严格零发布）

2026-12-20 W2.2 追加确认：修复默认拒绝下载影响的全部桌面导出。应用生成的文件走原生保存对话框，成功落盘后才报成功，取消不报成功，网页下载保持默认拒绝。保留既有 IPC 通道、浏览器与移动端行为。

2026-12-20 追加顺序为 W2 → W2.1（重做 W0，五轨只读补审与立账）→ W2.2（重走 W1 安全修复与验收）→ W2.3（重走 W2 数据层、MCP/CLI、设置与并发修复及验收）→ W3。每波单独验收与本地提交，原 W0–W2 记录保留。

1. 开工先读[R27 简报](../../docs/design/r27/brief.md)、[交接](../../docs/design/r27/spec-handoff.md)、[实施计划](../../docs/design/r27/implementation-plan.md)、[验收账本](../../docs/design/r27/acceptance.md)。先改账本再动代码；按 W0 → W6 在本地 `main` 分波提交（Author `Lucy77m`），每波先 `pnpm typecheck` 与该波定向测试通过；严格零发布（不 push、不打 tag、不建 Release），不生成 `release/r27/`。
2. W0 已完成：5 轨补审立账（预置 18 条实锤 + 新发现 51 条：0 P0 / 11 P1 / 32 P2 / 26 P3，未发现新 P0）；基线快照 `artifacts/r27/w0-baseline.json`（typecheck 退出 0；`pnpm test --maxWorkers=2` 229 文件 / 1485 用例通过 / 22 跳过；React Doctor 40 条警告 0 errors/security/a11y；官方源 audit 生产 0、全量 25 条；桌面入口 1,237,279 B；移动首屏 502,699 B；`release/r16..r25` 64 文件哈希全部 OK）。
3. 冻结契约：SQLite v23、Backup v4、MCP 51/9/7、既有 IPC 通道名不变、`SettingsV1` 仅带默认值可选扩展、Android 精确 7 权限、`src/core/` 与 `src/mobile/` 零 Node/Electron 导入、移动首屏 JS ≤ 819,200 B、`src/components/liquid-glass/` 零 diff、`[data-glass-host] ≤ 8` 与静止/移鼠 WebGL2 绘制 0；`release/r16..r25/` 哈希零变动、`plans/` 顶层 2 份、`docs/assets/social-preview.miora` 原样未跟踪、不改 `D:/GlassNews-mobile` 与本地 `backup/*` 分支；冻结 600 对 / R24 holdout 70 对 / R25 封存集不偷看不打印不调参。
4. 关键决策：SSRF 解析后只拦环回/链路本地/元数据/未指定地址及其 IPv4-mapped 形式，不拦 RFC1918/`100.64/10`/`198.18/15`，DNS 失败交给 fetch，代理路径不本地解析，loopback 显式豁免，TOCTOU 残余风险入 ADR；会话权限默认拒绝仅放行 `fullscreen` 与 `clipboard-sanitized-write`，下载默认取消（`defaultSession`、`persist:reader-web`、捕获窗口都装）；不引入代码签名，更新链加固并用测试锁定，无签名验证记 `WARN_NOT_MET`（风险接受）；读者代理失败 fail-closed；MCP/CLI 只读打开并返回 `DB_BUSY`/`DB_UNAVAILABLE`/`SCHEMA_NEWER_THAN_SUPPORTED`；计时测试阈值一字不改，`vitest` 默认 `maxWorkers=2` + 独立 `perf-serial` project。
5. 行数与验收护栏不放宽：`electron/main.ts ≤ 350`、`electron/backend-service.ts ≤ 250`、`src/app/App.tsx ≤ 450`、`ArticleReaderPane.tsx ≤ 500`、`SourcesSection.tsx ≤ 420`、`SwarmView.tsx ≤ 380`、移动 `MobileApp.tsx ≤ 350`、`MobileReaderView.tsx ≤ 450`；React Doctor 一律加 `--no-telemetry --no-supply-chain --no-score`，官方分 `NOT_RUN`；未实测项记 `NOT_RUN`，未达标如实 `WARN_NOT_MET`，不得写成已完成。
6. W0 由基准提交 `1fc25bf` 立账；W1 起按台账执行（A-01 与出站加固并入 W1；B-03/C-03/C-04 并入 W2；D-04 至 D-16 并入 W3；E-02/E-03/E-04 并入 W4；P3 只入账）。
7. W1 安全 P1 已完成（2026-12-20，本地提交）：`electron/session-permissions.ts` 默认拒绝权限/下载并接入 defaultSession、`persist:reader-web`、捕获窗口；`electron/backend/dns-guard.ts` 解析后窄口径 SSRF 复核接入 `net-client.ts` 咽喉与逐跳手动重定向；两处 PDF 导出忽略渲染层路径；Webhook/SMTP/BYOK 出站加固；更新链三端 `autoDownload=false`/`autoInstallOnAppQuit=false`/`allowDowngrade=false` 并以测试锁定，无签名验证记 `WARN_NOT_MET`（[CODE_SIGNING.md](../../docs/CODE_SIGNING.md) §7、[ADR](../../docs/adr/r27-dns-guard-and-session-policy.md)）。实测：新单测 29/29、全量受控 1514 通过、`verify:i18n`、`pnpm build`、`probe:comments` 12/12、`verify:r10` 14/14；`probe:sources` 240/244 与 239/244 未达 244（站点超时/外部 HTML，非守卫拦截）、`verify:r7` 3/4（慢网络同步时序）与人工核对 `NOT_RUN` 均如实登记于 R27 验收账本，W6 复跑。
8. W2 数据层/MCP/设置/并发已完成（2026-12-20，本地提交）：MCP 读工具只读打开并返回 `Result` 明确错误（`DB_BUSY`/`DB_UNAVAILABLE`/`SCHEMA_NEWER_THAN_SUPPORTED`，写工具开启外键级联，出口脱敏本机路径）；`database.ts` 单次版本读取、`topics` 仅更新不一致行（一致库零写入）与 WAL 安全 PRAGMA，`rumor-engine.ts`/`entity-profile.ts` 去 N+1（B-06 FTS `doc_id` 扫描按边界记 `WARN_NOT_MET` 转 W6）；设置损坏 5 份滚动备份 + `settings-corrupt` 事件 + 单次通知（`stability_events.kind` CHECK 幂等兼容扩展，schema 仍 v23）；阅读/后端/更新器代理成功后才写缓存并重试一次、读者失败 `proxy-failed` fail-closed；未捕获异常计入 5 分钟 ≥3 次安全模式断路器；`sync-coordinator.ts` 统一全量/本地/重聚类互斥，定时晨报/周报原子占位去重，`shutdown.ts`/`graceful-quit.ts` 等待 MCP 关闭并销毁捕获窗与离屏导出窗，空 catch/启动失败补诊断。实测：新单测 24 个全绿、全量受控 241 文件 1538 通过 / 22 跳过、`pnpm typecheck`、`pnpm build`、`verify:skill-sync` 51/9/7、`verify:i18n`、行数门禁、R24 备份往返 18 用例 PASS；实窗退出与 reader 提示 `NOT_RUN` 留 W6。详见 R27 验收账本 W2 节。
