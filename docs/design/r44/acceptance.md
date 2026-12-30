# R44 验收记录

## W0 基线

起点 main@c03ea3f，工作树干净，领先本地 origin/main 51 个提交。Node 24.22.3，pnpm 11.2.2。

- PASS：pnpm audit:prod 五档均零，check-r43-license-coverage 覆盖 493 包（69 个仅嵌套，jszip 采用 MIT），typecheck、verify:i18n、verify:skill-sync、check-design-tokens、check-core-line-limits 均退出 0。
- 原仓 React Doctor 0.9.23 离线扫描 1446 文件，桌面 10、总计 17 条警告，错误、安全、无障碍均零。官方分 NOT_RUN。
- 本机 artifacts/r44/w0 保存检查日志、local.csv（3454 文件，445301283 字节，含 .workbuddy）、tracked.txt、copy.txt 和 versions.txt。候选不意味可删除。
- R43 未跑 desktop、R17–21、R23、两个 R24 文件，本轮在 W4 核验。CI 六个常规作业外另有手动 benchmarks。Linux 断言仍为 schema 24，W4 处理。发布工作流 11 行固定旧版号留 W5。
- sweep-workbench 通过，红线 60 句，1077 条相对链接零死链。

## W1 清理与归档

- 从工作树移出 R39/R40 图片和静态样稿 23 个，3072567 字节，原版可查 c03ea3f。六份早期文档进入 docs/archive，四份脚本归档并校正导入，node --check 均通过。R38 度量、R39 对比度有 E2E 直接引用，R42 截图工具本轮复用。按文件名筛查未引用模块仅得到 vite-env.d.ts，属于类型入口，未删。
- 本地旧 artifacts 3452 文件共 445286954 字节转入 artifacts/r44/w1-recovery，.workbuddy 两份记录移至系统临时目录 GlassNews-r44-w1-c03ea3f。自动审批阻止递归删除，保留恢复副本，磁盘回收未达成。未改 .agents、.claude。
- sweep-workbench 0 告警，红线通过，255 份 Markdown、1053 条相对链接、零死链。

## W2 实网与代码复查

- artifacts/r44/w2/report1.json、report2.json 分别耗时 27906、28860 ms。默认均 58/59，源包均 85/86，目录 93/95、94/95。澎湃超时，单独复测原端点两次各 20 条、时间均可解析。recheck.json 追加两轮默认均 59/59，澎湃 374/3235 ms。钛媒体同一可选 RSS 在包和目录均返回空条目，HNRSS 首轮网络失败。复测全表 75 条间歇性波动，未改适配器或锁表。
- comments1.json、comments2.json 均 11/12，GitHub 403 rate_limited。未使用账号或凭据。全表健康 WARN_NOT_MET。
- check-licenses 424 包，未知与禁止项均 0，嵌套及 audit 见 W0。pnpm exec vitest run tests/r33 tests/r34 tests/r35 tests/r36 tests/r37 tests/r43 --maxWorkers=2 通过 43 文件、464 测试。复核 PDF/邮件 20/5 MiB 限制与解析清理、规则与资料检索、剪藏公开链接及快照校验、合并与备份、同步冷却和离线图片流取消。未发现需改动的确定性回归。未验证任意畸形 PDF 的最坏解析时间。

### W2 补查与修复

在 W3/W4 回归期间补查导入边界，三个新测试在修改前全部失败。错误补位 YQ= 被静默解码，20 MiB 加一字节的 PDF 仍进入解析器，子进程通信中断会直接抛出异常。现在先验证补位和解码字节数，再为文件分配缓冲区，保留合法无补位输入与换行。发送失败走统一清理路径，解除计时器并结束进程。现有 60 秒超时和页面关闭取消仍生效。

- tests/r35/pdf-import.test.ts 与 tests/r34/local-doc-pdf-eml.test.ts 合计 15/15 通过。错误输入不写数据库，恰好 20 MiB 仍可交给解析器。实测日志在 artifacts/r44/w2/boundary-before.log 与 boundary-after.log。

## W3 桌面文案与实窗

