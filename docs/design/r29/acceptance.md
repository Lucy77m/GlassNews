# Stage R29 验收账本

**当前状态：W0（文档瘦身与立账）、W1（SQLite v24 与判定引擎）与 W2（状态诚实度与可解释性）完成并本地提交；W3 已完成（P-16 至 P-21：组件、SQLite 与移动构建通过；专项 Windows 实窗留 W5）；W4 完成（19 套 178/178、双工程类型/移动构建）；W5 全套与 Windows 实窗尚未执行（`NOT_RUN`）。** 起点为本地 `main` 的 `9aa11a8`（R28 v0.1.1 发布文档收口）；本阶段严格零发布（不 push / 不打 tag / 不建 Release / 不打包 `release/r29/`）。

## W0 文档瘦身实测（2026-12-21，基线 `9aa11a8`）

| W0 项目 | 证据 | 实际结果 |
| --- | --- | --- |
| 起点与范围 | `git status --short`、`git branch --show-current` | 分支 `main`，HEAD `9aa11a8`；仅受保护未跟踪 `docs/assets/social-preview.miora`；W0 只改文档，不动业务源码/依赖/冻结语料 |
| `AGENTS.md` 体积 | `wc -c AGENTS.md` | 41,394 B → **8,186 B**（≤10 KB，目标 6–8 KB）；保留冷启动 3 文件、10 条硬红线（同步 SQLite v24 目标与严格零发布）、高频命令表、移动 A1–A5 冻结摘要、R29 入口、R14–R23 紧凑红线索引 |
| `plans/SPEC.md` 体积 | `wc -c plans/SPEC.md` | 70,072 B → **14,318 B**（≤18 KB，目标 10–14 KB）；保留现行规范、产品原则、技术基线（SQLite v24 目标）、移动冻结摘要、R29 门槛、核心验收样板、硬禁忌与验收纪律 |
| 历史归档迁移 | [stage-acceptance-r14-r24.md](../../archive/stage-acceptance-r14-r24.md)、[HISTORY_R12_R27.md](../../../plans/archive/HISTORY_R12_R27.md) | R14–R24 逐阶段验收样板整块迁入新归档；R24–R27 历史开发态补充迁入 R12–R27 历史索引；相对链接已按归档位置改写 |
| 深度目录迁移 | [docs/INDEX.md](../../INDEX.md) | 总设计、阶段文档、Mobile A1–A5、ADR、红线与工具索引集中；`AGENTS.md` 留入口链接 |
| 顶层计划边界 | `ls plans/`、`sweep-workbench.ps1` 校验 | `plans/` 顶层严格只有 `SPEC.md` 与 `CURRENT.md` |
| `plans/CURRENT.md` | 本文件与 [CURRENT.md](../../../plans/CURRENT.md) | 已刷新为 Stage R29 W0 状态，W1–W5 标 `NOT_RUN` |
| 阶段文档与 ADR | [brief.md](brief.md)、[spec-handoff.md](spec-handoff.md)、[implementation-plan.md](implementation-plan.md)、[acceptance.md](acceptance.md)、[ADR](../../adr/r29-sqlite-v24-and-signal-precision.md) | 已写入 R29 简报/交接/实施计划/验收账本与 ADR；W0 立账完成，25 条痛点表见下 |
| 红线守恒 | `node scripts/check-redline-coverage.mjs` | PASS（10 阶段 / 58 原始条目 / 60 句；基线 `51229c8`）；`AGENTS.md` 不含 R14–R23 原始条文且 11 个归档链接齐全 |
| Markdown 链接 | `node scripts/check-markdown-links.mjs` | PASS（184 份 Markdown / 695 条相对链接 / 0 死链） |
| 工作台巡检 | `pwsh.exe -NoProfile -File sweep-workbench.ps1` | PASS（0 告警） |

> W0 只做文档与账本，未改业务代码；W1 业务与测试实测见下一节，W2–W5 的 E2E/React Doctor/实窗等全部记 `NOT_RUN`，不在此处冒称通过。

## W1 SQLite v24 与判定引擎实测（2026-12-21）

