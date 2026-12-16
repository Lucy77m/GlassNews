# GlassNews v0.1.0 逐屏、逐功能对照门禁

基线：[Windows x64 正式发行 v0.1.0](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.0)，标签提交 `57e1bcc36114ccfcfae3ef803a47f17d5de4eb89`。依据标签的 README、产品规格、设计规格、变更日志和现有 R7/R9/R10/R11 门禁，不用一个粗略的「功能有／无」划等号。

## 分开保留三类证据

1. **正式 Windows 图**：标签 `docs/assets/screenshot-{realtime,channels,reader,github,swarm}.png`，1440×900 实机图。确立风格、栅格和层级，不用图中不可重现的热点、滚动位置或推演时刻做像素门槛。收藏、搜索、设置、弹层没有相对应的正式 Windows 图。
2. **可重放对照**：同一次验收用同一组 HTTP 回放与回环模型、空白临时用户目录、简中、默认工作室白、100% 缩放、DPR 1、1440×900，再做 1180×760。真实 Electron 和 SQLite；夹具是本测试自造、可读原文，不随应用发布、不宣称公网验证。Windows 使用已核实的安装包，Linux 使用各自发行包。若只能在 Linux 运行 v0.1.0 标签重建的程序，它只能回答「相同 OS 下，标签源码与移植版有何差异」，不能代替 Windows 安装包验收。
3. **原生环境实测**：公网、字体与显卡、系统密钥环、通知/托盘、系统安装更新行为需单独测量。虚拟机的 CSS 回退不等于硬件玻璃；时钟不同、源失败、API 假回复、页面刚打开或只截图都不能算完整通过。

以下「脚本」是目标验收入口，不表示通过。原生 Windows 明示功能未经本轮实测时，不记为等效。记录每项状态（通过／失败／部分／未测／平台替代）及实际证据；不能用上一个版本记录冒充新包结果。以 `ledger.json` 中逐项结果为准。

| 屏/动线 | Windows v0.1.0 要复现的行为、不能省略的实证 | 对照入口／剩余边界 |
|---|---|---|
| 首次启动 / 全局壳 | 未联网真实空态及重试；国内直连空档不注册、不填密钥；有源时刷新后写库有可见变化；220/56 导航、44 顶栏、65/35 列轴、窗口宽窄无裁切；1–5、侧栏折叠、窗口控制、菜单、跨屏焦点 | `hot-home` 的夹具及 `top-menu`；`verify-linux-visual.mjs` 尺寸、WebGL2；实际联网不由此门禁覆盖 |
| 实时热点 • 编辑头版 | 热点进入同题专题；多源时间线、各平台和原文 tab；展开变化、24h 曲线；单源直达纯净正文，返回原专题 | `realtime` 截图用固定列表，完整聚合及数值由 Windows `verify:desktop` 与信源实验验证 |
| 实时热点 • 分类与流 | 8 档，独立 AI 圈/体育；二级标签、拖拽排序/置顶、隐藏恢复；关键词过滤、关心词、按热度/最新/温差；未读筛选和 J/K/O/S；自定义专题保存/重开/删除 | `hot-home` 查 8 类；`verify:r7` / `verify:desktop` 键盘、分类、余项需复验 |
| 双网络模式 | 默认国内、手动切全球，不自动改模式；海外源可用、地区筛选、有足够跨语种来源时才显示双语对照及温差；弱网/失败/部分成功暴露真实状态 | 管理界面不算联网；实网冷启动、全球切换、重试、源探针分开记录 |
| 平台与频道 • 报摊 | 默认总览、六个预置顶、2–3 列内容墙、批量预览与单源失败提醒、分类/我的 RSS、搜索媒体、可跳指定文章；切走保留当前频道 | `newsstand`，公开 `screenshot-channels.png`；批取/置顶/外站失败的端到端另测 |
| 平台与频道 • 单源 | 面包屑、左 35 正文列表 + 右 65 纯净阅读，精选 RSS 同步刷新与快速过滤；保持滚动、分隔线、两个独立滚动区 | `source-article` 核对标题与正文，公开 `screenshot-reader.png`；页面布局/滚动看图及实操作 |
| 阅读 • 操作及三层 | L1 阅读正文非仅摘要、标题/表格/块和图片；L2 富媒体和同题关联全文；L3 原貌网页单视图，浮层遮罩暂停，返回恢复、离开卸载、独立登录分区可清理；划线/高亮、图片灯箱、目录、续读、无注入 | `reader-find-and-save` 只检查文内查找/收藏。L2、L3 真站和笔记仍需开关测试；原貌本地回放已有独立 R2 证据 |
| 阅读 • 翻译与导出 | 英文可免 Key 翻译，可切原文/译文并标来源；AI 精译可选；Markdown 内容与 2×/3× 海报尺寸可打开，文件来自测试临时路径 | 独立公网译服务及专业回环模型；命令未落盘不能通过 |
| GitHub • 仓库与订阅 | 无 PAT 页可读 Trending、日周月换档、语言/主题、新星/历史榜/活跃库；搜索与空态、干净 README、Releases、Star 快照/追踪与重开、源失败时诚实降级 | `github` 固定榜单及 README；真实 GitHub 直连、档期/筛选、更新和搜索持久化另测。PAT 必须测试用凭据 |
| 关注与收藏 • 追踪 | 关注五态、变化日志、前后快照、晨报四类资料与归档、提醒与午夜勿扰 | `favorites` 只检查收藏可见；晨报／关注状态／通知各需真实操作；不要用进入空页冒充通过 |
| 关注与收藏 • 工作台数据 | 读后收藏、断网重开与离线缺图说明、笔记库目录绑定并保护不误覆、三色批注和导出、FTS5；备份 v4、v1–v3 读取、预检回滚、排除凭据、Cookie、离线正文和图片 | `verify-linux-reading.mjs` 和 `verify-linux-desktop.mjs` 按包复验。笔记冲突、多版本迁移和大数据不能因单个 v4 恢复通过 |
| 全局搜索 / 快捕 / 浮层 | Ctrl+K 型别过滤、FTS5 正文/命令、键盘顺序/退出焦点；独立快捕，失败保留输入、重试、成功唤回主窗；设置/原貌冲突和 Esc 层级 | `global-search` 查体感；`capture-overlay` 是窗口内导入，不是独立快捕；原生全局快捷键及最小化见 Linux 桌面门禁 |
| 设置 | 版面四纸面、字号密度、键盘切 tab、模型、信源、阅读导出、通知与桌面、备份诊断；落盘与重启后可归位；无密钥环不应明文落盘 | `settings` 输出六组设置页，切换并复位四种纸面；每页持久化操作、凭据安全需独立动作 |
| AI • 多方研判与预测 | 没配模型不阻塞；回环真实链路五视角、`[S#]` 可到原帖、误报拒绝、重启可读；可写预测、45° 校准曲线与四种核验 | `ai-shell` 两个首屏，行为未在此门禁中闭环；Windows `verify:desktop` 的研判演练加回环复盘 |
| AI • 趋势推演 | 空态、三深度、运行中 incremental doc、图/群体发言、预算令牌、Abort 恢复、反事实分叉、访谈失败/越界记账、Markdown、重启恢复；模拟内容恒标 | `swarm-baseline` 固定模型结果与模拟标记；`verify-r10-desktop.mjs` 用同一测试模型核验复杂路径，公开 `screenshot-swarm.png` 是另一组数据 |
| Linux 安装版对应 Windows Setup | 发行文件完整；普通用户菜单与文件关联、默认字体、剪贴板、弹窗、托盘、通知、密钥环、开机自启、卸载保留数据；重装/升级保留当前档案 | Debian .deb 与 Windows NSIS 是平台替代，不是相同机制；Windows 自动下载安装与 Linux 手动更新有明确差异 |
| 独立发行对应 Windows portable | 原生启动，用户数据隔离政策可解释；开机自启不支持；独立包更换版本可续用；应用内重启、关闭同步与脱敏日志；打印实际平台/系统服务 | AppImage FUSE／无 FUSE 解包分别记录，不能互代。未测 GNOME/KDE/不同发行版/显卡不得承诺；Windows SmartScreen 另计 |

