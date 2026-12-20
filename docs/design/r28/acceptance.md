# R28 · v0.1.1 验收账本

本账本只认当前波实际运行/读取的证据。PASS 是明确通过，WARN 是仍存局限，FAIL 是未达到门槛，NOT_RUN 是没有执行。W5 获得产物不等于 W6 对外发行。

## W0 起点（2026-12-20）

- 本机 main `897fec4263d9bb503ec72cd03bd299504695e165`；本地已知 origin/main `3566f9f94e84983724bf584ec9d4d08dfc808470`，左右计数 **0/270**，`git cat-file -t 51229c8` 为 commit。
- 开始时已暂存 0；原有 `artifacts/r23/benchmark-r23.json` 已修改、`docs/assets/social-preview.miora` 未跟踪。前者只在通过 W2 前置时清理，后者全程不读、不碰。当地原有版本标签只见 `v0.1.0`（非远端验证）。
- 冻结目录在起点有 22 个 Git 跟踪文件；plans 顶层两份文档。软件包声明 0.1.1。R28 的功能、用户数据保真、跨端构建、发布还不能从这一行推断。
- R27 已知事项继续公开登记：B-06 FTS 按文档 ID 删除仍有整表扫描；P-01 开发/打包依赖审计 25 项（生产当时 0）；React Doctor 38 项维护提示；26 条 P3。这是 R27 的历史结论，非新跑的 R28 结果。

## W0 发布隐私检查

**PASS_NO_CONFIRMED_PUBLICATION_LEAK**（在下列范围内未发现确认泄漏，不是对所有可能凭据的绝对保证）。检查 270 个未推送提交及说明；6,096 项历史路径变更、1,799 个索引路径、4,530 个不同 Git blob；额外按补丁核对 4,081 组、430,589 行变更。生产代码个人路径匹配 0，≥5 MiB 对象 0。9 个泛匹配及补充的 1 处 bearer 线索均已核实为测试用的合成标记，未访问服务、未打印原值。

本地脱敏报告 `artifacts/r28/w0/leak-scan.json`。库外、忽略目录内私人材料、二进制内嵌内容和未跟踪预览原件不在读取范围，不因未读而宣称已审过；W5 推前还需另查新增提交、发布包与工作树净态。

## W0 其他证据

### W0 实网信源与评论（独立两轮）

| 本次 | 信源探针成功 | 默认（其中纯国内） | 可选源包 | 报刊目录 | 独立来源请求 | 公开评论 / 后备 |
| --- | --- | --- | --- | --- | --- | --- |
| 第一轮 | 239/244 | 54/56（25/27） | 93/93 | 97/99 | 207 | 12/12、0 |
| 第二轮 | 241/244 | 56/56（27/27） | 93/93 | 96/99 | 207 | 12/12、0 |

命令退出码：信源第一轮 1、第二轮 0；评论两轮均为 0。第二轮信源进程成功不表示所有 244 行都可读，仍以逐源记录为准。

仅非默认目录 The Register 在两轮都明确是结构性 `parse_empty`：HTTP 200 但内容是访问检查 HTML，没有可用条目；不能把状态码当成功，也不绕过网站控制。其余含“人人都是产品经理”均为超时或网络失败，不能仅凭超时判定内容结构已经改变。W0 不改源/夹具，不把不同轮次的最好结果合并为满分。原始 JSON 分轮落 `artifacts/r28/w0/`；`live-probe-summary.json` 可复核四份回执哈希，`register-official-feed.json` 记录官方候选地址实测。

### 清理前的只读预查（未动磁盘）

四个本地分支均为 main 的祖先，移动父工作树干净；登记的 6 个 detached 子树中 4 个有变化。11 个修改/未跟踪的内容对象中，9 个可在 main 现版找到，另 2 个可在仍可达的 `23b252c` 同路径找到（当前版已替换）。这不涵盖忽略目录，也不是可以强删的凭证。W2 须重新核对、按具体路径厘清忽略文件。

### 构建、升级和对外说明（静态审核，不冒称实机通过）

