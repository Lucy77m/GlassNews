# Stage R26 验收账本

**W0–W5 已完成（W5 为本轮收口，W6 未开始，不能据此宣布 R26 完成）。** 起点为本地 `main` 的 `4cb4549`（Mobile A5 W7 并入后的基线），W2.5 开发工具建设提交为 `fa86634`，W3 基于 `fa86634` 执行，W4 基于 W3 提交 `6878efe` 执行（提交 `6126048`），W5 基于 W4 `6126048` 执行并本地提交，W6 未开始。上一阶段实测见 [R25 验收](../r25/acceptance.md)，移动并入见 [A5 验收](../mobile-a5/acceptance.md)。原始日志与基线快照位于本地忽略目录 `artifacts/r26/`（非 Git 发布文件）。

## W0 基线（`4cb4549`，2026-12-19，修复前）

| W0 项目 | 本轮命令 / 证据 | 实际结果 |
| --- | --- | --- |
| 提交与工作树 | `git rev-parse HEAD`、`git status --porcelain` | HEAD `4cb4549`；`main`；除受保护未跟踪 `docs/assets/social-preview.miora`（SHA-256 `811206b645847eb09d9f8f53f7bcb2cd0067d03add74d805d4f3a83e9f6655fd`）外干净 |
| 版本与运行时 | `package.json`、`node -v`、`pnpm -v` | 版本 `0.1.1` 开发态；Electron `45.8.2`；Node `v24.14.1`；pnpm `11.2.2` |
| 契约 | MCP / SQLite / Backup | MCP 51 Tools / 9 Resources / 7 Prompts；SQLite schema v23；Backup v4 |
| 类型 | `pnpm typecheck` | PASS，退出 0 |
| 单测（修复前基线） | `pnpm test` | 220 文件通过 / 1 失败 / 4 跳过；1436 用例通过 / 1 失败 / 22 跳过；失败为既有默认并发 R9 300 次查询性能断言（`lookupMs` 513.9621 > 250），属 R25 已记录的并发敏感偶发项；日志 `artifacts/r26/w0-baseline-test-before-fix.log` |
| R22 定向（修复前基线） | `pnpm verify:r22` | 7 文件通过；70 通过 / 1 跳过；主工作树存在受保护素材故旧断言通过 |
| 技能同步（修复前基线） | `pnpm verify:skill-sync` | PASS（51/9/7；当前工作树文件为 LF） |
| 红线守恒 | `node scripts/check-redline-coverage.mjs` | PASS（10 阶段 / 58 原始条目 / 60 句；基线 `51229c8`） |
| Markdown 链接（修复前基线） | `node scripts/check-markdown-links.mjs` | PASS（149 份 / 534 条相对链接 / 0 死链） |
| 核心行数（修复前基线） | `node scripts/check-core-line-limits.mjs` | PASS；`electron/main.ts` 309/350 等 6 项均在限内 |
| 历史包基线 | `artifacts/r26/release-r16-r25-before.sha256` | `release/r16..r25` 顶层 64 个文件；清单 SHA-256 `45a61fe8da1fcdfe77b3c032a81a24f0771c8abbac2ca800c7f39594107f80dc`；W6 再比对，同名文件不得改变 |
| 冻结语料哈希 | `sha256sum` | `tests/fixtures/r17-corpus/aggregation-pairs.json` `8c67c6b7…ba27`；`docs/design/r25/xlingual-audit-lock.json` `3ea74913…57cb`；`tests/fixtures/sources-probe.json` `ddcd0183…3770`；`tests/fixtures/r24-xlingual/pairs.json` `a5a1f47a…a344`；`tests/fixtures/r25-xlingual/pairs.json` `e252653e…149f` |
| 结构基线 | `wc -l` | 聚类桌面实现 `electron/backend/clustering.ts` 944 + `clustering-xlingual.ts` 375；`src/core/clustering-r22/` 3 文件 1,810；十大巨文件基线见 [实施计划](implementation-plan.md) §1.2；`src/components/liquid-glass/` 22 个受跟踪文件哈希入 `artifacts/r26/w0-baseline.json` |

## W0 收口实测（修复后，2026-12-19）

