# R33 · 正文抽取提质 × 旧机性能瘦身 × 冷静阅读 × 分发收口验收账本

> 基线：`main@8273106`（`8273106533d75d0769a6d114f9a0ed79034da113`）。范围：**仅桌面端**；移动端暂停冻结直至用户指令解冻；**严格零发布**。
> 记账规则：未实测记 `NOT_RUN`，未达标记 `WARN_NOT_MET`，不得把未跑项写成 `PASS`；首红原始日志保留在 `artifacts/r33/`（不入库）。原始测量与门禁日志均留 `artifacts/r33/` 对应波次目录。

## 1. 分波总进度

| 波次 | 范围 | 本地提交 | 状态 |
| --- | --- | --- | --- |
| W0 | 立账本、冻结 SHA-256 快照、`out/renderer/assets/` chunk 明细、`8273106` 冷启动基线（8 次弃首次）、文档/卫生门禁 | 本地提交 `docs(r33-w0)`（hash 以 `git log` 为准） | 已完成（见第 3 节实测） |
| W1 | 正文抽取提质、自定义选择器、失败卡片闭环、四语、离线夹具与单测 | 本地提交 f1a05c2 | PASS（定向） |
| W2 | 5 项默认性能优化、轻负载模式、冷静阅读模式、入口与单测 | 本地提交（见 git log） | PASS（定向） |
| W3 | 包清单同步脚本与 `v0.1.2` 清单刷新、签名/总览文档、5 块日语精校 | 未提交 | `NOT_RUN`（未开始） |
| W4 | 实窗 spec、全量串行终检、同机前后交替冷启动、账本回填 | 未提交 | `NOT_RUN`（未开始） |

## 2. 目标验收矩阵（W1–W4 未执行项统一 `NOT_RUN`）