- 四语改动覆盖 40 个桌面文件。将问答、自检、直译、同步、Agent 权限和通知改成功能说明，保留费用、外发和凭据边界。英文另校订仓库、信源体检、备份、索引、离线和快捷键提示。R21 区域选择器同步为“跨设备同步”，仍断言区域可见。verify:i18n、typecheck、设计变量和行数检查通过。未做日语与韩语母语审校。
- 原仓与临时目录干净源码分别扫描 1440 和 1356 文件。React Doctor 0.9.23 离线，均为 0 错误、0 安全、0 无障碍、桌面 10、总 17，官方分 NOT_RUN。沿用受跟踪的 doctor.config.ts。首次复制缺该配置多报 12 条冻结玻璃库警告，仓内忽略目录空扫描也不计通过。日志见 artifacts/r44/w3/doctor.log、clean-final.log。
- R24 原测试只改 data-paper，炭黑背景仍使用亮色分类文字，报 18 个 serious。改为保存真实纸面设置、重载并核对 dark 类，按主窗口内容尺寸断言。5 纸面双尺寸和设置、搜索、帮助浮层共 13 场景，critical 与 serious 均为 0。
- 首轮高 DPI 下 R9、R21 的 760 高度舍入为 761，R10 非玻璃区测得 1 次绘制。使用项目 scripts/qa/force-scale-100.mjs 串行复测。R7 改为先聚焦头版第一条未读行，避免假设已打开正文，Ctrl+, 进入数据与维护。R9 使用信源与质量，直达体检、重算。R7 8/8、R9 与 R10 均通过，R9/R10 最多 3 个玻璃宿主。R21 经典 5 纸面 × 四语 × 双尺寸 40/40，无溢出，最多 2 宿主，静止和移鼠零绘制。R30 日语 125% 与 150% 各五视图通过，实际 helper 守 5 个宿主上限。
- 新增 --desk-papers，校验实际 data-desk-paper。新增 5 纸面 × 四语 × 双尺寸 40/40，加上经典组合共 80/80，移鼠和静止均零绘制。报告分别在 artifacts/verification-runs/run-r44/r21/visual-matrix-desk.json 和 artifacts/r21/visual-matrix.json。
- scripts/qa/r42-shots.mjs 两组各 17 个页面与弹窗，34 张截图整页溢出均为 0，玻璃最多 3。抽看发现英文网络提示窄屏截断，缩短四语提示。重建后复看 artifacts/r42/r44-notice 下 1180 宽英文、日文、韩文截图，三者提示均完整。最终共调整 243 行文案。补测 R21 与 R39 四语 90%/130% 布局均通过，提示相关 112 条单测、类型和四语检查通过。

## W4 六个常规 CI 作业的本地核验

| 作业 | 本机证据与边界 |
| --- | --- |
| verify-windows | Node 24.22.3、pnpm 11.2.2。隔离副本离线冻结锁文件校验通过，构建与测试使用现有安装。双工程类型、单测 2557 通过 / 22 跳过（375 文件通过 / 4 跳过）、性能 9 通过 / 1 跳过、生产审计、verify:r17 至 r25、R26 benchmark、三组语料重叠、聚类冻结哈希、许可、行数、四语、Skill 51/9/7、桌面构建均通过。 |
| verify-linux | 共用检查通过。核对离线空态、刷新、快捕、命令面板、查找、收藏、退出与恢复。修复旧“高级与诊断”为“数据与维护”，备份在主区，无需展开折叠组。复用 e2e/helpers/schema-version.ts 的 v25，保留桌面版本 0.1.2。node --check 和常量导入通过。Linux 包、Xvfb 离线恢复与快关实跑 NOT_RUN。 |
| verify-macos | 共用检查通过。核对 arm64 DMG 产物与字体许可检查路径，macOS 原生构建及包内核对 NOT_RUN。 |
| verify-a11y | 独立运行、全套运行和补测均通过，报告见 artifacts/r24/a11y-report.json。 |
| mobile | verify:mobile:a1 至 a5、build:mobile 通过。未运行 Gradle、APK 或模拟器。 |
| desktop-e2e | pnpm test:e2e --workers=1，95/95 通过，用时 14.1 分钟，含 R43 留下的 9 个文件。完整结果在 artifacts/r44/w4/e2e.log。 |

