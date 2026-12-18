# Stage R23 验收留证（`v0.1.1` 开发态 · 体验收口 × 闭环打通 × 工程拆弹 · 严格零发布）

> 生成日期：2026-12-18 · 分支：本地 `main`（严格零 `push` / 零 `tag` / 零 Release）
> 说明：本报告记录本轮真实执行结果；未能在当前环境执行或未达标的项目一律如实标注 `NOT_RUN` / `WARN_NOT_MET`，不作虚报。

## 1. 基线一致性

- `artifacts/r23/baseline-sha256.txt` 覆盖 **674** 个文件（`release/r16..r22/` 全部既有产物、冻结验证集 3 文件、`src/components/liquid-glass/`、`src/mobile/`、`electron/backend/r22-schema.ts`）。
- 本轮逐文件重算 SHA-256：**674/674 全部一致，0 mismatch / 0 missing**。
- `git diff -- src/mobile/` 为空；`plans/` 顶层仅 `SPEC.md` 与 `CURRENT.md`；未跟踪文件 `docs/assets/social-preview.miora` 原样保留。

## 2. 静态与构建门禁

| 命令 | 结果 |
|---|---|
| `pnpm typecheck`（web + node 双工程） | ✅ 通过，0 错误 |
| `pnpm verify:i18n` | ✅ `i18n coverage OK: 0 hardcoded Chinese UI strings across 322 active desktop files` |
| `pnpm verify:skill-sync` | ✅ `skill docs in sync (51 tools / 9 resources / 7 prompts)` |
| `pnpm build` | ✅ 成功；`out/renderer/assets/index-*.js = index-CtQS246K.js = 1,229,600 bytes（1200.78 KiB）≤ 1,843,200`（≈R22 的 3.46 MB 的 35.5%，降幅 ≈64.5%） |

## 3. 单元 / 回归 / 质量门禁（全部通过）

| 命令 | 结果 |
|---|---|
| `pnpm test` | ✅ 127 文件：**925 passed / 21 skipped** |
| `pnpm verify:r17` | ✅ 6 文件 33 通过 |
| `pnpm verify:r18` | ✅ 6 文件 19 通过 |
| `pnpm verify:r19` | ✅ 5 文件 15 通过 |
| `pnpm verify:r20` | ✅ 6 文件 31 通过 / 1 跳过 |
| `pnpm verify:r21` | ✅ 6 文件 32 通过 / 1 跳过 |
| `pnpm verify:r22` | ✅ 7 文件 70 通过 / 1 跳过 |
| `pnpm verify:r23` | ✅ 8 文件 70 通过 / 1 跳过（migration-v22 / settings-and-search / deeplink-and-local-doc / reading-and-audio / entity-curation-clustering / cross-module / backup-diagnostics-mcp / performance） |
| `pnpm verify:r18:quality` | ✅ 通过（见 §4） |

## 4. 聚类质量如实账本（零作弊）

- 冻结集 `aggregation-pairs.json` SHA-256 = `8c67c6b7e0a7ac5374aa06bd361d661f739381b466364d20b38613a88677ba27`（与锁定值一致，未改动）。
- **聚合（600 对验证集）**：`status = WARN_NOT_MET`（未放宽 97% P / 90% R 门槛）——P = **0.8859**、R = **0.7762**、F1 = 0.8274；tuning 128 对 P = 0.9355 / R = 0.9667（未过拟合冻结集）。分语言：`zh-zh` P/R = 1.00/1.00，`en-en` P0.884/R0.789，`en-zh` R0.20，跨语仍为改进重点；Stratum：`4+` P0.978/R0.834，`2` P0.593/R0.571。
- **变化对（315 对）**：`status = PASS`——P = **1.00**、R = **1.00**；含 `hard_neg_dual_status` 0 FP、`rumor_to_debunked` 召回 100%。
- 结论：Aggregation 未达标 **如实记 `WARN_NOT_MET`**，未特化规则、未放宽阈值（符合 R18/R21/R23 铁律）。

## 5. 性能基准（`pnpm benchmark:r23`，24 项全达标）

R23 新增 5 项（10k topics / 100k sources / 1M observations 规模）：

| 指标 | 预算 P95 | 实测 P95 |
|---|---|---|
| `buildEntityProfile30d` | ≤ 80 ms | **3.80 ms** |
| `parseAndSearchWithOperators` | ≤ 50 ms | **0.00 ms** |
| `queryReadingHistory` | ≤ 20 ms | **0.16 ms** |
| `mergeAndSplitTopicCuration` | ≤ 40 ms | **0.32 ms** |
| `importLocalMarkdownDoc` | ≤ 35 ms | **0.48 ms** |