| 项目 | 命令 / 证据 | 结果 |
| --- | --- | --- |
| 基线快照 | `artifacts/r26/w0-baseline.json` | 已生成（含基线提交、版本、契约、行数基线、冻结哈希、修复前后门禁与探针证据） |
| 类型 | `pnpm typecheck` | PASS，退出 0；日志 `artifacts/r26/w0-final-typecheck.log` |
| 技能同步（含 CRLF 模拟） | `pnpm verify:skill-sync` | PASS（51 Tools / 9 Resources / 7 Prompts）；将工作树的 `tools-and-cli.md` 模拟为 CRLF 后 `--check` 仍 PASS，随后恢复 LF，`git diff` 为空；日志 `artifacts/r26/w0-final-skill-sync.log` |
| R22 定向 | `pnpm verify:r22` | PASS：7 文件通过，70 通过 / 1 跳过；受保护素材断言改为 `existsSync` 守卫后主工作树仍照常断言非空；日志 `artifacts/r26/w0-final-r22.log` |
| DOM 查询去重探针 | `artifacts/r26/w0-perf-probe.config.ts`（与 R25 同款 60 条夹具） | 修复前：`document exact item query` 4、`element querySelector` 604、document `querySelectorAll` 15；修复后：1 / 364 / 12；结果哈希前后一致 `adf0635d23c5364471521524100984dc854d83203903c9232ed66dc1b849d802`；单文件探针 P95 7.421ms（R25 记录 7.726ms）；`P95 ≤ 30ms` 断言未放宽 |
| 全量单测（默认并发） | `pnpm test` | 3 次均退出 1，均仅既有对并发敏感的性能断言波动：① R20 `inferWebWatchSelectors` P95 32.68ms > 30ms；② R9 300 次查询 279.6081ms > 250ms；③ R20 `getTopicCoverage` P95 23.82ms > 15ms 与 R9 284.9156ms > 250ms（219 文件通过 / 2 失败）；修复前基线同样是 R9 513.9621ms > 250ms。与 R25 验收记录同类，未改断言、未改并发配置；日志 `artifacts/r26/w0-final-test.log`、`w0-final-test-retry.log`、`w0-final-test-default3.log` |
| 全量单测（受控并发） | `pnpm test --maxWorkers=2` | PASS，退出 0：221 文件通过 / 4 跳过；1437 用例通过 / 22 跳过；R9 117.4339ms；日志 `artifacts/r26/w0-final-test-workers2.log`。与默认并发分列，不混写 |
| 红线守恒 | `node scripts/check-redline-coverage.mjs` | PASS（10 阶段 / 58 原始条目 / 60 句；基线 `51229c8`）；日志 `artifacts/r26/w0-final-redline.log` |
| Markdown 链接 | `node scripts/check-markdown-links.mjs` | PASS（155 份 / 592 条相对链接 / 0 死链，含新增 R26 文档）；日志 `artifacts/r26/w0-final-markdown-links.log` |
| 核心行数 | `node scripts/check-core-line-limits.mjs` | PASS（6 项均在限内；`electron/main.ts` 309/350）；日志 `artifacts/r26/w0-final-core-line-limits.log` |
| 冻结与历史资产 | `git status --porcelain`、`git diff -- src/components/liquid-glass/`、`sha256sum` | 仅新增/修改 W0 账本与修复文件；`docs/assets/social-preview.miora` 仍为未跟踪且 SHA-256 不变；`release/r16..r25` 未触碰；`src/components/liquid-glass/` 0 diff |

**W0 结论**：账本立项、基线快照与 3 项门禁毛刺已按计划完成并本地提交。默认并发下 R9/R20 计时断言的环境性波动按 R25 先例如实保留原始失败日志，受控 `--maxWorkers=2` 同一套原断言全绿（W1 收口见下节）。

## W1 收口实测（聚类内核合拢 + 实锤 Bug/孤岛清理，2026-12-19）

