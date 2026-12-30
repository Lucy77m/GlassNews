# Changelog

All notable changes to GlassNews are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-30

> 桌面版更新，提供 Windows、Linux、macOS 安装包、Agent Skill 和浏览器剪藏扩展。Android 伴侣端没有改动，继续使用 [v0.1.1 签名 APK](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.1)。

### 核心新体验

- **看清同一件事的不同说法**：多视角对照把一手来源、国内主流、中文社交、科技社区和海外媒体的标题并排，标出各家独有的数字、日期和说法，以及谁先报道、谁还没报。需要时可让自己配置的模型写一份带出处的分歧简报。
- **正文更干净**：改进懒加载图片、站点模板和推荐内容的处理，抽取结果按质量择优。个别网站抽不好时，可以给它单独指定正文位置，或直接切到原貌网页。
- **知道为什么看到它**：每个话题能说明为什么排在这里，被过滤掉的内容可以查到并逐条恢复。规则保存前可以用本机历史试跑，来源、人物和关键词可以设成想多看或少看。
- **找得回自己的资料**：`Ctrl+K` 新增“我的知识库”，同时搜索高亮、选题单、本地文档和收藏。搜“英伟达”也能找到写着 NVIDIA 的资料，打开后直接停在命中的句子。

### 视觉与手感

- 新增五套纸面：紫晶深侧栏、蜜桃深青、藏青象牙、富士晨光，以及夜间的茄紫黄油。加上原有五套，共十套可选，默认仍是素白画廊。
- 来源有了各自的字标，分类有了颜色。头版、专题、报摊、热力榜、搜索和空页面重新排过版，专题页用一条竖向路线展示报道怎样传开。
- 精读页收成一条顶栏，工具压到两行以内，正文更早出现。GitHub、关注与收藏、研判台和设置换成同一套样式。
- 设置由 8 栏合并为 5 栏，关注与收藏由 6 项合并为 4 组，少找入口。
- 新增冷静阅读模式，隐藏热度和计数。旧电脑可以打开轻负载模式。

### 收集与知识库

- **浏览器剪藏扩展**（Chromium 与 Firefox）：选中文字或整页，用弹窗、右键菜单或 `Ctrl+Shift+Y` 送进 GlassNews。扩展只申请四项权限，只在你操作时读取当前页，确认后才入库。
- **PDF 与邮件**：可以直接导入 PDF（20 MB 以内）和 `.eml` 邮件（5 MB 以内），像文章一样高亮、翻译和听读。扫描版 PDF 没有文字层，会直接提示无法读取。
- **批量导入**：一次最多 20 个文件，可以中途取消；本地文档列表支持搜索、筛选和分页。
- **每日高亮回顾**：按 1、3、7、14、30 天的间隔带回以前划的重点。读新报道时，也会提示你以前记过的相关内容。
- 本地资料问答可以限定范围：当前文章、我的知识库、某个选题单或全部热点。

### 稳定性与数据安全

- 修正专题合并后丢失阅读历史、备份恢复不完整、同步误报成功、保存搜索与索引不一致等问题，共 36 项。
- 备份与诊断导出会去掉更多敏感信息。数据库来自更新版本时只读打开，不再尝试写入。
- 导入文件先检查大小和编码，再交给解析器；PDF 在独立进程里解析，出错或超时都会清理干净。
- 信源按本机数据评出 A、B、C 三级，可以一键停用停更和连续失败的来源。默认来源更新为国内 30 个、全球合计 59 个，精选报刊目录为 95 条。
- 修正复制给 Codex、OpenClaw 和 Claude Desktop 的 MCP 配置。旧配置会指向安装包里没有的命令，或在 Windows 上丢掉令牌；请在升级后重新复制一次。
- 首屏脚本更小，启动查询更少，长时间不用的原貌网页会自动释放内存。
- 界面和错误提示里的设置路径已改成现在的五栏名称，四种语言同步。
- 修正小窗口里原貌网页的“刷新”和“回到顶部”按钮被遮住、点不到的问题。放不下时工具会排成两行。

### 升级与平台说明

- 数据库升级到 SQLite v25。首次启动会自动迁移 v0.1.0 以来的资料库，迁移前先保存一份 `pre-v25` 快照。升级后请不要再用旧版本打开同一个资料库。
- 备份格式仍是 v4，旧备份可以继续导入。MCP 仍是 51 个工具、9 个资源、7 个提示词。
- 剪藏扩展没有上架浏览器商店，需要手动加载。Firefox 的临时附加组件在重启后要重新载入。
- Windows 与 macOS 安装包仍未做开发者签名，请只从官方 Release 下载并核对 SHA-256。

## [0.1.2] - 2026-12-25

> [v0.1.2 桌面版正式发布](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.2)：Windows x64（Setup / Portable）、Linux x64（AppImage / deb）、macOS（Apple Silicon / Intel DMG）与 Agent Skill（`glassnews-skill-0.1.2.zip`）。**本版为桌面端体验更新，Android 伴侣端无功能变更，继续使用 [v0.1.1 维护者签名 APK](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.1)。** 下载校验以本版 [SHA256SUMS.txt](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/SHA256SUMS.txt) 为准，验收证据见 [R32 验收账本](docs/design/r32/acceptance.md)。