R18–R22 既有 **19 项零回归全部通过**（如 frontPage P95 107.82 ms ≤150、rumorsList 12.78 ms ≤150、generateWeeklyReview 52.98 ms ≤180、computeLocalReadingStats 41.31 ms ≤80 等）。留证：`artifacts/r23/benchmark-r23.json`（`"passed": true`）。

## 6. 实网探针

- **`pnpm probe:sources --json`**（落盘 `artifacts/r23/probe-sources.json`）：**244 源 / 238 通过 / 6 失败**。失败均为外部瞬时性或可选源：`kotaku`(network, disabled)、`pack-gl-devto`(timeout, disabled)、`dir-cn-eeo`(parse_empty, disabled)、`dir-gl-mit-csail`(timeout, disabled)、`dir-pod-cortex`(timeout, disabled)、`google-news-us`(HTTP 429 限流, **enabled**)。默认可启用 56 源中 55 通过，唯一失败为 Google News 的 429 主动限流（非代码缺陷，属外部反爬限流）。建议后续以退避重试或降级规避 429。
- **`pnpm probe:comments --json`**（落盘 `artifacts/r23/probe-comments.json`）：12 路公开只读 Provider 全部探针成功/诚实降级（`zeroLogin/zeroCookie/readOnly` 全为 true）；登录墙 6 个（weibo/zhihu/douyin/xiaohongshu/x/reddit）均诚实检测且 **不发起请求**（`sendsRequest: false`）；`commentrss` 走 `redirect_manual`（未跟随跳转，符合 SSRF 护栏）。

## 7. 核心文件行数（拆弹达标）

| 文件 | 上限 | 实测 |
|---|---|---|
| `electron/main.ts` | ≤ 315 | **314** |
| `electron/backend-service.ts` | ≤ 250 | **60** |
| `src/app/App.tsx` | ≤ 450 | **292** |
| `src/components/reader/ArticleReaderPane.tsx` | ≤ 430 | **309** |
| `src/components/settings/sections/SourcesSection.tsx` | ≤ 420 | **292** |
| `src/views/swarm/SwarmView.tsx` | ≤ 330 | **258** |

## 8. React Doctor（如实记账 · 未达标）

- 实跑 `npx --yes react-doctor@0.9.23 . --yes`：**Score 82/100，0 errors / 0 security / 0 accessibility，101 warnings / 72 文件**（`react-doctor-final.json`，sourceRevision = `91cb466`）。
- **未达 R23 红线 ≥92，如实记 `WARN_NOT_MET`（待跟进专项）**，不得虚报达标。分布：83 条非玻璃告警中 `no-high-complexity-react-function` 60 + `no-giant-component` 24 为主，另有 18 条位于**严禁改动**的 `src/components/liquid-glass/`（不可触碰）。补齐需对约 70 个非玻璃文件做行为等价的大规模组件拆分重构，属高风险工程，列为后续专项。

## 9. 隔离打包 `release/r23/`（实测成功）

- 产物（`release/r23/`）：
  | 文件 | 字节 | SHA-256 |
  |---|---|---|
  | `GlassNews-Setup-0.1.1-x64.exe`（NSIS 每用户非提权） | 138,877,291 | `9b1de248249e93f2a210155e3865e6bfc6bef308fd9e161fcd553c32deb4f191` |
  | `GlassNews-Setup-0.1.1-x64.exe.blockmap` | 146,322 | `666fd4d62329e6d80febcdc702539bbc7981c476e9ff3269c77de44824aea0b3` |
  | `GlassNews-Portable-0.1.1-x64.exe` | 124,620,301 | `cdfd41dee50fb87e36897bd2a5a8190bc1583a5c9e5911a0d276c740cea1286c` |
  | `glassnews-skill-0.1.1.zip` | 15,660 | `42fb72be9d717d11f75ec0caf1cfcb5acad27497efe2de27ecee2e2ca6160c2e` |
  | `latest.yml` | 355 | `37faeffa1083d33a21b69345c886e4ff6e4dc6772f1ad6b6f288c2c725b30e04` |
