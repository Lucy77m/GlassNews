# R17 验收记录

> 更新时间：2026-12-17 01:10。未通过项保持真实失败/`NOT_RUN`，不得以工程单测替代独立真实样本、真人体验或打包态结论。

## 已执行 · 工程门禁（Windows 本地开发宿主）

| 项目 | 状态 | 结果 |
|---|---|---|
| `pnpm typecheck` | 通过 | web + node 0 错误 |
| `pnpm test` | 通过 | 85 文件通过 / 2 跳过（87）；687 通过 / 15 跳过（702） |
| `pnpm verify:i18n` | 通过 | 0 hardcoded Chinese UI strings across 209 active desktop files |
| `pnpm verify:skill-sync` | 通过 | skill docs in sync（25 tools / 4 resources） |
| `pnpm build` | 通过 | main / preload / renderer + `out/cli/glassnews.mjs` |
| `pnpm verify:r16` | 通过 | 7 文件 39 用例 |
| `pnpm verify:r17` | 通过 | 6 文件 33 用例（r17 时间与历史 8、差异引擎 8、头版 10、真实语料 2、r16 回访 4、R16 聚合回归 1） |
| `pnpm benchmark:r16` | 通过 | inbox P95 8.47ms、30 天趋势 P95 0.62ms、冷启动 30 天趋势 1822ms |
| `pnpm benchmark:r17` | 通过 | 10 万来源 / 100 万观测：头版 P95 **132.44ms**（目标 ≤150）、差异 0.07ms（≤100）、回访 0.04ms（≤150）、30 天趋势 0.96ms（≤300）；冷启动头版 141.4ms、首次生成 30 天趋势 1110.15ms；五条条目 |
| `pnpm verify:r11` | 通过 | 35 用例 + 全量 Playwright E2E（3 passed） |
| R17 桌面 E2E（`e2e/r17-front-page.spec.ts`） | 通过 | 源码态 Electron：概览显示要闻与数字变化、证据面板前后原句、返回概览、进入事件精读并返回；联网同步环境下重复通过（5.9s） |
| React Doctor `0.9.23` | 通过 | **0 errors**，269 warnings，Score 63/100（`artifacts/r17/react-doctor.txt`） |
| 核心文件行数 | 通过 | main 347/350、backend-service 60/250、App 290/450、ArticleReaderPane 483/500、SourcesSection 256/420、SwarmView 371/380 |
| 范围保护 | 通过 | `git diff -- src/mobile/` 为空；`plans/` 顶层仅 `SPEC.md` 与 `CURRENT.md`；未 push / tag / Release；R16 三个产物哈希复核一致（`artifacts/r17/sha256.txt`） |

## 已执行 · W5 独立真实新闻语料（有失败 / 未覆盖项）

语料：`tests/fixtures/r17-corpus/`（采集于 2026-12-16，窗口 2026-12-08 → 2026-12-16，**9 个自然日**、**90 个来源**、**7 个领域**（ai/culture/finance/hot/society/sports/tech）、2070 条公开标题+导语）。

| 项目 | 状态 | 结果 |
|---|---|---|
| 聚合验证集规模 | 达标 | 冻结验证集 600 对（210 正例 / 390 负例）；调优集 128 对（30 正 / 98 负）；按 `2026-12-15T00:00:00Z` 边界切分并剔除跨边界共享 rare-token 连接的验证条目 |
| `pnpm verify:r17:quality` · Precision | **未达标** | 验证集 Precision **79.22%**（目标 ≥97%）；调优集 76.19% |
| `pnpm verify:r17:quality` · Recall | **未达标** | 验证集 Recall **58.10%**（目标 ≥90%）；调优集 53.33%；TP 122 / FP 32 / FN 88 / TN 358 |
| 变化对（有效报道差异）验证集 | **NOT_RUN / 未冻结** | 近 9 天真实公开数据中同事件跨时间的可核对数字/日期/状态变化样本自然供给不足，未达到 ≥300 对（≥100 有效变化 + ≥150 困难负例）；`manifest.changePairs.status = NOT_RUN`，变化 Precision/Recall（≥95% / ≥75%）未测 |
| 结果文件 | — | `artifacts/r17/quality-report.json`、`tests/r17-quality.gate.ts`（门禁如实失败，未放宽阈值） |

