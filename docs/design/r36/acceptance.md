# R36 验收 · 找回资料，读到原句

基线 `main@0d36011`。只做本地验证，原始记录在 `artifacts/r36/`。未实测记 `NOT_RUN`，未达标记 `WARN_NOT_MET`。[计划](implementation-plan.md) · [交接](spec-handoff.md)

| 项目 | 通过标准 | 状态 |
| --- | --- | --- |
| W0 | 核对入口、冻结范围、旧问题与分波计划 | `PASS` |
| W1 | 中英双向、原词优先、反例、跨段落、只读和查询开销 | `PASS` |
| W2 | Ctrl+K 范围和原词开关生效，可保存恢复，不放宽任何筛选 | `PASS` |
| W3 | 副驾驶与回流无越界，片段和引用可复核，零命中、自排除和时间口径通过 | `PASS` |
| W4 | 三入口直达正文，超出首批与过期条目、查找键盘和焦点通过 | `PASS` |
| W5 | 类型、四语、MCP、单测、性能、双构建、Doctor、光学、实窗、冻结与本地提交 | `PASS`（R7 实网流式重排与 150% DPI 1px 偏差如实单列 `WARN_NOT_MET`） |

## 已知基线

[R35](../r35/acceptance.md) 的 Windows 实窗在 100% 缩放下 58/58，原生 150% 为 51/58，7 项停在预期 760、实得 761 的尺寸等待。R35 的 PDF 安装包路径未验证。本阶段不发布、不使用用户数据库。

## 实测记录

### W0

- R35 已在 `0d36011` 收口，开始时工作区干净。核对了规则编辑器、preload 和主进程 `r35:rule-backtest` 读路径，以及现有检索和文档入口。
- R35 哈希文件包含 306 个实际文件和 3 个不存在的路径，306 个文件逐一相符。R36 加查共享核心、两份实体词典、清单、锁文件和签名工作流未激活状态，共 365 个文件及 4 个缺席项，基线位于 `artifacts/r36/w0/frozen.txt`。
- 双工程类型检查、设计变量、红线、行数、链接与移动构建通过。修改前 6 份相关单测 49/49 通过（检索、知识库、回流、规则试跑）。

### W1

- 定向单测 73/73，独立性能 2/2。25 组独立列出的名称，中→英和英→中各 25/25，关闭别名后同样的跨语样本各 0/25，原词 50/50。26 个误配反例 0 命中。见 `tests/r36/library-names.test.ts`，仅代表固定合成样本。
- `tests/r36/library-search.test.ts` 直接使用迁移后的 SQLite。覆盖 199,800 字之后的命中、原词优先、同义不重复计分、类别多样性、标签和作者、热榜隔离、自排除、通配符、取消、只读与零 fetch。
- 3,000 条含 100 篇长文、1,600 条匹配，9 次中位 37.9ms。另以 200 篇接近 20 万字的文档做 8 词检索，首轮同步耗时 537.3ms。改为按行号分页并在批间让出事件循环后，整轮 529.5ms，最长检查间隔 14.7ms，堆使用前后增加约 5.1MB（非峰值）。见 `w1/perf-stress-1.log` 与 `w1/perf.log`。桌面入口在 W2、W3 接入。
- 类型、设计变量、链接、红线、行数、移动构建通过。沿用 A5 的 `assets/index-*.js` 入口口径，521,516 B。冻结 369 项无变化。

### W2

- `search:query` 增加独立的 `library` 范围。查询、时间、类别、别名随保存检索恢复。只在本范围拒绝格式错误、重复及会截断的已知操作符，24 条件、2,000 字符以外提示缩短。结果只保留当前请求。默认范围与原索引保持独立。
- 8 份定向单测共 115/115，含 SQLite 只读模式、域名边界、去跟踪已读键、评论、两种时间约束、保存与重开。双工程类型、四语、设计变量、链接、行数、红线、双构建和 369 个冻结路径通过，移动入口 521,516 B。
- 100% 隔离实窗连续 5/5 通过。实际导入两份 TXT，检查同名词边界、上下键与选中项、原词优先、关闭别名、保存后重开、无结果和错误提示。实测截图和日志在 `artifacts/r36/w2/window-final-artifacts/` 和 `window-final.log`。

### W3

