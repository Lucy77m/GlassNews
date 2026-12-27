# R34 · 多视角报道对照 × PDF/.eml 多格式全功能精读 × 知识回流闭环验收账本

> 基线：`main@f8a755e`（`f8a755e51fdf74e73e45ea62d1aadf1004cacf1d`）。范围：**仅桌面端**；移动端绝对冻结；**严格零发布**。
> 记账规则：未实测记 `NOT_RUN`，未达标记 `WARN_NOT_MET`，严禁修改既有旧验收脚本或放宽阈值；首红原始日志保留在 `artifacts/r34/`（不入库）。

## 1. 分波总进度

| 波次 | 范围 | 本地提交 | 状态 |
| --- | --- | --- | --- |
| W0 | 立账本（5 份文档 + INDEX/AGENTS/SPEC/CURRENT）+ `artifacts/r34/w0/` 冻结资产 SHA-256 快照 + 文档/卫生门禁 | 本地提交（见 `git log`） | `PASS`（见第 3 节） |
| W1 | SQLite v25 幂等迁移与 `pre-v25` 快照 + Backup v4 往返 + MCP `SUPPORTED_SCHEMA_VERSION=25` + `unpdf`/`postal-mime` PDF/`.eml` 解析与 `local-doc://` 全功能精读舱 | `62e71dd` | `PASS` |
| W2 | 五维确定性多视角对照引擎 + 按需 AI 分歧简报 + 5 个受控 `r34:*` IPC + 头版与 `ContrastDrawer` 视图 + 四语 | `ec0921f` | `PASS` |
| W3 | Zero-AI 历史记忆回流（0 命中 `null`）+ 每日高亮间隔回顾与晨报可关闭入口 + 副驾驶 4 档范围切换与站内引用直跳 + 四语 | `39d00b3` | `PASS` |
| W4 | `e2e/r34-framing-docs-recall.spec.ts` + 全量串行终检 + 缺陷修复 + 账本回填 | 本地提交（见 `git log`） | `PASS`（B4 含 `WARN_NOT_MET`，见第 6 节） |

## 2. 目标验收矩阵

| 编号 | 验收项 | 判定标准 | 当前状态 |
| --- | --- | --- | --- |
| A1 | SQLite v25 迁移与 `pre-v25` 快照 | `v13–v24→v25` 幂等升级；`local_imported_docs` 扩展 `pdf`/`eml` 与元信息且零丢行；`article_highlights` 新增 4 复习列与索引；`pre-v25` 快照生成且 `listSnapshots` 兼容 `pre-v23`/`24`/`25` | `PASS` |
| A2 | Backup v4 与 MCP 51/9/7 契约 | Backup v4 兼容 v1–v4 并无损往返新字段、绝不导出凭据或缓存；MCP 保持 51/9/7 不增删、`SUPPORTED_SCHEMA_VERSION=25` 且 `ask_local_library`/`list_local_docs` 兼容新格式与范围 | `PASS` |
| A3 | 桌面专属 PDF/`.eml` 解析与许可防火墙 | 仅 `electron/backend/` 引入 `unpdf`（MIT）与 `postal-mime`（MIT-0），`src/core/` 与 `src/mobile/` 0 引入；`check-licenses.mjs` 与 `pnpm audit:prod`（0 漏洞）通过、`THIRD_PARTY_NOTICES.md` 已登记；PDF 扫描件诚实报错、`.eml` 去脚本/像素/退订、入 FTS5 | `PASS` |
| A4 | `local-doc://` 全功能精读舱接入 | 零网络直读入 `ArticleReaderPane`（支持高亮/免 Key 直译/听读/`Ctrl+F`/目录/加入选题单），隐藏外网专有按钮并拦截非法外链；拖放与快捕支持 `.pdf`/`.eml` | `PASS` |
| A5 | 多视角报道对照与按需 AI 分歧简报 | 五维中性阵营（禁政治标签）、转载折叠、独有数字/日期/实体、最早可信时间与时间差（`unknown` 不伪造）、未覆盖盲点；按需 AI 分歧简报验 `reportModel` 与真实 `[S#]` 引用；落地头版与 `ContrastDrawer` | `PASS` |
| A6 | 5 个受控 `r34:*` IPC 与 266 原 IPC 零删改 | 266 个既有 IPC 名零改动；5 个 `r34:*` 通道经 `registerTrustedIpc` 注册；`electron/main.ts ≤ 315` | `PASS` |
| A7 | Zero-AI 历史记忆回流 | 纯本地查高亮/选题单/本地文档并排除当前项；0 命中严格 `null` 不占位；命中展示可折叠轻条（0 新增玻璃宿主）且点击直跳 | `PASS` |
| A8 | 每日高亮间隔回顾与晨报轻入口 | 确定性 `[1, 3, 7, 14, 30]` 天阶梯；`HighlightsTab` 顶部可折叠回顾卡（记住了/明天再看/不再提醒/定位原文）；`DailyBriefingModal` 可关闭轻入口受 `SettingsV1.reading.showDailyReviewInBriefing` 控制 | `PASS` |
| A9 | 副驾驶 4 档范围切换与站内引用直跳 | 支持当前上下文 / 我的知识库（`library`）/ 指定选题单（`dossier`）/ 全库热榜；Zero-AI 与可选 BYOK/Ollama 生效；`local_doc`/`highlight`/`dossier`/`topic` 引用站内直跳 | `PASS` |
| B1 | 静态、四语、MCP、设计变量、行数、红线、链接、许可、巡检、审计、Doctor | 全项 exit 0；React Doctor 干净源码 0 error/security/a11y、桌面 ≤ 10 / 总 ≤ 17（官方分 `NOT_RUN`） | `PASS` |
| B2 | 全量单测（`--maxWorkers=1`）与 `pnpm test:perf` | 全量单测 0 失败，性能套件独立运行 0 失败 | `PASS` |
| B3 | 双构建与移动绝对冻结边界 | `pnpm build` 通过；`pnpm build:mobile` 首屏 JS ≤ 819,200 B、0 `unpdf`/`postal-mime`/Node 导入；冻结路径 `git diff f8a755e` 与 W0 SHA-256 全 0 差异 | `PASS` |
| B4 | 严格串行桌面实窗（大写 `D:\GlassNews`） | `e2e/r34-framing-docs-recall.spec.ts` 100% PASS；全量 E2E、视觉矩阵、R7/R9/R10 严禁改旧脚本并如实记账（150% DPI 1px 舍入记 `WARN_NOT_MET`） | R34 新增实窗 2/2 `PASS`；旧脚本 `WARN_NOT_MET`（第 6 节） |
| B5 | 严格零发布与本地收口 | 无 push/tag/Release/`release/r34/`/上游 PR；`.github/workflows/signpath-release.yml` 保持 `.example`；W0–W4 均本地提交且工作区干净 | `PASS` |