## 怎么跑

用隔离的虚拟机（可禁用公网，保留回环），Node 24 + 仓库 Playwright，解压/安装**本人确认来源的包**，普通用户，保持沙箱。不是个人日用档案；测试脚本会建立自己的临时用户目录，并在退出后删掉。先把布局可用区设为至少 1600×1000；在 Windows 上额外核对 DPI（100%）和中文系统字体，记录实际 Chromium / Electron / OS。

```sh
node scripts/qa/verify-parity.mjs --exe /opt/GlassNews/glassnews --label linux-candidate
node scripts/qa/verify-parity.mjs --exe /opt/GlassNews/glassnews --label linux-candidate --size 1180x760
# Windows: 指定已安装的 GlassNews.exe，label 填 windows-v010-setup
# 源码对照时，--exe 指向原版 Electron，--source-app 指向已编译的标签工作树。
python3 scripts/qa/compare-parity.py BASE/report.json CANDIDATE/report.json \
  --out artifacts/reports/parity-comparison --windows-public docs/assets
```

本门禁逐项输出失败及失败时截图，失败不计通过；CLI 退出码也会失败。比较脚本需要 Pillow。它在脚本/夹具摘要、视口、DPR、locale、主题、视觉密度和字号条件相同且核对截图哈希后，才输出由原始像素得出的红色差异图；原始图不重缩放。差异图标的是 RGB 任一分量变化超过 24 的位置，数值帮助定位，不自动断定好坏。应逐一看标题是否被吃掉、书页字体/行宽/断行是否协调、列表和主栏轴线、焦点/遮挡、滚动与玻璃退化。正式 Windows 图只产并排参考，永不出像素分数。实际字体诊断无法读取时保持空缺，不用 CSS font-family 声明冒充最终选用字体。

附加字体验证：可在 Linux 专用测试进程通过 `FONTCONFIG_FILE` 只保留 DejaVu / Liberation（用 `fc-list :lang=zh-cn` 核对无系统中文字形），再跑 `--font-smoke`。它只测读者进入固定中英混排正文，在 CDP 的正文段落中确认实际字形由应用打包的 Noto Sans SC 与 Inter 提供；不改系统字体、不把该场景算进正常主题跨平台像素比较。
