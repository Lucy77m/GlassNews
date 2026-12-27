# R33 · 正文抽取提质 × 旧机性能瘦身 × 冷静阅读 × 分发收口验收账本

> 基线：`main@8273106`（`8273106533d75d0769a6d114f9a0ed79034da113`）。范围：**仅桌面端**；移动端暂停冻结直至用户指令解冻；**严格零发布**。
> 记账规则：未实测记 `NOT_RUN`，未达标记 `WARN_NOT_MET`，不得把未跑项或环境受限失败写成 `PASS`；首红原始日志保留在 `artifacts/r33/`（不入库）。

## 1. 分波总进度

| 波次 | 范围 | 本地提交 | 状态 |
| --- | --- | --- | --- |
| W0 | 立账本、冻结 SHA-256 快照、`out/renderer/assets/` chunk 明细、`8273106` 冷启动基线（8 次弃首次）、文档/卫生门禁 | `2974ddf` | `PASS`（见第 3 节） |
| W1 | 正文抽取提质、自定义选择器、失败卡片闭环、四语、离线夹具与单测 | `f1a05c2` | `PASS`（定向 + W4 实窗） |
| W2 | 5 项默认性能优化、轻负载模式、冷静阅读模式、入口与单测 | `a95977f` | `PASS`（定向 + W4 实窗） |
| W3 | 包清单同步脚本与 `v0.1.2` 清单刷新、签名/总览文档、5 块日语精校 | `a317a17` | `PASS`（母语校对 `NOT_RUN`） |
| W4 | 实窗 spec、W1 React Doctor 3 项告警修复、全量串行终检、同机前后交替冷启动、账本回填 | 本地收口提交（见 `git log`） | 静态/单测/双构建/Doctor/R33 实窗/冻结边界 `PASS`；150% DPI 宿主下 4 项 E2E 与视觉矩阵/R7/R9/R10 的 `1180×760` 精确尺寸断言记 `WARN_NOT_MET`（见第 8 节） |

## 2. 目标验收矩阵