### 桌面端升级（R29–R32 · SQLite v24 / Backup v4 / MCP 51·9·7）

- **R29 · 精准分层与状态诚实**：桌面 SQLite 升级至 **v24**（迁移前自动留 `pre-v24` 快照，`v13–v23` 幂等升级）；新增 AI 圈三层分级与「宽泛提及」可选开关；刷新/离线/降级状态与来源覆盖可解释；打磨 Windows 新手引导、证据流、原貌阅读快捷键与日语界面布局。
- **R30 · Windows 原生交互与个人筛选规则**：新增 Windows 编辑右键菜单、文件拖放导入（仅限白名单文件或预填公开链接）与系统外壳集成；新增可逆的本地个人筛选规则（屏蔽/降权/关注词）；加固 Windows 精读舱、125%/150% 高缩放与深视图体验。
- **R31 · 桌面视觉与交互大整理**：
  - 修复快捷键保存被覆盖、头版切换误跳阅读、提示条分级与防顶掉、原貌网页打开时抽屉遮挡与逐层 Esc 焦点归还等交互回归。
  - 实时热点首条前控件精简为 2 行，1180×760 / 1440×900 完整可见话题由 6/8 条提升至 8/10 条；全宽标题、行尾操作悬停/聚焦浮出、返回保位、无真实摘要不显导语。
  - 默认标题字体改为内置衬线字体（Noto Serif SC，OFL-1.1 许可随包），已存自定义选择不受影响；未定义设计变量与原生弹窗清零；频道、GitHub、收藏、选题单、AI 台与设置统一加载/空/失败/离线/旧数据状态与表单就地校验。
  - 统一弹层栈与方向键导航，拆分大组件；修复暖炭黑墨夜间小字对比度（≥4.93:1）与夜间顶栏玻璃过亮问题；校对热点/频道/GitHub/收藏/设置五区日语并修复 OPML 导出闭合标签。
- **R32 · v0.1.2 桌面发版收口**：
  - 将 `htmlparser2` 传递依赖 `domutils` 对齐至 `4.1.2`（BSD-2-Clause），消除生产依赖审计 2 高危 / 4 中危告警（`pnpm audit:prod` 归零）。
  - 修复英文设置项 `settings.modelsSyncedFrom` 占位符语序、`BriefingExportMenu` 原生 `<details>` 异步 `toggle` 与 Esc 竞态、以及阅读器「更多」菜单点击「发现本站订阅」后菜单关闭导致结果弹窗卸载的问题。
  - 对齐 Linux/Windows 打包验收检具至 `0.1.2` / SQLite `v24`，并在 macOS DMG 校验中补充 `NotoSerifSC-OFL.txt` 许可文件核对。

## [0.1.1] - 2026-12-20

> [v0.1.1 正式发布](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.1)：Windows x64、Linux x64、macOS Apple Silicon / Intel、维护者签名的 Android APK 与 Agent Skill。下载文件及 [SHA256SUMS.txt](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.1/SHA256SUMS.txt) 以本次 Release 为准，独立验收见 [R28 验收账本](docs/design/r28/acceptance.md)。原 `v0.1.0` Windows x64 保留不变。

### 本版收口（R26–R28、移动 A1–A5）