| 编号 | 验收项 | 判定标准 | 当前状态 |
| --- | --- | --- | --- |
| A1 | `customSiteSelectors` 契约与清洗 | 默认 `{}`；非法域名/超 100 条/>256 字符/控制字符/伪协议/非法选择器被拒；SQLite v24、266 IPC 不变 | PASS（离线定向） |
| A2 | Pre-Readability 预处理 | `data-src` 等懒加载属性安全归一 `src`、纯图片 `<noscript>` 展开、导航/推荐/评论/Cookie 容器剥离 | PASS（离线定向） |
| A3 | 内置站点配方与静态 JSON | 覆盖任务书 20 个公开站点选择器/元信息/静态 JSON 键；禁 `eval`；登录墙与 WAF 前置拦截不误放 | PASS（离线定向） |
| A4 | 多候选打分择优 | Cookie 短模板不冒充正文；选最干净完整 `ArticleBlock[]`；不破坏现有正文质量 | PASS（离线定向） |
| A5 | 阅读器失败卡片与选择器弹窗 | 原貌网页（合法外链）/重试/外部浏览器直达；非登录墙提供配置入口；更多菜单入口与状态/清除；Esc 逐层归还焦点；0 `window.prompt`、0 新增玻璃宿主；保存/清除立即刷新 | PASS（离线定向） |
| A6 | 5 项默认性能优化 | `listClusters` 不等待状态查询、重复 `listFeeds()` 消除；告警检查延后且 `main.ts ≤ 315`；`WatchlistView` 懒加载且分包合规；WebView 90s 回收可取消竞态且重开正常；同步让出且默认并发 6 | PASS（定向，实窗留 W4） |
| A7 | 轻负载模式（默认 `false`） | 并发 6→3、回收 90s→15s、`resolveMotionAttr()` 为 `'off'` 且还原 `appearance.motion`、非手动自动直译/抓图暂停且手动可用；设置行锚点 `desktop-low-load` 四语同步 | PASS（定向，实窗留 W4） |
| A8 | 冷静阅读模式（默认 `false`） | 4 处计数/热度噪音隐藏；未读筛选/已读降权/滚动续读保留；设置（`reading-calm-mode`）与 `Ctrl+K` 可切换并持久化 | PASS（定向，实窗留 W4） |
| A9 | 包管理器清单脚本与刷新 | 三份清单对齐 `v0.1.2` 已核验 SHA-256，无 `0.1.1` / `TO_BE_FILLED` 残留；`--check` / `--json` 正常；篡改或缺失哈希拒绝 | `NOT_RUN` |
| A10 | 签名与总览文档 | `CODE_SIGNING.md` 无 `v0.1.1` 现行口径遗留、含自查表；`.example` 未激活；`DESIGN.md` / `roadmap.md` 对齐 R32/R33 | `NOT_RUN` |
| A11 | 5 块日语精校 | 术语统一、无简体字残留与生硬机翻；四语键集与 `{var}` 100% 等价 | `NOT_RUN`（母语校对 `NOT_RUN`） |
| B1 | 静态、四语、MCP、设计变量、行数、红线、链接、巡检 | 全项 exit 0；React Doctor 干净源码 0 error/security/a11y、桌面 ≤10 / 总 ≤17（官方分 `NOT_RUN`） | `NOT_RUN` |
| B2 | 全量单测与性能单测 | `vitest run --maxWorkers=2`（或分片/1 worker）通过 + `pnpm test:perf` 单独通过；首红有日志 | `NOT_RUN` |
| B3 | 双构建与移动预算 | `pnpm build` 通过；`pnpm build:mobile` 通过、首屏 JS ≤ 819,200 B、移动端变量计算值零漂移 | `NOT_RUN` |
| B4 | 冻结边界核对 | `src/mobile/`、`android/`、`src/components/liquid-glass/`、`themes.css`、`palette.ts`、`sources-probe.json`、冻结聚类语料、`artifacts/r28/` 与基线哈希/`git diff 8273106` 零差异；SQLite 24 / Backup 4 / MCP 51-9-7 / 266 IPC 不变 | W0 基线快照与当前 0 diff `PASS`；W1–W2 冻结清单与差异复核 PASS，W3–W4 待复核 |
| B5 | 同机前后交替冷启动与包体 | `8273106` 基线构建 vs W4 构建交替各 ≥8 次弃首次，中位数与波动如实记录 | W0 基线已采集（见第 3 节）；W4 交替对比 `NOT_RUN` |
| B6 | 可选只读 Readability 抽样 | `probe-sources.mjs --sample-readability`（禁 `--write-lock`）结果如实记录 | `NOT_RUN`（W4 可选） |
| B7 | 严格串行桌面实窗 | `r33` spec（`--workers=1`）→ `test:e2e --workers=1` → 视觉矩阵 → R7 → R9 → R10 依次通过；玻璃宿主 ≤8、两类绘制 = 0、0 控制台/页面错误 | `NOT_RUN` |
| B8 | 严格零发布与本地收口 | 无 push/tag/Release/`release/r33/`/上游 PR；W0–W4 均为本地 commit，最终工作区干净 | W0–W2 本地提交；零发布持续遵守 |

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
| `pwsh.exe -NoProfile -File sweep-workbench.ps1`（经 PowerShell 工具执行） | `sweep-workbench: PASS`（0 告警），exit 0 | `PASS` |
| `AGENTS.md` 字节上限 | 9,244 B（同时满足 ≤10,000 B 与 ≤10,240 B） | `PASS` |
| `plans/SPEC.md` 字节上限 | 17,271 B（同时满足 ≤18,000 B 与 ≤18,432 B） | `PASS` |
| `plans/` 顶层文件数 | 仅 `CURRENT.md`、`SPEC.md` 两份（`archive/` 为既有目录） | `PASS` |
| 受保护路径 `git diff 8273106` | `src/mobile/`、`android/`、`src/components/liquid-glass/`、`src/styles/global/themes.css`、`src/styles/palette.ts`、`sources-probe.json` 与全部冻结语料 diff 输出为空 | `PASS` |
| 全量单测 / `typecheck` / E2E / 视觉矩阵 / R7-R10 / React Doctor | W0 任务书范围仅要求文档/卫生门禁与基线快照，上述项 W0 未执行，留 W1–W4 与 W4 终检 | `NOT_RUN` |

### 3.2 冻结资产 SHA-256 快照（W0 基线）

完整逐文件哈希与汇总见 `frozen-hashes-baseline-8273106.json` 与 `SHA256SUMS-baseline-8273106.txt`（`treeSha256` 为按相对路径排序后的 `<文件sha256>  <相对路径>\n` 清单再取 SHA-256）。Android 本地构建产物目录（`.gradle`、`build`）不计入（本次扫描也未发现这类未排除残留）。