标注限制（已记入 manifest）：单标注者、无第二人独立复核、非盲标注；候选池为 rare-token 重叠分层抽样而非全量 N² 配对；跨语言配对未做翻译消融。

## 已执行 · W7 实窗与 Windows 打包态

| 项目 | 状态 | 结果 |
|---|---|---|
| 实窗脚本 `verify:desktop` | 通过 | `artifacts/r6-desktop-verify.json` 26 项 checks，0 失败 |
| 实窗脚本 `verify:r7` | 通过 | `artifacts/screenshots/r7-desktop-report.json` 8 项，0 失败（含 1440×900 / 1180×760 截图与暖炭纸面） |
| 实窗脚本 `verify:r9`（源码态） | 通过 | `artifacts/screenshots/r9-desktop-report.json` 8 项，0 失败，console/page 0 错误 |
| 实窗脚本 `verify:r10` | 通过 | `artifacts/r10-verify-report.json` 14 项，0 失败 |
| 实窗脚本 `verify:r11` | 通过 | 35 用例 + 3 E2E 通过 |
| 源码探针 `probe:sources` | 102 / 103 通过 | `artifacts/r17/probe.json`：仅 `polymarket` 失败（HTTP 200，响应超过 4 MB 限制，count 0）；新增列 `parseableTime` 合计 2378、`sourceTimeKnown` 合计 2355 |
| 打包输出 | 完成（隔离目录） | `release/r17/`：`GlassNews-Setup-0.1.1-x64.exe`（138,361,286 B）、`GlassNews-Portable-0.1.1-x64.exe`（124,299,523 B）、`glassnews-skill-0.1.1.zip`；`release/r16/` 原样保留 |
| 产物哈希 | 已记录 | `artifacts/r17/sha256.txt`：r17 Setup `bd30293f…45ef2`、Portable `6c1a019c…52ef82`、skill `fdfdd664…0e283`；r16 三产物哈希与 R16 基线一致 |
| 打包态 `verify-r9-desktop --packaged` | 通过 | `artifacts/screenshots/r9-packaged-report.json`：隔离启动、加载渲染器与 SQLite v16、零错误、退出码 0 |
| 打包态 Playwright | 通过 | 3 passed（`artifacts/playwright/.last-run.json`：`passed`，无失败用例） |
| 便携版两轮重启 `verify-r11-portable.ps1` | 通过 | `artifacts/reports/packaged-report.json`：两轮均 `exit 0`、`version 16`、`integrity ok`、`retained true`；liveSources 第 1 轮 45 / 第 2 轮 234 |
| 资源与许可证报告 | 完成 | `artifacts/r17/resources.json`（direct 24 / packed 47 / fonts 306 / cjkFonts 101，全部宽松/OFL 等许可）；`artifacts/reports/packaged-report.json` 同批生成 |

## 取消 / NOT_RUN

| 项目 | 状态 | 说明 |
|---|---|---|
| W6 真人体验与竞品对照 | **已取消（用户 2026-12-17 决定）** | 不招募试读者、不做 30 秒/证据定位/转载识别任务与竞品计时；“30 秒读懂今天”体验目标未获真人证据 |
| 1440×900 / 1180×760 五纸面与四语实窗视觉抽检全矩阵 | NOT_RUN | 仅在 r7 / r9 截图中覆盖 1440 / 1180 与暖炭纸面抽检，未做五纸面 × 四语全矩阵人工抽检 |
| Linux / macOS 实机与签名 | NOT_RUN | 与既有边界一致 |

## 未达到 R17 最终完成定义的差距

1. **聚合质量门禁未达标**：基线聚合阈值的验证集 Precision 79.22% / Recall 58.10%，距 97% / 90% 目标差距显著（FP 32、FN 88）；需在不碰冻结验证集的前提下改聚类特征/阈值并以调优集校准后复测。
2. **报道差异（有效变化）门禁未测**：真实数据中可核对变化对供给不足，变化 Precision/Recall 未验证；确定性差异引擎仅由构造样本单测覆盖。
3. **W6 体验验证已取消**，产品体验结论缺真人证据。
4. 在上述 1–2 达标前，不得宣称 R17 完成或 0.1.1 可发布；本地产物仅作开发态验收存档。