## 3. W0 基线与门禁实测（2026-12-27）

> 原始快照位于本机 `artifacts/r34/w0/`（已 gitignore，不入库）。

### 3.1 W0 冻结资产 SHA-256 快照（基线 `f8a755e`）

| 目标 | 文件数 | SHA-256（文件哈希或目录 treeSha256） | W4 核对 |
| --- | ---: | --- | --- |
| `src/mobile/` | 141 | `91ea6934393254dcf0b57880baeb74190dec08801400f2e6255720803fe42055` | `PASS` |
| `android/` | 123 | `f15358e51a8c658642d006ff977e946c97771695021cc4507ade9f70945b66fe` | `PASS` |
| `src/components/liquid-glass/` | 22 | `b7eec19ec60f1bae6cbf5e874ef9c1ac8a29f62023011ed67845f282a5c42ee2` | `PASS` |
| `src/styles/global/themes.css` | 1 | `a7ae421e9c366b1e476c5378ef55ad11b9ef6e1178692141a0b84b2ebc680d17` | `PASS` |
| `src/styles/palette.ts` | 1 | `cd5056f8e917b24b3308a012ee734e20320cd8a2cfc4706ac8e5e973911b3820` | `PASS` |
| `tests/fixtures/sources-probe.json` | 1 | `37084123b6f38004cbb059291b45c1333d536e051cf57a587cebe090df9146c4` | `PASS` |
| `tests/fixtures/r17-corpus/` | 3 | `3a946666ca9c3091607e60503c1608f2a54917e135f8ae79f4a271a80a531865` | `PASS` |
| `tests/fixtures/r24-xlingual/` | 5 | `7b558b9515f7b8d7609348c3eb494af43a761e754307973902305ffbe2d0a3a2` | `PASS` |
| `tests/fixtures/r25-xlingual/` | 5 | `0cfaf3edb66469b56a69ab2c15e5844f42b891aafd3575829d58dd4a45b5a3eb` | `PASS` |
| `tests/fixtures/r26-cluster-benchmark/` | 3 | `f79bc863b15652737a0be9271a64201ffddbc223774d1e18ae19a550988d2411` | `PASS` |
| `tests/fixtures/clustering-golden.json` | 1 | `9d49372c4b870e23f1569f66353d79658437964f84e656193bdac770bcec51e0` | `PASS` |