| 编号 | 验收项 | 判定标准 | 当前状态 |
| --- | --- | --- | --- |
| A1 | `customSiteSelectors` 契约与清洗 | 默认 `{}`；非法域名/超 100 条/>256 字符/控制字符/伪协议/非法选择器被拒；SQLite v24、266 IPC 不变 | `PASS`（单测 + W4 实窗 + 契约核对） |
| A2 | Pre-Readability 预处理 | `data-src` 等懒加载属性安全归一 `src`、纯图片 `<noscript>` 展开、导航/推荐/评论/Cookie 容器剥离 | `PASS`（单测 + W4 实窗） |
| A3 | 内置站点配方与静态 JSON | 覆盖任务书 20 个公开站点选择器/元信息/静态 JSON 键；禁 `eval`；登录墙与 WAF 前置拦截不误放 | `PASS`（单测 + W4 实窗） |
| A4 | 多候选打分择优 | Cookie 短模板不冒充正文；选最干净完整 `ArticleBlock[]`；不破坏现有正文质量 | `PASS`（单测 + W4 实窗） |
| A5 | 阅读器失败卡片与选择器弹窗 | 原貌网页（合法外链）/重试/外部浏览器直达；非登录墙提供配置入口；更多菜单入口与状态/清除；原生 `<dialog open>` + Esc 逐层归还焦点；0 `window.prompt`、0 新增玻璃宿主；保存/清除立即刷新 | `PASS`（单测 + W4 实窗 + Doctor 0 a11y） |
| A6 | 5 项默认性能优化 | `listClusters` 不等待状态查询、重复 `listFeeds()` 消除；告警检查延后且 `main.ts = 314 ≤ 315`；`WatchlistView` 懒加载（入口 `1,074,496 B → 619,791 B`，`-42.3%`）；WebView 90s/15s 回收与重开恢复；同步让出且默认并发 6 | `PASS`（单测 + W4 实窗 15s 回收与重开恢复） |
| A7 | 轻负载模式（默认 `false`） | 并发 6→3、回收 90s→15s、`resolveMotionAttr()` 为 `'off'` 且还原 `appearance.motion`、非手动自动直译/抓图暂停且手动可用；设置行锚点 `desktop-low-load` 四语同步 | `PASS`（单测 + W4 实窗设置切换与重启持久化） |
| A8 | 冷静阅读模式（默认 `false`） | 4 处计数/热度噪音隐藏；未读筛选/已读降权/滚动续读保留；设置（`reading-calm-mode`）与 `Ctrl+K` 可切换并持久化 | `PASS`（单测 + W4 实窗四处隐藏、重启持久与 `Ctrl+K` 恢复） |
| A9 | 包管理器清单脚本与刷新 | `scripts/sync-packaging-manifests.mjs` 刷新三份清单至 R32 已核验 `v0.1.2` SHA-256，无 `0.1.1` / `TO_BE_FILLED`；`--check` / `--json` 正常；篡改或缺失哈希拒绝 | `PASS`（`tests/r33/packaging-manifests.test.ts` 4/4 + `--check` exit 0） |
| A10 | 签名与总览文档 | `CODE_SIGNING.md` 清理 `v0.1.1` 现行口径并补可复现构建自查表；`.example` 未激活；`DESIGN.md` / `roadmap.md` 对齐 R32/R33 | `PASS`（`check-markdown-links.mjs` 0 死链 + `.github/workflows/signpath-release.yml` 不存在） |
| A11 | 5 块日语精校 | `modals.ts`、`aiDesk.ts`、`r21.ts`、`r22.ts`、`r23.ts` 术语统一、消除机翻与简体字残留；四语键集与 `{var}` 100% 等价 | `PASS`（`verify:i18n` + `tests/r14-i18n.test.ts` 12/12）；日语母语校对 `NOT_RUN` |
| B1 | 静态、四语、MCP、设计变量、行数、红线、链接、巡检、审计、Doctor | 全项 exit 0；React Doctor 干净源码 0 error / 0 security / 0 a11y / 0 perf，桌面 6 ≤ 10 / 总 13 ≤ 17（官方分 `NOT_RUN`） | `PASS`（首红日志 `artifacts/r33/w4/react-doctor-first-red.log`） |
| B2 | 全量单测与性能单测 | `vitest run --maxWorkers=1` 324/324 通过（2,068 passed / 22 skipped）+ 单独 `pnpm test:perf` 3/3 通过（5 passed / 1 skipped）；双 worker 首红保留 | `PASS`（`--maxWorkers=2` 首红留档 `artifacts/r33/w4/vitest-full.log`） |
| B3 | 双构建与移动预算 | `pnpm build` 通过；`pnpm build:mobile` 通过，移动首屏 JS `521.51 kB`（`≤ 819,200 B`）、移动端变量零漂移 | `PASS` |
| B4 | 冻结边界与契约核对 | 全部冻结目录/文件 SHA-256 与 W0 基线 `8273106` 0 差异；`git diff 8273106` 冻结路径、IPC/preload、共享核心抽取与同步 i18n 入口为 0 行；SQLite 24 / Backup 4 / MCP 51-9-7 / 266 IPC 不变 | `PASS`（`FROZEN_HASH_DIFFS: 0`） |
| B5 | 同机前后交替冷启动与包体 | `8273106` vs W4 ABBA 交替（各 1 预热弃用 + 8 有效样本）：入口块 `-42.3%`；导航中位数 `3,085.9 ms → 3,120.2 ms`（`+34.3 ms/+1.11%`），首条新闻 `3,854.8 ms → 3,843.05 ms`（`-11.75 ms/-0.30%`） | 已如实采集（明细见第 8.2 节） |
| B6 | 可选只读 Readability 抽样 | `node --experimental-transform-types scripts/probe-sources.mjs --sample-readability`（禁 `--write-lock`）：240/244 源通过（默认 56/56），裸 Readability 抽样 `12/48 ok`，锁表 0 改动 | 已如实采集（`artifacts/r33/w4/probe-readability.json`） |
| B7 | 严格串行桌面实窗 | `e2e/r33-extraction-performance-calm.spec.ts` **1/1 PASS**（含玻璃宿主 ≤8、静止/非玻璃区移鼠 WebGL2 绘制 = 0、0 控制台/页面错误）；全量 E2E **46/50**、视觉矩阵 **1/40（首项 1440×900 PASS）**、R7 **4/5**、R9 隔离启动 PASS、R10 核心 5/5 PASS —— 以上失败项均因本机 **150% DPI 屏幕（2560×1440@150%）下 Win32 1px 舍入使 `setContentSize(1180, 760)` 返回 `1180×761`** 触发既有 `innerHeight === 760` 精确断言超时 | `WARN_NOT_MET`（R33 自身实窗 `PASS`；既有 `1180×760` 精确高度断言受宿主 150% DPI 阻断，零代码退化，见第 8.3 节） |
| B8 | 严格零发布与本地收口 | 无 push/tag/Release/`release/r33/`/上游 PR；`.github/workflows/signpath-release.yml` 保持 `.example`；W0–W4 均为本地 commit，工作区干净 | `PASS` |

