# Stage R29 验收账本

**当前状态：仅 W0（文档瘦身与立账）完成并本地提交；W1–W5 未开始，全部实施门槛记 `NOT_RUN`。** 起点为本地 `main` 的 `9aa11a8`（R28 v0.1.1 发布文档收口）；本阶段严格零发布（不 push / 不打 tag / 不建 Release / 不打包 `release/r29/`）。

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

> W0 只做文档与账本，未改业务代码；W1–W5 的 typecheck/build/test/E2E/React Doctor/移动构建/实窗等全部记 `NOT_RUN`，不在此处冒称通过。

## 25 条痛点逐条签收表

状态口径：`PASS` 仅在其目标波次提供实测证据后填写；W0 仅完成立账，全部实施项当前为 `NOT_RUN`。

| 编号 | 痛点（当前表现） | 波次 | 验收方式 / 证据口径 | W0 状态 |
| --- | --- | --- | --- | --- |
| P-01 | AI 圈分类粗放、`sources.some(isAiRelated)` 单源传染、无独立分级持久化 | W1 | `none/core/broad` 三层判定；专题主标题/核心来源多数决定；`sources`/`topics.ai_circle_tier` 落库与存量回填 | `NOT_RUN`（待 W1） |
| P-02 | AI 圈高误杀：长摘要擦边拉入、孤立 `o1/o3/o4/yi` 与泛「算力」、体育/转会/游戏/消费电子/迷你主机误判 | W1 | 标题主判+摘要辅助；收敛孤立 token 与泛算力；强冲突域抑制并单测正反例 | `NOT_RUN`（待 W1） |
| P-03 | 泛 AI 讨论口径不透明、不可独立开关 | W1 | `SettingsV1.reading.aiCircleIncludeBroadMentions?` 默认 `false`；AI 圈筛选栏「含泛 AI 讨论（N）」显式开关 | `NOT_RUN`（待 W1） |
| P-04 | 热度线性 `Math.min(100, ...)` 导致头版多条 100 分饱和 | W1 | `category-and-heat.ts` 平滑饱和曲线，拉开梯度并有单测断言 | `NOT_RUN`（待 W1） |
| P-05 | 传闻观察室口径漂移：「？不实」误归待证、宽泛「或将」误召回、列表层与核心逻辑分叉 | W1 | `DEBUNKED_CUE_PATTERN` 补齐「？不实/：不实/不实/假的/并非事实」；`RUMOR_CUE_PATTERN` 移除「或将」并排除行业预测/观点；`LiveWireRail` 复用 `rumor-pure` | `NOT_RUN`（待 W1） |
| P-06 | 实体档案把整句 `cluster.headline` 当实体 | W1 | 新增零 Node 依赖 `src/core/entity-extract-pure.ts` 提取 ≤24 字符真实实体；侧栏候选实体芯片与近 7 天热词 | `NOT_RUN`（待 W1） |
| P-07 | 相对时间 `<60s` 无「刚刚」 | W1 | `relative-time-pure.ts` 与四语 `time.justNow` 等价测试 | `NOT_RUN`（待 W1） |
| P-08 | SQLite v23 无 AI 分级列；R27 B-06 FTS 按 `doc_id` 删除仍全表扫描 | W1 | v24 幂等迁移与迁移前快照；`fts_rowid` 映射 + 部分唯一索引；O(log N) 主键删除与 `EXPLAIN QUERY PLAN` 断言；`SUPPORTED_SCHEMA_VERSION=24`、R24 备份往返全绿 | `NOT_RUN`（待 W1） |
| P-09 | 「飙升」与「跨平台」混同（`recentPlatformCount>=2`），无真实跃升仍亮 | W2 | `isSurging` 只认真实排名跃升（`rankDelta>=5`）或多轮确认新增平台跃变；无数据置灰并提示解锁条件 | `NOT_RUN`（待 W2） |
| P-10 | 无双语同题数据仍展示 `温差 0/100` 且「按温差」可点 | W2 | 无数据置灰「按温差」并隐藏温差卡片与 `0/100` | `NOT_RUN`（待 W2） |
| P-11 | 「今天要闻」不跟随 lifecycle/region/unread/subfilter/泛 AI/已读筛选重算 | W2 | `FrontPageQuery` 可选筛选字段、头版实时重算、生效筛选胶囊与「清除筛选」、空态透传底层失败原因 | `NOT_RUN`（待 W2） |
| P-12 | 同步无分阶段进度；切全球后「海外」0 条无失败归因出口 | W2 | 同步广播阶段计数（「同步中 12/27…」）；海外 0 条显示失败数/原因与检查网络、重试、切回国内直连入口 | `NOT_RUN`（待 W2） |
| P-13 | 原貌网页 `ERR_CERT_*`/`ERR_TIMED_OUT`/`ERR_PROXY_*` 等错误码不翻译 | W2 | 四语人话说明与排查建议，原始错误码保留为次要详情 | `NOT_RUN`（待 W2） |
| P-14 | 无系统声线仍渲染「正在朗读 · 第 1/5 段」；播控条遮挡「加载更多专题」 | W2 | 启动前预检声线，缺失走诚实错误/切引擎引导；列表/footer 加 `padding-bottom: var(--gn-audio-dock-offset)` | `NOT_RUN`（待 W2） |
| P-15 | 云端槽位未配密钥仍可点研判；模型配置页 `1/5` 与两项本机免密口径矛盾 | W2 | 非 Ollama 且无密钥预检禁用并突出「前往设置 · 模型配置」；配置页统一「X/5 环节就绪」与 Ollama「本机免密 · 需启动 Ollama」，不做端口探测 | `NOT_RUN`（待 W2） |
| P-16 | 首屏系统异常黄条/非中文提示/场景快配多层叠加且不隐身 | W3 | 严格单层互斥（异常>非中文>快配）；阅读 ≥2 篇或切分类/网络后自动隐身并收进顶栏入口 | `NOT_RUN`（待 W3） |
| P-17 | 热力趋势/上次看完/实体档案首启无历史时展示全 0 空白 | W3 | 渲染「蓄水态引导卡」说明解锁条件与一步操作按钮 | `NOT_RUN`（待 W3） |
| P-18 | 黑话与信息重复：裸 `FTS5 · 334ms`、快速跳转同 `topicId`/URL 重复、侧栏与信源页堆数字、热度/互动量混标、重复 `CoverageBlindspotStrip` | W3 | 性能数字移 tooltip/诊断；跳转结果去重；健康状态人话与信源四项卡片；统一 0–100 `heatIndex` 热度与「互动量」；移除重复盲点条 | `NOT_RUN`（待 W3） |
| P-19 | 关注时间线客户端/后端双写复读记录；右侧按钮「已读」与左侧「未读」冲突 | W3 | 语义指纹幂等去重；按钮文案改「标为已读」 | `NOT_RUN`（待 W3） |
| P-20 | 今日速览脱离当前分类上下文、关注变化把日志数当议题数、8 个导出按钮摊开 | W3 | 传入 `category`/`includeBroadAi` 默认当前分类并支持切换；按唯一 `topicId` 统计；收敛「复制 Markdown」+「更多导出 ▾」 | `NOT_RUN`（待 W3） |
| P-21 | 预测复盘被热点分类绑定；全部标已读漏关注项且无 Undo；`NEW` 歧义；精读标签只追加；频道页信源口径/置顶排序混乱 | W3 | 复盘独立领域筛选；全部标已读覆盖全列表并 5 秒 Undo Toast；四语「新上榜」且已读降权；普通点击替换标签、`Ctrl+Click`/中键/新按钮追加、关闭全部与上限提示；统一信源数口径、置顶分组、按最新更新排序 | `NOT_RUN`（待 W3） |
| P-22 | 设置搜索不能滚动定位目标分节；界面语言藏得太深 | W4 | 全 8 分节 `focusAnchor` `scrollIntoView` + 1.5s 高亮脉冲；「界面语言」上提「版面与外观」首位并补齐四语搜索别名 | `NOT_RUN`（待 W4） |
| P-23 | 设置右栏上下文错位（版面预览占无关页）；快捷键文档 `1–4` 过期 | W4 | `reading`/`automation`/`agent` 专属概览卡；快捷键卡改 `1–5` | `NOT_RUN`（待 W4） |
| P-24 | `ja-JP` 左栏导航截断、设置长标签挤成竖排 | W4 | 紧凑日文标签 + `whitespace-nowrap`/`min-w-0` + 完整 `title`；1440×900 与 1180×760 几何防截断/防竖排断言 | `NOT_RUN`（待 W4） |
| P-25 | 原貌网页内快捷键失灵；帮助页无搜索与目录导航 | W4 | `before-input-event` 在非输入态转发 `1–5`/`Ctrl+K`/`,`/`\`/`?`；帮助页顶部实时关键词过滤 + 分区目录锚点 | `NOT_RUN`（待 W4） |

## W5 计划验收清单（未执行前全部 `NOT_RUN`）

`sweep-workbench.ps1`、`check-redline-coverage.mjs`、`check-markdown-links.mjs`、`check-core-line-limits.mjs`、`pnpm typecheck`、`pnpm verify:i18n`、`pnpm verify:skill-sync`、`pnpm exec vitest run --maxWorkers=2`、`pnpm build`、`pnpm build:mobile`、React Doctor（`--no-telemetry --no-supply-chain --no-score --no-cache`）、串行实窗 `pnpm test:e2e` / `verify-r21-visual-matrix.mjs` / `verify:r7` / `verify:r9` / `verify:r10`，以及新增 `e2e/r29-ux-honesty-and-ja-layout.spec.ts`。

**W0 结论**：文档瘦身与立账完成，三项目录/红线/链接/工作台巡检全绿；W1–W5 未开始，25 条痛点全部待相应波次实测签收，本账本不预填 PASS。