| W1 项目 | 证据 | 实际结果 |
| --- | --- | --- |
| SQLite v24 迁移 | `electron/backend/migrations/r29-schema.ts`、`database.ts`、`tests/r29/sqlite-v24-and-b06.test.ts` | 新库迁移 v24；`sources`/`topics.ai_circle_tier` 落库与存量按新分类器回填；`search_index_docs.fts_rowid` + `idx_search_index_docs_fts_rowid` 部分唯一索引；`v13–v23` 幂等升级与降级再升级哈希稳定；`pre-v24` 迁移前快照触发并滚动保留 |
| B-06 FTS 根治 | `search-documents.ts`、`search-rebuild.ts`、`storage-maintenance.ts`、`db-diagnostics.ts`、`sqlite-v24-and-b06.test.ts` | 写入/更新/saved 批量同步/增量重建/诊断重建全部同步写回 `fts_rowid`；按 `rowid` 删除；`EXPLAIN QUERY PLAN` 断言 `SEARCH ... doc_id=?`、`DELETE ... rowid` 命中 `INDEX 0:=`（对照旧 `doc_id` 删除为 `INDEX 0:` 无 `=`）、映射索引 `idx_search_index_docs_fts_rowid` |
| MCP 与备份 | `electron/mcp/core-service.ts`、`tests/r27/mcp-db-errors.test.ts`、`tests/r24-backup-roundtrip.test.ts` | `SUPPORTED_SCHEMA_VERSION=24`；schema 25 报 `SCHEMA_NEWER_THAN_SUPPORTED`；R24 备份往返 19/19 PASS（旧备份缺 `ai_circle_tier` 由恢复默认值兜底） |
| AI 圈三层与防误杀 | `src/lib/ai-circle.ts`、`source-utils.ts`、`topic-store.ts`、`workspace-filters.ts`、`tests/r29/ai-circle-precision.test.ts` | 标题主判/摘要辅助；移除孤立 `o1/o3/o4/yi` 与泛「算力」；体育源（懂球帝/虎扑）、转会比赛、游戏嘉年华、消费电子/迷你主机冲突域抑制；core/broad 分层；专题主标题或核心来源多数决定打破单源传染；默认只显示 core |
| 泛 AI 开关 | `SettingsV1.reading.aiCircleIncludeBroadMentions`、`SubfilterBar.tsx`、`usePulseRail.tsx`、`PulseView.tsx`、四语 locale | 可选字段默认 `false` 与清洗保留；AI 圈筛选栏「含泛 AI 讨论（N）」显式开关，开启后纳入 broad，N 为泛 AI 讨论计数 |
| 热度与传闻 | `category-and-heat.ts`、`rumor-pure.ts`、`LiveWireRail.tsx`、`rumor-and-entity-precision.test.ts` | 平滑饱和曲线（k=70，上限 99）拉开 1–8 源梯度且不出多条 100；辟谣线索补齐「？不实/：不实/不实/假的/并非事实」；移除「或将」并排除行业预测/分析/观点；列表层复用 `classifyRumorText`/`isUnverifiedRumorText` 同源 |
| 实体与相对时间 | `src/core/entity-extract-pure.ts`、`usePulseRail.tsx`、`EntityArchiveWorkspace.tsx`、`relative-time-pure.ts`、四语 locale | 标题提取 ≤24 字符版本号/本体词典/专名/AI 标签实体（`GPT-6.3`/`OpenAI`/`豆包` 等），不再传整句 headline；侧栏候选实体芯片与近 7 天热词；`<60s` 输出 `刚刚 / Just now / たった今 / 방금 전` |
| 定向测试 | `node node_modules/vitest/vitest.mjs run tests/r29 --maxWorkers=2` | 3 文件 / 20 用例全 PASS（AI 7、传闻与实体 7、SQLite/B-06 6） |
| 全套单测 | `node node_modules/vitest/vitest.mjs run --maxWorkers=2` | 255 passed / 4 skipped（259 文件），1622 passed / 22 skipped（1644 用例），0 failed |
| 类型检查与构建 | `tsc -p tsconfig.web.json --noEmit && tsc -p tsconfig.node.json --noEmit`；`electron-vite build` + `build-cli.mjs`；`vite build --config vite.mobile.config.ts` | 双工程类型检查 PASS；桌面构建与 CLI PASS；移动构建 PASS（`dist-mobile/assets/index-*.js` 504.60 kB，首屏预算保持）；本机 `pnpm` CLI 因 `%LOCALAPPDATA%\pnpm\config` 目录权限拒绝无法读取配置，使用等价 node 二进制执行 |
| 静态与冻结门禁 | `check-redline-coverage.mjs`、`check-markdown-links.mjs`、`check-core-line-limits.mjs`、`check-i18n-coverage.mjs`、`check-frozen-clustering-hash.mjs`、`generate-skill-docs.mjs --check`、`sweep-workbench.ps1` | 红线 10 阶段/58 条/60 句 PASS；链接 184 份/695 条 PASS；核心行数全绿；i18n 覆盖 472 文件 0 命中；冻结聚类语料哈希全绿；技能 51/9/7 同步；工作台巡检 PASS（0 告警） |
| 未在 W1 执行 | `pnpm exec vitest run`（以直接 vitest 等价执行）、E2E/视觉矩阵/React Doctor/实窗 | 按波次计划留 W5 串行验收，记 `NOT_RUN` |