- **R26 · 共享核心与信源体检**：桌面/移动共享纯 TypeScript 聚题核心，离线词典由桌面侧注入；保留不接外部模型也能读新闻、聚题的路径，Embedding 重排默认关闭。信源体检区分 304、结构性失效和网络波动；纯国内 27 源、全球全源 56 源（含国内 27）、11 套默认关闭的专业源包、99 条目录。冻结语料和原质量门槛不变，未达到的阈值仍按 [R26 验收](docs/design/r26/acceptance.md) 标记。
- **R27 · 安全与稳态**：原貌网页保留隔离会话，权限默认拒绝，下载默认拦截；公开网络请求做地址/重定向检查。桌面更新不自动下载、不在退出时安装、不自动降级；保持更新校验值比对，不冒充签名。修复首次同步长时间不显示已入库热点、MCP 设置回复先于落盘的问题。仍公开记录 FTS 按文档 ID 删除的扫描、开发/打包链审计 25 项（当期生产依赖审计 0）、React Doctor 本地 38 条维护提示及 26 项 P3；这些是 [R27 实测与残留](docs/design/r27/acceptance.md)，不是 R28 的新测结果。
- **A1/A2 · Android 阅读伴侣**：基于 Capacitor 实现本地四栏阅读、公开热议、WebDAV、原生 TTS/播客与本机凭据管理。与桌面共享阅读核心，不复用桌面数据库位置。
- **A3/A4 · 移动工作流**：晨报统计、选题单与按需 BYOK、生态订阅、平板/折叠屏布局、智能频道、后台摘要、局域网配对和加密 `.gnxfer` 迁移包。许可材料、设备姿态、文件互通与实物手感不是同一验收项；覆盖和未实测项见 [A1–A5 历史归档](plans/archive/HISTORY_R12_R27.md#移动伴侣版本)。
- **A5 · Android 兼容与合规**：合入桌面主线后保留移动 SQLite v4 与 **7 项**权限；新增权限仅在用户主动操作局域网时按需申请。设置页提供离线关于/许可/隐私、手动检查更新、可复制的脱敏反馈摘要；未自动上报或自动安装。Debug、未签名候选、实机及正式已签 APK 的证据分别记录在 [A5 验收](docs/design/mobile-a5/acceptance.md) 与 [R28 验收](docs/design/r28/acceptance.md)。
- **R28 · 发版工程与公开文档**：修整完整 Git 历史检出与跨平台产物工作流；目录用公开 RSS 的 The Stack 等量替换重复返回验证页的 The Register，不迁移用户原订阅。清除确认可再生的旧构建与误跟踪报告，保留 Git 历史和私人资料。补充 v0.1.0 的真实 v13 数据库夹具；Ctrl+K 显式选择热点会进入精读舱，包括再次打开同一专题；默认自动选首条仍停在头版。实际打包态升级、在线 CI、成品架构、哈希和签名分别以 [R28 验收账本](docs/design/r28/acceptance.md) 为准，不能用夹具检查替代。

### 此前并入 0.1.1 的功能记录（R14–R25）

下列数字及未完成项均属于原阶段、原构建的历史记录。版本统一为 `0.1.1`（桌面 SQLite **v23**、Backup **v4**，可读取 v1–v4；移动 SQLite **v4**），不把开发期的 `src/mobile/` 冻结或零发布决定当作 R28 的现行规则。

### Added

- **R25 · Windows 壳层、通知与稳定性**（本地开发态）：
  - 同步主窗与快捕窗的应用身份和图标；开发快捷方式只维护本项目，测试隔离。桌面提醒统一三秒退场与去重汇总，遵守免打扰和暂停策略。 子分类横向拖动后不再把迟到的指针点击当作选中，保留普通点击与键盘。
  - 统一安全重启与哨兵清理，修正唤醒时窗口销毁竞态，恢复写入后可撤掉故障横幅，无托盘可恢复置前。新增隔离故障演练及可量测的 `soak:r25`；物理动作单独验收。
  - 生产沿用 R24 离线中英同题逻辑。R25 跨语实验未通过不退化门禁，算法、语料与一次性审计证据[另行保留](docs/adr/r25-windows-stability-scope.md)，不启用实验改动。
  - Electron 同主版本固定至 45.8.2，CI Windows job 新增 R25 单测与零重叠门禁（未推送）。完整实窗、性能与包校验结果以 [R25 验收账本](docs/design/r25/acceptance.md) 为准。
- **R24 · 稳态自愈与数据健康（SQLite v23，Backup v4，仍严格零发布）**：
  - **崩溃自愈与安全模式**：监听渲染/子进程崩溃与无响应、精读原貌视图崩溃并记 `stability_events`；自动重载并恢复上次视图（≤3 秒）；5 分钟内 ≥3 次崩溃进入「安全模式」（只关停同步/听读/网页监测/外部评论等重负载能力，不删除任何数据，顶部常驻可关闭横幅与正常重启入口）；异常退出哨兵文件提示并支持一键脱敏诊断包；视图级 `ErrorBoundary` 含重试/复制诊断/回到实时热点。
  - **迁移与完整性保护**：升级 SQLite v23 前自动 `VACUUM INTO` 快照（滚动保留 2 份、可确认回退）；启动 `PRAGMA quick_check` 失败时列出最近自动备份，经用户确认并先留当前库副本后恢复，绝不静默覆盖；无备份则只读打开并引导导出。
  - **数据健康与留存**：新增 `stability_events`（≤500）与 `health_snapshots`（≤400，设备本地诊断数据，不进 Backup v4/MCP 输出）；设置 → 高级与诊断 →「本地数据占用与维护」展示 DB/WAL 体积、表行数、内联 SVG 趋势与最近事件；留存预览默认只建议，`maintenance.autoRetention` 默认关闭，永远保护选题单/收藏/批注/实体纠偏/离线快照/本地导入文档；`powerMonitor` 睡眠/唤醒错峰补刷与网络切换；I/O 异常（磁盘满/只读/DB 锁）暂停缓存写入并优先保护用户资产；采集器遵守 `Retry-After` + 指数退避 + 抖动 + 同域限流，失败展示缓存并标「限流中」，429/4xx/5xx 绝不切换直连/代理通路。
  - **备份恢复演练**：Backup v1–v4 与 `data.r16`…`data.r23` 逐表行哈希往返；v13–v22 → v23 升级行保真；ENOSPC 迁移失败注入可回退；R21 本地同步与 R23 自动备份生产调度在 v23 回归。
  - **跨语同题聚合（Zero-AI、离线）**：新增静态双语实体词典（3328 条、≈298 KiB，Wikidata CC0 + 项目实体抽取，运行时零网络/零外发标题）与 `clustering-xlingual.ts`；仅中英跨语标题组合进入新特征分支，`zh-zh`/`en-en` 路径逐比特不变；数字/型号/年份冲突强否决；独立 R24 跨语调优集与冻结 600 对零重叠并附校验脚本；冻结集只读、97%/90% 阈值不放宽，未达指标如实记 `WARN_NOT_MET`。
  - **无障碍与键盘**：零新增依赖自研 a11y 检查器（不引入 MPL-2.0 axe-core，含正反例自测）；`e2e/r24-accessibility.spec.ts` 5 纸面 × 双尺寸及关键浮层实测 critical/serious = 0；全局焦点环 token、弹窗焦点陷阱/还原、`appearance.motion`（system/reduce/full）、`forced-colors` 系统色、`appearance.uiScale` 90–130%（按窗口宽度动态钳制）与 `Ctrl+=`/`Ctrl+-`/`Ctrl+0` 缩放；四语 `r24.ts` 与静态漏译 0。
  - **依赖、许可证与 CI**：`pnpm audit --prod` 0 漏洞；补丁级处置 `semver`→7.8.6、`ejs`→3.1.10（dev 打包工具链余项需大版本跳跃，如实记 `WARN_NOT_MET`）；许可证扫描 unknown=0 / GPL·AGPL=0；CI 追加 `verify:r23`/`verify:r24`/i18n/行数/冻结哈希/跨语零重叠与独立 a11y job（仅配置、未推送）；React Doctor 最终实测 86/100（0 errors / 0 security / 0 a11y，因冻结 `liquid-glass/` 内 2 条 P2 封顶，低于 ≥88 目标记 `WARN_NOT_MET`）。
  - **文档瘦身**：`AGENTS.md` 的 R14–R23 红线重组为索引表，原句逐字下沉至 `docs/redlines/r14..r23.md`，附 `docs/redlines/COVERAGE.md` 与 `scripts/check-redline-coverage.mjs` 守恒校验；全仓 Markdown 相对链接死链检查 `scripts/check-markdown-links.mjs`；README 中英文同步 R24 与「安装→首次启动→主要功能」快速上手。
  - **W8 验收收口**：修复损坏库确认恢复后 `prepareDatabase()` 仍返回 `false` 导致应用退出的缺口（新增单测与 E2E）；迁移前快照在 `wal_checkpoint(TRUNCATE)` 后改为安全文件复制（失败回退 `VACUUM INTO`），百万行库快照+迁移 P95 从 264–339ms 降至 **33.9ms**；新增 `e2e/r24-stability-and-a11y.spec.ts` 覆盖崩溃恢复 ≤3s / 安全模式 / 哨兵 / ErrorBoundary / `quick_check` 恢复；`verify:r9` 与 `verify:r10` 适配 R23 折叠分组与 `QuickCapture` 主按钮（断言不变）。全量实测：`pnpm test` 1006 通过 / 22 跳过、E2E 13/13、视觉矩阵 40/40、a11y 13 组合 0 违规、探针 244/244、R18–R24 基准全达标、React Doctor 86/100（`WARN_NOT_MET`）；`release/r24/` 隔离打包 NSIS + Portable + Skill + blockmap + latest.yml + `SHA256SUMS.txt`，打包态与双轮便携 SQLite 23 通过，`release/r16…r23` 哈希零变动；R7/R9/R10 实窗通过，`verify:desktop` 因外部 GitHub 实时接口波动记 `NOT_RUN` 待本机复跑。
- **R23 · 体验收口与闭环打通（体验收口 × 闭环打通 × 工程拆弹，SQLite v22，仍严格零发布）**：
  - **发现性收口**：设置中心跨 8 分节实时搜索（四语同义词、切分节并高亮）+「仅看已修改项」；`SourcesSection` 13 面板整合为 4 组可折叠手风琴；`Ctrl+K` 确定性高级检索语法（`platform:` / `domain:` / `tag:` / `unread:true` / `since:24h|7d|30d` / `has:comment` / `entity:`）与 `saved_searches` 保存/置顶/一键调用；零阻塞、无玻璃的「场景快配条」（切「全球科技与 AI」须显式确认，绝不静默改网络模式）；全面翻新 `?` 帮助与快捷键速查表。
  - **外部闭环**：`glassnews://` 深度链接（只读路由 + `clip` / `article` 严格公网 SSRF，`clip` 绝不静默写库/抓网，便携版禁写注册表）、零安装浏览器剪藏书签；`QuickCaptureModal` Zero-AI 主动作重构（立即干净精读 / 存入稍后读 / 加入选题单，修复硬建域名同名 Dossier 缺陷）；主进程安全导入本地 `.md/.html/.txt`（≤5 MB，剥脚本、零 `dangerouslySetInnerHTML`）；Obsidian/思源/大报 HTML/Webhook 导出可选附带 `glassnews://` 回跳链，公众号安全 HTML 仍严守 0 个 `<a>`。
  - **每日精读闭环**：最近阅读历史（防抖去重、≤2000 条、暂停/清空）、播客/听读待播队列与睡眠定时（15/30/60 分钟/本篇结束）、单篇纯净 Markdown / 零 JS HTML / 离屏沙箱 PDF 导出与字体栏宽热切、4 类批注（`fact`/`insight`/`quote`/`verify`）筛选与 Markdown/JSON 导出。
  - **信号升维**：实体 30 天全景档案（7/30 天时间轴、内联 SVG 热度折线、传闻核验账本、差异汇总、覆盖盲区差值、关联 GitHub 与选题单）；人工合并/拆分可撤销纠偏（`topic_curation_overrides` + `recluster`/`sync-engine` 保真）；12 路公开评论实网只读探针（`pnpm probe:comments`）与客户端排序/关键词过滤/只看高赞。
  - **工程拆弹与打包**：首包 `index-*.js` 由 3.46 MB 降至 ≈1.26 MB（`React.lazy` + `manualChunks`，保留完整 Noto Sans SC 离线字体子集）；核心文件行数拆弹（`main.ts ≤315` / `ArticleReaderPane ≤430` / `SwarmView ≤330` / `backend-service ≤250`）；定时滚动自动备份（默认关闭、保留近 5 份零密钥 v4）与脱敏诊断包；MCP 扩至 **51 Tools / 9 Resources / 7 Prompts**。React Doctor 实测 82/100（0 errors / 0 security / 0 a11y；未达 ≥92 目标，如实记为待跟进专项）。
- **R22 · 全站回顶 × 双轨源包 × 合规外部热议（SQLite v21）**：全站 `ScrollToTopButton`（滞回 360/220、rAF 节流、6 秒撤销胶囊、纯 SVG 进度环）+ `RailColumn` 20+ 容器回顶 + 键盘速览流（`Home`/`g g`/`G`/`J`/`K`/`M`/`C`）+ 原貌网页隔离世界 `scrollToTop`；`SourcePackDefinition` 双轨（`cn-direct`/`global`）+ 6 套默认关闭新源包 + 零登录 `zhihu_daily` + 99 条精选报刊目录与报摊文件夹树/能力微标；12 路公开只读评论 Provider（L2 聚合 + HN URL 反查、L3 登录墙诚实降级、逐跳 SSRF、XSS 净化、TTL 20 分钟 LRU ≤1500 缓存、singleflight、可选 AI 观点提炼默认关闭）；`external_comment_cache` 绝不导出；MCP 46 Tools / 8 Resources / 6 Prompts。
- **R21 · 生态互联 × Local-First 同步 × 出版自动化（SQLite v20）**：FreshRSS / Miniflux 双向同步 + OPML 2.0；本地文件夹与 WebDAV 跨设备同步（字段级 LWW + 墓碑、可选 AES-256-GCM，凭据仅 `safeStorage`）；24h 多档调度、7 天本地周报、单文件大报 HTML / 离屏 PDF、纯 TS SMTP（TLS/STARTTLS、≤2 MB、静默限流）；播客音频、批量整理、阅读统计、SQLite 体检；聚类双轨如实门禁与可选 Embedding 重排；MCP 43 Tools / 7 Resources / 6 Prompts。
- **R20 · 精读舱 × 听读 × 副驾驶 × 第三数据源（SQLite v19）**：多标签精读舱（≤6）、65/35 可拖拽/复位/折叠分栏、系统语音听读与队列、Zero-AI 本地证据副驾驶（`[S1]..[Sn]`）、覆盖盲点条、Spotlight 关心词、原生 `Ctrl+F`、声明式无脚本网页监测源与零 Key 主题搜索源（BYOK 提供方默认关闭、自然日配额）；全部 TTS / Search Key 仅 `safeStorage`；MCP 38 Tools / 6 Resources / 5 Prompts。
- **R19 · 创作者与研究者工作台（SQLite v18）**：多素材选题单（65/35 `DossierWorkspace`）、公众号安全 HTML（零 `<a>` 外链）、B 站分镜、小红书 3:4 图卡、学术引用（CSL-JSON/BibTeX/RIS/GB-T 7714/APA 7，时间诚实）、思源回环直推（`siyuan-api-token` 隔离）、确定性自检与可选证据绑定 AI；MCP 33 Tools / 5 Resources / 4 Prompts。
- **R18 · 信息溯源 × 转载去噪 × 风声传闻观察室（SQLite v17）**：4-gram Shingle + SimHash 相似转载折叠、中性溯源标签、`RumorDeskWorkspace`（6 域 5 态、双向原句证据、本地覆写）、按需站内订阅嗅探（SSRF/2 MB/8s）；新增默认关闭 `rumors-signals` 源包；MCP 28 Tools / 4 Resources；600 对冻结集只读、97%/90% 不放宽。
- **R17 · 每日头版 × 重要变化 × 时间可信（SQLite v16）**：头版概览（≤3 要闻 + ≤2 变化、空位互补、同事件不重复），确定性排序（覆盖 35%/榜位 30%/新鲜度 20%/上升 15%）；`report_revisions` / `report_revision_stats` 与可核对差异（数字+单位、明确日期、有限状态词）；观察型适配器时间记 `unknown`；`benchmark:r17` 与 `e2e/r17-front-page.spec.ts`。
- **R16 · 桌面回访与个人主线（SQLite v15）**：确认重要进展、证据核对、可撤销排除、7/30 天本地趋势与个人主线；移动端 / 云同步 / 多用户协作继续冻结。

- **R15 · 热点生命周期与 24h 爆发热力榜**：SQLite v14 新增 `sources` 生命周期列与 `source_rank_history / rule_matches / webhook_deliveries`；连榜去重、离榜重置、`rank_delta`、`best_rank`、确定性徽章（`new / surging / evergreen`）；跨平台扩散路径时间线、中外时差与单源排名微折线；实时热点顶栏「头版精读 65/35 ↔ 24h 爆发热力榜」双态（24 格热力条带 + 飙升 / 新上榜 / 跨平台 / 中外时差 4 榜），实时流新增状态筛选；全部零 API Key 可用。
- **R15 · If-Then 规则引擎与 9 通道 Webhook 推送**：多条件 `all/any`、7 动作、4 套内置模板与 `rule_matches` 幂等；动态智能频道复用自定义主题侧栏槽位；飞书 / 钉钉 / 企业微信 / Telegram / Bark / ntfy / Discord / Slack / 通用 Webhook 零新增依赖原生负载（HMAC/签名/HTML 转义/UTF-8 截断）、SSRF 协议与主机护栏、合批摘要、持久化去重、静默时段、冷却与投递审计；设置页新增「规则与推送」。
- **R15 · 4 套可选专业情报源包**：`ai-research`（arXiv + Hugging Face Daily Papers）、`macro-markets`（Polymarket + 美联储/SEC/ECB）、`dev-security`（Lobsters/Cloudflare/CISA）、`east-asia-jp-kr`（Hatena/NHK/GeekNews），默认全部关闭，默认 56 源开箱集不变；新增 `hf_papers` / `polymarket` 适配器并登记 `expectedDomains`；先实网探针 100% 通过后 `--write-lock`。
- **R15 · 第 5 套暖炭黑墨纸面与跟随系统深浅色**：`charcoal-ink` 出版级夜间纸面（暖炭底 / 象牙墨字 / 古铜金强调，无纯黑无霓虹，WCAG AA ≥ 4.5:1）、烟熏矿石玻璃光学参数、`--inset-highlight` / `--inset-shadow` 主题 token、`desktop:sync-window-theme` 与 `prefers-color-scheme` 热切（默认关闭「跟随系统深浅色」，默认纸面仍为 `studio-white`）。
- **R15 · 全视图四语收口与静态门禁**：四语词典按 `common / pulse / channels / watchlist / github / aiDesk / settings / modals` 分域模块化（`zh-CN` 单一事实源，各域强类型等价）；全部活跃桌面视图、阅读器、弹窗、8 个设置分节与主进程托盘/菜单/通知迁移四语；`scripts/check-i18n-coverage.mjs`（`pnpm verify:i18n`）静态扫描 0 漏译；四语测试补齐 en-US 0 CJK、ko-KR 0 汉字、ja-JP 无简体特征与长句逐字相同。
- **R15 · MCP / CLI / Agent Skill 扩展**：25 Tools / 4 Resources（17 只读 / 5 写 / 1 Webhook 推送 / 2 AI）；新增 `get_topic_timeline`、`get_burst_radar`、`list_rules`、`list_source_packs`、`list_webhook_channels` 与 `send_webhook_digest`（`agentApi.allowWebhookPush` 默认 `false`，禁止 URL/Secret 参数，仅限已配置启用 `channelId`，15s 速率限制，`webhook_deliveries` 审计）；CLI 新增 `timeline / burst / rules / packs / webhooks / push`；设置页新增独立开关与警示；`SKILL.md` 强制确认流程。
- **R14 · Linux x64 发行支持合入主线**：AppImage + deb 目标（`publish: null`、保留 Chromium 沙箱的 `build/linux/AppRun`、deb 依赖建议）、离线简体中文回退字体 `@fontsource-variable/noto-sans-sc`（OFL-1.1 许可随包）、Linux 登录自启/外链打开/发布发现与 `verify-linux-*` 验收脚本。
- **单源智能路由与连通性体检**：`SettingsV1.sources.sourceProxyModes`（`auto/direct/proxy`，可选字段）与双会话 `glassnews-net` / `glassnews-direct`；仅传输层故障单次切换通路，HTTP 401/403/404/429/5xx 与空解析结果不切换；本机回环/私网恒直连；设置页新增「连通性体检与单源路由」弹窗支持单项与全量（含已停用源）只读诊断、耗时/条数/实际路径/「自动切换」标记与单源路由编辑。
- **热榜域名防劫持**：公开适配器 `expectedDomains` 白名单（HTTP/HTTPS 协议校验、拒绝本机私网主机、Hacker News 显式标记合法外链聚合源），被丢弃条目计入 `blockedDomainCount`。
- **原貌网页双语对照与媒体静音**：在 `persist:reader-web` 沙箱中通过 `executeJavaScriptInIsolatedWorld` 注入零特权运行时，视口优先、滚屏增量收集块级正文，`createElement + textContent` 纯文本插入克制大报译文，一键还原原文；默认复用免 Key 多路免费直译，可切换已配置 AI 精译 / DeepL，按 `(engine, model, targetLang, textHash)` 复用缓存并去重、以 generation token 取消在途批次；工具栏新增静音/取消静音按钮。
- **中 / 英 / 日 / 韩四语界面与韩语直译**：新增零重型依赖的 `src/i18n/` 四语词典（键集一致、占位符一致）、热切换设置、`html lang` 同步、相对时间本地化、韩/日字体回退栈；非中文界面处于「纯国内直连」时显示可关闭引导条，一键切「全球全源」而不静默改设置；免费直译目标语言补齐 `ko`（Microsoft/Google 映射）。
- **双通道本地零 Key MCP + `glassnews` CLI + 官方 Agent Skill**：纯 TypeScript MCP 2025-03-26 JSON-RPC 2.0（Stdio / Streamable HTTP）、4 Resources + 起步 19 工具（R15 已扩展至 25 工具：17 只读 / 5 写门控 / 1 Webhook 推送门控 / 2 AI 门控）、本机回环 HTTP 服务（默认关闭、仅 `127.0.0.1`、常量时间 Bearer 鉴权、拒绝 `Origin` 跨域、safeStorage 存 Token）、硬脱敏出口、`out/cli/glassnews.mjs`（`bin.glassnews`）及 `skills/glassnews-assistant/` 自动同步文档与打包脚本 `pnpm package:skill`；设置页新增「Agent 与 MCP」区块。
- **三端跨平台与分发准备**：`electron/app-menu.ts` macOS 原生菜单、`electron-builder.yml` macOS dmg（arm64/x64，`publish: null`）、Windows+Linux+macOS 三端 CI 矩阵、`docs/CODE_SIGNING.md`、SignPath 草稿工作流与 Scoop/Homebrew/Winget 模板。

### Changed

- 版本基线切换为 `0.1.1` 开发态；`SettingsV1` 仅以带默认值的可选字段扩展（`sources.sourceProxyModes`、`appearance.language`、`appearance.followSystemDark`、`agentApi.allowWebhookPush`、`automation`、`sources.enabledSourcePacks/disabledPackSources`），保持旧设置与备份 v4 兼容。
- R15 新增脚本 `verify:i18n`（静态漏译门禁）；`verify:skill-sync` 与 `package:skill` 同步扩展至 25 工具 / 4 Resources。
- `pnpm build` 同时产出 `out/cli/glassnews.mjs`；脚本新增 `build:cli`、`verify:skill-sync`、`package:skill`、`package:linux`、`package:mac`、`package:mac:dir` 等。
- 桌面通用修复并入：缓存正文离线直开、GitHub Releases 即时刷新、原貌清会话恢复、凭据/密钥环同步、小窗与托盘适配、关闭/恢复生命周期栅栏等。

### Security

- MCP Bearer Token 仅经 `safeStorage` 加密存入 `credentials.enc`（键 `local-agent-token`），不写入 `settings.json`、日志或备份 v4，且不出现在凭据摘要列表。
- `SKILL.md` 强制要求任何写操作或触发已配置 AI 前先取得用户明确确认；回环 HTTP 拒绝全部带 `Origin` 头请求防跨站访问本机端点。
- 双语运行时严禁 HTML 注入（只用 `textContent`）、不放宽 `persist:reader-web` 沙箱、不向外部网页暴露任何 IPC/Node/密钥。
- R15 Webhook 凭据（URL / Token / HMAC Secret / Auth Header）仅经 `safeStorage` 存为 `credentials.enc` 键 `webhook-secret:<channelId>`，绝不写入 `settings.json`、SQLite、日志、备份 v4 或 MCP 输出；`list_webhook_channels` 只返回掩码与安全元数据，`send_webhook_digest` 仅接受已配置启用渠道 ID 与摘要正文且强制用户确认、15 秒限流与审计。

## [0.1.0] - 2026-12-15

> GlassNews 首个公开正式版本（Windows x64 本地构建，未签名；HTTPS + `latest.yml` SHA-512 校验）。公开仓库：<https://github.com/Lucy77m/GlassNews>。

### Added

- **免费实时热点引擎（Zero-AI First）**：零注册、零登录、零 API Key 开箱拉取国内直连公开热榜/RSS；支持「纯国内直连 ↔ 全球全源」双网络模式、单源超时/冷却/熔断与真实健康遥测、89 源实网锁定表。
- **8 档分类与零 AI 聚类**：同题跨平台聚合、独立「AI 圈」跨板块聚合与顶部主题筛选、独立「体育」与文娱细分；重算保护用户关联议题并事务维护 FTS5 检索索引。
- **方案 B `4+1` 亮色编辑大报界面**：`实时热点`（65% 头版专题精读 + 35% 实时流）/ `平台与频道`（报摊总览卡片墙 ↔ 单源精读）/ `GitHub 开源`（零登录榜单、搜索、README 与 Releases）/ `关注与收藏` / 可选 `AI 研判台`；4 套矿石纸面、`220/56px` 侧栏、`44px` 融合顶栏与统一 `65/35` 中轴。
- **三层应用内阅读与翻译**：`@mozilla/readability` + `linkedom` 受控正文块、富媒体卡片与热搜关联全文、受控 `WebContentsView` 原貌网页模式（`persist:reader-web` 独立沙箱）；默认免 Key 多路免费直译并可一键切换 AI 精译/DeepL。
- **桌面个人工作台**：关注生命周期与变化日志、今日晨报与四类提醒、三色高亮批注、离线快照、本地笔记库直写、`Ctrl+K` FTS5 全库检索、`J/K/O/S` 键盘刷流、`Ctrl/Cmd+Shift+G` 独立快捕窗、2×/3× DPI 海报与 Markdown 导出。
- **按需可选 AI 增强**：多方研判（5 视角 `[S#]` 证据引用）、趋势推演 Swarm（三档深度、真实阶段进度与 Token 用量、真实中止、反事实分叉、模拟群体访谈与失败用量回读）、预测复盘 45° 校准曲线；所有模拟内容永久标记「模拟推演 · 非真实发言」。
- **本地持久层与备份**：Electron 主进程单栈（TypeScript + `node:sqlite` WAL + Electron `net.fetch`），SQLite schema **v13**；单文件工作台备份 **v4**（兼容读取 v1–v3，不含密钥/离线正文/图片，恢复前保留回滚副本）；OS `safeStorage` 凭据加密；零遥测。
- **Windows 桌面化与打包**：非提权每用户 NSIS 安装包与 Portable 便携版；单实例锁、窗口几何记忆、系统托盘与关闭策略、打包态开机自启、2 MiB 脱敏轮转日志、渲染窗 CSP、应用内检查更新（便携版只查不覆写）；三态 AUMID 隔离（安装版/便携版/开发态）与失效临时目录开始菜单快捷方式自愈。

### Changed

- **R13 开源公开与更新通道**：绑定 GitHub 仓库 `Lucy77m/GlassNews` 与 `electron-builder` GitHub publish 通道；应用内更新默认指向 GitHub Releases（`GLASSNEWS_UPDATE_FEED_URL` 保留最高优先级，打包态仅放行 loopback；`GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 可显式关闭）；新增 GitHub Actions CI、Issue/PR 模板与 `CONTRIBUTING.md`；双主题 SVG Banner、5 张 1440×900 实窗截图、`1280×640` 社交分享封面与双语 README 重构；`SECURITY.md` / `CHANGELOG.md` 转正。
- **R12 发版前收尾**：整合 `AGENTS.md` 与 `plans/SPEC.md` 为 v0.1.0 现行基线；刷新核心文档、双语 README 与 1440×900 实窗截图；新增本变更日志与 `SECURITY.md`；补齐 `package.json` 开源元数据。
- **仓库瘦身**：清理本地试包/截图/日志构建积压，删除历史遗留过程文档与零引用脚本；信源锁表迁移至 `tests/fixtures/sources-probe.json`；压缩 `plans/archive/` 为唯一里程碑总归档 `HISTORY_R0_R11.md`。
- **同步计数诚实化**：`saveSource` 逐项比对语义字段给出真实 `changed`，同步引擎不再把未变化条目计为 `updated`，仅在新增或真实变化时写快照。
- **交互与可靠性**：跨专题研判后台完成状态隔离、访谈可取消并回显失败用量、独立快捕窗先落盘失败可重试不丢输入、移除大库冷启动无上限全量预取与关注页全量变化读取、修复 `DualForkChart` 嵌套交互与 `ArticleToolbar` 悬空 Promise。

### Fixed

- 修复便携版触发系统通知后因错误 AUMID 指向已删除 `%TEMP%` 快捷方式导致 Windows 11 任务栏全部窗口图标变白纸的问题；便携版不再写入开机自启，快捕窗补齐图标。
- 修复访谈取消与解析失败场景下的错误码与 Token 用量透明度。
- 修复 R11 审阅发现的备份关联证据缺失、手动快照保护、强刷正文回退、同域 RSS 归属、索引待更新队列与频道排序一致性等问题。

### Security

- 强制 MIT 协议防火墙，不集成 GPL/AGPL 源码或绕过登录墙/反爬的侵入式爬虫。
- 原貌网页模式运行于独立 `persist:reader-web` 沙箱分区，分区 Cookie 不与后台采集共享。
- 备份文件与导出 Markdown 脱敏，不包含任何 API Key、Cookie、离线正文或图片；详情见 [SECURITY.md](SECURITY.md)。

[0.2.0]: https://github.com/Lucy77m/GlassNews/releases/tag/v0.2.0
[0.1.2]: https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.2
[0.1.1]: https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.1
[0.1.0]: https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.0

[查看 v0.1.2 到 v0.2.0 的变更](https://github.com/Lucy77m/GlassNews/compare/v0.1.2...v0.2.0) · [查看 v0.1.1 到 v0.1.2 的变更](https://github.com/Lucy77m/GlassNews/compare/v0.1.1...v0.1.2) · [查看 v0.1.0 到 v0.1.1 的变更](https://github.com/Lucy77m/GlassNews/compare/v0.1.0...v0.1.1)