- 本地副驾驶「我的知识库」与「相关历史记忆」共用 `library-search` 检索内核（按行分批可取消）。副驾驶保留 `[S#]` 引用编号、字段来源、命中词/别名标识与原句，且未核验发布时间的资料标为「发布时间未知」并另列本机记录日期；显式模型追问仍走原有 `collectProviderLibraryCitations` 路径，本地桩截获请求确认别名扩展文档、长文末尾新片段与选题单草稿均未进入模型请求，取消检索不留空会话。
- 修复三处站内跳转与状态副作用：高亮列表支持按 `highlightId` 命中（实测同文 502 条高亮超上限仍可直达）；选题单保留直达目标不被首批 100 条刷新覆盖；打开本地文档时隐藏的收藏列表不再自动将首篇标为已读。
- 定向单测 22 文件 204/204 通过（含 `tests/r36/library-evidence.test.ts`）。双工程类型、四语覆盖、设计变量、核心行数（`main.ts` 314/350）、Markdown 链接、红线守恒、双构建（移动入口 521,516 B）与 369 项冻结哈希全部 0 差异。
- 100% 隔离实窗 `e2e/r36-evidence.spec.ts` 连续 3 轮 6/6 通过（`artifacts/r36/w3/window-final.log`）：覆盖副驾驶引用点击跳至目标高亮、选题单、本地文档与收藏文章（含已读回执校验），以及相关历史记忆跨越前 4,000 字命中、跨语别名展示、自排除、点击跳转与零命中 0 DOM 占位，截图留存于 `artifacts/r36/w3/window-final-artifacts/`。

### W4

- `Ctrl+K → 我的知识库`、`副驾驶 → 查本地证据` 与 `相关历史记忆` 三个入口统一经 `selectBodyFindTerm` 提取**正文实际命中词**（原词优先于别名，仅 `field === 'body'` 才唤起文内查找；标题/作者/文件名/标签等非正文命中不冒充正文）。新增单调 `requestId` 支持同一文档多次打开与换词重跳。
- 复用既有 `r23:local-docs-get`（0 新增 IPC）按 ID 载入本地文档，打通超出列表首批 200 篇的旧文档直达；将「缺失/已删除」「读取失败（含重试与返回列表）」「列表空态」严格分离；补齐四语 `r36.localDoc.*` 文案。
- 修复实窗中查出的既有缺陷：`ArticleBlockList.tsx` 查找高亮 `<mark>` 缺少 `data-find-active` 属性导致 `useArticleReaderTools` 无法滚动到长文末尾命中处；为知识库跳转补充 `libraryLiteralPattern` 词边界模式（跳过 `notNVIDIA` 等干扰词，手动编辑输入后恢复普通子串查找），并保证 `Esc` 与关闭按钮均将焦点退回阅读区。
- 定向单测全通过（含新增 `tests/r36/passage-jump.test.ts` 5 项，覆盖正文选词、词边界、重复打开与 205 篇超首批直达）；双工程类型、四语、设计变量、核心行数（`ArticleReaderPane.tsx` 367/500）、链接、红线、双构建（移动入口 521,516 B）与 369 项冻结哈希 0 差异。
- 100% 隔离实窗 `e2e/r36-passage-jump.spec.ts` 连续 3 轮 6/6 + 重构后 2/2 通过（`artifacts/r36/w4/window-final.log`、`window-post-refactor.log`），覆盖三入口、长文跨 120 节跳转、重复打开、非正文不误开、204 篇超首批直达、删除缺失与 IPC 读取失败态、键盘/焦点及明暗双纸面（`studio-white` / `charcoal-ink`）× 双尺寸（1440×900 / 1180×760）0 溢出与玻璃宿主 ≤ 8；截图留存于 `artifacts/r36/w4/window-1-artifacts/`。

### W5