> 本机 `pnpm` 命令因配置目录权限报错（`UNKNOWN: unknown error, open 'C:\Users\admin\AppData\Local\pnpm\config\config.yaml'`），W1 以 `node node_modules/typescript/bin/tsc`、`node node_modules/vitest/vitest.mjs run --maxWorkers=2`、`node node_modules/vite/bin/vite.js build --config vite.mobile.config.ts`、`node node_modules/electron-vite/bin/electron-vite.js build` 等价执行并通过；未修改任何发布/推送/打包动作。

## W2 状态诚实度与可解释性实测（2026-12-21）

| W2 项目 | 证据 | 实际结果 |
| --- | --- | --- |
| 飙升与跨平台拆解 | `src/core/report-diff-pure.ts`、`tests/r29/state-honesty.test.ts` | `isSurging` 移除 `recentPlatformCount >= 2` 分支；仅 `rankDelta >= 5` 或连续 ≥2 轮确认的新增平台跃变（`confirmedPlatformJump`）触发 `surging`；跨平台扩散独立保留在 `cross` 筛选 |
| 无数据置灰与温差隐藏 | `src/core/state-honesty-pure.ts`、`LiveWireRail.tsx`、`usePulseRail.tsx`、`TemperatureSpectrumBar.tsx`、`SettingsInspector.tsx` | 无真实跃升时禁用并置灰「飙升」并显示解锁条件提示；无中英双语同题时置灰并拦截「按温差」排序、头版/预览卡隐藏 `温差 0/100`，排序回退按热度 |
| 今天要闻动态重算 | `src/contracts/front-page.ts`、`electron/backend/front-page.ts`、`electron/ipc/front-page-ipc.ts`、`FrontPageOverview.tsx`、`PulseDetail.tsx` | `FrontPageQuery` 扩展 `lifecycleFilter`/`regionFilter`/`unreadOnly`/`subfilter`/`includeBroadAi`/`readTopicIds`；后端按六类筛选实时重算并透传 `coverage.failureReasons`；前端展示生效筛选胶囊、清除筛选，空态直报失败原因 |
| 同步分阶段进度 | `electron/backend/sync-engine.ts`、`electron/ipc/backend-ipc.ts`、`electron/preload.ts`、`src/app/hooks/useBackendSync.ts`、`Sidebar.tsx`、`PulseView.tsx` | `syncBackendAll` 广播 `start/running/done` 计数与当前源标签，经 `backend:sync-progress` 送达侧栏左下角与同步态「同步中 X/Y…」；`createSyncProgressTracker` 回调异常不阻断同步 |
| 海外 0 条失败归因 | `PulseView.tsx`、`src/core/state-honesty-pure.ts` | 全球模式下「海外」0 条且海外适配器失败时，空态直报失败数/总数、证书/代理/超时等归因计数与源错误列表，提供「检查网络与代理」「重试」「切回国内直连」三个出口 |
| 原貌网页错误码人话 | `electron/reader-webview.ts`、`ArticleReaderPane.tsx`、`src/core/state-honesty-pure.ts`、四语 `common.ts` | `ERR_CERT_*`/`ERR_TIMED_OUT`/`ERR_PROXY_*`/`ERR_CONNECTION_*`/`ERR_NAME_NOT_RESOLVED`/`proxy-failed` 归一并映射四语人话说明与排查建议，原始错误码作为次要详情保留 |
| 无声线朗读预检与防遮挡 | `src/lib/broadsheet-audio.ts`、`BroadsheetAudioBar.tsx`、`RailColumn.tsx`、`LiveWireRail.tsx`、四语 `r20.ts` | `SpeechPort.hasVoice` 启动前预检，缺声线时 `playQueue`/`startCurrent`/回退路径直接进入 `no_system_voice` 诚实错误态，不调用 `speak`，播控条显示「无法朗读」并隐藏「第 X/Y 段」，提供「切换听读引擎」入口（打开设置阅读页）；列表与 footer 应用 `var(--gn-audio-dock-offset, 0px)` 防遮挡 |
| AI 密钥预检与 5 槽位口径 | `src/core/model-slot-pure.ts`、`useDesktopWorkspace.ts`、`useDebateRunner.ts`、`DebateView.tsx`、`AnalysisUnavailable.tsx`、`SettingsInspector.tsx`、四语 `aiDesk.ts`/`settings.ts` | 非 Ollama 云端槽位未配密钥时预检阻断并禁用「开始真实研判」、高亮「前往设置 · 模型配置」；模型配置页改为 `X/5 环节就绪`（按 5 个槽位就绪数），Ollama 槽位标注「本机免密 · 需启动 Ollama」且不做端口探测 |
| 定向测试 | `node node_modules/vitest/vitest.mjs run tests/r29 --maxWorkers=2` | 4 文件 / 30 用例全 PASS（W2 新增 `state-honesty.test.ts` 10 用例） |
| 全套单测 | `node node_modules/vitest/vitest.mjs run --maxWorkers=2` | 256 passed / 4 skipped（260 文件），1632 passed / 22 skipped（1654 用例），0 failed |
| 类型检查与静态门禁 | 双工程 `tsc --noEmit`、`check-i18n-coverage.mjs`、`check-core-line-limits.mjs`、`check-markdown-links.mjs`、`check-redline-coverage.mjs`、`check-frozen-clustering-hash.mjs`、`generate-skill-docs.mjs --check`、`sweep-workbench.ps1` | 双工程类型检查 PASS；i18n 覆盖 472 文件 0 命中；核心行数全绿；链接 184 份/695 条 PASS；红线 10 阶段/58 条/60 句 PASS；冻结聚类语料哈希全绿；技能 51/9/7 同步；工作台巡检 PASS（0 告警） |
| 移动构建 | `node node_modules/vite/bin/vite.js build --config vite.mobile.config.ts` | PASS；`dist-mobile/assets/index-*.js` 504.68 kB（首屏预算 ≤ 819,200 B，保持；`src/core/` 新增模块零 Node/Electron 导入） |
| 未在 W2 执行 | `pnpm exec vitest run`（以直接 vitest 等价执行）、E2E/视觉矩阵/React Doctor/实窗 | 按波次计划留 W5 串行验收，记 `NOT_RUN` |