| W1 项目 | 命令 / 证据 | 实际结果 |
| --- | --- | --- |
| 共享聚类内核 | `src/core/clustering/{types,ontology,features,scoring,candidate-index,xlingual-engine,category-and-heat,index}.ts` | 8 文件共 2,428 行纯 TS；0 Node/Electron 导入（`verify:mobile:a1` 的 `src/core` 递归扫描通过）；`xlingual-engine.ts` 通过 `configureXlingualLexicon(...)` 依赖注入，未注入时 `compareLanguages` 返回 `null`、`extractEntityKeys`/`extractVerbFamilies` 返回空集 |
| 桌面装配与兼容层 | `electron/backend/clustering.ts`（8 行）、`clustering-xlingual.ts`（19 行）、`clustering-features.ts`（2 行）、`clustering-ontology.ts`（1 行） | 极薄装配/兼容导出层：桌面入口导入即加载压缩离线词典并注入核心；既有导入路径与导出签名保持；`scripts/build-entity-lexicon.mjs` 改从 `src/core/clustering/ontology.ts` 解析既有实体 |
| 双实现分叉消除 | 删除 `src/core/clustering-r22/`（3 文件 1,810 行）；`src/core/sources-bridge.ts` → `./clustering` | `src/core/sources-bridge.ts` 指向统一内核；全仓无残留 `clustering-r22` 引用；旧路径 4 个桌面文件由 2,309 行收敛为 30 行 |
| 实锤 Bug 修复 | `electron/backend/source-quality.ts`（`last_error_kind` → `error_kind`，2 处查询与 2 处取值）；`SourceHealthCheckupPanel.tsx`（`global` → `sources.networkMode === 'global'`） | 回归单测 `tests/r26-w1-regressions.test.ts` 4 用例通过：`source_adapters_state`/`feeds` 的 `consecutive_failures` 与 `error_kind` 正确进入报告；`disableFailures()` 在 global 模式仅静音失败全球预设、在 cn-direct 模式不静音全球预设且不再抛 `ReferenceError`；面板渲染无 `data-glass-host` |
| 共享核心回归单测 | `tests/r26-clustering-core.test.ts` | 2 用例通过：未注入词典的新鲜核心模块图 `clustering.xlingual=false`、`XLINGUAL_LEXICON_SIZE=0`、跨语 `compareLanguages=null`；同语 URL 匹配 0.85、`CandidateIndex` 0.95/时间窗失效、分类与热度行为不变 |
| A5 合并契约测试适配 | `tests/mobile-a5/w1-merge-contract.test.ts` | 因 R26 D1 双端合拢，原 `MobileCandidateIndex !== DesktopCandidateIndex` 身份断言不再成立；按新架构改写为等价行为契约（桌面装配层注入后 `desktopXlingual.xlingual===true` 且共享同一类；`vi.resetModules()` 后未注入核心模块图 `clustering.xlingual===false`、跨语 `compareLanguages===null`、`extractEntityKeys().size===0`），原 URL/时间窗匹配断言与其余 3 个用例保持不变；`verify:mobile:a5` 237/237 全绿 |
| 死代码核查 | 全仓未引用模块扫描（`artifacts/r26/w1-scan-dead.mjs`，本地忽略）+ 契约核对 | 产品代码无其他未被引用的模块；`electron/backend/sources/global/reddit.ts` 未被运行时注册但被 `tests/r3-global-bilingual.test.ts` 直接契约断言（且默认列表断言其不在 `GLOBAL_ADAPTERS` 中），按红线保留不动；本轮真实清理为删除双实现分叉与折叠桌面重复本体/特征 |
| 类型与阶段门禁 | `pnpm typecheck`、`pnpm verify:r16`、`pnpm verify:r17/r18/r23/r25` | 全部 PASS：`typecheck` 退出 0；`verify:r16` 39 通过；`verify:r17` 33 通过；`verify:r18` 19 通过；`verify:r23` 70 通过 / 1 跳过；`verify:r25` 71 通过；日志 `artifacts/r26/logs/w1-*.log` |
| 聚类质量门禁（逐比特一致） | `pnpm verify:r18:quality`、`pnpm verify:r24:quality` | 全部 PASS；R18 报告除 `generatedAt` 外与基线 JSON 完全一致；R24 报告除时间戳/`sourceHashes` 外一致：dev P 0.8627 / R 0.5238，holdout P 0.9000 / R 0.3000，冻结 600 对整体 P 0.8883 / R 0.7952，en-zh R 1.0000；基线快照 `artifacts/r26/w1-baseline-{r18,r24}-report.json` |
| 移动端零退化 | `pnpm verify:mobile:a1`–`a5`、`pnpm mobile:sync` | A1–A5 23/26/35/36/237 全绿；首屏入口 JS `index-*.js` 502,319 B（与重构前基线 502,319 B 完全相同，≤ 510 KB，≤ 819,200 B 硬线）；`core-*.js` 共享块 198.90 → 201.74 kB（+2.84 kB）；产物 0 处 `node:`/`electron`/`linkedom` 导入；跨语引擎被 tree-shaking 剔除（产物无 `pct:` 标记，移动端不打包 304 KB 词典） |
| 桌面构建与全量单测 | `pnpm build`、`pnpm test --maxWorkers=2` | `build` 退出 0（含 CLI 产物）；全量受控并发 223 文件通过 / 4 跳过，1,443 用例通过 / 22 跳过，退出 0（较 W0 基线 +2 文件 / +6 用例即本轮新增回归测试）；日志 `artifacts/r26/logs/w1-build-desktop.log`、`w1-full-test-workers2.log` |
| 冻结边界 | `git diff -- src/components/liquid-glass/`、受保护文件 | `liquid-glass` 0 diff；未触碰 `release/r16..r25/`、冻结语料、`docs/design/r25/xlingual-audit-lock.json`、`docs/assets/social-preview.miora`（仍未跟踪）；`plans/` 顶层仅 2 份文件 |

**W1 结论**：聚类共享内核已合拢到 `src/core/clustering/` 并保持移动端零 Node 导入、首屏体积零膨胀；两处现网 Bug 已修复并有回归单测；纯重构阶段两端聚类质量分值与基线逐比特一致。

## W2 瘦身与归并（2026-12-19，本地 main，基线 f4999b0）

| 核查项 | 实测结果 |
| --- | --- |
| 行数 | 26 项通过。globals 67 行，保留原有 Tailwind base，8 个 gn-components 子表最长 345 行。defaults 100、tools-registry 75、search-index 8、storage-maintenance 348、translation-service 123、PulseView 258、ChannelsView 279、usePaletteCommandItems 132、QuickCaptureModal 333。main 309、mcp-ipc 164。 |
| 兼容性 | 9 个 TS/TSX 入口及 mcp-ipc 导出名与 W1 一致。9 份迁移除文件末换行外一致，8 份 IPC 实现除相对导入与末换行外一致，5 个 mcp 通道名不变。MCP 51/9/7 定义深比较一致。源码断言覆盖原入口和拆分模块。删除未用分词函数、重复标签函数和冗余导入，保留 Reddit 契约。 |
| React Doctor 0.9.23 | 账本历史值 99，本轮初扫 110。全仓最终 38 条可维护性警告，0 errors / security / accessibility。关闭遥测、供应链与评分，官方分 NOT_RUN。拆分桌面与移动渲染分支，处理请求过期保护、表单草稿、回执读取与依赖项。 |
| 自动验证 | typecheck、build、verify:skill-sync、verify:i18n（468 个桌面文件）、pnpm test --maxWorkers=2（223 文件、1,443 通过、22 跳过、0 失败）通过。桌面构建仍提示部分动态导入不能独立分包。 |
| 真实窗口 | 最终构建 R21 矩阵 40/40，每组 4 个玻璃宿主、溢出 0、静止和移鼠绘制 0。liquid-glass 无改动。 |
| 移动补验 | build:mobile 通过，首屏 502,545 B，较 W1 增加 226 B，低于 510 KB。Vite 提示超过 500 kB。未执行 Android 打包或设备验收。 |
| 本地证据 | `artifacts/r26/w2/` 保存构建、诊断、测试与实窗日志。严格零发布，未进入 W3。 |