| 目标 | 文件数 | SHA-256（文件哈希或目录 treeSha256） |
| --- | ---: | --- |
| `src/mobile/` | 141 | `91ea6934393254dcf0b57880baeb74190dec08801400f2e6255720803fe42055` |
| `android/` | 123 | `f15358e51a8c658642d006ff977e946c97771695021cc4507ade9f70945b66fe` |
| `src/components/liquid-glass/` | 22 | `b7eec19ec60f1bae6cbf5e874ef9c1ac8a29f62023011ed67845f282a5c42ee2` |
| `src/styles/global/themes.css` | 1 | `a7ae421e9c366b1e476c5378ef55ad11b9ef6e1178692141a0b84b2ebc680d17` |
| `src/styles/palette.ts` | 1 | `cd5056f8e917b24b3308a012ee734e20320cd8a2cfc4706ac8e5e973911b3820` |
| `tests/fixtures/sources-probe.json` | 1 | `37084123b6f38004cbb059291b45c1333d536e051cf57a587cebe090df9146c4` |
| `tests/fixtures/r17-corpus/` | 3 | `3a946666ca9c3091607e60503c1608f2a54917e135f8ae79f4a271a80a531865` |
| `tests/fixtures/r24-xlingual/` | 5 | `7b558b9515f7b8d7609348c3eb494af43a761e754307973902305ffbe2d0a3a2` |
| `tests/fixtures/r25-xlingual/` | 5 | `0cfaf3edb66469b56a69ab2c15e5844f42b891aafd3575829d58dd4a45b5a3eb` |
| `tests/fixtures/r26-cluster-benchmark/` | 3 | `f79bc863b15652737a0be9271a64201ffddbc223774d1e18ae19a550988d2411` |
| `tests/fixtures/clustering-golden.json` | 1 | `9d49372c4b870e23f1569f66353d79658437964f84e656193bdac770bcec51e0` |

**路径与不存在项如实记录：**
- `src/styles/themes.css` 在 `8273106` **不存在**：R31 已将主题样式迁入 `src/styles/global/themes.css`（已在上表守护）；W4 核对 `git diff 8273106 -- src/styles/themes.css` 为空即代表该旧路径未被重建。任务书中的 `src/styles/themes.css` 字样均按此事实执行。
- `artifacts/r28/`：本地不入库的历史产物目录，本机当前不存在（`exists=false`）；R33 不创建、不伪造该目录内容。
- `docs/assets/social-preview.miora`：受保护未跟踪文件，本机当前**不存在**（`exists=false`）；`sweep-workbench.ps1` 仅校验其不被 Git 跟踪（通过）。R33 全程不新建、不修改、不跟踪它。

### 3.3 `out/renderer/assets/` chunk 体积明细（`8273106` 基线构建）

全量 318 项明细见 `chunks-baseline-8273106.json` 与 `chunks-baseline-8273106.md`（`chunks.json` 含每个文件的原始与 gzip 字节数）。

| 类别 | 文件数 | 原始字节合计 | gzip（level 9）字节合计 |
| --- | ---: | ---: | ---: |
| JS | 38 | 5,332,327 | 1,324,582 |
| CSS | 2 | 414,534 | 109,755 |
| 字体（woff / woff2） | 278 | 11,821,776 | 11,826,464（woff 本身已压缩，gzip 略增） |
| **全部合计** | **318** | **17,568,637** | **13,260,801** |

主要 JS chunk（原始字节降序前 16 项，完整 38 项见 JSON/Markdown）：

| chunk 文件 | 原始 B | gzip B |
| --- | ---: | ---: |
| `i18n-locales-D5BOdN8F.js` | 1,448,098 | 423,586 |
| `index-DxdT5nd5.js` | 1,074,496 | 251,962 |
| `SettingsOverlay-BfMGBA44.js` | 570,238 | 108,515 |
| `vendor-react-CDhEkzaP.js` | 546,597 | 102,516 |
| `layer-stack-BKtrykRy.js` | 295,627 | 81,920 |
| `PulseView-DYAjrnCv.js` | 237,006 | 52,552 |
| `AiDeskView-BwH7a_Oh.js` | 175,962 | 36,127 |
| `liquid-glass-CdMoKLfE.js` | 166,459 | 51,232 |
| `vendor-BJ0Oip0r.js` | 140,991 | 36,954 |
| `engine-1xd9ah2z.js` | 127,730 | 39,974 |
| `GitHubView-CTIl-uNE.js` | 64,552 | 15,005 |
| `vendor-icons-BI2qMbiU.js` | 62,233 | 13,475 |
| `ChannelsView--Dv5TN7G.js` | 61,197 | 13,885 |
| `CommandPaletteModal-Da5TWZyo.js` | 55,373 | 13,976 |
| `DailyBriefingModal-BlwCDLu7.js` | 36,621 | 7,522 |
| `data-source-directory-BJ0f-Gth.js` | 31,313 | 6,732 |