## 3. W0 基线与门禁实测（2026-12-26）

> W0 只改文档，未改任何产品代码、样式或配置；`8273106` 桌面构建在改账本前的干净工作区执行（`pnpm build` exit 0），原始文件位于本机 `artifacts/r33/w0/`（已 gitignore，不入库）。

### 3.1 W0 门禁实测

原始日志：`artifacts/r33/w0/hygiene-gates-node.log`、`artifacts/r33/w0/hygiene-sweep.log`、`artifacts/r33/w0/build-baseline.log`。

| W0 检查项 | 实测结果 | 状态 |
| --- | --- | --- |
| `node scripts/check-redline-coverage.mjs` | PASS（10 阶段 / 58 原始条目 / 60 句；基线 `51229c8`），exit 0 | `PASS` |
| `node scripts/check-markdown-links.mjs` | PASS（最终复检 198 份 Markdown / 763 条相对链接 / 0 死链），exit 0 | `PASS` |
| `node scripts/check-core-line-limits.mjs` | 全部 OK（49 项）；其中 `electron/main.ts` 313/350 | `PASS` |
| `node scripts/check-frozen-clustering-hash.mjs` | R17 600 对、R17 items、R24 `SHA256SUMS` 全部一致，exit 0 | `PASS` |
| `pwsh.exe -NoProfile -File sweep-workbench.ps1` | `sweep-workbench: PASS`（0 告警），exit 0 | `PASS` |
| `AGENTS.md` / `plans/SPEC.md` 字节上限 | `9,244 B`（≤10 KB） / `17,271 B`（≤18 KB） | `PASS` |
| `plans/` 顶层文件数 | 仅 `CURRENT.md`、`SPEC.md` 两份 | `PASS` |

### 3.2 冻结资产 SHA-256 快照（W0 基线，W4 核对 0 差异）