## W3 信源体检 + 评论探针 + 1:1 源表维护（2026-12-20，本地 main，基线 fa86634）

| 核查项 | 命令 / 证据 | 实际结果 |
| --- | --- | --- |
| 多维信源探针（修前基线） | `node scripts/probe-sources.mjs --tier all --rounds 2 --sample-readability --report artifacts/r26/probe-before.json` | 输出 `artifacts/r26/probe-before.json`（schema `glassnews-r26-source-probe-v1`）：244 行的原始维度 = 242 通过 / 2 失败；启用默认 56/56 通过；源包 92/93（`zhihu_daily` transient）；目录 98/99（`dir:dir-cn-juejin` structural `parse_empty`）；稳定 241，间歇 1（`dir:dir-cn-eeo`）；新鲜度 fresh 215 / aging 6 / stale 1 / zombie 10 / unknown 4 / observation-only 8；跨目录 URL 重复组 37（全部为源包↔目录镜像），去重后唯一抓取 207；Readability 抽样 40 页（50 行）39 成功 / 11 失败。 |
| 探针升级 | `scripts/probe-sources.mjs`、`scripts/probe-comments.mjs` | 信源探针新增新鲜度（`newestPublishedAt` / `newestItemAgeDays` / `freshnessStatus`）、导语完整率、单源 URL 重复率、重定向/域名漂移、`--sample-readability` 抽样、`--rounds 2` 两轮结构性 vs 瞬时故障分类、跨目录重复审计；直接加载 `dom-parser-node.ts` 修复非 DOM 运行时 HTML 适配器解析。评论探针改为先从各平台公开只读入口提取真实最新条目 ID/URL，再探测评论接口；发现不可达时显式 `fallback_sample`，0 评论/回退样本不计 `PASS`；输出 `artifacts/r26/probe-comments-r26.json`（schema `glassnews-r26-comments-probe-v1`）。 |
| 解析器修复与单测 | `electron/backend/feed-parser.ts`、`tests/r26-w3-source-health.test.ts` | 日期字段新增 `issued` / `modified` 优先级并在首个标签不可解析时回退下一个标签；对 KST/JST/HKT/SGT/AEST/CET/EST/PST 等无歧义时区缩写、`YYYY.MM.DD` / `YYYY/MM/DD` / 中文日期做确定性归一，保留既有可解析原值（如 `2026-12-13`）。`nikkei-asia` / `meituan-tech` / `dir-kr-hani` 的 `parseableTime=0` 根因是源自身缺条目日期或旧地址失效，已由下列 1:1 替换与 URL 切换解决。 |
| 适配器与评论 Provider 实锤 Bug | `electron/backend/sources/cn/zhihu-daily.ts`、`src/core/comments/providers-cn.ts`、`tests/cn-adapters.test.ts`、`tests/r22-comments-engine.test.ts` | `zhihu_daily` 切至 `https://daily.zhihu.com/api/4/news/latest`（原 `news-at` 主机连接重置），`expectedDomains` 仍为 `['zhihu.com']`、`timePolicy` 仍为 `observation-only`。修复 4 路公开评论 Provider 与真实接口漂移：SSPai 兼容 `data` 数组与 `likes_count`；Juejin 修正 POST payload 为 `item_type/client_type/sort` 并解析 `data` 数组与 `reply_infos[].reply_info`；ThePaper 改 POST `https://api.thepaper.cn/comment/news/comment/talkList` 并解析 `userInfo.sname` / `originCreateTime` / `commentReply`；Dongqiudi 读取 `data.comment_list` 并用 `data.user_list` 映射作者。回归单测 `tests/r26-w3-source-health.test.ts` 11 项全绿。 |
| 12 路评论实网探针 | `node scripts/probe-comments.mjs`（日志 `artifacts/r26/logs/w3-probe-comments.log`） | **12/12 PASS**，全部 `source=discovered`、0 `fallback_sample`；实测样例：v2ex `1265978` n=1、sspai `120995` n=2、juejin `7720206215184007206` n=6、thepaper `34734335` n=2、dongqiudi n=2、bilibili n=8、hackernews n=308、lobsters n=20、devto n=6、lemmy n=33、github `microsoft/vscode#93814` n=50（`retried_on_rate_limit` 后成功）、commentrss `ma.tt/?p=155932` n=25；登录墙 6 平台仍仅本地识别且 `sendsRequest:false`；落盘 `artifacts/r26/probe-comments-r26.json`。 |
| 默认源 1:1 维护 | `src/contracts/rss-catalog.ts`、`src/settings/constants.ts`、`tests/settings.test.ts`、`tests/r9-source-health-and-resilience.test.ts` | 纯国内 27 源 / 全球 56 源总数不变：CN 预设 8、全球预设 48；`meituan-tech` 改 `https://tech.meituan.com/atom.xml`（原 `feed/` 无条目日期）；`nikkei-asia` → `economic-times-markets`（`https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms`，finance/en/启用）；`hiphopdx` → `spin`（`https://www.spinmagazine.com/feed/`，culture/en/默认关）；`RSS_CATALOG_VERSION` 4→5，`RETIRED_RSS_PRESETS` 登记旧 `nikkei-asia` / `hiphopdx` / `meituan-tech` URL；v4 设置迁移与无关自定义预设保留单测通过。 |
| 源包与目录 1:1 维护 | `src/contracts/source-packs.ts`、`src/contracts/source-directory.ts`、`tests/r22-sources-and-directory.test.ts`、`tests/r22-mcp-and-skill.test.ts` | 11 套源包 / 93 行源包源、99 条目录 / 99 行目录源不变，37 组源包↔目录镜像均保持 `packId` 一致。替换：`pack-nhk-news` 改现网规范地址 `https://news.web.nhk/n-data/conf/na/rss/cat0.xml`；`pack-gl-googlesec` 与 `dir-gl-googlesec` 改 `https://blog.google/security/rss/`；`pack-cn-sspai` + `dir-cn-sspai` → `pack-cn-cnblogs` + `dir-cn-cnblogs`（博客园，消除与默认 `sspai` 适配器的重复拉取）；`dir-cn-juejin` → `dir-cn-cnbeta`；`dir-gl-thegradient` → `dir-gl-ahead-of-ai`；`dir-gl-synced` → `dir-gl-interconnects`；`dir-gl-mit-csail` → `dir-gl-mit-news-ai`；`dir-pod-hardcore-history` → `dir-pod-dead-to-me`；`dir-pod-pythonhunter` → `dir-pod-uxcoffee`；`dir-pod-yitianshijie` → `dir-pod-typechat`；`dir-kr-hani` → `dir-kr-donga`；`dir-cn-ftchinese-news`（33 天）作为唯一 stale 诚实保留登记。 |
| 重复拉取治理 | `electron/backend/sync-engine.ts`、`scripts/probe-sources.mjs` | 探针按 URL 去重抓取（244 行 → 207 唯一目标，37 组镜像只抓一次）；`syncBackendAll` 对 custom / CN / global 订阅统一按 URL 去重；outlet 重叠审计中 `sspai.com` 已消失（剩余 ithome / qbitai / chinanews / trends.google.com / producthunt / huggingface）。 |
| 实网双轮探针与重锁 | `node scripts/probe-sources.mjs --tier all --rounds 2 --sample-readability --report artifacts/r26/probe-after-lock.json --write-lock`（日志 `artifacts/r26/logs/w3-probe-sources-after.log`） | 输出 `artifacts/r26/probe-after.json`（同 `probe-after-lock.json`）并重锁 `tests/fixtures/sources-probe.json`：**244/244 通过**（启用默认 56/56；源包 93/93；目录 99/99）；稳定 242 / 间歇 2（`thepaper`、`dir:dir-cn-eeo`，均另一轮通过，非结构性）；新鲜度 fresh 226 / aging 9 / stale 1 / zombie **0** / unknown 0 / observation-only 8；缺时仅剩 6 个 `observation-only` 适配器；Readability 抽样 40 唯一页（47 行）28 成功 / 19 失败（403 或正文 <200 字，属实记录）；锁文件 244 行 0 失败，未出现旧 `nikkei-asia` / `hiphopdx` / `pack-cn-sspai` / `dir-cn-juejin` / `dir-kr-hani` 等条目。 |
| 类型与自动化 | `pnpm typecheck`、`pnpm test --maxWorkers=2`、`pnpm vitest run ...`、`pnpm verify:i18n`、`pnpm verify:r22`、`pnpm verify:skill-sync` | `typecheck` 退出 0（`artifacts/r26/logs/w3-typecheck.log`）；全量单测 `--maxWorkers=2` 225 文件通过 / 4 跳过，1457 用例通过 / 22 跳过，退出 0（`w3-full-test-workers2.log`）；W3 定向 11 文件 95 用例通过（`w3-targeted-tests.log`）；`verify:i18n` 468 文件 0 硬编码中文通过（`w3-i18n.log`）；`verify:r22` 7 文件 70 通过 / 1 跳过（`w3-r22.log`）；`verify:skill-sync` PASS（51/9/7）。 |
| 冻结与边界 | `git diff -- src/components/liquid-glass/`、`git status --short` | `liquid-glass` 0 diff；SQLite v23 / Backup v4 / MCP 51-9-7 / `SettingsV1` 边界不变；`release/r16..r25/`、冻结语料与 `docs/design/r25/xlingual-audit-lock.json` 未触碰；`docs/assets/social-preview.miora` 保持未跟踪原样；未 push / tag / Release。 |