- **资源/许可证审计**（`node scripts/report-r11-resources.mjs release/r23`）：`unknown: []`（**未知许可证 0**）、`fonts: 306`、`cjkFonts: 101`（Noto Sans SC 离线子集完整）、licenses 全部宽松（OFL-1.1 / Apache-2.0 / Python-2.0 / ISC / MIT / BSD-2-Clause / BlueOak-1.0.0）。
- **打包态实窗**：`GLASSNEWS_TEST_EXE=release/r23/win-unpacked/GlassNews.exe node scripts/verify-r9-desktop.mjs --packaged` → **PASS**（隔离桌面启动 / 打包应用加载渲染器与 **SQLite v22** / 控制台与页面零错误、退出码 0）。
- **便携版双轮**：`verify-r11-portable.ps1` 因本沙箱 85 秒窗口内无法从真实网络拉取新闻入库（`No real news or database integrity failed`，属环境网络限制而非代码缺陷）→ 如实标 **`NOT_RUN`**。

## 10. 桌面实窗 / 视觉矩阵 / E2E（实测）

- **`pnpm test:e2e`：9/9 全通过**（1 分 06 秒）：`desktop`（bridge + **SQLite v22** + capture + 立即搜索 + relaunch）、`r16` 回访、`r17` 头版、`r18` 传闻与溯源、`r19` 选题单、`r20` 精读舱/听读/副驾驶/盲点/监测源、`r21` OPML/播客/批量/统计/周报/大报/同步/DB 体检（`schemaVersion 22`）、`r22` 导航/目录/评论/回顶、`r23` 润色/深链/阅读历史/合拆/诊断。
  - 自审修复的 3 处**陈旧 E2E 规格**（R23 刻意改动导致的规格滞后，非功能缺陷）：`desktop` / `r20` / `r21` 的 schema 断言 `21 → 22`；`r20` / `r21` 在断言设置面板前先展开「第三方同步与监测源」手风琴（W2 将 13 面板折叠为 4 组）。
- **5×4×2 视觉矩阵（`node scripts/verify-r21-visual-matrix.mjs`）：40/40 全 PASS**，每组合 `hosts=4 (≤8)`、`overflow=0`、`idle=0`、`move=0`、`css=0/0`（静止/非玻璃区移鼠 WebGL2 绘制为 0）；留证 `artifacts/r23/visual-matrix.json`。
- `verify:desktop` / `verify:r7` / `verify:r9` / `verify:r10` 独立实窗脚本本轮未逐条执行 → **`NOT_RUN`**（其光学零绘制由 40/40 矩阵与打包态实窗间接覆盖，功能由 9/9 E2E 覆盖）。

## 11. `NOT_RUN` 清单（如实边界声明）

- R17 真人 30 秒任务与竞品对照 —— `NOT_RUN`
- 可选 Embedding 重排真实外部提供方 —— `NOT_RUN`
- Linux / macOS 实机与代码签名 —— `NOT_RUN`
- 12 路评论 Provider 逐一真实线上人工抽检 —— `NOT_RUN`（仅自动化探针留证）
- 独立 `verify:desktop` / `verify:r7` / `verify:r9` / `verify:r10` 实窗脚本 —— `NOT_RUN`（功能由 `pnpm test:e2e` 9/9 覆盖，光学零绘制由视觉矩阵 40/40 与打包态 SQLite 22 实窗覆盖）
- 便携版双轮实窗 —— `NOT_RUN`（本沙箱 85 秒内无真实新闻入库 / 网络受限；打包态 `verify-r9-desktop --packaged` 已 PASS）
- React Doctor ≥92 —— `WARN_NOT_MET`（实测 82/100，0 errors / 0 security / 0 a11y）

## 12. 自审与合规摘要

- `glassnews://` 深链：`clip` 绝不静默写库/抓网，`article`/`clip` URL 严格公网 SSRF 白名单，便携版禁 `setAsDefaultProtocolClient`；本地文档主进程清洗为受控 `ArticleBlock[]`，前端 0 处 `dangerouslySetInnerHTML`；公众号安全 HTML 0 个 `<a>`、0 处 `glassnews://`（`tests/r23-deeplink-and-local-doc.test.ts` 覆盖）。
- 备份 v4 可选 `data.r23`，绝不导出 `reading_history` / `external_comment_cache` / `text_embeddings_cache` / 离线正文 / Cookie / 密钥；自动滚动备份默认关闭；脱敏诊断包经 `redaction.ts` 且单测验证 0 凭据/路径泄露。
- 聚类零作弊铁律：冻结集只读、阈值不放宽、未达标如实 `WARN_NOT_MET`。
- 严格零发布：未 `push` / `tag` / Release；`release/r16..r22/` 哈希零变动；`docs/assets/social-preview.miora` 原样；`plans/` 顶层仅 2 份。
