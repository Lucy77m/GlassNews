# Stage R26 验收账本

**W0–W2 已完成，W3–W6 未开始，不能据此宣布 R26 完成。** 起点为本地 `main` 的 `4cb4549`（Mobile A5 W7 并入后的基线）。上一阶段实测见 [R25 验收](../r25/acceptance.md)，移动并入见 [A5 验收](../mobile-a5/acceptance.md)。原始日志与基线快照位于本地忽略目录 `artifacts/r26/`（非 Git 发布文件）。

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

## 波次状态

| 波次 | 需要的实测结果 | 当前 |
| --- | --- | --- |
| W1 聚类内核合拢 | 见上节 W1 收口实测 | 已完成（本地提交） |
| W2 瘦身与归并 | 10 文件行数、`check-core-line-limits` 棘轮、React Doctor ≤ 40 警告（0 error/security/a11y）、`build`、`verify:skill-sync`、`verify:i18n`、视觉矩阵 40/40 | 已完成（本地提交） |
| W3 信源体检 | `probe-before.json`、`probe-comments-r26.json`、解析器单测、默认 27/56、源包 11/目录 99/评论 12、实网 100% 后重锁 | NOT_RUN |
| W4 运行时健康 | 304/停更/缺时字段单测、四语同步、0 新增玻璃宿主 | NOT_RUN |
| W5 聚类调优与基准 | 三轨整改、Embedding 默认关闭 + Mock 单测、R26 基准 B-Cubed/5x 稳定性 ≥ 0.92/0 误并/收益与回退、冻结集不退化 | NOT_RUN |
| W6 全量门禁 | 实施计划 §5 W6 全部 10 项逐项实测、串行实窗、离线 Android JVM 60/60、零发布卫生核对 | NOT_RUN |

未实测项一律记 `NOT_RUN`，软目标未达记 `WARN_NOT_MET`；不得用局部通过或历史阶段结果代替本轮实测。
