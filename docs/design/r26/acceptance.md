# Stage R26 验收账本

**W0 已完成：账本、基线快照与 3 项门禁毛刺已收口；W1–W6 尚未开始，不能据此宣布 R26 完成。** 起点为本地 `main` 的 `4cb4549`（Mobile A5 W7 并入后的基线）。上一阶段实测见 [R25 验收](../r25/acceptance.md)，移动并入见 [A5 验收](../mobile-a5/acceptance.md)。原始日志与基线快照位于本地忽略目录 `artifacts/r26/`（非 Git 发布文件）。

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

**W0 结论**：账本立项、基线快照与 3 项门禁毛刺已按计划完成并本地提交。默认并发下 R9/R20 计时断言的环境性波动按 R25 先例如实保留原始失败日志，受控 `--maxWorkers=2` 同一套原断言全绿；W1 尚未开始。

## 后续波次（尚未开始）

| 波次 | 需要的实测结果 | 当前 |
| --- | --- | --- |
| W1 聚类内核合拢 | `src/core/clustering/` 0 Node 导入、`pnpm verify:mobile:a1`–`a5`、`pnpm mobile:sync`、`verify:r16`、`verify:r18:quality`、`verify:r24:quality` 逐比特一致、`error_kind`/`global` 回归 | NOT_RUN |
| W2 瘦身与归并 | 10 文件行数、`check-core-line-limits` 棘轮、React Doctor ≤ 40 警告（0 error/security/a11y）、`build`、`verify:skill-sync`、`verify:i18n`、视觉矩阵 40/40 | NOT_RUN |
| W3 信源体检 | `probe-before.json`、`probe-comments-r26.json`、解析器单测、默认 27/56、源包 11/目录 99/评论 12、实网 100% 后重锁 | NOT_RUN |
| W4 运行时健康 | 304/停更/缺时字段单测、四语同步、0 新增玻璃宿主 | NOT_RUN |
| W5 聚类调优与基准 | 三轨整改、Embedding 默认关闭 + Mock 单测、R26 基准 B-Cubed/5x 稳定性 ≥ 0.92/0 误并/收益与回退、冻结集不退化 | NOT_RUN |
| W6 全量门禁 | 实施计划 §5 W6 全部 10 项逐项实测、串行实窗、离线 Android JVM 60/60、零发布卫生核对 | NOT_RUN |

未实测项一律记 `NOT_RUN`，软目标未达记 `WARN_NOT_MET`；不得用局部通过或历史阶段结果代替本轮实测。
