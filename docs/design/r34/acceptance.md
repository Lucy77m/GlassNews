# R34 · 多视角报道对照 × PDF/.eml 多格式全功能精读 × 知识回流闭环验收账本

> 基线：`main@f8a755e`（`f8a755e51fdf74e73e45ea62d1aadf1004cacf1d`）。范围：**仅桌面端**；移动端绝对冻结；**严格零发布**。
> 记账规则：未实测记 `NOT_RUN`，未达标记 `WARN_NOT_MET`，严禁修改既有旧验收脚本或放宽阈值；首红原始日志保留在 `artifacts/r34/`（不入库）。

## 1. 分波总进度

| 波次 | 范围 | 本地提交 | 状态 |
| --- | --- | --- | --- |
| W0 | 立账本（5 份文档 + INDEX/AGENTS/SPEC/CURRENT）+ `artifacts/r34/w0/` 冻结资产 SHA-256 快照 + 文档/卫生门禁 | 本地提交（见 `git log`） | `PASS`（见第 3 节） |
| W1 | SQLite v25 幂等迁移与 `pre-v25` 快照 + Backup v4 往返 + MCP `SUPPORTED_SCHEMA_VERSION=25` + `unpdf`/`postal-mime` PDF/`.eml` 解析与 `local-doc://` 全功能精读舱 | — | `NOT_RUN` |
| W2 | 五维确定性多视角对照引擎 + 按需 AI 分歧简报 + 5 个受控 `r34:*` IPC + 头版与 `ContrastDrawer` 视图 + 四语 | — | `NOT_RUN` |
| W3 | Zero-AI 历史记忆回流（0 命中 `null`）+ 每日高亮间隔回顾与晨报可关闭入口 + 副驾驶 4 档范围切换与站内引用直跳 + 四语 | — | `NOT_RUN` |
| W4 | `e2e/r34-framing-docs-recall.spec.ts` + 全量串行终检 + 账本回填 | — | `NOT_RUN` |

## 2. 目标验收矩阵

| 编号 | 验收项 | 判定标准 | 当前状态 |
| --- | --- | --- | --- |
| A1 | SQLite v25 迁移与 `pre-v25` 快照 | `v13–v24→v25` 幂等升级；`local_imported_docs` 扩展 `pdf`/`eml` 与元信息且零丢行；`article_highlights` 新增 4 复习列与索引；`pre-v25` 快照生成且 `listSnapshots` 兼容 `pre-v23`/`24`/`25` | `NOT_RUN` |
| A2 | Backup v4 与 MCP 51/9/7 契约 | Backup v4 兼容 v1–v4 并无损往返新字段、绝不导出凭据或缓存；MCP 保持 51/9/7 不增删、`SUPPORTED_SCHEMA_VERSION=25` 且 `ask_local_library`/`list_local_docs` 兼容新格式与范围 | `NOT_RUN` |
| A3 | 桌面专属 PDF/`.eml` 解析与许可防火墙 | 仅 `electron/backend/` 引入 `unpdf`（MIT）与 `postal-mime`（MIT-0），`src/core/` 与 `src/mobile/` 0 引入；`check-licenses.mjs` 与 `pnpm audit:prod`（0 漏洞）通过、`THIRD_PARTY_NOTICES.md` 已登记；PDF 扫描件诚实报错、`.eml` 去脚本/像素/退订、入 FTS5 | `NOT_RUN` |
| A4 | `local-doc://` 全功能精读舱接入 | 零网络直读入 `ArticleReaderPane`（支持高亮/免 Key 直译/听读/`Ctrl+F`/目录/加入选题单），隐藏外网专有按钮并拦截非法外链；拖放与快捕支持 `.pdf`/`.eml` | `NOT_RUN` |
| A5 | 多视角报道对照与按需 AI 分歧简报 | 五维中性阵营（禁政治标签）、转载折叠、独有数字/日期/实体、最早可信时间与时间差（`unknown` 不伪造）、未覆盖盲点；按需 AI 分歧简报验 `reportModel` 与真实 `[S#]` 引用；落地头版与 `ContrastDrawer` | `NOT_RUN` |
| A6 | 5 个受控 `r34:*` IPC 与 266 原 IPC 零删改 | 266 个既有 IPC 名零改动；5 个 `r34:*` 通道经 `registerTrustedIpc` 注册；`electron/main.ts ≤ 315` | `NOT_RUN` |
| A7 | Zero-AI 历史记忆回流 | 纯本地查高亮/选题单/本地文档并排除当前项；0 命中严格 `null` 不占位；命中展示可折叠轻条（0 新增玻璃宿主）且点击直跳 | `NOT_RUN` |
| A8 | 每日高亮间隔回顾与晨报轻入口 | 确定性 `[1, 3, 7, 14, 30]` 天阶梯；`HighlightsTab` 顶部可折叠回顾卡（记住了/明天再看/不再提醒/定位原文）；`DailyBriefingModal` 可关闭轻入口受 `SettingsV1.reading.showDailyReviewInBriefing` 控制 | `NOT_RUN` |
| A9 | 副驾驶 4 档范围切换与站内引用直跳 | 支持当前上下文 / 我的知识库（`library`）/ 指定选题单（`dossier`）/ 全库热榜；Zero-AI 与可选 BYOK/Ollama 生效；`local_doc`/`highlight`/`dossier`/`topic` 引用站内直跳 | `NOT_RUN` |
| B1 | 静态、四语、MCP、设计变量、行数、红线、链接、许可、巡检、审计、Doctor | 全项 exit 0；React Doctor 干净源码 0 error/security/a11y、桌面 ≤ 10 / 总 ≤ 17（官方分 `NOT_RUN`） | `NOT_RUN` |
| B2 | 全量单测（`--maxWorkers=1`）与 `pnpm test:perf` | 全量单测 0 失败，性能套件独立运行 0 失败 | `NOT_RUN` |
| B3 | 双构建与移动绝对冻结边界 | `pnpm build` 通过；`pnpm build:mobile` 首屏 JS ≤ 819,200 B、0 `unpdf`/`postal-mime`/Node 导入；冻结路径 `git diff f8a755e` 与 W0 SHA-256 全 0 差异 | `NOT_RUN` |
| B4 | 严格串行桌面实窗（大写 `D:\GlassNews`） | `e2e/r34-framing-docs-recall.spec.ts` 100% PASS；全量 E2E、视觉矩阵、R7/R9/R10 严禁改旧脚本并如实记账（150% DPI 1px 舍入记 `WARN_NOT_MET`） | `NOT_RUN` |
| B5 | 严格零发布与本地收口 | 无 push/tag/Release/`release/r34/`/上游 PR；`.github/workflows/signpath-release.yml` 保持 `.example`；W0–W4 均本地提交且工作区干净 | `NOT_RUN` |