| 目标 | 文件数 | SHA-256（文件哈希或目录 treeSha256） | W4 核对 |
| --- | ---: | --- | --- |
| `src/mobile/` | 141 | `91ea6934393254dcf0b57880baeb74190dec08801400f2e6255720803fe42055` | 一致 |
| `android/` | 123 | `f15358e51a8c658642d006ff977e946c97771695021cc4507ade9f70945b66fe` | 一致 |
| `src/components/liquid-glass/` | 22 | `b7eec19ec60f1bae6cbf5e874ef9c1ac8a29f62023011ed67845f282a5c42ee2` | 一致 |
| `src/styles/global/themes.css` | 1 | `a7ae421e9c366b1e476c5378ef55ad11b9ef6e1178692141a0b84b2ebc680d17` | 一致 |
| `src/styles/palette.ts` | 1 | `cd5056f8e917b24b3308a012ee734e20320cd8a2cfc4706ac8e5e973911b3820` | 一致 |
| `tests/fixtures/sources-probe.json` | 1 | `37084123b6f38004cbb059291b45c1333d536e051cf57a587cebe090df9146c4` | 一致 |
| `tests/fixtures/r17-corpus/` | 3 | `3a946666ca9c3091607e60503c1608f2a54917e135f8ae79f4a271a80a531865` | 一致 |
| `tests/fixtures/r24-xlingual/` | 5 | `7b558b9515f7b8d7609348c3eb494af43a761e754307973902305ffbe2d0a3a2` | 一致 |
| `tests/fixtures/r25-xlingual/` | 5 | `0cfaf3edb66469b56a69ab2c15e5844f42b891aafd3575829d58dd4a45b5a3eb` | 一致 |
| `tests/fixtures/r26-cluster-benchmark/` | 3 | `f79bc863b15652737a0be9271a64201ffddbc223774d1e18ae19a550988d2411` | 一致 |
| `tests/fixtures/clustering-golden.json` | 1 | `9d49372c4b870e23f1569f66353d79658437964f84e656193bdac770bcec51e0` | 一致 |

`src/styles/themes.css`、`artifacts/r28/`、`docs/assets/social-preview.miora` 在基线与 W4 均不存在（`exists=false`），未新建、未跟踪。

### 3.3 W0 基线冷启动与 chunk 快照

- `8273106` 基线构建 `out/renderer/assets/` 入口 `index-DxdT5nd5.js` 为 `1,074,496 B`（gzip `251,962 B`），JS 38 文件合计 `5,332,327 B`（gzip `1,324,582 B`），CSS 2 文件 `414,534 B`。
- W0 单独冷启动基线（8 次有效样本）：导航可见中位数 `3,379.25 ms`（3,273.6–3,512.5 ms），首条新闻可见中位数 `4,137.3 ms`（3,631.4–4,258.5 ms）。W4 同机交替对照见第 8.2 节。
- W0 环境事实：Windows Bash 小写盘符 cwd 会触发 `trusted-sender` 盘符大小写严格比较，运行实窗前须统一大写盘符 `D:\GlassNews`。

## 4. 长期未执行项说明（`NOT_RUN`）

- React Doctor 官方在线评分（`--no-score` 离线规则强制禁用）、日语母语校对、Windows 代码签名与 NSIS 真机安装卸载、macOS Developer ID 公证与实体 Mac 验收、Linux 实窗与 GPU 验收、R17 独立样本与真人对照、付费模型真调用：均记 `NOT_RUN`。
- 移动端 Android Gradle/APK/模拟器构建与实测：本阶段按指令冻结，记 `NOT_RUN`（仅执行纯 Vite `pnpm build:mobile` 守预算）。

## 5. W1 定向验收（`f1a05c2`）

首红 3 项见本机 `artifacts/r33/w1/first-red.log`。双 worker 下已有弹层组超时，单 worker 原阈值复跑 7 文件 61 项全过。typecheck、四语、Skill 同步、设计变量、行数与双构建均通过（`final1–8.log`）。缓存 `content_source` 为 TEXT，沿用 `settings:set` 和原阅读通道。

## 6. W2 定向验收（`a95977f`）

- 本机 `artifacts/r33/w2/red.log` 保留首红 6 项（`main.ts` 316 行、锚点前缀、默认设置断言与客户端挂载）。精简空行后 `main.ts` 为 314–315 行，25 文件 204 项定向单测与双构建通过。
- 桌面入口从 W0 的 `1,074,496 B` 降至 `619,791 B`，收藏模块 `213,592 B` 不在 HTML 预加载列表；移动入口 `521,516 B`（≤ `819,200 B`）。

## 7. W3 定向验收（`a317a17`）