全套实窗使用首轮桌面构建。后续 PDF 与文案改动重新构建，按影响范围补测。R24、R34、R37 共 4/4，R35 中文 PDF 1/1。测试中使用隔离资料目录，部分旧实窗访问公开源。未用真实同步账号。远端 CI、干净系统重装依赖和发布流程 NOT_RUN。W1 磁盘回收与 W2 可选信源、评论问题仍未解决，不能据此判定达到发布条件。

相对 c03ea3f 核查移动、Android、核心、玻璃库、mobile*.ts、红线、测试语料、工作流、依赖及锁文件零改动。仅本地提交，在 W4 停止。

最后一处网络提示改动后，重建和 R29 语言提示实窗 1/1 通过，未从头重跑全套。W0 78ced19、W1 ed65bee、W2 399fa33 与 56b3a8a、W3 00d43d2。

## 范围更新

2026-12-30 用户指示继续执行 W5–W7，并在 W7 后增加 W7.1 复查。W8（推送、远端 CI、打标、发布）不做。

## W5 升版 0.2.0 与剪藏分发

- 桌面、CLI、MCP 服务、Webhook、两份剪藏清单和三端打包工作流统一为 0.2.0。CLI 改为读取 package.json。Linux 核验脚本为 0.2.0 / v25，R9 脚本的文案为 v25。移动、Android 与核心不动，核心里 3 处 `GlassNews/0.1.2` 请求标识按冻结保留。
- 新增 `pnpm package:clipper`。先跑权限与四语审计，并要求扩展版本与 package.json 相同，再生成 Chromium、Firefox 两个 ZIP。ZIP 写入代码抽到 `scripts/zip-writer.mjs`，与 Skill 打包共用。tests/r44/clipper-package.test.ts 2 项覆盖文件清单、版本、四项权限、许可，以及多要权限或版本不符时不产出文件。
- MCP 与 Skill 说明去掉口号，保持 51/9/7、工具名和参数不变。包管理器三份清单只换描述，版本与 SHA-256 仍是已公开的 v0.1.2，等 0.2.0 发布并核验后再更新。
- 前几波漏掉的问题一并修正：资料问答回答和小红书卡片页脚里的“零 AI”字样；界面仍写默认 27/56 源、99 条目录，实际为 30/59、95；设置路径仍指向 R41 前的栏目，四语界面、主进程报错、Skill 和扩展共改 92 处；韩语“打开信源管理”误译成“开源管理”。
- CHANGELOG 新增 0.2.0，日期写“待发布”。更新 SECURITY、CONTRIBUTING、CODE_SIGNING、DESIGN、roadmap、扩展说明和两份 GitHub 模板。
- PASS：单测 2550 通过、21 跳过、0 失败（分 4 片），性能 9 通过、1 跳过，双工程类型、四语、Skill 同步、行数、红线、链接、设计变量、桌面与移动构建。移动入口 524.23 kB。日志在 artifacts/r44/w5。
- 改 package.json 后首次 `pnpm exec` 会自动补跑 `pnpm install`，当次没有退出，已手动结束。锁文件未变，许可检查仍为 493 包。

## W6 门面、截图与 README

- 明暗 Banner 换成新文案，保留玻璃报纸图标和字标。
- 桌面 8 张截图全部在 0.2.0 真实窗口重拍，1440×900，断网，一次性资料目录：头版、专题、精读、报摊、暖炭黑墨、GitHub、选题单、趋势推演。重拍命令 `node scripts/qa/readme-shots.mjs`，数据在 scripts/qa/readme-demo-data.ts。新闻、机构、人物、数字和仓库均为虚构，两份 README 都写明。Android 图沿用 v0.1.1。
- 计划里的公开评论和 24 小时热力榜没有单独出图：断网窗口没有真实评论，报摊图已足够说明版面。
- social-preview.png 还是 v0.1.0 界面和旧口号，一并重做（`node scripts/qa/social-preview.mjs`）。上传到 GitHub 仓库设置要用户手动做，NOT_RUN。
- 中英 README 按首屏、亮点、下载、预览、剪藏与 MCP、架构、源码、常见问题重写。校验、未签名和升级说明收进折叠块。下载链接已指向 v0.2.0，发布前会是 404。
- PASS：旧口号与 0.1.2、v24 在 README、Banner、package.json、Skill 中为 0；链接检查 0 死链；8 张截图无横向溢出，玻璃宿主最多 2。