## W3 减法与高频交互（2026-12-21，Windows 本地）

从 `f4835cd` 接续，先更新账本后修改代码。四语欢迎条按异常、语言指导、快配互斥；两篇不同的可读文章或主动切分类/网络后收起，仅持久化布尔值，顶栏可重开。雷达、趋势、上次看完、实体档案在未积累数据时提示如何解锁，有可操作出口。
搜索合并同议题/规范化网址但保留独立入口；技术诊断只在悬浮提示。侧栏同步中仍显示真实进度，其余健康指标不把未经检测的源算正常。设置拆四项；精读/研判同源 0–100，来源互动值另标。单一盲点组件置于头版与精读共享处。
关注变化用发生时间、语义及证据去重，本机已读回执不进 Backup v4。速览默认当前类别/自订条件、全站显式切换、按不同议题计数，分类快照隔离，导出只保留一个主按钮。复盘筛选独立，全量标读含关注项、提供 5 秒精确撤销；标签普通点击替换、显式追加；频道去重计数、独立置顶、按真实内容时间排序。
门禁：`pnpm typecheck`（web/node）通过；`pnpm exec vitest run tests/r29 … --maxWorkers=2` 连同关联回归 **18 套 / 162 通过**（真实 SQLite、受控 React DOM 及渲染、状态和回归，不等于桌面实窗）；`pnpm build:mobile` 通过，入口 504,689 B / 819,200 B；i18n 478 文件无中文硬编码。误报/失败不降阈值：首次类型检查找出两个新测试夹具与可空阅读摘要，修复后同命令通过。核心行数、冻结哈希脚本、10/58/60 红线通过。未生成安装器，未启动 Electron；W5 整体回归、双尺寸与真实设备的边界见下。