- **先红后绿**：先新建 `tests/r33/packaging-manifests.test.ts` 跑红并留档 `artifacts/r33/w3/first-red.log`（4 失败，`sync-packaging-manifests.mjs` 尚未创建）；随后实现零依赖 `scripts/sync-packaging-manifests.mjs` 并依据 [R32 验收](../r32/acceptance.md) 已核验 `v0.1.2` SHA-256 同步三份清单（Scoop / Winget / Homebrew），清除全部 `0.1.1` 与 `TO_BE_FILLED` 占位。
- **文档对齐**：更新 `docs/CODE_SIGNING.md`（清理 `v0.1.1` 现行口径、新增 SignPath 申请前本地可复现构建自查表、记录清单脚本并确认 `.github/workflows/signpath-release.yml` 未激活）、`docs/DESIGN.md` 与 `docs/roadmap.md` 至 R32/R33 现行状态。
- **5 块日语精校**：精校 `src/i18n/locales/ja-JP/` 下 `modals.ts`、`aiDesk.ts`、`r21.ts`、`r22.ts`、`r23.ts`，消除机翻误译（如 `控除`→`推演`、`面接`/`密着取材`→`インタビュー`、`材料を輸入する`→`素材を取り込む`、`気温差`→`温度差`、`倉庫`→`リポジトリ`、`銘柄`/`新刊`→`トピック`、`空`/`ストリップ`→`日`/`件）`）并统一术语；过程中 `tests/r14-i18n.test.ts` 拦下 2 处与中文相同字符串，修正后 12/12 全过。**日语母语校对如实记 `NOT_RUN`**。
- **波次门禁**：`typecheck`、`tests/r33/packaging-manifests.test.ts` + `tests/r14-i18n.test.ts`（16/16）、`sync-packaging-manifests.mjs --check --json`、`verify:i18n`（648 文件 0 硬编码）、`verify:skill-sync`（51/9/7）、`check-markdown-links.mjs`（198 份 / 784 链接 0 死链）、`check-redline-coverage.mjs`、`check-core-line-limits.mjs`、`check-design-tokens.mjs`、`sweep-workbench.ps1`、`pnpm build`、`pnpm build:mobile` 全绿（日志见 `artifacts/r33/w3/gates.log`、`build-desktop.log`、`build-mobile.log`）。

## 8. W4 全量串行终检与同机对照（2026-12-26）

### 8.1 静态、单测、双构建与 React Doctor

| 检查项 | 实测结果 | 原始日志 | 状态 |
| --- | --- | --- | --- |
| 静态与卫生全套件 | `typecheck`、`verify:i18n`（648 文件 0 硬编码）、`verify:skill-sync`（51/9/7）、`check-design-tokens.mjs`（全 0）、`check-core-line-limits.mjs`（`main.ts` 314/350 ≤315）、`check-redline-coverage.mjs`（10/58/60）、`check-markdown-links.mjs`（198/784 0 死链）、`sync-packaging-manifests.mjs --check`（v0.1.2 OK）、`sweep-workbench.ps1`（0 告警）、`pnpm audit:prod`（0 漏洞）全部 exit 0 | `artifacts/r33/w4/static-and-builds.log` | `PASS` |
| 全量单测（`--maxWorkers=2` 首跑） | 323/324 文件通过（2,067 passed / 22 skipped），`tests/r31/layer-stack.test.ts` 1 项在双 worker 负载下超时（与 W1 记录一致）；单 worker 复跑该文件 7/7 通过（1.26s） | `artifacts/r33/w4/vitest-full.log`、`vitest-layer-stack-w1.log` | 首红留档 |
| 全量单测（`--maxWorkers=1` 最终构建代码） | **324 passed / 4 skipped（328 文件），2,068 passed / 22 skipped（2,090 用例），0 失败** | `artifacts/r33/w4/vitest-full-w1-final.log` | `PASS` |
| 独立性能套件（`pnpm test:perf`） | **3 passed（3 文件），5 passed / 1 skipped（6 用例），0 失败**（R9 300×1000 133.4ms < 250ms） | `artifacts/r33/w4/vitest-perf.log` | `PASS` |
| 双端构建与冻结边界 | `pnpm build` 通过，桌面入口 `index-5TibQS5b.js` = `619,791 B`（gzip `153,363 B`，较基线 `1,074,496 B` 降 **-42.3%**）；`pnpm build:mobile` 通过，移动入口 `521.51 kB`（≤ `819,200 B`）；冻结路径与 IPC/preload/共享核心 SHA-256 及 `git diff 8273106` 全部 0 差异 | `artifacts/r33/w4/frozen-hashes-w4-final.json`、`chunks-w4-final.json` | `PASS` |
| React Doctor（`0.9.23` 固定 4 禁止项） | 首跑报 16 项含 W1 引入的 1 项 a11y（`SiteSelectorModal.tsx` 非原生 `<dialog>`）、1 项 perf（`article-recipes.ts` 数组查表）与 1 项 `only-export-components`（首红留档 `react-doctor-first-red.log`）。改用原生 `<dialog open>`、抽离 `site-selector-rule.ts` 并改为 `Set.has` 后复跑：**0 errors / 0 security / 0 accessibility / 0 performance，桌面 6 ≤ 10 / 移动 7 / 总 13 ≤ 17**；官方分 `NOT_RUN` | `artifacts/r33/w4/react-doctor-first-red.log`、`react-doctor.log` | `PASS`（官方分 `NOT_RUN`） |
| 只读 Readability 抽样（可选） | Node 24 strip-only 模式因既有 `src/core/sync-backoff-pure.ts` 参数属性报错，改用 `node --experimental-transform-types scripts/probe-sources.mjs --sample-readability --report artifacts/r33/w4/probe-readability.json`（禁 `--write-lock`）：**240/244 源通过（默认 56/56）**，脚本内置裸 Readability 抽样 `12/48 ok`，`tests/fixtures/sources-probe.json` 零改动 | `artifacts/r33/w4/probe-readability.log`、`probe-readability.json` | 已如实记录 |