## W7 打包、升级演练与全量检查

以下结果来自提交 7dfde92 的同一份构建，日志在 artifacts/r44/w7。

- 产物：Setup 162,460,685 B、Portable 142,740,633 B、blockmap、latest.yml、Skill ZIP 15,981 B、剪藏包 Chromium 33,866 B 与 Firefox 33,951 B。latest.yml 的大小与 Setup 一致，篡改后的安装包会被更新校验拒绝。安装包未签名。
- 升级：用 v0.1.2（v24）和 v0.1.0（v13）标签里的原迁移代码造旧库，再由打包后的 0.2.0 断网打开两次。两条路径都升到 v25，迁移前快照在，完整性与外键检查通过，抽查数据（v0.1.2 共 14 行，v0.1.0 共 9 行）逐字段一致，界面 0 错误，退出码 0。脚本 `scripts/verify-r44-upgrade.mjs --from=<标签>`。
- 便携版两轮启动、采集、退出均通过（`scripts/verify-r44-portable.ps1`）。R9 打包态通过。
- 单测分 4 片：2554 通过、21 跳过、0 失败。性能 9 通过、1 跳过。生产依赖漏洞审计各级均为 0，许可检查 493 包，未知许可 0。
- React Doctor 0.9.23 离线：共 17 条，0 错误，官方分 NOT_RUN。
- 全量实窗 95/95（13.7 分钟，含无障碍用例）。R9 通过。R21 经典与新纸面共 80/80，静止与移鼠零绘制。
- 冻结目录对 c03ea3f 为 0 差异：移动、Android、核心、玻璃库、移动文案、红线归档、测试语料、签名工作流样例、锁文件。

**R7 与 R10 的偶发失败（WARN_NOT_MET）**

两个旧脚本在全量实窗后各失败一次，都是要求玻璃零绘制，却测到 1–2 次。随后各复测 3 轮通过。

- R7：原因已查清。连续记录整个启动过程，每次绘制都紧跟玻璃条自身的变化，例如同步结束时按钮从“…”变回“刷新热点”。界面稳定后静置 8 秒再移鼠约 5 秒，两轮均为 0 次。脚本没有等首次同步结束就开始测，后续重复运行仍会偶发。产品未改，按“禁改旧脚本”也没有改 R7，建议以后让它先等同步结束。
- R10：来源未查清。之后带来源记录的 12 轮没有再出现。W3 也记过一次同样现象。
- 排查中临时探针写错过两次，相关轮次不作为证据。另有 4 轮 R7 在 90 秒内没有新闻入库，已查的两轮是全部来源同时超时，前后轮次正常，判断为当时网络中断。

## W7.1 复查 W0–W7

- 应用里“复制 MCP 配置”的四份内容有三份不可用：Codex 指向不存在的 `glassnews` 命令，OpenClaw 键名不对且混写命令与地址，Windows 上 Claude Desktop 的令牌参数会被空格截断。改为四种客户端都连接本机 HTTP 端点，新增 4 项单测。Codex 新配置用真实命令行在隔离目录里读取成功。OpenClaw 与 mcp-remote 只对照了官方文档，真实连接 NOT_RUN。
- README 的 MCP 步骤漏了“先启用端点”，已补，并写明 Claude Desktop 需要 Node.js、应用要保持运行。CHANGELOG 提醒旧用户重新复制配置。
- 升级演练原先没有覆盖 v25 会重建的本地文档表，已补进样本并通过。
- 更新产品说明、系统架构、界面设计和 Linux 发布文档中的过期内容。
- 资料大小限制、ZIP 写入、工作流和四语改动复查后没有发现其他问题。

## W8 推送、远端 CI 与发布