## W4 设置、日语与原貌交互实测（2026-12-21，接 W3 `6f6c1f9`）

| 范围 | 实际通过的证据与边界 |
| --- | --- |
| P-22 全八节跳转 | 实际渲染 36 个索引条目的锚点，八节跨页、来源折叠、重复定位与取消、语言首项/四语别名、1.5 秒提示和减少动效皆有覆盖。无桌面能力或无真实控件时不指向虚假设置。 |
| P-23 右栏 | 阅读、自动化、Agent 各有真实设置快照，不展示无关样张或凭据；热键栏 `1–5`。对应测试 4/4。 |
| P-24 日文 | Windows 日文一级导航、分类和设置 8 页短标签 + 全称可访问名/title；长控件允许换行，日语 Linux 不启用此布局。渲染检查 5/5，另备实窗字符范围断言；两个指定尺寸尚待 W5。 |
| P-25 原貌与帮助 | 原貌视图只在 Windows 启用隔离固定预载，原生按键、当前聚焦顶层及真实非编辑状态相符才转回宿主；不向网页暴露桥或 Node 能力，缺失/编辑/IME/子框架放过。帮助搜索支持本地四语词条与快捷键、无结果/清除、锚点与 Esc。预载打包 3,986 B，唯一运行期 require 为 Electron；单测/构建不冒充真实输入法或原貌实窗。 |
| 综合波次门禁 | 双工程 `pnpm typecheck`，`verify:i18n`（480 文件 / 0 硬编码），19 套定向 178/178（5.66 s），`pnpm build:mobile` 首屏入口 504,689 B，核心行数全绿。前置联测曾发现非浏览器测试夹具缺 window、:focus-within 不可模拟及 matches 类型错误；均修复后按同一入口重新通过；未放低门槛。 |

## 25 条痛点逐条签收表

状态口径：`PASS` 仅在其目标波次提供实测证据后填写；W1 已完成的 P-01 至 P-08 标记 `PASS（W1）`，W2 已完成的 P-09 至 P-15 标记 `PASS（W2）`，W3/W4 标注定向验证，W5 的真实窗口和全套结果另列。