**W3 结论**：多维探针与真实 ID 评论探针落地并完成 1:1 源表维护与实网重锁；默认源 27/56、11 套源包、99 条目录、12 路评论源全部实网通过，僵尸源从 10 行降为 0，`sspai` 重复拉取已消除，4 路评论 Provider 与 `zhihu_daily` 适配器的真实接口漂移已修复并有回归单测。

## W4 运行时信源健康闭环与设置页轻量增强（2026-12-20，本地 main，基线 6878efe）

| 核查项 | 命令 / 证据 | 实际结果 |
| --- | --- | --- |
| 契约可选字段 | `src/contracts/r9.ts`、`electron/ipc/r9-inputs.ts` | `SourceHealthProbeItem` 新增可选 `notModified` / `newestItemAgeDays` / `stale` / `missingTimeCount`；`SourceHealthProbeRequest` 新增可选 `enabledSourcePacks` / `disabledPackSources`，`sanitizeSourceProbe` 仅接受合法源包 ID 与布尔开关、限长字符串；不升 SQLite v23、不改既有字段。 |
| `probeBackendSources` 源包 / 304 / 新鲜度 | `electron/backend/source-health.ts` | 纳入 `enabledSourcePacks` 中已启用且符合网络模式（global 包仅全球模式）的源包适配器与 RSS，尊重 `disabledPackSources` 并按规范化 URL 去重；RSS 体检从 `feeds` 读取 `etag` / `last_modified` 发送条件请求，304 记为 `ok: true`、`errorKind: 'not_modified'`、`notModified: true`、`httpStatus: 304` 并计入 `summary.notModified`（`healthy = total - slow - failing - notModified`），不回写已存校验器；`summarizePublishedTimes` 依据 `resolveReportTime` 输出 `newestItemAgeDays` / `stale`（>30 天）/ `missingTimeCount`，榜单型 `observation-only` 源不参与缺时统计。 |
| 本地停更估算 | `electron/backend/source-quality.ts`、`src/contracts/provenance.ts` | `buildSourceQualityReport` 新增可选 `newestItemAgeDays` / `stale` / `missingTimeCount`：由本地 `sources` 最新 `COALESCE(published_at, captured_at)` 与 `time_basis='unknown'` 统计；缺 `time_basis` 的旧库跳过该字段，不影响既有报告。 |
| 设置页轻量展示与单源复测 | `SourceHealthCheckupPanel.tsx`、`SourcesSection.tsx`、`source-health-probe.ts`、`SourcePacksPanel.tsx`、`SourceQualityPanel.tsx` | 体检面板新增「停更 >30 天 / 缺少发布时间 / 304 未变更」汇总计数（`data-health-metric`），停更条目进入异常列表并附 `X 天未更新`，每条异常提供「单源复测」按钮；`useSourceHealth` 通过纯函数 `buildProbeRequest` 透传 `enabledSourcePacks` / `disabledPackSources`；`SourcesSection` 为已启用源包源接入单源复测，`SourceQualityPanel` 展示本地停更与缺时微标；未新增 `[data-glass-host]`（面板渲染断言无 `data-glass-host`）。 |
| 四语同步 | `src/i18n/locales/{zh-CN,en-US,ja-JP,ko-KR}/settings.ts` | 新增 5 个键（`settings.staleOver30Days` / `settings.missingPublishTime` / `settings.notModified304` / `settings.retestSingleSource` / `settings.staleDaysUnupdated`）四语 100% 等价；`pnpm verify:i18n` 通过（469 文件 0 硬编码中文，日志 `artifacts/r26/logs/w4-i18n.log`）；`tests/r14-i18n.test.ts` 12 通过。 |
| 单元测试 | `tests/r26-w4-runtime-source-health.test.ts`、`tests/r26-w1-regressions.test.ts`、`tests/r9-source-health-and-resilience.test.ts` | 新增 W4 单测 8 项：源包字段清洗、源包体检纳入与网络模式/禁用过滤、304 条件请求与校验器保留、`summarizePublishedTimes` 30 天边界与缺时、探针停更字段、`source-quality` 本地停更估算、`buildProbeRequest` / `singleProbeRequestFor`、面板渲染与 0 玻璃宿主。W1 回归 4 项（`error_kind` 统计与 `disableFailures()` 双模式）及 R9 健康 4 项继续通过；定向 4 文件 28 用例通过（日志 `artifacts/r26/logs/w4-targeted-tests.log`）。 |
| 类型 / 构建 / 全量单测 | `pnpm typecheck`、`pnpm build`、`pnpm test --maxWorkers=2` | 全部退出 0：typecheck 通过（`w4-typecheck.log`）；build 通过（`w4-build.log`）；受控并发 226 文件通过 / 4 跳过，1465 用例通过 / 22 跳过（`w4-full-test-workers2.log`，较 W3 基线 +1 文件 +8 用例）。 |
| 行数 / React Doctor / 边界 | `node scripts/check-core-line-limits.mjs`、React Doctor 0.9.23 本地（`--no-telemetry --no-supply-chain --no-score`）、`git diff` | 行数门禁全部通过（`SourcesSection.tsx` 293/420；`w4-core-line-limits.log`）；React Doctor 38 条可维护性警告、0 error / 0 security / 0 accessibility，官方分 NOT_RUN（`w4-react-doctor.log`）；`src/components/liquid-glass/` 0 diff；SQLite v23 / Backup v4 / MCP 51-9-7 / 既有 IPC 通道名不变；`release/r16..r25/`、冻结语料与 `docs/assets/social-preview.miora` 未触碰；未 push / tag / Release。 |