> R26 一行原先少抄一位（`…988d411`，R33 账本同误），按快照原文更正为 `…988d2411`。文件本身未变。

`src/styles/themes.css`、`artifacts/r28/`、`docs/assets/social-preview.miora` 在基线均不存在（`exists=false`）。

### 3.2 W0 门禁实测

| W0 检查项 | 实测结果 | 状态 |
| --- | --- | --- |
| `node scripts/check-redline-coverage.mjs` | PASS（10 阶段 / 58 原始条目 / 60 句；基线 `51229c8`） | `PASS` |
| `node scripts/check-markdown-links.mjs` | PASS（203 份 Markdown / 805 条相对链接 / 0 死链） | `PASS` |
| `node scripts/check-core-line-limits.mjs` | 全部 49 项 OK（`electron/main.ts` 314/350） | `PASS` |
| `node scripts/check-frozen-clustering-hash.mjs` | R17 600 对、R17 items、R24 `SHA256SUMS` 全部一致 | `PASS` |
| `pwsh.exe -NoProfile -File sweep-workbench.ps1` | `sweep-workbench: PASS`（0 告警） | `PASS` |
| `AGENTS.md` / `plans/SPEC.md` 字节上限 | `9,281 B`（≤10 KB） / `15,129 B`（≤18 KB） | `PASS` |
| `plans/` 顶层文件数 | 仅 `CURRENT.md`、`SPEC.md` 两份 | `PASS` |

## 4. 长期未执行项（`NOT_RUN`）

- React Doctor 官方在线评分（`--no-score` 禁用）、Android Gradle/APK/模拟器实测（移动端绝对冻结）、付费模型真调用、macOS/Linux 实窗与代码签名安装卸载：均记 `NOT_RUN`。

## 5. W4 首轮复验（2026-12-27，修复前代码）

> 本节是第 6 节修复之前的记录。最终代码的结果以第 6 节为准。

以下日志均位于本机 `artifacts/r34/w4/`，不入库。各功能项的 PASS 覆盖本节所列自动化证据，未逐按钮手测。第 4 节的未执行项保持不变。

- W1–W3 的 `tests/r34/` 共 5 文件 26 项。覆盖迁移与备份、PDF/邮件和索引、同题对照与引文校验、记忆召回、复习间隔和问答范围。可选模型使用测试替身。R34 实窗另测双格式导入、两来源对照、邮件召回、保留高亮偏移与前文、点击记住后退出待复习队列（`r34.log`）。未逐项实窗操作副驾驶四档和所有引用跳转。
- `ipc.log` 逐名比较 f8a755e。文档约定保留 266 个既有名称。按 preload 字面量 invoke 去重实际为 274 → 279，无删除。新增 framing-lens、framing-brief、context-recall、highlight-review-list、highlight-review-act 均带 r34 前缀，经受信发送方校验。r23:local-docs-import 同名改异步，保留 Promise 调用。main.ts 314 行。
- 类型、四语、MCP 51/9/7、红线、链接、行数、设计变量、巡检、许可和生产审计通过。424 包无未知或禁用许可，生产漏洞 0。React Doctor 0.9.23 四个禁用参数齐备，首轮 18 项，调整组件切换和对照分组取值后，原仓与干净跟踪源码均 15 条可维护性警告（桌面 8，移动 7），错误、安全、无障碍均 0。见 `doctor-repo-final.log`、`doctor-clean-final.log`。
- `unit.log` 首轮 4 项失败，`unit-final.log` 中间复测仍有文案失败。经用户授权，仅更新 R27 过高版本夹具至 v26、A4 依赖精确列表加入两项桌面解析库。修正四语模型提示和泛型误识别，搜索弹层超时未改断言。最终 `unit-verified.log` 329 文件通过、4 跳过，2094 项通过、22 跳过。独立 `perf-final.log` 5 通过、1 跳过。
- `build-final.log`、`mobile-final.log` 构建成功。沿用 R33 的入口文件口径为 521,516 B，低于 819,200 B。另计 HTML 模块预加载后共 13 个 JS 文件，合计 1,422,494 B。未发现桌面解析库或 Node 导入。W0 306 文件 SHA-256 差异 0，冻结路径 Git 差异 0（`frozen.log`）。未执行 Android 构建或发布。

## 6. W4 收口：缺陷修复与最终代码复验（2026-12-27）

日志均在本机 `artifacts/r34/w4/`（不入库）。

### 6.1 收口期发现并修复的缺陷

