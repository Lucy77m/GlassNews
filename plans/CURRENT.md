# GlassNews 当前开发状态 · Stage R44

**R44 桌面 0.2.0 · W0–W8 已完成，[v0.2.0](https://github.com/Lucy77m/GlassNews/releases/tag/v0.2.0) 已公开发布。** 起点 main@c03ea3f，标签指向 `35d9e91`（SQLite v25、Backup v4、MCP 51/9/7）。主 CI 6/6、三端构建 3/3、12 个附件回读一致，v0.1.0 与 v0.1.2 的资料库都能升级。Android 沿用 v0.1.1。标签不移动，后续推送与发布仍需用户放行。下文旧阶段冲突处以本轮为准。[简报](../docs/design/r44/brief.md) · [交接](../docs/design/r44/spec-handoff.md) · [计划](../docs/design/r44/implementation-plan.md) · [验收](../docs/design/r44/acceptance.md) · [ADR](../docs/adr/r44-v020-rebrand-cleanup-and-release.md)

**R44 本地结果** 单测 2,554 通过、0 失败，全量实窗 95/95，两条升级路径与便携版通过。R7、R10 旧脚本的玻璃零绘制检查偶发失败，记 `WARN_NOT_MET`：R7 是脚本没等首次同步结束，R10 来源未查清。

**桌面 W2 起默认 30/59、11 包、95 目录，移动沿用旧表。**

**R43 缺陷修复与代码精修 · W0–W8 已完成并本地收口。** 起点 `main@e697c74`，仅桌面，零发布。38 项审查结论修好 36 项，收藏同步到 FreshRSS / Miniflux（20）经用户决定不做，移动出站队列（36）因冻结只登记。放开桌面主进程、现有 IPC 与 MCP 处理逻辑、v25 内数据操作、备份恢复、扩展源文件与四语文案；冻结移动、核心、玻璃库、主题与依赖。下文旧阶段冲突处以 R43 为准。[brief](../docs/design/r43/brief.md) · [spec-handoff](../docs/design/r43/spec-handoff.md) · [implementation-plan](../docs/design/r43/implementation-plan.md) · [acceptance](../docs/design/r43/acceptance.md) · [ADR](../docs/adr/r43-data-safety-and-honest-results.md)

| 波次 | 交付 | 状态 |
| --- | --- | --- |
| W0 | 账本、夹具与失败用例 | 已完成 |
| W1 | 专题合并、阅读历史、库版本 | 已完成 |
| W2 | 备份可恢复性与脱敏 | 已完成 |
| W3 | 订阅同步与设置反馈 | 已完成 |
| W4 | 搜索、索引与信源质量 | 已完成 |
| W5 | 收藏、GitHub、回顾页 | 已完成 |
| W6 | 离线图片与剪藏扩展 | 已完成 |
| W7 | 许可检查、实窗用例、间歇失败 | 已完成 |
| W8 | 全量回归与收口 | 已完成 |

**R43 收口结果** 单测 2,554 通过、22 跳过、0 失败。隔离实窗 84 条，首轮 81 通过，3 条旧用例修正入口后通过。双构建、类型、四语、巡检通过，React Doctor 桌面 10、总 17，冻结目录 0 差异。未推送，未发布。未测项见[验收记录](../docs/design/r43/acceptance.md)。

- 不做：收藏同步到 FreshRSS / Miniflux（20）。用户不用这两个软件，2026-12-30 决定。自己几台 GlassNews 之间的收藏走“跨设备同步”，不受影响。
- 移动端解冻后要修：出站队列会丢掉最后一次选择（36），复现步骤在验收记录的 W7。
- 后续改代码要注意：列“当前专题”的新查询要加 `electron/backend/merged-topics.ts` 的 `withoutMergedTopics`；会入库文章的测试要用 `getDatabase()` 加临时目录，否则会在仓库根目录建出 `glassnews.db`。

**R42 桌面前端整屋精装 · W0–W6 已完成并本地收口。** 起点 `main@4668479`，仅桌面界面、桌面样式与四语文案，冻结移动、核心、主进程、玻璃库、主题与依赖，零发布。补齐精读页、GitHub、关注与收藏、AI 研判台、设置表单，并收净全站细节。每波只跑轻检查加截图自看，全量在 W6 跑一次。下文旧阶段冲突处以 R42 为准。[brief](../docs/design/r42/brief.md) · [spec-handoff](../docs/design/r42/spec-handoff.md) · [implementation-plan](../docs/design/r42/implementation-plan.md) · [acceptance](../docs/design/r42/acceptance.md) · [ADR](../docs/adr/r42-desktop-whole-house-polish.md)

| 波次 | 交付 | 状态 |
| --- | --- | --- |
| W0 | 账本、分波计划与改前截图 | 已完成 |
| W1 | 纸面三层、折叠键、弹窗与搜索 | 已完成 |
| W2 | 精读页单顶栏与轻刊头 | 已完成 |
| W3 | GitHub 与 AI 研判台 | 已完成 |
| W4 | 关注与收藏、报摊、设置 | 已完成 |
| W5 | 头版、专题、热力趋势、四语 | 已完成 |
| W6 | 全量回归、前后对照与封板 | 已完成 |

**R41 瘦身、入口收拢与信源质量 · W0–W7 已完成并本地收口。** 起点 `main@7d69253`，仅桌面，冻结移动与核心，零发布。设置 8 栏并为 5 栏，关注与收藏 6 项并为 4 组，信源按本机数据评 A/B/C，样例数据移出生产包，单阶段脚本归档到 `scripts/archive/`。下文旧阶段冲突处以 R41 为准。[brief](../docs/design/r41/brief.md) · [spec-handoff](../docs/design/r41/spec-handoff.md) · [implementation-plan](../docs/design/r41/implementation-plan.md) · [acceptance](../docs/design/r41/acceptance.md) · [ADR](../docs/adr/r41-slimming-entry-consolidation-and-source-quality.md)

| 波次 | 交付 | 提交 |
| --- | --- | --- |
| W0 | 范围、基线与验收口径 | `6857f41` |
| W1 | 正文去重、网址去追踪、热搜词真实来源、正文配方 | `5d96d0d` |
| W2 | 桌面信源独立成表，两轮实测后调源重锁 | `a3be539` |
| W3 | 信源本地评级，头版优先可读报道 | `ed44bc7` |
| W4 | 关注与收藏 4 组，头版快报与深度工具入口 | `e30fe1b` |
| W5 | 设置 5 栏、折叠组、质量总览 | `6a80ffe` |
| W6 | 包体、兼容壳、脚本归档 | `52b01e1` |
| W7 | 全量回归、前后对照与收口 | 本次提交 |

**R41 收口结果** 单测 2299 通过、0 失败，性能组 9 通过，收口实窗 20 通过，补跑的旧用例修正入口后通过。双构建、类型、四语、巡检通过，冻结目录 0 差异。入口脚本 659.55 kB 降到 567.01 kB。未提升的正文成功率、失效的 r16-progress 实窗用例和未实测项见[验收记录](../docs/design/r41/acceptance.md)。

**R40 有颜色，有手感 · W0–W6 已完成并本地收口。** 起点 `main@f5e27d4`，仅桌面前端，零发布。九项：来源字标、专题刊头与竖向传播路线、热力大图、报摊、头版、按钮质感、搜索、空页面、动效，外加五套新配色。[简报](../docs/design/r40/brief.md) · [设计交接](../docs/design/r40/spec-handoff.md) · [实施计划](../docs/design/r40/implementation-plan.md) · [验收表](../docs/design/r40/acceptance.md) · [ADR](../docs/adr/r40-desktop-papers-and-texture.md)。

| 波次 | 交付 | 状态 |
| --- | --- | --- |
| W0 | 截图小脚本 | 已完成 |
| W1 | 五套配色能选、能用、能记住 | 已完成 |
| W2 | 字标、分类色、按钮、动效 | 已完成 |
| W3 | 头版、专题 | 已完成 |
| W4 | 报摊、热力与趋势 | 已完成 |
| W5 | 搜索、弹窗外壳、空页面 | 已完成 |
| W6 | 四语、旧配色回看、收口 | 已完成 |

按用户最新授权，G1–G3 均由执行者自行看图、修正，每波本地提交，零推送。

**专题标签** 纯中文专题按交接默认保留“多源脉络”和“信源原文”，沿用已有视角设置。

**收口结果** 全量单测首轮 2294 通过、2 失败、22 跳过，两项失败修正后相关 45 项通过。指定实窗首轮 17 通过，余下 8 项修正后串行复测通过。双构建、类型和四语检查通过。详见[验收记录](../docs/design/r40/acceptance.md)。

**验收从简** 用户明确要求测试和验收别再那么严。每波只跑类型检查、设计变量检查、相关单测和一次截图自看，全量只在 W6 跑一次。

**上一阶段 R39 新闻优先 · W0–W6 已完成并本地收口（零发布），G1–G4 均已确认。** 起点 `main@f18904b`，仅桌面前端，零发布。方针是留特色、去重复、排主次。[简报](../docs/design/r39/brief.md) · [设计交接](../docs/design/r39/spec-handoff.md) · [实施计划](../docs/design/r39/implementation-plan.md) · [验收表](../docs/design/r39/acceptance.md)。取舍见 [ADR](../docs/adr/r39-news-first-desktop.md)。

| 波次 | 交付 | 状态 |
| --- | --- | --- |
| W0 | 贴近真实的夹具、度量脚本和现状基线 | 已完成 |
| W1 | 修坏的地方，不改布局 | 已完成 |
| W2 | 侧栏、宽屏和中英文间距 | 已完成 |
| W3 | 可变行高、热点列表、头版 | 已完成，G1 已确认 |
| W4 | 专题页与传播轨迹 | 已实施，G2 已确认 |
| W5 | 报摊、GitHub、热力、收藏、研判台、设置 | 已完成，G3 已确认 |
| W6 | 暖炭黑墨、四语、窗口尺寸、全量回归和收口 | 已完成，G4 已确认 |

**R39 终检** 单测 2,284 通过、22 跳过；100% 缩放实窗最终一轮 88/90，80 条旧用例全过，两条新增用例修正等待后单独通过；R7 8/8，R9 8/8，R10 14/14，R21 40/40；离线 Doctor 16 条（桌面 9、移动 7，0 error/security/a11y）；冷启动较起点 +1.0%；移动入口 522,394 B；冻结清单 0 差异。未实测项见[验收表](../docs/design/r39/acceptance.md)。

**W5a、W5b 已完成**　报摊和 GitHub 亮暗实窗对比见本机 `artifacts/r39-w5/W5.html`。

**W5c 已完成，G3 已确认**　热力、关注与收藏、研判台、设置。对比页 `artifacts/r39-w5c/G3.html`，最终截图在同目录 `final/`。R37 批量导入用例的抢跑已在 W6 修好。

**G2 已确认**　单来源、多来源、双语三组实窗对比见本机 `artifacts/r39-w4/G2.html`。

**G1 已确认**　对比页在本机 `artifacts/r39-w3/G1.html`。

**已确认**：头版、报摊、GitHub 三张补画图。热点专题第二版已认可。

**仍未看过**：真实新闻下的热力、收藏、研判台和设置。设置八个分类与日韩英界面 W6 已用合成数据看过，译文未经母语校对。

**上一阶段 R38 看得清 · W0–W6 已完成并本地收口（零发布）。** 起点 main@9ff062e。仅桌面界面，冻结后端、IPC、依赖、移动、核心、主题、玻璃库与语料，零发布。玻璃硬上限 5。按[分波计划](../docs/design/r38/implementation-plan.md)与[验收记录](../docs/design/r38/acceptance.md)执行。下列 R37 记录为历史基线。

| 波次 | 交付 | 提交 |
| --- | --- | --- |
| W0 | 账本与隔离实窗基线（28 场景） | `949296d` |
| W1 | 层序、字号、图标与暖炭对比度 | `b6a60ef` |
| W2 | 阅读工具两行以内、单项玻璃清零 | `c9affc1` |
| W3 | 收藏导航与文档列表合并、设置分类入侧栏 | `b3411e2` |
| W4 | 徽章、筛选、列表行、按钮、空态统一 | `9dac769` |
| W5 | 预算门禁、R38 实窗与 150% DPI 抽测 | `14443c1` |
| W6 | 全量终检、Doctor 告警修复、前后对照与收口 | 本次收口提交 |

**R38 终检** 单测 2,270 通过、22 跳过；100% 缩放实窗 70/70，R38 4/4，R7 8/8，R9 8/8，R10 14/14，R21 40/40；离线 Doctor 15 条（桌面 8、移动 7，0 error/security/a11y）；移动入口 522,345 B；冻结清单 0 差异。未实测项见[验收记录](../docs/design/r38/acceptance.md)。

**上一阶段：R37 W0–W5 已完成并本地收口（严格零发布）。** 本地起点 `main@ff70999`（R36 已本地收口），W0–W5 各自本地提交、零推送。已发布版本仍为桌面 `v0.1.2`、Android `v0.1.1`。

**两条总纪律（持续有效）：**
1. **移动端绝对冻结**：`src/mobile/`、`android/`、`src/core/` 全程 **0 diff**，严禁 Android Studio / Gradle / APK / 模拟器；仅以 `pnpm build:mobile` 守共享核心与首屏 JS ≤ 819,200 B。
2. **严格零发布**：严禁 `git push`、`git tag`、GitHub Release、上游 PR 或激活 `.github/workflows/signpath-release.yml`（保持 `.example`）；各波仅做**本地 commit**。

[简报](../docs/design/r37/brief.md) · [交接](../docs/design/r37/spec-handoff.md) · [计划](../docs/design/r37/implementation-plan.md) · [验收](../docs/design/r37/acceptance.md) · [ADR](../docs/adr/r37-browser-clipper-and-batch-capture.md) · [R36 验收](../docs/design/r36/acceptance.md)

| 波次 | 交付 | 状态 |
| --- | --- | --- |
| W0 | 核对基线、冻结清单（372 项）与文档账本 | 已完成 |
| W1 | `glassnews://clip` 升级、本机回环桥、Token 脱敏/剥离、本地文档分页查询与 2 条 `r37:*` IPC | 已完成（16/16 定向单测） |
| W2 | Chromium/Firefox MV3 零常驻权限伴侣扩展、纯 Node 构建与审计、四语等价 | 已完成（17/17 定向单测） |
| W3 | 确认面板富剪藏升级（摘录/意图/RSS/快照入本地文档）与设置页引导 | 已完成（7/7 定向单测，100% 缩放隔离实窗 e2e 1/1） |
| W4 | 受控批量导入队列（≤20、顺序可取消）与本地文档左侧栏（搜索/筛选/分页/入选题单） | 已完成（6/6 定向单测，100% 缩放隔离实窗 e2e 1/1） |
| W5 | 真实 Chromium 扩展端到端实测、全量串行终检与账本收口 | 已完成（扩展实窗 1/1；全量实窗 66/66；全量单测 347 文件 / 2,269 项；性能 9 项；R9 8/8、R10 14/14、R21 40/40、R7 8/8；移动入口 521,884 B） |

**契约** 本地桌面限定，SQLite v25、Backup v4、MCP 51/9/7、既有 IPC 名、依赖与版本不变；仅新增 `r37:clipper-bridge` 与 `r37:local-docs-query`；`main.ts` 0 行新增；移动端与共享核心、玻璃与主题、源表与冻结语料 0 diff；旧测试与旧脚本 0 修改。

**终检结论** 真实 Chromium 161 以 `--load-extension=out/extensions/chromium` 加载未改动构建产物，经系统级 `Ctrl+Shift+Y` 真实触发 MV3 命令并唤起弹窗：提取、有界 `glassnews://clip` 协议链、离线干净 `.html`、真实 `ClipperBridgeServer` 202 入队与错 Token 401 / 网页 Origin 403 / 非法 Host 与 DNS 重绑定 403 全部通过；静态治理全绿，React Doctor 15 项纯可维护性（桌面 8 / 移动 7，0 error/security/a11y），冻结 372 项 0 差异，移动首屏 521,884 B（≤819,200 B）。

**带入项与未实测** R37 在 100% 缩放下 R37 3/3、R9 8/8、R10 14/14、R21 40/40、R7 8/8 全部通过；原生 150% DPI 下扩展用例 1/1 通过，W3/W4 实窗因 `devicePixelRatio === 1` 专项前置断言记 `WARN_NOT_MET`；安装包 PDF 独立进程与 CMap、Firefox 真浏览器、日韩母语校对、macOS/Linux 实窗、Doctor 官方分、旧套件 150% DPI 完整复跑均如实记 `NOT_RUN`。后续发版或移动解冻须等用户另行指令。