- CI 含 6 个 push job 和 1 个仅手动触发的 benchmark。Windows 的红线检查需要 `51229c8`，现行 checkout 默认只取 1 层；两份工作流的 7 个不同 action 均已使用完整 40 位 SHA，逐个核对对应 action.yml 可访问。单独的 Android debug 工作流已有 7 权限、unsigned、AAR/N09 门禁；本轮未触发。
- Win、Linux、macOS 文件命名已对上配置；根 `electronDist` 采用宿主目录，不能在 ARM runner 上仅改 `--x64` 就宣称产出纯 Intel 应用。Linux 离线桌面检具还认 v16/0.1.0，且其升级测试依赖先从原单测生成 v12 fixture，洁净 runner 不会凭空拥有。W1 须修版本契约并保留原行为断言，W5 用实际成品核验。
- `v0.1.0` 标签对象 `5a139b8` 指向提交 `57e1bcc36114ccfcfae3ef803a47f17d5de4eb89`。该版本 `database.ts` 创建 v13（Git blob `78b71ce`），`src/settings/defaults.ts` 为 v1（`d7e540a`），没有现成的 Git 跟踪数据库样本。旧版收藏/关注位于 `workspace_state`；高亮和笔记位于 `article_highlights`，订阅行在 `feeds`。新版 `electron/backend/database.ts` 先做快照后迁移。后续真实打包态验收须独立打开快照读到 v13、退出后的数据库读到 v23，并比对资产内容和非凭据设置。W0 尚未运行升级程序。
- 6 个旧路径入口依赖 `release/r24` 或 `release/r25`；仓库根 `sweep-workbench.ps1` 仍把 `src/mobile/` 当成冻结目录。中文 README 缺少图片深浅色切换与 8 个目录锚点、mermaid 标记，两个提示块被转义。CURRENT 的 W2.2 重复，AGENTS 有两行术语表。分别在 W1/W2/W3 对应修复，非已修复。
- Linux 检具还依赖已不存在的「立即刷新全网实时热点 / 刷新中」文字。当前刷新按钮的可访问名称为「刷新热点」，同步中的按钮实际为 disabled。修检具时必须保留“操作确实正处在同步中”的证据和原超时，不删快关行为断言。
- 四个本地引用的实际短 SHA 为 `51a7213`、`c17fed5`、`91f514f`、`513b2ce`；6 个 detached 对应 5 个不同 HEAD，均为 main 祖先。14 个待移除的跟踪产物未找到生产/测试硬读引用。另一个旧采集的 R24 原始材料并非门禁输入，不承诺删除后还能复现历史采样。这些是预查，尚未清理。
- 新增四篇后本地文档检查：176 份 / 666 条相对链接 / 0 死链；历史红线：10 阶段 / 58 原始条目 / 60 句，通过，基线 `51229c8`。22 个液态玻璃受控文件对起点零差异；预览稿仍未跟踪。
- 忽略项里还有本地工作笔记目录与未跟踪的历史 R24 原始采样。未读取笔记内容，未复制、删除或上传；文件不在 Git 不代表它能重建。W2 未通过逐类保护与核验以前，原件一律原地不动，不能直接递归删整个移动树或历史证据树。
- 两棵工作树的同名忽略笔记字节长度不同，不能用主树代替移动树。项目根数据库的 WAL 非空；另见 R24 两份原始输入及 R25 七份 corpus-inputs 历史快照。仅查元数据，未打开笔记、数据库或冻结语料。均保留待 W2 协调，不把包含它们的总量报作“可释放”。
- 按候选清单累加文件长度：主树 9,315,239,672 B，移动树 37,299,261,961 B，不等同于实际占用或已释放。部分忽略目录含受保护类型，未打开、复制、归档或认定为泄漏；其父树原地保留。另有 8 个未分类重解析点，不能跟随递归清理。具体本机目录清单不入公开文档。

## W1 发版准备（基于 `2e94c2f`）

### Windows 检具与维护护栏

- R9 打包态默认使用 `release/win-unpacked/GlassNews.exe`；R11/R24 默认使用 release 顶层 v0.1.1 Portable。保留 R9 `GLASSNEWS_TEST_EXE`、R11 `-Package`；R24 传 `--portable <path>`（MJS）或 `-Package <path>`（PowerShell）可复验旧包。R25 的窗口壳与演练从 `GLASSNEWS_RELEASE_DIR` 解析包目录，默认 `release`；未动设备、窗口或计时断言。
- 工作台 sweep 不再卡 `src/mobile/` 的正常改动，原液态玻璃、两份顶层计划、预览稿、红线与相对链接保持检查。三项签名文件名防误入规则仅用 Git 路径检查，不读取任何签名材料。
- W1 无窗核对：4 个 JS、3 个 PowerShell 解析通过；3 个忽略规则通过；真实 sweep 0 告警，红线 10 阶段 / 58 条 / 60 句，文档 176 / 666 / 0。两套 R24 wrapper 的默认与显式历史包参数在隔离的惰性文件上 4/4，仅证明路径传递，没有启动 GlassNews。回执 `artifacts/r28/logs/w1/maintenance-checks.log`。

### 处理失效的 The Register 目录入口

- 同出版方旧址及其官网 RSS 均返回访问检查页。不绕过网站控制，目录按原位置一对一改用公开 RSS The Stack，名称、ID 与链接一致。旧 The Register 用户订阅不自动重写，The Stack 仍不是默认源。保持 27 国内默认、56 全球默认、11 套可选源包与 99 条目录。
- 新入口两轮均 HTTP 200、15/15 篇可读且带日期、无跳转或域漂移，最新一篇为 12 月 19 日 16:00 UTC；独立官方文章正文样本可提取 7,107 字符。相关单测 22/22；夹具只重锁这一条，其他 243 行不变。
- 原始全量两轮 **242/244、239/244**，默认都为 **55/56**，分别是澎湃和虎扑超时；未观测到结构性故障。仅按任一成功计算为 243/244（不当作单轮通过），未恢复的是非默认“人人都是产品经理”超时，记 WARN，留待 W4 复测。原记录在 `artifacts/r28/w1/`。

### 跨平台工作流和升级检具