用户于 2026-12-30 看过 W7 结论后放行。[v0.2.0](https://github.com/Lucy77m/GlassNews/releases/tag/v0.2.0) 公开时间 2026-12-30 15:05:36 UTC，附注标签指向 `35d9e91da809df3d1fb10ea402993782f4d9f41a`。

- 主 CI 6/6：[52769497171](https://github.com/Lucy77m/GlassNews/actions/runs/52769497171)。三端构建 3/3：[52769495935](https://github.com/Lucy77m/GlassNews/actions/runs/52769495935)。两次运行里的 Apple 芯片任务首轮没有分到机器，一步未执行，在同一提交上重跑后通过。
- Windows 包、Skill 与剪藏包从同一提交在本机重打，两条升级路径、便携版、R9 打包态、更新校验和全量实窗 95/95 再次通过，单测 2555 项通过。
- 12 个附件的大小与 SHA-256 和本地一致，5 个小文件匿名下载后逐字节一致。Scoop、Winget、Homebrew 本地清单已同步到 0.2.0，未提交上游。

远端 CI 查出并修好的问题：

- **原貌网页按钮被遮住（应用缺陷）**：窗口宽 1180 时“刷新”和“回到顶部”点不到。放不下时改成两行，R22 用例改在该宽度下点击。
- 三个测试文件依赖中文系统或 LF 换行，已固定。在 CRLF、英文、UTC 的干净检出里先重现 11 个失败，再验证通过。
- 许可检查脚本在链接目录下（macOS 临时目录）判断错依赖归属，已修正并加测试。它不随应用分发。
- 实窗任务缺少扩展构建和 Chromium 安装，已补进工作流。

| 附件 | 字节 | SHA-256 |
| --- | ---: | --- |
| GlassNews-0.2.0-amd64.deb | 138,296,600 | `5476bd85ff94e197b695a1cef421c8f3b76eca77624ed338cfc275f15eab55ef` |
| GlassNews-0.2.0-arm64.dmg | 170,106,742 | `7f0cbbea110bd6160cb240f3b25156dfc531bbfb897675401178d5396987ca5c` |
| GlassNews-0.2.0-x64.dmg | 174,361,594 | `c57aad6836db7c3dc64d5e3e10c1e66dfba94742390f9a21db83fa59f0df5e2a` |
| GlassNews-0.2.0-x86_64.AppImage | 165,999,937 | `4f1e929a5b1523abeb90562b184c11fa3679ae51584eaa517296aed430429898` |
| glassnews-clipper-chromium-0.2.0.zip | 33,866 | `43b382cbcc46cd8e2318cc0bfe060d18d480356ebcbeef206c315688433d9fa3` |
| glassnews-clipper-firefox-0.2.0.zip | 33,951 | `7bfe4ce3aa1d94e3fefebc3ab8737a7aa4afaad4354b5da8215cf75c787dfc54` |
| GlassNews-Portable-0.2.0-x64.exe | 142,740,472 | `d7ab7e88077e91295fb6e2bb34a284827a355357ab931f0807969dab383cff00` |
| GlassNews-Setup-0.2.0-x64.exe | 162,460,742 | `cae20aacebbe4bf44592450ef6af5c3d89ab35ae762bfdcf4cae11dec7edd3df` |
| GlassNews-Setup-0.2.0-x64.exe.blockmap | 170,362 | `0e66140d53c2e3c26b6067bfce3a9f690ba0e7ab34698dcb4238c1c78723c9d2` |
| glassnews-skill-0.2.0.zip | 15,981 | `6cdac391c048ee78aedaade2f4b701d9d040a732e66f5981205571a29682830b` |
| latest.yml | 355 | `a36199c4921b0e0b90c1b148af407801bbd956f27f64236cbb8fe9cb295e952a` |
| SHA256SUMS.txt | 1,046 | `81976829d03a5e80892ca9fb75be8d3268a0497e4af6cf6f53784887710bcf31` |

## 仍未完成或未验证

- 真实 macOS 与 Linux 桌面上的人工安装、代码签名与公证、日语和韩语母语校对、React Doctor 官方分：NOT_RUN。
- R10 玻璃零绘制的一次偶发失败来源未查清，R7 旧脚本仍可能因时序偶发失败：WARN_NOT_MET。
- 窗口宽度在 1024 及以下时，英日韩界面仍有个别按钮被裁切或遮住。只在屏幕很小或缩放很大时出现。
- 部分可选订阅（钛媒体、HNRSS）失败，GitHub 评论会遇到匿名限流。
- 社交预览图要用户在 GitHub 设置里手动上传。
- artifacts/r44/w1-recovery（3452 个文件，445 MB 旧产物备份）已于 2026-12-31 经用户确认后永久删除。
