  ![GlassNews — Local-First Broadsheet Reader](docs/assets/hero-banner-light.svg)

# 《信息 Is All You Need》

**零注册 · 零登录 · 零 API Key · 100% 本地优先的亮色编辑大报桌面阅读器**  
**打开就能免费刷全网实时热点，65 / 35 头版精读；想深挖时，再按需唤起可选 AI 研判台。**

[![GitHub release](https://img.shields.io/github/v/release/Lucy77m/GlassNews?style=flat-square&label=release&color=2B61CC&logo=github)](https://github.com/Lucy77m/GlassNews/releases/latest) [![CI status](https://img.shields.io/github/actions/workflow/status/Lucy77m/GlassNews/ci.yml?branch=main&style=flat-square&label=CI&logo=githubactions&logoColor=white)](https://github.com/Lucy77m/GlassNews/actions/workflows/ci.yml) [![GitHub stars](https://img.shields.io/github/stars/Lucy77m/GlassNews?style=flat-square&label=stars&color=E3B341&logo=github)](https://github.com/Lucy77m/GlassNews/stargazers) [![GitHub downloads](https://img.shields.io/github/downloads/Lucy77m/GlassNews/total?style=flat-square&label=downloads&color=57B36B&logo=github)](https://github.com/Lucy77m/GlassNews/releases) [![MIT License](https://img.shields.io/badge/license-MIT-2B61CC?style=flat-square&logo=opensourceinitiative&logoColor=white)](LICENSE)

![Zero-AI First](https://img.shields.io/badge/Zero--AI_First-free%20real--time%20news-1C49A3?style=flat-square) ![100% Local-First](https://img.shields.io/badge/100%25_Local--First-zero%20telemetry-2B61CC?style=flat-square) ![Windows x64](https://img.shields.io/badge/Windows-x64-0078D6?style=flat-square&logo=windows&logoColor=white) ![Electron 45 · React 19](https://img.shields.io/badge/Electron_45_%C2%B7_React_19-47848F?style=flat-square&logo=electron&logoColor=white) ![SQLite WAL](https://img.shields.io/badge/SQLite-WAL-003B57?style=flat-square&logo=sqlite&logoColor=white)

**简体中文** | [English](README.en.md)

[💡 为什么](#why) · [📥 下载安装](#download) · [📸 实机颜值](#shots) · [🧭 4+1 玩法](#features) · [🏗️ 架构](#architecture) · [🚀 源码跑起](#dev) · [❓ FAQ](#faq) · [🗺️ 路线与参与](#roadmap)

* * *

## 💡 为什么会有 GlassNews？

因为看个热点，本来不该是一场渡劫。

打开传统资讯 App：先注册登录，再关三个弹窗，划走两条开屏广告，在信息流里捞了五分钟，终于看到一条标题党——点进去还要你下载客户端。另一条路是让 AI 总结新闻：Key 还没填，充值弹窗先到了。

GlassNews 的脑回路很简单：**看新闻这件事，零 AI 就该能跑得很爽。** 你只管双击打开，剩下的交给本地引擎。

| 你只是想…… | 常见姿势 | GlassNews |
| --- | --- | --- |
| 看看今天发生了什么 | 注册 / 登录 / 弹窗 / 算法流 | 双击即开，零账号零 Key，自动拉取国内直连公开热榜 |
| 搞清一件事的来龙去脉 | 十几个 App 来回切，标题还都不一样 | 零 AI 同题聚合 + 8 档分类 + 65 / 35 头版专题精读 |
| 安静读完一篇正文 | 广告、套娃、外链、不给复制 | 内置干净本地正文阅读器 + 受控原貌网页模式 |
| 看点外文内容 | 复制 → 切浏览器 → 找翻译站 | 应用内免 Key 多路免费直译，一键切换 AI 精译 |
| 有时候想让 AI 帮我想深一点 | 先充值，再在聊天框里贴新闻 | **可选** AI 研判台：多方研判 / 趋势推演 / 预测复盘，不配 Key 也完全不耽误看新闻 |
| 我的阅读记录呢？ | 云端同步，顺便同步给广告商 | 100% 本地 SQLite WAL，零遥测、零云账号 |

* * *

## 📥 10 秒开刷（下载与安装）

前往 **[Releases · 最新版本](https://github.com/Lucy77m/GlassNews/releases/latest)** 下载 Windows x64 安装包（当前版本 `0.1.0`）：

|  | `GlassNews-Setup-0.1.0-x64.exe` 安装版 | `GlassNews-Portable-0.1.0-x64.exe` 便携版 |
| --- | --- | --- |
| 安装方式 | 双击安装，每用户非提权，可自选目录 | 免安装，双击即用 |
| 应用内更新 | 支持：发现新版本后可下载并重启安装 | 只提示新版本，前往下载页手动替换 exe |
| 开机自启 | 支持（可在设置里开关） | 不支持（不往系统里乱写东西） |
| 卸载 | 在 Windows「已安装的应用」卸载；保留用户数据 | 删掉 exe 即可 |
| 适合谁 | 日常主力使用 | 尝鲜、放 U 盘、不想装东西 |

> \[!TIP\]  
> **关于 Windows SmartScreen**：`0.1.0` 的 Windows 构建**未做商业代码签名**，首次运行可能弹出「Windows 已保护你的电脑」。点击「更多信息 → 仍要运行」即可，这不是木马，只是钱包还没鼓到买证书。
> 
> 下载后可用 Release 附件里的 `SHA256SUMS.txt` 校验完整性：
> 
> ```powershell
> Get-FileHash .\GlassNews-Setup-0.1.0-x64.exe -Algorithm SHA256
> 
> ```
> 
> 将输出与 `SHA256SUMS.txt` 中对应行比对；应用内更新同样走 GitHub Releases + `latest.yml` 的 SHA-512 校验。

### 🧭 三步快速上手（安装 → 首次启动 → 主要功能）

1. **安装或启动**：日常使用下载上方 `0.1.0` 正式版（当前唯一已发布版本）；想体验 `0.1.1` 开发态（含 R14–R24）请按[开发者源码跑起](#dev)执行 `pnpm install --frozen-lockfile && pnpm dev`。`0.1.1` 仅在本地 main 开发验证，**暂不发布**。
2. **首次启动**：双击打开即可，无需注册、登录或填写 API Key。默认「纯国内直连」自动拉取公开热榜并落盘本地 SQLite；需要海外公开源时在设置或底栏显式切换「全球全源」，11 套专业源包默认全部关闭。首次冷启动没有阻塞式弹窗。
3. **主要功能**：左侧 `4+1` 导航（实时热点 / 平台与频道 / GitHub 开源 / 关注与收藏 / 可选 AI 研判台）；点击任意要闻进入 65/35 精读，`Ctrl+K` 全库检索，`?` 打开快捷键帮助，`Ctrl+,` 打开设置。AI 研判、趋势推演与 AI 精译只在主动触发时调用已配置模型，不配 Key 不影响看新闻。
4. **数据与恢复**：设置 → 高级与诊断 →「本地数据占用与维护」查看 DB/WAL 体积、健康趋势、稳定性事件与可回收留存预览（默认只建议、不自动删除）；工作台备份为单文件 **v4**，升级 SQLite 前自动保留可回退快照。

* * *

## 📸 实机颜值（1440×900 真实窗口）

![实时热点 · 65 / 35 头版专题精读](docs/assets/screenshot-realtime.png)

<table><tbody><tr><td width="50%"><img src="docs/assets/screenshot-channels.png" alt="平台与频道 · 报摊总览"><br><sub><b>平台与频道 · 报摊总览</b>：几十个频道摆成一堵报墙，想翻哪家翻哪家</sub></td><td width="50%"><img src="docs/assets/screenshot-reader.png" alt="单源精读 · 本地正文与免费直译"><br><sub><b>本地正文精读</b>：干净排版 + 免 Key 免费直译 + 原貌网页模式</sub></td></tr><tr><td width="50%"><img src="docs/assets/screenshot-github.png" alt="GitHub 开源 · Trending 与 README 精读"><br><sub><b>GitHub 开源</b>：零登录 Trending + 干净 README 精读 + Releases</sub></td><td width="50%"><img src="docs/assets/screenshot-swarm.png" alt="AI 研判台 · 趋势推演与反事实分叉"><br><sub><b>趋势推演（可选，本地回环演示）</b>：双轨分叉曲线、群体动态与「模拟推演 · 非真实发言」标注</sub></td></tr></tbody></table>

* * *

## 🧭 4+1 核心玩法（前 4 项零 AI 直接起飞）

| 模块 | 一句话 | 你能玩到什么 |
| --- | --- | --- |
| **① 实时热点** *(默认首页)* | 每天打开的第一屏 | 零 AI 同题聚合、自适应多源对照、8 档分类（含独立「AI 圈」跨板块聚合与独立体育）、一键真刷新、柔和骨架屏与离线诚实空态、关键词屏蔽 / 关心词置顶 |
| **② 平台与频道** | 把频道摆成报摊 | 报摊总览卡片墙 ↔ 单源列表 + 65% 内置干净正文阅读器；三层阅读：受控正文块 → 富媒体卡片与热搜关联全文 → 受控单实例原貌网页模式（`persist:reader-web` 独立沙箱） |
| **③ GitHub 开源** | 开发者专属摸鱼区 | 零登录、零 Key 的 Trending 榜单、仓库搜索、README 精读、Releases 与本地 Star 快照追踪 |
| **④ 关注与收藏** | 你的私人剪报本 | 关注生命周期与变化日志、今日晨报、高亮批注与 4 类分类、离线快照、本地笔记库直写、`Ctrl+K` FTS5 全库检索、`J/K/O/S` 键盘刷流、独立快捕窗 `Ctrl/Cmd+Shift+G`、2×/3× 海报与 Markdown 导出、单文件工作台备份 **v4**、实体 30 天档案与选题单 |
| **⑤ AI 研判台** *(按需可选)* | 想深挖时再叫醒它 | 多方研判（5 视角带 `[S#]` 可点原帖引用）、趋势推演 Swarm（3 档深度、真实 Token 预算与中止、反事实分叉、模拟群体访谈）、预测复盘 45° 校准曲线；所有模拟内容永久标注「模拟推演 · 非真实发言」 |

**几条一直守着的规矩：**

-   **Zero-AI First**：不填任何 API Key、不手动贴一条 RSS，开箱即可完成拉取、聚合、分类、阅读、免费直译与搜索。
-   **双网络模式**：默认「纯国内直连」稳定可用（27 个默认源）；想叠加海外公开源时显式切换到「全球全源」（56 个默认源），自动点亮中外温差 / 双语对照。另有 11 套默认全部关闭的可选专业源包与 99 条精选报刊目录；R25 本次本机只读探针中，「全球全源」默认源 56/56、全目录 239/244；5 个未默认启用的信源出现超时或网络错误，保留既有配置。
-   **亮色现代编辑大报**：4 套亮色矿石纸面 + 第 5 套可选出版级夜间纸面「暖炭黑墨」（`charcoal-ink`，默认关闭，可跟随系统深浅色）、`220 / 56px` 折叠侧栏、`44px` 无边框融合顶栏、全站统一 `65% / 35%` 纵向细线中轴；`liquid-glass` 只做焦点控件，同视口活跃 `[data-glass-host] ≤ 8`，1440×900 与 1180×760 稳定后静止与非玻璃区移鼠 WebGL2 绘制 = 0。
-   **100% 本地优先与稳态自愈**：Electron 主进程单栈（TypeScript + `node:sqlite` WAL + Electron `net.fetch`），零 Python / uv 运行时依赖，零遥测，零官方云端账号；API Key 仅通过系统 `safeStorage` 加密存本机。SQLite v23 支持迁移前快照、崩溃自动恢复与安全模式、异常退出哨兵、完整性检查、限流退避与留存预览；界面支持键盘焦点环、减少动态效果、高对比与 90–130% 缩放。

* * *

### Stage R25（0.1.1 开发态，仅本地验收）

- **Windows 窗口身份**：主窗口和快捕窗口复用 GlassNews 图标与原生任务栏属性；开发版快捷方式只维护本项目目标，自动测试不写开始菜单。
- **通知和恢复**：托盘、重要变化、规则及复盘提醒统一三秒退场，尊重静音与免打扰；同标题去重、超额汇总。重启清理会话哨兵，存储恢复可以解除故障提示，无托盘也可二次置前。
- **本机验证**：隔离故障演练与长跑命令不碰真实库。合盖、物理断网与两小时长跑单独记账。
- **跨语聚合**：稳定版沿用 R24 的离线中英同题逻辑。R25 跨语改进仅保留为[独立研究](docs/adr/r25-windows-stability-scope.md)，不进入本次稳定版。
- **补丁与边界**：Electron 固定为 45.8.2。SQLite v23、Backup v4、MCP 51/9/7 与已发布 0.1.0 不变。打包与实窗结果见 [R25 验收记录](docs/design/r25/acceptance.md)，未实测不记通过。

### Stage R24（`0.1.1` 开发态，暂不发布）历史新增

> 当前开发基线：SQLite 纯增量升级至 **schema v23**（旧 v13–v22 幂等迁移），工作台备份保持 **v4**（绝不导出 `reading_history` / `external_comment_cache` / `text_embeddings_cache` / `stability_events` / `health_snapshots` / 离线正文 / Cookie / 密钥），**51 MCP Tools / 9 Resources / 7 Prompts**（本阶段不新增工具），React Doctor **86/100**（0 errors / 0 security / 0 a11y；因严禁改动的 `liquid-glass/` 内 2 条 P2 结构性封顶，未达 ≥88 目标，如实记为 `WARN_NOT_MET`）。

-   **稳态自愈与数据健康（SQLite v23）**：新增 `stability_events` 与 `health_snapshots`（滚动上限 500 / 400，不进备份与 MCP 输出）；崩溃自动重载并恢复视图（≤3 秒），5 分钟内 ≥3 次崩溃进入「安全模式」（只关停高负载功能、不删数据，顶部常驻横幅可恢复）；异常退出哨兵与一键脱敏诊断包；启动 `PRAGMA quick_check` 失败时经用户确认从最近自动备份恢复并先留当前库副本；迁移前自动快照滚动保留 2 份、可确认回退；视图级 ErrorBoundary；睡眠唤醒错峰补刷与网络切换；磁盘满/只读/DB 锁等 I/O 异常诚实降级；采集器遵守 `Retry-After` + 指数退避 + 抖动 + 同域限流，429/4xx/5xx 绝不切换直连/代理通路；设置 →「本地数据占用与维护」提供健康面板、体检快照趋势（内联 SVG）与留存预览（默认只建议，自动留存默认关闭）。
-   **备份恢复演练**：Backup v1–v4 与 `data.r16`…`data.r23` 逐表行哈希往返；v13–v22 → v23 升级行保真；迁移失败注入可回退；R21 本地同步与 R23 自动备份在 v23 回归。
-   **跨语同题聚合（Zero-AI、离线）**：3328 条静态双语实体词典（Wikidata CC0 + 项目实体抽取，运行时零网络、零外发标题、不调模型）；仅中英跨语标题组合进入新特征分支，`zh-zh` / `en-en` 路径保持不变；数字/型号/年份冲突强否决；独立 R24 跨语调优集与冻结 600 对零重叠，冻结集只读、97%/90% 阈值不放宽；未达指标如实记账 `WARN_NOT_MET`。
-   **无障碍与键盘**：零新增依赖自研 a11y 检查器（不引入 MPL-2.0 的 axe-core）；5 纸面 × 双尺寸与关键浮层实测 critical/serious = 0；实际焦点环 token、弹窗焦点陷阱与还原、`appearance.motion`（跟随系统 / 减少 / 完整）、`forced-colors` 高对比系统色、`appearance.uiScale` 90–130%（按窗口宽度动态钳制）与 `Ctrl+=` / `Ctrl+-` / `Ctrl+0`。
-   **依赖、许可证与工程门禁**：生产依赖审计 0 漏洞（全量 dev 打包工具链余项需大版本跳跃，如实记 `WARN_NOT_MET`）；许可证扫描 unknown=0、GPL/AGPL=0；CI 追加 R23/R24、i18n、行数、冻结哈希、零重叠与独立 a11y job（仅配置、未推送）；R14–R23 红线原句逐字下沉至 `docs/redlines/` 并配自动守恒校验；首包维持 ≤1.8 MB，核心行数门禁不退化。
-   **如实记账边界**：React Doctor 86 < 88 记 `WARN_NOT_MET`；跨语聚类质量按 `pnpm verify:r24:quality` 实测如实记账；真实设备睡眠/物理断网/磁盘写满、R17 真人任务、Linux/macOS 实机与签名等未实测项继续记 `NOT_RUN`。详见 [R24 验收记录](docs/design/r24/acceptance.md)。

### Stage R16–R23（`0.1.1` 开发态，暂不发布）历史新增

> 2026-12-18 基线：SQLite 纯增量升级至 **schema v22**（旧 v13–v21 幂等迁移），工作台备份保持 **v4**（可选 `data.r23`），**51 MCP Tools / 9 Resources / 7 Prompts**，**244 源实网探针**（纯国内默认 27 / 全球默认 56，11 套默认关闭专业源包 + 99 条精选报刊目录），12 路公开只读评论，React Doctor 实测 82/100（0 errors / 0 security / 0 a11y，低于 R23 目标 ≥92，如实记为待跟进）。

-   **R16 · 桌面回访与个人主线**：确认重要进展、证据核对、可撤销排除，本机 7/30 天趋势与个人主线（SQLite v15）。
-   **R17 · 每日头版与重要变化**：实时热点默认「头版概览」（≤3 要闻 + ≤2 变化、空位互补），Zero-AI 确定性排序（报道覆盖 35% / 榜单位置 30% / 新鲜度 20% / 排名上升 15%），时间可信（观测/发布/更新/首见分存，榜单源记 `unknown`），报道版本与可核对差异（数字+单位、明确日期、有限状态词，可回溯前后版本）（SQLite v16）。
-   **R18 · 信息溯源与风声传闻观察室**：4-gram Shingle + SimHash 相似转载折叠、中性溯源标签、风声与传闻观察室（6 域 5 态、双向原句证据、本地覆写）、按需站内订阅嗅探（SQLite v17）。
-   **R19 · 创作者与研究者工作台**：多素材选题单（65/35 `DossierWorkspace`）、公众号大纲/安全内联 HTML（零 `<a>` 外链）、B 站分镜、小红书 3:4 图卡、学术引用（CSL-JSON/BibTeX/RIS/GB-T 7714/APA 7）、思源回环直推、MCP Prompts（SQLite v18）。
-   **R20 · 精读舱 · 听读 · 副驾驶 · 第三数据源**：多标签精读舱（≤6）、65/35 可拖拽/双击复位/折叠分栏、系统语音听读与队列连播、Zero-AI 本地证据副驾驶（`[S1]..[Sn]` 可回溯引用）、覆盖盲点条、Spotlight 关心词轻标、原生 `Ctrl+F`、声明式无脚本网页监测源与零 Key 主题搜索源（SQLite v19）。
-   **R21 · 生态互联 · Local-First 同步 · 出版自动化**：FreshRSS / Miniflux / OPML 2.0 双向同步、本地文件夹与 WebDAV 跨设备同步（字段级 LWW + 墓碑 + 可选 AES-256-GCM）、24h 调度周报与大报 HTML/PDF/SMTP 导出、播客附件与阅读统计、聚类双轨如实门禁（SQLite v20）。
-   **R22 · 全站回顶 · 双轨源包 · 合规外部热议**：全站统一 `ScrollToTopButton`（撤销胶囊 + 进度环）与键盘速览流、`cn-direct`/`global` 双轨源包扩容至 11 套 + 99 条精选报刊目录、12 路公开只读外部真实评论（登录墙诚实降级、逐跳 SSRF 护栏、XSS 净化、TTL 缓存）（SQLite v21）。
-   **R23 · 体验收口与闭环打通**：设置中心跨 8 分节实时搜索 + 信源手风琴折叠、`Ctrl+K` 确定性高级检索语法（`platform:`/`domain:`/`tag:`/`unread:`/`since:`/`has:comment`/`entity:`）与已保存搜索、零阻塞「场景快配条」、`?` 帮助速查表；`glassnews://` 深度链接（严格公网 SSRF，`clip` 绝不静默写库/抓网，便携版禁写注册表）与零安装浏览器剪藏；`QuickCaptureModal` Zero-AI 主动作重构（干净精读 / 稍后读 / 选题单）+ 本地 `.md/.html/.txt` 主进程安全导入；最近阅读历史、播客/听读队列与睡眠定时、单篇纯净 Markdown/HTML/PDF 导出、4 类批注分类导出；实体 30 天全景档案、人工合并/拆分可撤销纠偏（`recluster` 保真）；评论区排序/关键词过滤/只看高赞；定时滚动自动备份与脱敏诊断包；首包拆包至 ≈1.26 MB（SQLite v22）。

### Stage R15（`0.1.1` 开发态完整版，暂不发布）新增

-   **桌面回访与个人主线（v0.1.1 开发态）**：明确确认重要进展，核对改题和新增来源，在热力与趋势回看本机 7/30 天记录。
-   **热点生命周期与 24h 爆发热力榜**：SQLite 纯增量升级至 schema v14，跟踪连榜、排名变化与确定性徽章（新上榜 / 飙升 / 常青）；实时热点顶栏可在「头版精读 65/35」与「24h 爆发热力榜」间切换，议题内嵌跨平台扩散路径时间线、中外时差与单源排名微折线，全部零 API Key 可用。
-   **If-Then 规则引擎 + 9 通道 Webhook 推送**：多条件 all/any、7 动作、4 套模板与动态智能频道；飞书 / 钉钉 / 企业微信 / Telegram / Bark / ntfy / Discord / Slack / 通用 Webhook 零依赖原生负载，含 HMAC 签名、SSRF 护栏、合批去重、静默时段与审计；URL / Token / Secret 仅存系统安全存储。
-   **4 套可选专业源包**：AI 与论文前沿 / 宏观央行与预测市场 / 工程与安全雷达 / 日韩科技热榜，默认全部关闭，纯国内默认 27 源，全球默认共 56 源；全部源经实网探针 100% 通过后锁表。
-   **暖炭黑墨夜间纸面**：第 5 套出版级纸面 `charcoal-ink` + 「跟随系统深浅色」可选开关，烟熏矿石玻璃光学，无纯黑无霓虹，亮色 4 套零退化。
-   **全视图四语收口**：中 / 英 / 日 / 韩四语词典按域模块化，活跃桌面视图、阅读器、弹窗、设置分节与托盘菜单通知全部走四语，`pnpm verify:i18n` 静态扫描 0 漏译。
-   **MCP / CLI / Agent Skill 扩展**：25 Tools / 4 Resources（17 只读 / 5 写 / 1 Webhook 推送 / 2 AI）；新增时间线、爆发榜、规则、源包、渠道脱敏列表工具，以及独立开关 `allowWebhookPush`（默认关闭）门控的 `send_webhook_digest`。

### Stage R14（`0.1.1` 开发态，暂不发布）新增

-   **三端跨平台**：Windows 既有能力之外，Linux x64（AppImage / deb / 沙箱 AppRun / 离线简体中文回退字体）已合入主线，macOS 原生应用菜单与 dmg 打包配置就绪；CI 升级为 Windows + Linux + macOS 三端并行非发布矩阵。
-   **单源智能路由与安全护栏**：每个信源可选「自动 / 优先直连 / 优先代理」，仅传输层故障自动切换通路一次；设置页新增只读「连通性体检」与热榜域名白名单防劫持。
-   **原貌网页滚屏双语对照 + 静音**：在 `persist:reader-web` 沙箱内以隔离世界脚本实现视口优先、滚屏增量双语直译（默认免 Key 免费直译，可切 AI 精译 / DeepL），纯文本写入防注入，一键还原原文，媒体可一键静音。
-   **四语界面**：简体中文 / English / 日本語 / 한국어 热切换（`设置 → 版面与排版 → 界面语言`），免费直译补齐韩语；非中文界面在「纯国内直连」下显示可关闭的全球全源切换引导条。
-   **本地零 Key MCP / CLI / Agent Skill**：`glassnews mcp`（Stdio）与默认关闭的 `127.0.0.1` 回环 HTTP 端点开放 12 个零 Key 只读工具与受门控的写 / 可选 AI 工具；随仓提供 `skills/glassnews-assistant/`；详见设置页「Agent 与 MCP」。
-   **代码签名与分发准备**：见 [docs/CODE\_SIGNING.md](docs/CODE_SIGNING.md) 与 `packaging/manifests/` 模板（均待正式发版后补填哈希）。

## 🏗️ 架构一眼看懂

```
flowchart LR
    subgraph UI["桌面界面 · Electron + React 19 + Tailwind v4"]
        V1["实时热点"]
        V2["平台与频道"]
        V3["GitHub 开源"]
        V4["关注与收藏"]
        V5["AI 研判台（可选）"]
    end

    subgraph MAIN["Electron 主进程单栈 · TypeScript"]
        NET["双网络模式<br/>纯国内直连 ↔ 全球全源"] --> ADP["公开源适配器<br/>单源隔离 · 冷却 · 健康遥测"]
        ADP --> CLU["零 AI 同题聚合<br/>8 档分类 · 关键词过滤"]
        ADP --> RDR["三层阅读<br/>Readability + linkedom + 沙箱 WebContentsView"]
        CLU --> DB[("SQLite WAL · schema v23<br/>FTS5 全库检索")]
        RDR --> DB
        AI["按需 BYOK / Ollama<br/>safeStorage 加密"] --> DB
    end

    UI --> MAIN
    V5 -.-> AI

```

-   **零 AI 主链路**：公开源 → 归一化 → 同题聚合 / 分类 → SQLite / FTS5 → 渲染层阅读，全程不碰大模型。
-   **可选增强层**：只有用户主动进入 AI 研判台并配置模型时才触发；事实锚点必须回指真实 `SourceItem`，合成内容必须标注「模拟推演 · 非真实发言」。
-   **安全边界**：原貌网页模式固定运行于 `persist:reader-web` 独立沙箱（`sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`、`webSecurity: true`），分区 Cookie 不供后台采集器使用；外部图片统一经本地代理转发。

* * *

## 🚀 开发者源码跑起

| 前置条件 | 要求 |
| --- | --- |
| 操作系统 | Windows 10 / 11 x64（已发布 `v0.1.0` 仅含 Windows 构建）；Linux x64 与 macOS 打包配置属 `0.1.1` 开发态，暂不发布 |
| Node.js | `>= 22.14.0`（CI 使用 Node 24） |
| pnpm | `11.x`（CI 锁定 `11.2.2`，lockfile v9） |

```bash
pnpm install --frozen-lockfile
pnpm typecheck && pnpm test
pnpm dev

```

**常用构建 / 验收脚本（点开）**  

| 命令 | 作用 |
| --- | --- |
| `pnpm typecheck` | TypeScript 双工程类型检查（web + node） |
| `pnpm test` | Vitest 单元测试（`tests/**/*.test.ts`） |
| `pnpm build` | `electron-vite` 构建 main / preload / renderer |
| `pnpm test:e2e` | Playwright 隔离桌面 E2E |
| `pnpm verify:r11` | R11 数据 / 性能 / 迁移单测 + 独立桌面 E2E（先 build） |
| `pnpm verify:desktop` | 真实 Electron 窗口五视图综合验收 |
| `pnpm verify:r7` | 桌面化 / 更新 / 已读 / 单实例回归 |
| `pnpm verify:r9` | 信源、聚类、阅读与双尺寸光学回归 |
| `pnpm verify:r10` | Swarm 推演本地回环回归 |
| `pnpm verify:r11:portable` | 便携版隔离运行验收（需先打包） |
| `pnpm probe:sources --json` | 信源实网只读探针 |
| `pnpm package:win` | 输出 Windows NSIS 安装包与 Portable 便携版到 `release/` |
| `pnpm package:win:dir` | 只构建未打包目录（调试用） |
| `pnpm verify:skill-sync` | 校验 Agent Skill 文档与 MCP 工具注册表同步 |
| `pnpm package:skill` | 打包 `release/glassnews-skill-<version>.zip` |
| `pnpm package:linux` | 构建 Linux x64 AppImage + deb（需 Linux 环境，非发布） |
| `pnpm package:mac` | 构建 macOS dmg（需 macOS 环境，非发布；arm64/x64 配置） |
| `pnpm verify:r24` / `verify:r24:quality` / `verify:r24:manual` | R24 稳定性/备份/跨语/a11y 单元与质量审计、顺序实窗回填 |
| `pnpm verify:r25` | R25 Windows 稳定版单测；生产跨语基线使用 `verify:r24:quality`。原 R25 审计已封存，不要重跑 |
| `pnpm verify:r25:shell` / `verify:r25:drill` / `soak:r25 --hours 2` | 串行核对三种窗口身份，隔离故障演练、可选两小时长跑 |
| `pnpm benchmark:r24` | R24 性能/长跑基准（含既有 24 项预算回归） |
| `node scripts/check-redline-coverage.mjs` | R14–R23 红线逐句守恒校验 |
| `node scripts/check-markdown-links.mjs` | 全仓 Markdown 相对链接死链检查 |

> \[!IMPORTANT\]  
> 真实 Electron 窗口验收脚本必须**顺序执行**，不要并发开窗抢焦点；若终端继承了 `ELECTRON_RUN_AS_NODE=1`，跑 `pnpm verify:r7` 前请清除该环境变量；`scripts/verify-r11-portable.ps1` 请通过 `pwsh.exe -NoProfile -File` 运行。验收产物落在本地忽略目录 `artifacts/`，发布包输出在 `release/`。

贡献前请花 30 秒阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 的 Zero-AI First、MIT 协议防火墙、`src/mobile/` 冻结与光学护栏红线。

* * *

## ❓ 灵魂发问（FAQ）

**真的完全免费、不用填任何 Key 吗？**

真的。实时热点、同题聚合、8 档分类、正文阅读、免费直译、`Ctrl+K` 搜索，全部零 Key、零登录即可用。AI 研判 / 趋势推演 / 群体访谈 / AI 精译是**按需可选**的增强层，不配模型照样每天看新闻。

**为什么没有黑底赛博暗黑模式？**

不是忘了，是审美选择。`0.1.0` 先把「亮色现代编辑大报」这一件事做透：4 套亮色矿石纸面、65 / 35 中轴与克制的液态玻璃控件。R15 起只新增第 5 套出版级夜间纸面「暖炭黑墨（`charcoal-ink`）」与可选的跟随系统深浅色（默认关闭），仍然拒绝黑底霓虹、发光边框与纯黑暗黑。

**macOS、Linux、手机版呢？**

GitHub 上已发布的 `v0.1.0` 正式资产仍只含 Windows x64。Linux x64 适配（AppImage / deb 打包配置、沙箱 AppRun 与离线简体中文回退字体）已合入主线，当前处于 `0.1.1` 开发态、尚未发布；本地构建与已验证范围见 [Linux 说明](docs/linux-release.md)。macOS 打包目标与三端 CI 在 R14 开发线推进，同样暂不发布。仓库里的 `src/mobile/` 仍是冻结的移动端占位目录，不参与构建也不随版本发布。

**我的浏览记录和 API Key 会去哪？**

哪都不去。所有热点、正文缓存、关注与笔记都在你本机的 SQLite WAL 数据库；零遥测、零云账号、零第三方统计 SDK。可选的 API Key 只通过系统 `safeStorage` 加密保存为本地 `credentials.enc`；工作台备份 **v4** 明确排除密钥、Cookie、离线正文与图片。详见 [SECURITY.md](SECURITY.md)。

* * *

## 🗺️ 路线图 · 🤝 参与与反馈 · 🙏 致谢与协议

-   **路线图**：`0.1.x` 聚焦打磨——清理剩余 React Doctor 非错误风格告警、继续拆分大模块、完善签名与升级卸载矩阵；更远的计划见 [docs/roadmap.md](docs/roadmap.md)。
-   **参与与反馈**：欢迎来 [GitHub Issues](https://github.com/Lucy77m/GlassNews/issues) 报 Bug / 提需求，或到 [GitHub Discussions](https://github.com/Lucy77m/GlassNews/discussions) 聊用法、分享你的工作台玩法；提交代码前请看 [CONTRIBUTING.md](CONTRIBUTING.md)。
-   **安全问题**：请走私密渠道 [Security Advisories](https://github.com/Lucy77m/GlassNews/security/advisories/new)，不要公开贴漏洞细节或任何 Key，详见 [SECURITY.md](SECURITY.md)。
-   **致谢上游开源**：感谢 Electron、React、Tailwind CSS、electron-vite、electron-builder、`@mozilla/readability`、`linkedom`、`electron-updater`、`lucide-react`、`@fontsource` 与 [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass) 等宽松协议开源项目；完整清单与协议见 [THIRD\_PARTY\_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [docs/upstream-ecosystem.md](docs/upstream-ecosystem.md)。
-   **License**：本项目采用 [MIT License](LICENSE)，Copyright (c) 2026 Lucy77m。只整合 MIT / Apache-2.0 / ISC / BSD 等宽松协议底座，严禁 GPL / AGPL 源码进入本仓库。

**内部设计文档索引（给想刨根问底的你）**  

-   [AGENTS.md](AGENTS.md) — 冷启动规范、硬红线与防偏航守则
-   [plans/SPEC.md](plans/SPEC.md) — 冻结规范、验收底线与硬禁忌
-   [plans/CURRENT.md](plans/CURRENT.md) — 当前阶段状态、实测证据与续接任务
-   [plans/archive/HISTORY\_R0\_R11.md](plans/archive/HISTORY_R0_R11.md) — R0–R11 里程碑总归档与源池锁定表
-   [docs/DESIGN.md](docs/DESIGN.md) — 项目总设计与协议台账
-   [docs/product-spec.md](docs/product-spec.md) — `4+1` 视图交互与功能边界
-   [docs/ui-design-system.md](docs/ui-design-system.md) — 亮色编辑大报视觉规范与 `liquid-glass` 护栏
-   [docs/system-architecture.md](docs/system-architecture.md) — Electron 单栈、SQLite v23 契约与可选 BYOK 路由
-   [docs/upstream-ecosystem.md](docs/upstream-ecosystem.md) — 上游开源清单与 MIT 协议防火墙
-   [docs/roadmap.md](docs/roadmap.md) — 演进路线与门禁
-   [docs/realtime-news-reset-plan.md](docs/realtime-news-reset-plan.md) — R1–R5 原始施工蓝图（历史参考）
-   [docs/adr/r11-backup.md](docs/adr/r11-backup.md) — 工作台备份 v4 设计决策
-   [docs/adr/r11-identity.md](docs/adr/r11-identity.md) — 主题身份与关联决策
-   [docs/design/r24/acceptance.md](docs/design/r24/acceptance.md) — R24 验收记录与如实账本
-   [docs/adr/r24-stability-and-recovery.md](docs/adr/r24-stability-and-recovery.md) · [docs/adr/r24-xlingual-clustering.md](docs/adr/r24-xlingual-clustering.md) · [docs/adr/r24-a11y-and-motion.md](docs/adr/r24-a11y-and-motion.md) — R24 决策记录
-   [docs/redlines/COVERAGE.md](docs/redlines/COVERAGE.md) — R14–R23 红线逐句归档与覆盖对照
-   [CHANGELOG.md](CHANGELOG.md) · [SECURITY.md](SECURITY.md) · [CONTRIBUTING.md](CONTRIBUTING.md) · [THIRD\_PARTY\_NOTICES.md](THIRD_PARTY_NOTICES.md)

**《信息 Is All You Need》** — 先把新闻好好读完，再决定要不要叫 AI。