- Windows CI 保留完整历史供 `51229c8` 检查，静态链超时 30 → 45 分钟；保留原六个常规 job 和仅手动触发的 benchmark，不减门禁。中文文案断言的 11 个桌面 spec 固定 Chromium 测试语言，未改断言、产品默认语言或移动多语检查。
- [GitHub Actions 的 Node 20 退役公告](https://github.blog/changelog/2025-09-19-deprecation-of-node-20-on-github-actions-runners/)说明动作进程的运行时需迁往 Node 24。CI 和新打包工作流的 checkout、pnpm setup、Node setup、artifact upload 共 4 种公共 action，各自重新核对固定 40 位提交的元数据确实声明 Node 24；安装的项目工具链仍为 Node 24 / pnpm 11.2.2。`android-debug.yml` 保留原门禁，未改；actionlint 1.7.12 三份工作流静态通过。
- 新工作流仅 `workflow_dispatch`、`contents: read`，不推送与不发布。Linux 先构造 v12 夹具，再打 x64 两种格式、验证资源、离线桌面、同步中快速关闭与 SHA-256；检具独立锁定 app 0.1.1 与 SQLite v23，仍要求实际同步中的禁用+转圈状态。macOS 使用 [GitHub 明确列出的原生架构 runner](https://docs.github.com/en/actions/how-tos/write-workflows/choose-where-workflows-run/choose-the-runner-for-a-job)，构建前检查宿主和 Node，成品 DMG 挂只读核主程序 `lipo` 精确值及 Noto 许可。未在 W1 执行 Linux、macOS job 或取得产物。
- 新的 Windows 升级检具用已发布 `v0.1.0` 的 Git 对象执行旧 schema 迁移，不把新库改号当旧库。无窗 `--fixture-only` 通过：v13 结构、五类合成资产、本地完整性和外键验证。打包应用实际启动、迁移前快照、v23 持久化、正常退出为 W4 项，W1 **NOT_RUN**。

### W1 集成回执

类型检查、MCP/Skill 51/9/7、四语扫描（472 个活跃桌面文件，0 项硬编码中文 UI）、核心行数、冻结语料哈希及工作台检查均退出 0。桌面 Playwright 发现 11 文件 / 13 用例（仅 `--list`）。默认 `pnpm test` 一轮实际 **1,590 通过 / 22 跳过**（251 个测试文件通过、4 个跳过，73.77 秒）。逐步回执与原始日志为 `artifacts/r28/logs/w1/integration-receipt.json` 和同目录 `integration-*.log`。无真实应用窗口、平台安装包、线上 CI 或发布，不沿用历史绿灯。

## W2 精确清理和历史归档（基于 `582673c`）

- **清理前停门通过。** `mobile`、`backup/main-r25-c17fed5-pre-a5`、`backup/main-r25-pre-a5`、`backup/mobile-a4-final` 各自是 `main` 祖先，移动父工作树 porcelain 空。六个移动 detached 子树虽可从保持的历史定位，但忽略区另有独有私人资料；没有删或移动任何移动目录、改引用、prune、删除根数据库、触碰签名材料、历史不可重采样本或受保护预览。未动 `node_modules/`、Git 历史及 `.agents/`。本轮只清安全白名单，不按最初 43.5 GB 估算冒报。

| 物理清理实测口径 | 前 | 后 | 说明 |
| --- | ---: | ---: | --- |
| 主工作目录逻辑长度抽样 | 11,071,068,401 B | 2,379,481,600 B | 约 11.07 → 2.38 GB（W1 时采样、W2 物理清理后且后续构建前）；逻辑长度不是磁盘实占。 |
| 主工作目录精确 44 项白名单 | 8,692,369,430 B | 0 B | 旧包、可再生构建/缓存及已核定旧报告，2,447 个文件；其余不扫删。 |
| 移动工作目录 | W0 采样 37,299,261,961 B | W2 未对保留树再次遍历 | 无删除或移动；保留全部注册工作树与相关引用，不拿旧估计当本轮节约。 |
| D 盘可用空间 | 501,030,715,392 B | 509,727,592,448 B | 同一物理清理窗口净增 **8,696,877,056 B，约 8.70 GB / 8.10 GiB**。 |

物理清理回执 `artifacts/r28/w2/filesystem-cleanup-20261220T103156034Z.jsonl`。后测 44 个白名单目标实际消失，15 个保护点仍存在，Git 工作树登记总数 8 未变；下轮正常构建可以重建部分目录。

- **现行 Git 树减负。** 从 R20–R24 移除了 14 件错入版本控制的生成物，旧 Git 内容及提交均保留。原先唯一已改未暂存的 R23 基准是生成脚本输出，先将当前 2,890 B 原样保全到忽略的 `artifacts/r28/w2/preserved-generated/`，源/副本 SHA-256 及字节数相同后才移除旧路径；不把当前版本混同 Git 原始对象。历史 R24 SHA 清单仍可从原对象取回，文档链接改指现存验收。
- **文档收口。** [R12–R27 / A1–A5 里程碑](../../../plans/archive/HISTORY_R12_R27.md) 收拢历史，现行 `plans/CURRENT.md` 只保留 R28 波次与原始证据入口，消除重复历史 W2.2。AGENTS 保留更完整的一行术语表，新增现行授权与 R28 索引；两份顶层计划的边界不变。
- **清理后实测。** 默认 `pnpm test` 仍为 **1,590 通过 / 22 跳过**（251 个文件通过 / 4 跳过，73.33 秒）；Markdown 176 份、652 条路径、0 死链；红线 10 阶段 / 58 条 / 60 句；sweep 0 告警。独立确认冻结语料摘要和 `src/components/liquid-glass/` 未变、预览稿仍未跟踪、八项工作树仍登记。逐项退出码和日志在 `artifacts/r28/w2/verification-receipt.json` 及同目录。本轮未包装、开实窗、推送或发布。

## W3 双语门面与真实预览（基于 `4884a1d`）

- 两语 README 独立核对 8 个显式目录锚点、8 个产品下载文件和校验索引、相同的 8 个图库路径、GitHub 深浅主题封面、提示块及 Mermaid 结构。v0.1.1 的 URL 和签名 APK 标为待正式发布；v0.1.0 Windows 仍是已公开入口。静态 Markdown 检查不等同于远端发布、GitHub 页面实际渲染或新包可下。
- 公开能力口径为国内默认 27、全球全源共 56、244 条探针、11 套默认关闭的专业源包及 99 条目录；它们不是可以相加的数量。MCP 的实际源包列表遍历全部 11 套，个别历史工具帮助及其生成参考仍写 5 套；这处非阻塞文案差异记账，未改 MCP 可见元数据、名称、门控或 51/9/7 数量。
- 安装与隐私按实际边界说明：Windows 签名与 SHA-512 内容校验不是一回事；未签/未公证 macOS 如实提示；Android 模拟器/Debug 不替代真正签名或物理设备，按需请求局域网；免 Key 翻译连外部服务，自动翻译可关闭；Swarm 的回环样例不冒充实际舆情。

### 8 张实景截图的来源与限制

Windows 7 张来自 `4884a1d` 上新构建的 x64 `0.1.1` unpacked 程序，独立临时资料单一窗口串行操作；均 1500×960、DPR 1，未检出页面横向溢出。Android 1 张 1080×2400 来自新建的隔离 Android 17 / API 37 r6 AOSP 手机模拟器，真装 `0.1.1` Debug APK。下列场景都是真实产品界面，不意味着签名、真机覆盖或 W4 通过。

| 图 | 本轮实物和验证 |
| --- | --- |
| `screenshot-realtime.png` / `screenshot-charcoal.png` | 真实双栏和头版，使用标明来源的本地演示资料，夜间版从实际设置切换，非后期染色。 |
| `screenshot-channels.png` | 实际报摊/精选目录，成功订阅并加入演示文件夹；图捕获后“收起”选择器超时，保留该失败记录。最终窗口已正常关闭，不能据这张图声称整个捕获脚本全绿。 |
| `screenshot-reader.png` | 实际 2 标签；SQLite 官方文章的正文尾部、免 Key 翻译完成提示（24 段）和实时取得的单条 Hacker News 公开评论可见。不是全文译文都同屏，也没有预填评论。 |
| `screenshot-github.png` | 无登录的公开 GitHub 榜单及应用内展示的原始仓库 README。 |
| `screenshot-swarm.png` | 真实界面触发基准与分叉并完成；模型端为本机回环实验（11 次请求），用合成样本，未接付费模型，不作为真实发言。 |
| `screenshot-workbench.png` | 选题单使用真实功能、本地演示素材；风声观察与爆发榜在另外两张本地附证中，不写成同一画面。 |
| `screenshot-mobile.png` | 飞行模式下，经原生文件选择器导入 Backup v4，真实收藏页显示 4 条明确标为演示的收藏。单次冷启记录 2688 ms。不是浏览器、物理设备、线上数据或正式签名。 |

八份最终 PNG 1,825,479 B：逐张校对尺寸、完整像素流、图块 CRC、SHA-256 和原始捕获回执；只含 `IHDR` / `IDAT` / `IEND`，无文本或 EXIF；5 份旧图的 Git blob 都已改变，3 份新图不重复。逐图目视未见用户账号、本机路径或签名/访问凭据；Reader 的作者为公开评论账号。Windows 与 Android 独占捕获进程已停止。细节在 `artifacts/r28/w3/final-images-receipt.json` / `facade-file-checks.json` 和被保留的失败首证；只提交 8 份图，不提交测试资料、候选包或附证。

### W3 文档门禁

两版 README 及 CHANGELOG、SECURITY、CONTRIBUTING、THIRD_PARTY_NOTICES、签名文档、SPEC 已对齐。链接 177 份 / 629 条相对链接 / 0 死链；原红线 10 阶段 / 58 条 / 60 句、sweep 0 告警、Skill 51/9/7、481 包许可核验（0 未知、0 禁用）与 Android 离线法律材料/关于页合同 9/9。远端最终渲染、下载、正式包签名与 W4 重新构建/全量窗口验收尚未执行；此次图用构建不作为发版候选。

## W4 全量本地验收（产物源 `bc407ac`）

本轮重新构建，不采用 W3 取图的 Windows 程序或 Android Debug APK。Windows/Skill、Android、单测/性能、实网探针与真实桌面验收分别记录；真实 Electron 窗口严格串行，先放空耗时编译、网络与单测。Debug 证明仅适用于调试构建，不代替 W6 的发行包、用户签名、正式权限与防调试核验。

### 静态、许可和冻结契约

- W4 静态与合规 14 项均退出 0：类型检查、生产依赖审计五级均 0、481 个依赖许可（0 未知 / 0 禁用）、MCP/Skill 51/9/7、桌面四语检查 472 文件 / 0 硬编码中文 UI、核心行数、历史红线 10 阶段 / 58 条 / 60 句、相对链接 177 / 629 / 0、冻结聚类摘要、R24/R25/R26 三组重叠检查为 0、sweep 0 告警、React Doctor。
- React Doctor 0.9.23 离线实测 1,010 文件：38 项维护提示，0 项 error/security/a11y，在 ≤40 门槛内。不隐去开发构建链历史审计 25 项；关闭遥测、供应链、评分和缓存，官方分 **NOT_RUN**。原始步骤见 `artifacts/r28/logs/w4/quality/static-receipt.json`。
- 独立冻结核对：既有 266 个 IPC 注册名称与类型逐条一致，SQLite schema 23、Backup 4、版本 0.1.1、22 个液态玻璃文件无改动，`plans/` 顶层仍两份文件，受保护预览仍只查 Git 状态、不读内容。历史基准 `51229c8` 可达。回执 `artifacts/r28/logs/w4/frozen-release-receipt.json`。

### 新制 Windows、Skill 与 Android Debug

封存目录 `artifacts/r28/w4/windows-skill-sealed-bc407ac/` 的日志、签名状态、大小及逐件 SHA-256 均经复核；以下为真正从本轮 W3 提交后源码新构建的文件，不是 W3 截图用包。封存最后的 Git 守卫首次非零；检查窗口内已知的变化是不参与打包的本账本草稿，失败瞬间未采集逐项文件列表，不把原门禁改记通过。原日志保留；随即复核 HEAD、跟踪工作树并逐一比对本轮 215 个打包输出与 ASAR、NSIS 两包 94 个成员和实际嵌入 ASAR，结果相符。下表是封存物，正式发布尚未执行。

| 产物 | 字节 | SHA-256 |
| --- | ---: | --- |
| `GlassNews-Setup-0.1.1-x64.exe` | 154,503,572 | `377d9459e15459a1b9fb4d7ced1f3f84556d65ece719935fad8f1c8b2d19cb4b` |
| `GlassNews-Portable-0.1.1-x64.exe` | 135,443,017 | `3a951e2e880cb8030e09bd8af69ed9dc0e977538773b9c18b0a6f3bd3d24f35e` |
| `GlassNews-Setup-0.1.1-x64.exe.blockmap` | 162,576 | `16a64ed68d6a4166f7bcf2a934ab9390cecee2d3cddce403f25e30c267c63329` |
| `latest.yml` | 355 | `9a803acbb72dc090a656af628dd387f370685cd470e984b899514a0d6a8d6c13` |
| `glassnews-skill-0.1.1.zip` | 15,701 | `9e4650f63c418fa77a3aa9a41cd3ff07ea094c1e77539417cf9ee92be2dae55b` |

初审确认两处更新元数据中的 Base64 SHA-512、文件大小与文件名均对应真正的 Setup，本检测不是开发者签名；Skill 恰含两份规定文档，内容与封存 Git 相等。安装器、便携、解包程序共享同一 108,910,645 B `app.asar`，SHA-256 `bfa0451167a54897e66309003a7b594014a0ee97f62cb97677ebe847749b1d8f`；未假定压缩流本身相同。实际安装、正式发布与代码签名均不从此处推断。二进制/图库的防泄漏回执在 `artifacts/r28/w4/`。

Android：`mobile:sync` 产生 503,782 B 首屏（预算 ≤819,200 B），0 个 `.woff`、8 个 `.woff2`；87 个资源从 Vite 到 Capacitor 到 APK 字节一致。独立空白程序首轮因进程级 Android SDK Preferences 变量冲突未进入构建；清除冲突变量后离线重跑成功。Debug APK 16,130,445 B，SHA-256 `ee24dd731fbea05a7e7afd4aed7da0df8dba7f21d420b5f1575ee7121d81673c`，实包 0.1.1/102、精确 7 项请求；Debug 构建的 debuggable 为预期，绝不入正式附件。独立 JVM 重跑实测 13 套、**60/60**，0 失败/错误/跳过。参见 `artifacts/r28/logs/w4/android-debug-asset-receipt.json` 和 Android 原始日志。

Android keyless 发布形态补验：离线构建的未签 APK 为 10,567,576 B（SHA-256 `c6d1ab7c9ba52f1108e98b9e01cc1b53769ec1552f3e7e204d534ef06f046675`），未签 AAB 为 7,839,954 B（`81549f0acd56110b19e49fef8a35dae0b364677d37ca055760350cdf042b9564`）。APK 与 AAB 实际清单均为 0.1.1/102、非 debuggable、精确 7 权限，87 个 Web 文件相等。N09 核对 26 份固定法律资料、17 个 JS 许可证、8 个字体、4 个 ABI、固定 PSL 以及 89 个 Maven 坐标/摘要，实包通过。验签工具首次输出被 Java 启动提示干扰，完整保留原失败；用同一 Java/SDK、显式隔离 user home 且不注入提示重跑原断言，证实仍为未签。无用户签名资料接触、无设备或模拟器，本地无签名备查件不入发布附件。原始总账 `artifacts/r28/logs/w4/android-20261220T110219439Z/receipt.json`。

### 实际公开探针

| 执行 | 第 1 轮 | 第 2 轮 | 结论 |
| --- | ---: | ---: | --- |
| 信源原始通过 | 239/244 | 239/244 | 两次退出码均非零，0 结构性故障；不可把目录规模当作实网全通 |
| 默认可实际取回 | 54/56，国内 25/27 | 55/56，国内 26/27 | 财联社第 2 轮恢复；虎扑网络错误转超时；非默认人人都是产品经理两次超时 |
| 新增 The Stack | 15 条 | 15 条 | 两次官方 RSS HTTP 200，请求无结构性失效 |
| 公开评论 | 12/12，后备 0 | 11/12，后备 0 | 同一 HN 样本第 1 轮真数据已通过，第 2 轮网络取消/超时；不把第 2 轮写全绿 |

每轮 207 个唯一源请求；结构目录仍是默认国内 27、全球总 56、11 个包、99 个精选目录。评论一次完整 12/12 达到本波原验收要求，第二轮异常仍保留；`artifacts/r28/logs/w4/public-probes/receipt.json` 对四份原始证据逐 SHA-256 验证。

### Linux 许可前置门槛校正（不替代真 Linux 验收）

- Linux 资源脚本原先先行拒绝未单列 license 的具名 package.json。在实际新 Windows ASAR 上复现了 15 项：锁中 `@stencil/core@4.45.6` 的 14 个内部私有入口清单，和 `jeep-sqlite@2.8.0` 的 loader 清单。两个上游皆有原样 MIT；这是相同生产依赖闭包的确定性前置风险，不是已跑过 Linux 包。
- 报告器只认这 15 个审定的完整路径、两个固定包名／版本和 lock integrity、以及同发行包内的原始 license 和子清单字节。打包与锁定安装两端均需一致，原始 unknown 不删，单列已核归属与未解决项；不存在通用父目录继承。未知、跨嵌套包、锁/文件/许可缺失或变化仍保持失败。字体、离线/快退、包布局、SQLite 及其余门槛没有放宽，Windows 原有门槛不改。
- 专用回归 7/7。以同一个实际封存 Windows ASAR 放入只用于前置检查的目录形态：原脚本在 license gate 拒绝；修复后 15 项有据归属、0 未解决，随后进入真正的平台检查并因当前宿主是 Windows 拒绝，这是预期，绝不当作 AppImage/deb 构建或 Linux 使用测试。前后双原证、SHA 与边界见 `artifacts/r28/logs/w4/linux-resource-gate-envelope{,-after}.json`。真实 Linux 始终为 W5 待证，W3 和 W4 候选的构建输入未因这项补丁改变。

### 双轮默认测试、质量门槛和移动 Web 无头验收

- 在同一 `bc407ac` 及上述两件许可验收变动的固定 SHA 上严格串行，默认 `pnpm test` 连续两轮均 **1,597 通过 / 22 跳过**，各 252 份文件通过 / 4 份跳过，耗时 80.79 秒和 76.96 秒。
- 性能 5 通过 / 1 跳过，R9 样本 precision/recall/F1 为 1（TP36/FP0/FN0），本机该轮 300×1000 测项 226.71 ms；R18、R24、R26 专项分别 1/1、4/4、5/5。既有限制和阈值不变，采样不作为不同机器上的性能保证。
- 对应 A1–A5 验收命令分别通过 23、26、35、36、237 项；分套结果不相加冒充不同用例数。移动浏览器 E2E **17/17**（81.68 秒），是实际无头浏览器验证，不是 Android 真机。共 12 条命令退出码为 0；独立复核原日志摘要及顺序 `artifacts/r28/logs/w4/qa-suite-independent-receipt.json`，完整 `artifacts/r28/logs/w4/quality/suite-receipt.json` 记录每步基线。

- 最终类型复核曾报 TS7016（新回归静态导入 JavaScript 报告器缺少声明），原日志保留。仅补相邻的 `scripts/report-r11-resources.d.mts`，描述精确输入、MIT 归属记录与未解决输出，不改配置、不用 `any` 或跳过诊断。最终类型检查 0，原许可 7/7，另外完整默认补验一次仍为 **1,597 通过 / 22 跳过**；原两次连续通过的证据同样保留。复核 `artifacts/r28/logs/w4/final-declaration-verification.json`。

### Windows 真实窗口：串行原始记录

- 第 1 道完整桌面 E2E 的首次原始运行使用 1 个 worker、无重试并失败即停：6 项通过，R21 首次合成本地文件夹同步在 `firstSync.ok` 返回 false，后 6 项未执行；进程非零、无本轮残留/强杀进程。记录 `artifacts/r28/w4/runtime-bc407ac/01-desktop-e2e-attempt1/`。单次 Boolean 拒绝不用于断言数据丢失或判定退化根因。
- R27 验收账本记有同处间歇拒绝（全量 11/13，原样单项 7.9 秒通过），另有随后同版本完整单 worker 13/13。W4 只算整轮同一次结果，不拼已过部分，不放宽同步互斥、时间或任何保留断言。后续实窗只有此门满足后才可启动。

- 观测性 R21 单项在隔离测试副本打印 `ok=true, mode=folder, firstStatus=completed`，未复现首轮拒绝，原拒绝具体原因未证，单项不计门槛。随后用同一未改的原入口同参数完整独立重跑，仍是 1 worker、无自动重试，整轮 **13/13**、0 跳过 / 0 flaky，实际 102.05 秒，所有本轮测试窗口自然退出。分别保留原红、诊断和复跑 `01-desktop-e2e-attempt{1,2}` / `01-r21-observe-attempt1`。只有完整第二轮计通过。

- 独占 R21 真窗视觉 **40/40**：5 种纸面 × 4 种 UI 语言 × 2 个视口，最多 5 个光学宿主，溢出、静止和非玻璃区移鼠重绘均为 0。本轮 Windows WebGL2 40/40 可用，不推断到其他硬件。
- R7 首轮前四项通过，窗口内容尺寸在原有 5 秒门槛内仍为 1520×980，未达到 1440×900；无进程残留。隔离观测副本的同一窗口随后按原条件通过两种尺寸，未查到首轮为何没有更新。保留原失败和观测，不修改实窗代码、尺寸或时限。使用原检具受控完整重跑 **8/8**；计的是一次真实整套，不是拼结果。证据见 `03-r7-attempt{1,2}/`。

- R9 开发态 **8/8**、本轮封存 unpacked 实际应用 **3/3**（真实 renderer、v23、退出 0）；R10 回环演示真窗 **14/14**，均首次通过。
- R25 dev / win-unpacked / Portable 三种 Windows 外壳真实 **3/3**，各 Application User Model ID、大小图标、重启入口均核。外层复核首次把原报告固定的 `win-unpacked` 误写为 `unpacked`，修正的仅为 ignored 验收器这一别名；原验收器报红、同次真实程序 exit 0/三项通过的报告及双方 SHA 均留存，无第二次窗口执行。
- 封存 Portable 按同一原检具连续 **2/2**，两轮均 v23、完整性 ok、保留标志真、自然退出 0；实际源条数 94 / 145。R27 更新校验 **2/2**：回环的 SHA-512 不匹配被拒、匹配的数据被接收，没向应用请求安装。真实 Setup 文件与 `latest.yml` 的最终检验另行做，不把回环合成测例当成发布物验证。
- 旧版迁移第 1 次真实启动加载了 v0.1.0 v13 夹具五类，但原 20 秒条件未全部满足；原回执保留为失败。独立诊断观察到旧外观与设置桥／复制后的 v23 资产一致、只差 renderer 的 `navigator.onLine` 仍为 true：Electron 四个 session 启用离线模拟及 DNS 屏蔽并没有使该页面报告离线。诊断留证，不用它代替最后正式迁移结论。

- 迁移检具只叠加实际 Chromium context 的 offline 设置；原 DNS、四个 Electron session、20 秒 renderer 等待及数据/退出门槛不变。独立 `--fixture-only` 仍通过。正式第 2 轮用普通路径本轮 unpacked 在 5.62 秒自然退出：renderer 实际报告离线，旧设置与纸面/排版均应用；旧库 SQLite **v13→v23**，迁移前唯一 v13 快照与原夹具资产相等，迁后 5 类资产逐项相等（收藏、高亮、笔记、关注、RSS 订阅），完整性 ok、外键违规 0、退出码 0。主机仅抽样该次自家进程 TCP，四个连接观察都为回环；不是抓包，也不宣称整机或所有 TCP/UDP 的流量为零。
- 普通 `release/win-unpacked` 安全复制了封存的 86 个成员（489,364,797 B），无覆盖冲突。普通 `release/GlassNews-Setup-0.1.1-x64.exe` 与 `release/latest.yml` 的 SHA-256 均等于封存件；独立重新读实际 Setup 后，两处 Base64 SHA-512、路径和大小全部对上。没有执行安装器。十道通过回执时间顺序与原报告的 SHA-256 独立核对通过，测试自有窗口归零；见 `artifacts/r28/logs/w4/windows-real-window-independent-receipt.json` 与 `artifacts/r28/w4/runtime-bc407ac/`。

### 封存及尚未执行的边界

R28 W4 在 W3 源码 `bc407ac` 的实际新候选上验收，之后仅改 Linux 资源报告器、其类型声明和专用用例、Windows 旧版迁移检具及本账本；打包入口、运行时代码、依赖锁、Android 与 Skill 的输入未变化。W4 的静态与 Android 证据、两轮默认和移动 Web、实际 Windows 十道证据口径各自保留。包装器错误、第一次真实窗口失败及公开探针传输波动均留证。R27 既有 B-06 FTS 删除扫描、P-01 开发链 25 项（本次生产审计 0）、React Doctor 38 条可维护性警告、26 条 P3 如实保留；这些不是新的产品失败或已修完宣称。

W4 不推送、不触发远端 CI、不生成正式标签或 Release；实际 Linux / Intel 与 arm64 macOS 文件、GitHub 门禁及公开下载仍未验收，转 W5 独立核验。Android Debug 和 keyless 包绝不计正式附件；签名 APK 留待维护者亲签和后续确认。

## W5 远端门禁及最终候选（`533579b50a9e816ced449d244af3a944792feee2`）

- 原远端失败和根因分开留证。`3063773` 修正语言、时区、平台命令及 CI 测试环境夹具；`32deccc` 修正 Linux 快捕验收选择器以真正选中“存入资料库”；`056fcac` 修复首个或同一专题经 Ctrl+K 显式打开时未进入 Reader，自动选首条仍保留头版概览。`533579b` 只调整 Android Debug 的宿主 SDK 工作流，不改变打包输入。九份候选通过逐项 SHA-256，Windows 与 Skill 从 `056fcac` 构建，经工作流唯一差异复核与标签生产输入等价。
- 同 SHA 的 [主 CI](https://github.com/Lucy77m/GlassNews/actions/runs/50628186088) 6/6 成功（可选 benchmarks 跳过，不能写成第 7 项成功）；[独立 Android Debug](https://github.com/Lucy77m/GlassNews/actions/runs/50628829657) 1/1 成功；[跨平台产物](https://github.com/Lucy77m/GlassNews/actions/runs/50629303602) 3/3 成功。Linux x64 AppImage/deb 的资源、离线真实桌面及快速关闭门槛通过；两个 macOS 作业挂载各自 DMG 核对应用主程序精确 `arm64` / `x86_64` 与离线字体许可。以上是指定 runner 和成品的证据，不等于各发行版、显卡或所有互动路径全面实测。
- 最终 Windows 验收的七道实窗串行通过：核对候选构建的同 ID Reader、v13→v23 升级、R9 打包、R25 外壳、Portable 和 R27 更新校验；另对对应源码的真实 Electron 窗口运行桌面 E2E 13/13。被原验收器误判或中断的首证单独保留。NSIS 真安装/卸载未实测。至 W5 停点只验证候选，不以 CI artifact 或本地包代替公开发行。回执见 `artifacts/r28/logs/w5/` 与 `artifacts/r28/w5/runtime-056fcac/final-windows-runtime-receipt.json`。

## W6 正式发布与公开下载回读

- 所有者确认已提供签名 APK 后才生成标签、创建草稿和发布。[v0.1.1 Release](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.1) 的实际发布时间 **2026-12-20T14:24:24Z**；远端标签解引用为 `533579b50a9e816ced449d244af3a944792feee2`，回读为公开、非草稿、非预发布。标签锁定在签名/打包验收确认的提交；此文档收尾不改变该标签。
- Android 正式附件为维护者签名 APK（签名核验通过，1 个 signer，APK Signature Scheme v2）。实际 `com.glassnews.app.mobile` / `0.1.1` / versionCode 102 / minSdk 26 / targetSdk 37；非 debuggable、精确 7 项清单权限。580 个内容成员与已核对的发行构建逐件一致，Android N09 26 份固定法律资料、17 个 JS 许可、8 个字体、4 个 ABI、固定 PSL 与 89 个 Maven 坐标清单通过实包/发行构建核验。只公开 APK，不上传 AAB、映射表、Debug 或未签 APK；签名材料未读取或代管。
- 公开页面的 SHA-256 与 GitHub API 的大小/摘要 **11/11** 与上传前封存件一致；匿名实际下载并重算的是 `SHA256SUMS.txt`、`latest.yml` 和签名 APK（3/3），其余 8 个没有二次下载。[SHA256SUMS.txt](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.1/SHA256SUMS.txt) 的 10 条与逐项摘要一致，清单自身摘要独立记录。公开回读的 Windows `latest.yml` 与封存件字节一致，两处 SHA-512 均对应已封存且 GitHub 摘要相符的 Setup；GitHub 自动生成的 Source code 档案不计入下表 11 个上传附件。

| 上传文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| `GlassNews-Setup-0.1.1-x64.exe` | 154,503,683 | `98c51c938a0cbbeac3010ed67db7afb6a0baa090f6e15194a8e4f41a764d22d4` |
| `GlassNews-Portable-0.1.1-x64.exe` | 135,447,906 | `4e9f064a517ec5d44df3dbdbd7c7e1df4b31a81d967ed1b96c32fda63f257d14` |
| `GlassNews-0.1.1-x86_64.AppImage` | 157,659,621 | `b200bf3ec384987cc77605bed15664c795cc6095812b1d4b0b8ad45e60b54f90` |
| `GlassNews-0.1.1-amd64.deb` | 130,778,240 | `fdcbe2400a864d3d2dc329d3daad06a2927fd28b7aff0574852158e9ab06f444` |
| `GlassNews-0.1.1-arm64.dmg` | 161,760,567 | `fc6ea7a06278df2b9896745b15476838d15c10870143f3bae1ee1715c8c0fbdf` |
| `GlassNews-0.1.1-x64.dmg` | 165,967,720 | `427d24c2cc833d8874595b90100a96a0da7e8173213d44166ee15ff78fa4a808` |
| `GlassNews-0.1.1-android.apk` | 10,575,768 | `9d359b39c004197dc9e13739108fe0e6361b1d8001db69824b1324860947434c` |
| `glassnews-skill-0.1.1.zip` | 15,701 | `fe15fa35f03d56a68bbc21b76afaa728b3177316fc5df3e9647a0805093da2d5` |
| `GlassNews-Setup-0.1.1-x64.exe.blockmap` | 162,812 | `57418096b46211701483276d024152f92a1db1a8b4f36a963f0a26e8a2e85d4c` |
| `latest.yml` | 355 | `6f23f98fe9c8219d4931bf2cc44628c99f17fe12de7630e510d01ae2fe10f901` |
| `SHA256SUMS.txt` | 935 | `c35aaf3fba4e27766018073a23fc9e8448eb0d091be70a33c87c65b23f328a86` |

- **未声称的范围**：Windows 未签代码、未在真实用户配置执行安装/卸载；macOS 未做 Developer ID 签名或公证，成品架构与许可验证不等于 Gatekeeper 真机安装；Android 的签名与包内容核验不等于签名发行包已经在物理设备上完整验收。Linux 验收保留 Chromium 沙箱，未覆盖每种桌面环境和硬件。R27 的 B-06、开发/打包链依赖 25 项、React Doctor 38 项维护告警及 26 条 P3 保留；本地无遥测 React Doctor 官方分仍为 **NOT_RUN**，W4 实网波动据原始记录保留。

## 各波状态

| W0 | W1 | W2 | W3 | W4 | W5 | W6 |
| --- | --- | --- | --- | --- | --- | --- |
| `2e94c2f` 只读审阅 | `582673c` 发版准备 | `4884a1d` 清理归档，移动和独有资料保留 | `bc407ac` 双语、治理与 8 图 | `224e8e2` 本地硬门槛与实窗通过，原失败/波动留存 | `533579b` 必需 CI、独立 Android Debug、跨平台作业与 9 项候选核对 | [v0.1.1 Release](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.1)，11/11 元数据与 3/3 匿名下载核验 |