**W4 结论**：应用内运行时信源体检已纳入已启用可选源包、RSS 304 条件请求计数与停更/缺时字段，`source-quality` 增加本地停更估算；设置页轻量展示与单源复测四语齐备且无新增玻璃宿主。

## W5 聚类三轨调优、Embedding 真接线与 R26 端到端基准（2026-12-20，本轮基于 W4 `6126048`）

| W5 项目 | 命令 / 证据 | 实际结果 |
| --- | --- | --- |
| 轨道一 · Zero-AI 同语/运行时 | `src/core/clustering/{scoring,features,candidate-index,xlingual-engine}.ts`、`electron/backend/recluster.ts` | ① 统一口径：`CandidateIndex.weightFor` 使用归一化 IDF（`log1p((N+1)/(df+1))/log1p(N+1)`）× `staticNewsTermWeight`，与 pairwise 静态先验同尺度（单候选灰区对差异 <0.03）；② 补齐通用英语不规则动词/词干（去除 left/saw/found/rose/fell/led 等歧义词形），`normalizeEnglishToken` 单测覆盖；③ 删除狭窄硬编码 `ENTITY_ROLES`，改用“共享角色 facet（championship/album/space）+ 双方专属本体主体互斥 + 无共享标题数字/型号锚点”的通用语言学规则（跨语同样生效但更保守）；④ `generalizationPenaltyFactor` 保持既有泛化实体降权（r23 契约通过）；版本前缀扩展冲突（如 `v4.1-flash` vs `v4.1-flash-1214`）强否决且比较语境豁免；⑤ `CandidateIndex` 新增 Top-32 罕见信号候选池（低文档频 posting + 综合排名）、低内聚多来源簇抗链式桥接一致性检查、确定性 ID tie-break、`findGrayZoneCandidates` 灰区接口；⑥ `recluster.ts` 按 `(publishedAt, id)` 确定性入库排序；⑦ `features()` 在无导语时复用同一匹配结果，减少重复本体匹配与事件抽取。 | 共享核心保持纯 TS（0 Node/Electron 导入）。单测 `tests/r26-w5-clustering-tuning.test.ts` 8 项全绿（词形/歧义短别名/单泛实体/IDF 校准/灰区接口/Top-32 罕见池/确定性 tie/抗桥接）。 |
| 轨道二 · 跨语 `en-zh` 保守高精治理 | `src/core/clustering/xlingual-engine.ts`、`scoring.ts` | 同别名映射多实体的歧义短别名不进入索引（「时尚」不再误配）；跨币种金额不直接判矛盾、`num:` 与显式币种去重冲突；单实体弱证据（仅拉丁专名+实体双计）按 0.5/0.72 降权；版本前缀扩展冲突强否决。允许集实测：r17 tuning 128 对 P 0.9355 / R 0.9667；r24 dev 163 对 P 0.8679 / R 0.5476（基线 0.8627 / 0.5238，+2 TP）；r25 dev 178 对 P 1.0000 / R 0.2472（R25 生产沿用 R24 逻辑，未变）；未读取或分析冻结 600 validation / R24 holdout 70 / R25 留出 176/204 逐对错例。 |
| 轨道三 · Embedding 重排真接线 | `electron/backend/embedding-rerank-runtime.ts`、`embedding-reranker.ts`、`topic-store.ts`、`sync-engine.ts`、`recluster.ts`、`backend-ipc.ts`、`settings-service.ts`、`mcp/redaction.ts` | 默认 `enabled:false`（未启用零网络零调用）；仅灰区 `[0.14, 0.36)` 触发；`text_embeddings_cache` 读写；8s 超时/异常静默回退词法结果；单次同步共享 `EmbeddingRerankQuota`（默认 8 次上限）；凭据 `embedding-rerank-api-key:default` 仅经 `safeStorage` 读取并纳入 `isProtectedVaultKey()` 与 MCP 脱敏；`sync-engine` 在 RSS/适配器批次后调用、`topic-store` 提供 `reconcileEmbeddingReranks`、`reclusterRecentTopicsWithEmbedding` 在确定性重算后执行并接入 `backend:recluster-recent`（同步 `reclusterRecentTopics` 兼容保留）；未改变 SQLite v23 / Backup v4 / IPC 通道名 / SettingsV1。`tests/r26-w5-embedding-rerank.test.ts` 7 项 Mock 单测全绿（默认关闭、灰区迁移+缓存、超时回退、配额、OpenAI 凭据隔离+脱敏、recluster 路径、sync 路径+默认零外发）。 |
| R26 端到端基准（独立公开多源快照） | `tests/fixtures/r26-cluster-benchmark/{items.json,manifest.json,SHA256SUMS}`、`tests/r26-clustering-e2e-benchmark.test.ts`、`scripts/check-r26-cluster-overlap.mjs`、`scripts/benchmark-r26.mjs`、`artifacts/r26/clustering-report.json` | 57 条真实公开 RSS/Atom 标题/链接/摘要/时间快照，43 簇（10 个多条目簇、16 发布源、zh 28 / en 29），`SHA256SUMS` 锁定；`items.json` `202e375b…52cb`、`manifest.json` `92253c8f…87e4`；`check-r26-cluster-overlap.mjs` PASS（与 R17/R24/R25 的 id/标题/URL 零重叠）。Cluster-level B-Cubed：P **0.9368** / R **0.9415** / F1 **0.9392**；5 次随机入库顺序（seed 20261221）稳定性 F1 = [0.9882, 1.0000, 0.9882, 0.9882, 1.0000]，min **0.9882 ≥ 0.92**；早报黑洞 0 误并（digest 独立成簇、未被 3 个被提及事件吸入）、链式桥接 0 误并（OpenAI/Anthropic 桥接三事件保持三簇）；Mock Embedding 灰区收益：召回 0.9415→**0.9591**、F1 0.9392→**0.9478**（1 次调用、迁移 1 条、缓存 2 行），超时回退与词法基线指标完全一致（calls=1、fallbacks=1、moved=0）。整体语料仍有 6 处跨簇误并已如实记入报告，未放宽断言。 |
| 质量与阶段门禁 | `pnpm verbose` 命令见日志 `artifacts/r26/logs/w5/`：`typecheck.log`、`verify-r16.log`、`verify-r18-quality.log`、`verify-r24-quality.log`、`targeted-clustering-tests.log`、`benchmark-r26.log` | `pnpm typecheck` PASS；`pnpm verify:r16` 7 文件 39 用例全绿（300 派生回归 P/R 1.0）；`pnpm verify:r18:quality` PASS；`pnpm verify:r24:quality` PASS：dev P/R **0.8679 / 0.5476**，holdout P/R **0.9091 / 0.3333**（基线 ≥0.9000/0.3000），冻结 600 对整体 P/R **0.8883 / 0.7952**（`zh-zh 1.00/1.00`、`en-zh 1.00/1.00`、`en-en 0.8844/0.7887`）全部不低于硬基线；原 97%/90% 门槛仍如实 `WARN_NOT_MET`；`verify:r9` 类测试中 R9 golden P/R 1.0/1.0、300×1000 lookupMs **105.97ms**（≤250ms；并发稳定性通过特征复用优化）。定向命令 `npx vitest run tests/r26-clustering-e2e-benchmark.test.ts tests/r9-clustering-benchmark.test.ts tests/r21-clustering-and-mcp.test.ts` 3 文件 15 用例全绿；`node scripts/benchmark-r26.mjs` PASS（R26 基准 + 既有 R18–R24 performance 基准顺序零回归）；补充全量 `pnpm test --maxWorkers=2` 229 文件 / 1485 用例通过 / 22 跳过（4 文件跳过，日志 `artifacts/r26/logs/w5/full-test-workers2.log` 记录于前序运行；类型修复后定向与类型检查复跑通过）。 |
| 移动端边界与移动构建 | `pnpm build:mobile`、`pnpm mobile:sync`、`pnpm verify:mobile:a1`、日志 `artifacts/r26/logs/w5/mobile-sync.log`、`mobile-a1.log` | 共享核心改动未引入 Node/Electron 导入；`build:mobile` PASS，首屏入口 `dist-mobile/assets/index-C7qDttSG.js` **502,699 B**（≤ 819,200 B 硬线且 ≤ 550 KB 安全线；较 W4 502,545 B +154 B）；`verify:mobile:a1` 23/23 PASS。`pnpm mobile:sync` 在 `vite build` 成功后于 `npx cap sync android` 被本机 Node **v22.23.4** 低于 Capacitor CLI 要求（≥24.0.0）阻塞，记环境阻塞/NOT_RUN（未改产品代码，W6 复核）。 |
| 冻结与边界核对 | `git diff -- src/components/liquid-glass/`、`git status --short`、`git diff --name-only` | `liquid-glass` 0 diff；冻结语料与 `docs/design/r25/xlingual-audit-lock.json` 未触碰；`release/r16..r25/`、`docs/assets/social-preview.miora` 未动；SQLite v23 / Backup v4 / MCP 51-9-7 / SettingsV1 可选字段边界不变；未 push / tag / Release；不生成 `release/r26/`。 |