### 8.2 同机前后交替冷启动对照与首屏包体对比

使用临时 detached git worktree 编译基线 `8273106`（用后即删），与 W4 构建在同一台机器（Windows NT `10.0.26200`、i7-12700H 20 线程、32 GiB RAM、Electron `45.8.2`、Node `v24.22.3`）上采用 **ABBA 交替配对**（同口径 30 话题离线 SQLite v24 模板、各 1 次预热弃用 + 8 次有效采样，全部 18 次启动 0 页面错误，原始数据见 `artifacts/r33/w4/cold-start-interleaved.json`）：

| 指标 | 基线 `8273106` | W4 当前构建 | 变化 |
| --- | ---: | ---: | ---: |
| 渲染首屏入口 JS（原始 / gzip） | `1,074,496 B` / `251,962 B` | `619,791 B` / `153,363 B` | **-454,705 B（-42.3% / -39.1% gzip）** |
| 桌面渲染 JS 合计（原始） | `5,332,327 B`（38 文件） | `5,350,181 B`（45 文件） | +17,854 B（拆包后按需加载，Watchlist 213.6 KB 移出首屏预加载） |
| 移动首屏入口 JS（预算 ≤ 819,200 B） | `521.51 kB` | `521.51 kB` | `0 B`（移动端 0 改动） |
| 冷启动到导航可见（中位数 / min–max / P90） | `3,085.9 ms`（3,045.4–3,153.1 / 3,153.1） | `3,120.2 ms`（3,079.8–3,186.4 / 3,186.4） | `+34.3 ms`（`+1.11%`，运行期噪声范围内） |
| 冷启动到首条新闻可见（中位数 / min–max / P90） | `3,854.8 ms`（3,767.6–3,889.5 / 3,889.5） | `3,843.05 ms`（3,812.5–3,912.1 / 3,912.1） | **`-11.75 ms`（`-0.30%`）**；导航→首条新闻间隔 `768.9 ms → 722.85 ms`（`-46.05 ms`） |

说明：在本机 20 线程 NVMe 环境下，Electron 进程启动与全新 Chromium 空 profile 初始化固定占 ~3.0s，因此冷启动总耗时改善温和；R33 性能收益主要体现在首屏入口 JS 瘦身 42.3%、消除启动与切页冗余 `listFeeds()`、原貌网页 90s/15s 空闲独立渲染进程自动回收与低负载模式下的并发/预取收敛。