| 编号 | 痛点（当前表现） | 波次 | 验收方式 / 证据口径 | 当前状态 |
| --- | --- | --- | --- | --- |
| P-01 | AI 圈分类粗放、`sources.some(isAiRelated)` 单源传染、无独立分级持久化 | W1 | `none/core/broad` 三层判定；专题主标题/核心来源多数决定；`sources`/`topics.ai_circle_tier` 落库与存量回填 | `PASS（W1）` |
| P-02 | AI 圈高误杀：长摘要擦边拉入、孤立 `o1/o3/o4/yi` 与泛「算力」、体育/转会/游戏/消费电子/迷你主机误判 | W1 | 标题主判+摘要辅助；收敛孤立 token 与泛算力；强冲突域抑制并单测正反例 | `PASS（W1）` |
| P-03 | 泛 AI 讨论口径不透明、不可独立开关 | W1 | `SettingsV1.reading.aiCircleIncludeBroadMentions?` 默认 `false`；AI 圈筛选栏「含泛 AI 讨论（N）」显式开关 | `PASS（W1）` |
| P-04 | 热度线性 `Math.min(100, ...)` 导致头版多条 100 分饱和 | W1 | `category-and-heat.ts` 平滑饱和曲线，拉开梯度并有单测断言 | `PASS（W1）` |
| P-05 | 传闻观察室口径漂移：「？不实」误归待证、宽泛「或将」误召回、列表层与核心逻辑分叉 | W1 | `DEBUNKED_CUE_PATTERN` 补齐「？不实/：不实/不实/假的/并非事实」；`RUMOR_CUE_PATTERN` 移除「或将」并排除行业预测/观点；`LiveWireRail` 复用 `rumor-pure` | `PASS（W1）` |
| P-06 | 实体档案把整句 `cluster.headline` 当实体 | W1 | 新增零 Node 依赖 `src/core/entity-extract-pure.ts` 提取 ≤24 字符真实实体；侧栏候选实体芯片与近 7 天热词 | `PASS（W1）` |
| P-07 | 相对时间 `<60s` 无「刚刚」 | W1 | `relative-time-pure.ts` 与四语 `time.justNow` 等价测试 | `PASS（W1）` |
| P-08 | SQLite v23 无 AI 分级列；R27 B-06 FTS 按 `doc_id` 删除仍全表扫描 | W1 | v24 幂等迁移与迁移前快照；`fts_rowid` 映射 + 部分唯一索引；O(log N) 主键删除与 `EXPLAIN QUERY PLAN` 断言；`SUPPORTED_SCHEMA_VERSION=24`、R24 备份往返全绿 | `PASS（W1）` |
| P-09 | 「飙升」与「跨平台」混同（`recentPlatformCount>=2`），无真实跃升仍亮 | W2 | `isSurging` 只认真实排名跃升（`rankDelta>=5`）或多轮确认新增平台跃变；无数据置灰并提示解锁条件 | `PASS（W2）` |
| P-10 | 无双语同题数据仍展示 `温差 0/100` 且「按温差」可点 | W2 | 无数据置灰「按温差」并隐藏温差卡片与 `0/100` | `PASS（W2）` |
| P-11 | 「今天要闻」不跟随 lifecycle/region/unread/subfilter/泛 AI/已读筛选重算 | W2 | `FrontPageQuery` 可选筛选字段、头版实时重算、生效筛选胶囊与「清除筛选」、空态透传底层失败原因 | `PASS（W2）` |
| P-12 | 同步无分阶段进度；切全球后「海外」0 条无失败归因出口 | W2 | 同步广播阶段计数（「同步中 12/27…」）；海外 0 条显示失败数/原因与检查网络、重试、切回国内直连入口 | `PASS（W2）` |
| P-13 | 原貌网页 `ERR_CERT_*`/`ERR_TIMED_OUT`/`ERR_PROXY_*` 等错误码不翻译 | W2 | 四语人话说明与排查建议，原始错误码保留为次要详情 | `PASS（W2）` |
| P-14 | 无系统声线仍渲染「正在朗读 · 第 1/5 段」；播控条遮挡「加载更多专题」 | W2 | 启动前预检声线，缺失走诚实错误/切引擎引导；列表/footer 加 `padding-bottom: var(--gn-audio-dock-offset)` | `PASS（W2）` |
| P-15 | 云端槽位未配密钥仍可点研判；模型配置页 `1/5` 与两项本机免密口径矛盾 | W2 | 非 Ollama 且无密钥预检禁用并突出「前往设置 · 模型配置」；配置页统一「X/5 环节就绪」与 Ollama「本机免密 · 需启动 Ollama」，不做端口探测 | `PASS（W2）` |
| P-16 | 首屏系统异常黄条/非中文提示/场景快配多层叠加且不隐身 | W3 | 严格单层互斥（异常>非中文>快配）；阅读 ≥2 篇或切分类/网络后自动隐身并收进顶栏入口 | `PASS（W3 定向）` |
| P-17 | 热力趋势/上次看完/实体档案首启无历史时展示全 0 空白 | W3 | 渲染「蓄水态引导卡」说明解锁条件与一步操作按钮 | `PASS（W3 定向）` |
| P-18 | 黑话与信息重复：裸 `FTS5 · 334ms`、快速跳转同 `topicId`/URL 重复、侧栏与信源页堆数字、热度/互动量混标、重复 `CoverageBlindspotStrip` | W3 | 性能数字移 tooltip/诊断；跳转结果去重；健康状态人话与信源四项卡片；统一 0–100 `heatIndex` 热度与「互动量」；移除重复盲点条 | `PASS（W3 定向）` |
| P-19 | 关注时间线客户端/后端双写复读记录；右侧按钮「已读」与左侧「未读」冲突 | W3 | 语义指纹幂等去重；按钮文案改「标为已读」 | `PASS（W3 定向）` |
| P-20 | 今日速览脱离当前分类上下文、关注变化把日志数当议题数、8 个导出按钮摊开 | W3 | 传入 `category`/`includeBroadAi` 默认当前分类并支持切换；按唯一 `topicId` 统计；收敛「复制 Markdown」+「更多导出 ▾」 | `PASS（W3 定向）` |
| P-21 | 预测复盘被热点分类绑定；全部标已读漏关注项且无 Undo；`NEW` 歧义；精读标签只追加；频道页信源口径/置顶排序混乱 | W3 | 复盘独立领域筛选；全部标已读覆盖全列表并 5 秒 Undo Toast；四语「新上榜」且已读降权；普通点击替换标签、`Ctrl+Click`/中键/新按钮追加、关闭全部与上限提示；统一信源数口径、置顶分组、按最新更新排序 | `PASS（W3 定向）` |
| P-22 | 设置搜索不能滚动定位目标分节；界面语言藏得太深 | W4 | 全 8 分节 `focusAnchor` `scrollIntoView` + 1.5s 高亮脉冲；「界面语言」上提「版面与外观」首位并补齐四语搜索别名 | `PASS（W4 定向）` |
| P-23 | 设置右栏上下文错位（版面预览占无关页）；快捷键文档 `1–4` 过期 | W4 | `reading`/`automation`/`agent` 专属概览卡；快捷键卡改 `1–5` | `PASS（W4 定向）` |
| P-24 | `ja-JP` 左栏导航截断、设置长标签挤成竖排 | W4 | 紧凑日文标签 + `whitespace-nowrap`/`min-w-0` + 完整 `title`；1440×900 与 1180×760 几何防截断/防竖排断言 | `PASS（W4 定向）` |
| P-25 | 原貌网页内快捷键失灵；帮助页无搜索与目录导航 | W4 | `before-input-event` 在非输入态转发 `1–5`/`Ctrl+K`/`,`/`\`/`?`；帮助页顶部实时关键词过滤 + 分区目录锚点 | `PASS（W4 定向）` |

## W5 计划验收清单（未执行前全部 `NOT_RUN`）

`sweep-workbench.ps1`、`check-redline-coverage.mjs`、`check-markdown-links.mjs`、`check-core-line-limits.mjs`、`pnpm typecheck`、`pnpm verify:i18n`、`pnpm verify:skill-sync`、`pnpm exec vitest run --maxWorkers=2`、`pnpm build`、`pnpm build:mobile`、React Doctor（`--no-telemetry --no-supply-chain --no-score --no-cache`）、串行实窗 `pnpm test:e2e` / `verify-r21-visual-matrix.mjs` / `verify:r7` / `verify:r9` / `verify:r10`，以及新增 `e2e/r29-ux-honesty-and-ja-layout.spec.ts`。

**W0/W1/W2 结论**：文档瘦身、立账、SQLite v24/判定引擎与状态诚实度/可解释性完成，P-01–P-15 有单测证据签收；W3 P-16–P-21 定向已验；W4 P-22–P-25 已有定向证据；全套实窗/React Doctor/视觉矩阵仍为 `NOT_RUN`。