构建附带提示（基线既有，`build-baseline.log` 原文留存，未改配置）：`QuickCaptureModal.tsx` 动态与静态混引导致 `[INEFFECTIVE_DYNAMIC_IMPORT]`；主进程 `net-client.ts`、`settings-service.ts` 同类提示。两份 CSS 为 `vendor-DNSnwCxO.css`（236,157 B，gzip 82,576 B）与 `index-C5QWJOrx.css`（178,377 B，gzip 27,179 B），合计 414,534 B。

### 3.4 `8273106` 冷启动基线（隔离临时 userData + 离线合成夹具，8 次弃首次）

- **夹具与方法**：先用真实应用将模板 `userData` 迁移到 **SQLite v24**（`storageGetStats().schemaVersion === 24`），关闭应用后用 `node:sqlite` 注入 **30 条离线合成话题**（`topics`/`sources`/`topic_sources`/`source_provenance`，标题统一前缀 `R33 基线合成新闻标题`）并 `wal_checkpoint(TRUNCATE)`。每次测量新建独立临时 `userData`，**只复制母本 `glassnews.db`（966,656 B）与离线 `settings.json`**（全部适配器/平台/RSS/源包关闭、`autoCheckOnStartup=false`），无 Chromium HTTP/代码缓存；设置 `GLASSNEWS_DISABLE_UPDATE_CHANNEL=1`、`GLASSNEWS_DISABLE_TRAY=1`、`closeBehavior='quit'`。窗口语言 `zh-CN`，尺寸为应用默认窗口尺寸。
- **计时口径**：`t0 = electron.launch()` 调用前的 Node `performance.now()`；两个里程碑分别用并行 `locator.waitFor({ state: 'visible' })` 完成时刻减 `t0`——导航可见为 `getByRole('navigation', { name: '核心视图' })`，首条新闻可见为首个可见的 `R33 基线合成新闻标题` 文本元素（每次命中均伴随 17 条 `data-pulse-key-row` 与 17 处标题渲染在 DOM，`frontLeadCount=0`）。每次之间 sleep 1.5s，严格串行单窗。
- **共启动 9 次**：第 1 次为预热（nav 3,350.7 ms / firstNews 4,080.1 ms）弃用；后 8 次有效样本全部 `ok=true`、**0 页面错误**，正常关闭耗时 228–260 ms。
- **机器与环境实测**：Windows（NT `10.0.26200`）、CPU `12th Gen Intel(R) Core(TM) i7-12700H`（20 逻辑线程）、物理内存 34,142,150,656 B（约 31.8 GiB，测量开始时空闲约 11.3 GiB）、Electron `45.8.2`、Node `v22.23.4`。（用户任务书称旧机并要求保守并发纪律，W0 保留 `--maxWorkers=2` 与串行实窗纪律不变；硬件参数以实测记录备查。）

| 里程碑（8 次有效样本） | 中位数 | 最小值 | 最大值 | P90 |
| --- | ---: | ---: | ---: | ---: |
| 启动到导航可见 | **3,379.25 ms** | 3,273.6 ms | 3,512.5 ms | 3,506.4 ms |
| 启动到首条新闻可见 | **4,137.3 ms** | 3,631.4 ms | 4,258.5 ms | 4,258.5 ms |

8 次逐次样本（ms，run 1–8）：
- 导航可见：`3297.1, 3273.6, 3512.5, 3377.4, 3415.3, 3365.0, 3381.1, 3506.4`
- 首条新闻可见：`4081.2, 3631.4, 4258.5, 4113.6, 4161.0, 4103.4, 4170.3, 4252.2`

原始逐次数据见 `cold-start-baseline-8273106.json`，运行日志见 `cold-start-baseline-8273106.log`；可复用脚本为 `measure-cold-start.mjs` 与 `collect-snapshot.mjs`（W4 前后交替对比须复用同一脚本与同一夹具）。**不直接拿本组数字与 R31 的 818/1,488 ms 比涨跌**：R31 的夹具缓存策略、窗口/视图状态与机器负载口径未完整留档，跨口径比较无意义；W4 按 ADR 采用同机前后交替测量。

### 3.5 W0 过程中发现的基线环境/工程事实（供 W1–W4 执行防踩坑）