### 8.3 严格串行桌面实窗队列

| 实窗项 | 实测结果 | 原始日志 | 状态 |
| --- | --- | --- | --- |
| `e2e/r33-extraction-performance-calm.spec.ts --workers=1` | **1/1 PASS**（28.5s）：离线回环夹具验证少数派站点配方 + `data-src` 懒加载图还原 + Cookie/噪点剥离、失败卡片 4 按钮直达、单域名选择器校验/保存立即刷新/清除恢复、轻负载 `data-motion="off"` 与原貌网页真实 15s 空闲进程回收及重开恢复、冷静模式 4 处计数/热度隐藏与重启持久化 + `Ctrl+K` 恢复、玻璃宿主 ≤8、静止与非玻璃区移鼠 WebGL2 绘制 = 0、0 控制台/页面错误 | `artifacts/r33/w4/e2e-r33-final.log` | `PASS` |
| `pnpm test:e2e -- --workers=1`（全量 50 项） | **46/50 PASS**（含 R16–R24、R29 原貌快捷键 6/6、R30、R31 键盘/弹层/视觉基础、R33 全部通过）；4 项失败（`r29-ux-honesty-and-ja-layout` ×2、`r31-realtime-page` ×2）全部停在既有 `e2e/helpers/r29-electron-fixture.ts:153` 等待精确 `innerHeight === 760` 超时 | `artifacts/r33/w4/e2e-full.log` | `WARN_NOT_MET`（宿主 150% DPI 1px 舍入） |
| `node scripts/verify-r21-visual-matrix.mjs` | 第 1 组 `studio-white · zh-CN · 1440×900` **PASS**（`hosts=4 overflow=0 idle=0 move=0 css=0/0`）；第 2 组 `1180×760` 在既有 `setViewport` 等待精确 `innerHeight === 760` 超时中断 | `artifacts/r33/w4/visual-matrix.log` | `WARN_NOT_MET`（宿主 150% DPI 1px 舍入） |
| `pnpm verify:r7` | **4/5 PASS**（R7.1 隔离冷启动、R7.2 Loopback 更新、R7.3 SQLite/备份 IPC、R7.4 J/K/S 刷流与防瞬移全过）；第 5 项 `verify-r7-desktop.mjs:282` 断言 `[1180, 760]` 收到 `[1180, 761]` | `artifacts/r33/w4/verify-r7.log` | `WARN_NOT_MET`（宿主 150% DPI 1px 舍入） |
| `pnpm verify:r9` | 隔离桌面启动 **PASS**；`verify-r9-desktop.mjs:178` 断言 `[1180, 760]` 收到 `[1180, 761]` | `artifacts/r33/w4/verify-r9.log` | `WARN_NOT_MET`（宿主 150% DPI 1px 舍入） |
| `pnpm verify:r10` | **5/5 Swarm 核心项 PASS**（隔离启动、回环槽位、快捕入库、空态入口、流式基准推演与落盘总评全过）；`verify-r10-desktop.mjs:383` 断言 `[1180, 760]` 收到 `[1180, 761]` | `artifacts/r33/w4/verify-r10.log` | `WARN_NOT_MET`（宿主 150% DPI 1px 舍入） |

**宿主 150% DPI 根因核实**：本机显示器为 `2560×1440 @ 150% DPI`（逻辑工作区 `1707×960`）；`electron/window-state.ts` 相对 `8273106` 为 0 diff（`MIN_WINDOW_HEIGHT = 760` 未动）。在 150% DPI 下 Win32 `setContentSize(1180, 760)` 存在 +1px 逻辑高度舍入返回 `[1180, 761]`，触发上述既有测试脚本的精确等值断言；按红线严禁修改既有测试脚本或放宽阈值，故全部如实记为 `WARN_NOT_MET`（在 100% DPI Windows CI Runner 上无此 1px 偏差）。