| 缺陷 | 影响 | 证据 |
| --- | --- | --- |
| 从其他页面点「本地文档」引用时，跳转意图在首次渲染被丢弃后丢失 | 落到「收藏文章」空页，文档没有打开；页面已打开时意图又残留，之后会误开旧文档 | 新增实窗用例先红后绿：`r34-closeout.log` → `r34-closeout-4.log` |
| 没有日期的本地文档用导入时刻冒充发布时间 | 违反时间诚实红线；现显示「时间未知」 | `honesty-red.log` 3 项红 → `honesty-green.log` 29 项绿 |
| 邮件降噪见到「取消订阅 / unsubscribe」就删整段 | 误删讨论退订的新闻正文，极端情况下整封导入失败 | 同上 |
| AI 分歧简报的来源被预算截断后，仍接受模型没看到的编号 | 引用可能指向未提供给模型的来源 | 同上 |
| 副驾驶每次打开都读取选题单列表 | 多余的本地读取，R30 日语用例的调用计数因此失败 | `shadow-e2e-A.log` → `shadow-r30-rerun.log` |

新增 `tests/r34/w4-honesty-regressions.test.ts`（3 项）。R34 实窗增至 2 项，第二项实际操作副驾驶四档范围，点击 `local_doc`/`highlight`/`dossier`/`topic` 四种引用，并验证拖入 Markdown 直达精读舱。测试夹具原用了产品不存在的平台名 `official`，已改为 `rss`。

### 6.2 最终代码结果

| 检查 | 结果 | 状态 |
| --- | --- | --- |
| 类型、四语、MCP Skill、红线、链接、行数、设计变量、巡检、许可、审计 | 全部 exit 0 | `PASS` |
| 全量单测 `--maxWorkers=1` / 独立性能 | 330 文件通过、4 跳过；2097 通过、22 跳过、0 失败 / 5 通过、1 跳过 | `PASS` |
| `pnpm build` / `pnpm build:mobile` | 成功；移动入口 521.51 kB（上限 819,200 B） | `PASS` |
| React Doctor 0.9.23（原仓） | 15 条可维护性警告，0 error/security/a11y；最终代码未另跑干净源码副本 | `PASS` |
| W0 冻结哈希 | 306 文件 0 差异；冻结路径 `git diff` 为空 | `PASS` |
| R34 实窗 | 2/2 | `PASS` |
| 原版全量 E2E（150% DPI） | 17 通过 / 35 失败 | `WARN_NOT_MET` |
| 原版视觉矩阵、R7、R10（150% DPI，修复前代码） | 停在 1180×760 的 1px 舍入 | `WARN_NOT_MET` |

原版 35 项失败的首个停止点：32 项为旧断言写死 schema 24（实际 25）；1 项（R29 P24）为 1180×760 舍入超时；1 项（R29 P16 第二条）等待导航超时，影子副本两轮均通过；1 项（R22 回顶）见 6.4。

### 6.3 影子副本补充证据

旧脚本未授权修改。为查清版本断言之后的真实行为，在 `artifacts/r34/w4/shadow/` 建副本，只把 24 换成 25 并调整导入路径（`diff-vs-original.txt`）。**这是补充证据，不替代原脚本结论。**

- 150% DPI 全量：47 通过 / 5 失败（`shadow-e2e-final.log`）。4 项为已知 1px 舍入（R29 P14/P24、R31 实时热点两项）；1 项为 R30 拖放。
- 仅加 `--force-device-scale-factor=1` 复跑 R29 与 R31 实时热点：10/10；R7、R9、R10 与 40 组视觉矩阵全部通过（空转与移鼠绘制均 0）。
- R30 拖放断言要求只读弹窗，R34 计划第 W1.4 条已改为直接进入精读舱，属**计划内行为变更**。只替换弹窗断言后，其余断言全部通过（`shadow-r30-drop-adapted.log`）。旧断言是否更新待用户授权。
- DPR 1.5 绘制归零首轮失败 1 次，其后 6 次均通过，记为偶发。

### 6.4 已知遗留（转 R35 候选，未修）

- 回到顶部偶尔停在离顶 3–7px。R34 代码与 `f8a755e` 基线（8 次失败 4 次）都会出现，非 R34 引入。
- 使用 `GBK-EUC-H`、`UniGB-UCS2-H` 等预定义编码的中文 PDF 提取为空，被误报为扫描件。
- PDF 在主进程解析：合成 1000 页文件使事件循环停顿约 1.6s，300 页约 0.5s。
- PDF 元信息中的创建/修改日期目前被当作发布时间。