1. **Bash 工具 cwd 盘符小写导致开发态实窗白屏（环境问题，非本次代码改动）**：WorkBuddy Bash 工具默认 `process.cwd()` 为 `d:\GlassNews`（小写盘符）。此环境下 Electron 主进程以 `file:///d:/...` 加载，`import.meta.dirname` 推导的 `rendererEntry()` 为 `file:///d:/GlassNews/out/renderer/index.html`（小写 d），而 Chromium 的 `event.senderFrame.url` 盘符被规范为大写 `D`（`file:///D:/...`）；`electron/ipc/trusted-sender.ts` 用 `actual.href === expected.href` 严格比较判定不受信任，`ipc.on` 分支将 `event.returnValue = null`，导致 `src/platform/stability.ts:2` 顶层 `stability.state().safe` 读取 `null.safe` 抛错、React 未挂载白屏。在脚本内 `process.chdir` 为大写盘符（或在 PowerShell 中 `Set-Location D:\GlassNews` 后运行，已实测其 `process.cwd()` 为 `D:\GlassNews`）后完全恢复。**W0 未改产品代码**；W4 从 Bash 运行 `test:e2e`、R7/R9/R10 等实窗脚本前必须统一大写盘符 cwd（或用 Node 包装 `process.chdir('D:\\GlassNews')` 后 spawn）。`isTrustedSender` 是否应规范化盘符大小写属产品健壮性议题，未获授权前 R33 不改动 IPC 校验逻辑。
2. **`electron/main.ts` 距既有 ≤315 行断言仅余 2 行**：当前 `main.ts` 为 **313 行**（脚本上限 350），`tests/r23-deeplink-and-local-doc.test.ts:614` 断言 `≤315`。W2 延后 `runPostSyncAlertCheck` 至 `setImmediate` 时必须净增 ≤2 行（或同步精简空行/写法），且移动前阅读该测试避免误触其它断言。
3. **阅读设置组件真实路径**：`ReadingDefaultsSection.tsx` 位于 `src/components/settings/sections/reading-export/ReadingDefaultsSection.tsx`（已在计划与交接中登记）。

## 4. 未执行与保留说明

- 全量单测、React Doctor、实窗 E2E、视觉矩阵、R7/R9/R10 在 W0 不执行（W0 仅文档与基线测量），状态统一 `NOT_RUN`，留 W4 终检执行。
- React Doctor 官方分、日语母语校对、Windows 代码签名/NSIS 真机安装卸载、macOS 公证与实体 Mac 验证、Linux 实窗验收：均非 R33 本轮可覆盖项，记 `NOT_RUN`（沿用 R32 口径）。
- `docs/assets/social-preview.miora` 在本机当前不存在；R33 不创建、不跟踪、不修改该路径，保持 `sweep-workbench.ps1` 校验通过。

## 5. W1 定向验收

首红 3 项见本机 artifacts/r33/w1/first-red.log。双 worker 下已有弹层组超时，单 worker 原阈值复跑 7 文件 61 项全过。typecheck、四语、Skill 同步、设计变量、行数与双构建均通过（final1–8.log）。缓存 content_source 为 TEXT，沿用 settings:set 和原阅读通道。使用受限 CSS 子集，未联网逐站验证，实窗留 W4。

## 6. W2 定向验收

- 本机 artifacts/r33/w2/red.log 保留首红 6 项。初跑发现 main.ts 按换行拆分为 316 行、搜索锚点前缀不兼容、默认设置精确断言缺新字段，以及服务端渲染不支持客户端订阅。精简空行后 315 行，诊断分组保留 diagnostics- 前缀，内层控件使用 desktop-low-load，精确断言增加默认 false，交互改用客户端挂载。
- verified1–8.log 全部通过。双工程类型、单 worker 定向 25 文件 204 项、四语、MCP 51/9/7、设计检查全零、核心行数、桌面和移动构建。构建仍有大块及静态与动态混合导入提示。未调整告警阈值。
- 延迟返回的首屏与状态请求验证并行和先显示正文列表，订阅复用状态快照。假时钟验证 90/15 秒回收、重开取消和销毁。持久化设置驱动全量同步并发 6/3、自动预取暂停与恢复。客户端验证计数、排名、阅读器热度显隐和命令切换。滚动续读未做实窗验证。
- 构建初试手动合并收藏模块导致共享依赖预加载，改回自动划分延迟依赖。桌面入口从 W0 的 1,074,496 B 变为 619,791 B，收藏模块 213,592 B 不在 HTML 预加载列表。仅为入口块数据，冷启动对照留 W4。
- W1 共享词典与设置曾进入移动产物。W2 利用既有移动构建标识排除新增桌面键，最终移动入口 521,516 B，符合项目单入口 819,200 B 预算。按 W0 脚本比较 frozen-hashes-w2.json 的 results 全部一致。相对 8273106，IPC 注册、preload、共享核心、同步 i18n 入口和冻结路径无差异。
- W3、W4 未执行。全量测试、独立性能套件、React Doctor、实窗和视觉矩阵均为 NOT_RUN。