**W5 结论**：三轨聚类调优与 R21 Embedding 重排的真实运行时接线均已完成且默认关闭严守 Zero-AI First；R26 独立端到端基准、顺序稳定性、对抗样例、Mock Embedding 收益/超时回退全部通过；冻结与留出硬基线零退化，允许集 dev 精度/召回提升；仅 `mobile:sync` 的 Capacitor 同步步骤因本机 Node 版本限制未完成并如实留账。

## 波次状态

| 波次 | 需要的实测结果 | 当前 |
| --- | --- | --- |
| W1 聚类内核合拢 | 见上节 W1 收口实测 | 已完成（本地提交） |
| W2 瘦身与归并 | 10 文件行数、`check-core-line-limits` 棘轮、React Doctor ≤ 40 警告（0 error/security/a11y）、`build`、`verify:skill-sync`、`verify:i18n`、视觉矩阵 40/40 | 已完成（本地提交） |
| W3 信源体检 | `probe-before.json`、`probe-comments-r26.json`、解析器单测、默认 27/56、源包 11/目录 99/评论 12、实网 100% 后重锁 | 已完成（本地提交，见上节 W3 收口实测） |
| W4 运行时健康 | 304/停更/缺时字段单测、四语同步、0 新增玻璃宿主 | 已完成（基于 W3 `6878efe` 本地提交，见上节 W4 收口实测） |
| W5 聚类调优与基准 | 三轨整改、Embedding 默认关闭 + Mock 单测、R26 基准 B-Cubed/5x 稳定性 ≥ 0.92/0 误并/收益与回退、冻结集不退化 | 已完成（基于 W4 `6126048`，本轮本地提交；见下节 W5 收口实测） |
| W6 全量门禁 | 实施计划 §5 W6 全部 10 项逐项实测、串行实窗、离线 Android JVM 60/60、零发布卫生核对 | NOT_RUN |

未实测项一律记 `NOT_RUN`，软目标未达记 `WARN_NOT_MET`；不得用局部通过或历史阶段结果代替本轮实测。