## 3. W0 基线与门禁实测（2026-12-27）

> 原始快照位于本机 `artifacts/r34/w0/`（已 gitignore，不入库）。

### 3.1 W0 冻结资产 SHA-256 快照（基线 `f8a755e`）

| 目标 | 文件数 | SHA-256（文件哈希或目录 treeSha256） | W4 核对 |
| --- | ---: | --- | --- |
| `src/mobile/` | 141 | `91ea6934393254dcf0b57880baeb74190dec08801400f2e6255720803fe42055` | `NOT_RUN` |
| `android/` | 123 | `f15358e51a8c658642d006ff977e946c97771695021cc4507ade9f70945b66fe` | `NOT_RUN` |
| `src/components/liquid-glass/` | 22 | `b7eec19ec60f1bae6cbf5e874ef9c1ac8a29f62023011ed67845f282a5c42ee2` | `NOT_RUN` |
| `src/styles/global/themes.css` | 1 | `a7ae421e9c366b1e476c5378ef55ad11b9ef6e1178692141a0b84b2ebc680d17` | `NOT_RUN` |
| `src/styles/palette.ts` | 1 | `cd5056f8e917b24b3308a012ee734e20320cd8a2cfc4706ac8e5e973911b3820` | `NOT_RUN` |
| `tests/fixtures/sources-probe.json` | 1 | `37084123b6f38004cbb059291b45c1333d536e051cf57a587cebe090df9146c4` | `NOT_RUN` |
| `tests/fixtures/r17-corpus/` | 3 | `3a946666ca9c3091607e60503c1608f2a54917e135f8ae79f4a271a80a531865` | `NOT_RUN` |
| `tests/fixtures/r24-xlingual/` | 5 | `7b558b9515f7b8d7609348c3eb494af43a761e754307973902305ffbe2d0a3a2` | `NOT_RUN` |
| `tests/fixtures/r25-xlingual/` | 5 | `0cfaf3edb66469b56a69ab2c15e5844f42b891aafd3575829d58dd4a45b5a3eb` | `NOT_RUN` |
| `tests/fixtures/r26-cluster-benchmark/` | 3 | `f79bc863b15652737a0be9271a64201ffddbc223774d1e18ae19a550988d411` | `NOT_RUN` |
| `tests/fixtures/clustering-golden.json` | 1 | `9d49372c4b870e23f1569f66353d79658437964f84e656193bdac770bcec51e0` | `NOT_RUN` |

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