| 检查项 | 实测结果 | 证据路径 |
| --- | --- | --- |
| 静态与治理门禁 | `typecheck`、四语覆盖（0 硬编码中文 / 676 文件）、MCP Skill 同步（51/9/7）、`check-design-tokens`（全 0）、`check-core-line-limits`（全在限内，`main.ts` 314/350，`ArticleReaderPane.tsx` 367/500）、`check-markdown-links`（213 份 / 856 链接 / 0 死链）、`check-redline-coverage`（10 阶段 / 58 条 / 60 句）、`sweep-workbench`（0 告警）、`audit:prod`（0/0/0/0/0）全部退出 0 | `artifacts/r36/w5/static-gates.log` |
| React Doctor 0.9.23（离线） | 清理 R36 引入的 6 条告警（`library-match.ts`、`library-names.ts`、`library-records.ts`、`LibraryMatchText.tsx`、`PaletteResultsList.tsx`、`useArticleReaderTools.ts`）后为 **15 项（桌面 8 / 移动 7）**，0 errors / 0 security / 0 a11y / 0 bugs / 0 perf，回到 R35 基线；官方在线分 `NOT_RUN` | `artifacts/r36/w5/react-doctor.log` |
| 双端构建与冻结边界 | `pnpm build` 与 `pnpm build:mobile` 通过；移动入口 `assets/index-hK5Ab3li.js` 为 **521,516 B**（≤ 819,200 B）；369 项冻结哈希（365 实文件 + 4 缺席项）**0 差异**；`src/mobile/`、`android/`、`src/core/`、`package.json`、`pnpm-lock.yaml`、`liquid-glass/`、词典与语料相对 `0d36011` 均为 0 diff | `artifacts/r36/w5/build.log`、`mobile-budget.log`、`frozen-check.log` |
| 全量单测（`--maxWorkers=1`） | 首轮 341/342 实跑文件、2,222 通过 / 22 跳过 / 1 失败（`tests/r31/layer-stack.test.ts` 第 6 项在 5 分钟单进程长跑中冷加载 `CommandPaletteModal` 超 10s，与 R35 W3 记录一致）；随后单独连跑 3 次均 **7/7 通过**（约 1.6s/次），总计 2,223 项逻辑全绿 | `artifacts/r36/w5/vitest-full.log` |
| 独立性能（`pnpm test:perf`） | **5/5 文件、9 通过 / 1 跳过 / 0 失败**（8.48s）：R36 3,000 条中位 **37.9ms**（max 40.4ms，目标 ≤ 100ms）；4,000 万字大文档分批回查 535.6ms / 69 检查点 / 最长停顿 **12.8ms** / 堆增量约 5.07 MB；R35 偏好重排 5.1ms；R9 Golden F1 = 1.0 | `artifacts/r36/w5/vitest-perf.log` |
| 100% 缩放全量实窗（`pnpm test:e2e:100`） | 首轮 **62/63 通过**（R36 全部 5/5 一次通过）；唯一失败为旧用例 `e2e/r16-progress.spec.ts:63`（`已看完本批` 竞态），随后单独连续 3 轮 **3/3 通过**（33.7s），R36 未触及该模块 | `artifacts/r36/w5/e2e-100.log`、`r16-progress-rerun.log` |
| 光学与核心实窗（100% 缩放） | **R9 8/8 PASS**、**R10 14/14 PASS**、**R21 40 组视觉矩阵 40/40 PASS**（5 纸面 × 4 语 × 双尺寸全部 `hosts=4 overflow=0 idle=0 move=0 css=0/0`）；**R7 `WARN_NOT_MET`**（3/4，R7.1–R7.3 通过，R7.4 在实网 27 源流式合入期间行序从 `02/2源` 变为 `09/3源` 或 `01`→`08`/`19`/`23`，严格遵守「旧脚本禁改」未动断言） | `artifacts/r36/w5/verify-r9-100.log`、`verify-r10-100.log`、`visual-matrix-100.log`、`verify-r7-100*.log` |
| 原生 150% DPI 实窗 | R36 5 项实测 **4/5 通过**，`r36-passage-jump` 第 1 项停在 `resizeR29(1180, 760)` 等待（Windows 150% 缩放 760→761 1px 舍入，与 R35 现象一致），记 `WARN_NOT_MET`；其余 58 项旧套件在 150% 下未重跑（沿用 R35 51/58 `WARN_NOT_MET` 口径，记 `NOT_RUN`） | `artifacts/r36/w5/e2e-150-r36.log` |

## 未实测项（`NOT_RUN`）

- 安装包内的 PDF 独立进程与 CMap 路径（本阶段严格零发布、未打包，发布前须实测）。
- 日语、韩语文案的母语校对；macOS / Linux 实窗；React Doctor 官方在线评分；非 R36 旧 E2E 套件在 150% DPI 下的整套复跑。
