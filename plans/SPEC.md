# 冻结规范与验收底线（SPEC · v0.1.1 开发版 / Stage R14）

> 更新日期：2026-12-16（Stage R14 · `v0.1.1` 本地开发态，**暂不发布**）
> 本文件只写目标受众、核心验收样板、硬禁忌与验收底线；方案确认后保持稳定，不记录阶段流水账（里程碑见 [历史总归档](archive/HISTORY_R0_R11.md)，当前收口见 [CURRENT.md](CURRENT.md)）。
> 版本边界：`package.json` 为 `0.1.1` 开发态，SQLite 维持 **schema v13**，工作台备份维持 **v4**（兼容 v1–v3），`src/mobile/` 继续冻结；公开已发布的 `v0.1.0` 资产仅含 Windows（NSIS 安装包 / Portable / blockmap / latest.yml / SHA256SUMS），Linux 与 macOS 属 Stage R14 新增目标且**不在本阶段发布**。

## Linux x64 验收补充（已合入主线）

Linux x64 与 Windows 共享原有业务、持久化、安全和实窗门禁；新增 Linux 桌面集成（登录自启、托盘与外链打开）、干净用户启动、Linux 发行包（AppImage / deb、沙箱 AppRun、离线简体中文回退字体）、实际打包态回归与环境覆盖记录。Linux 版更新设置只在用户主动点击后查询官方 Release 记录并匹配本机发行格式（`amd64.deb` 或 `x86_64.AppImage`），不自动下载安装，也绝不误装 Windows 资产；未实测的发行版、GPU 与桌面环境明确列为限制。详见 [Linux 验收矩阵](../docs/linux-release.md)。

## 目标受众与产品第一原则

- **给谁看 / 给谁用**：面向中文及全球受众（中英双语 README），服务希望**零门槛免费刷全网实时热点、清爽精读事件脉络与正文、并按需借助 AI 做多角度深挖**的日常资讯读者、开发者、创作者与研究者。
- **Zero-AI First**：零注册、零登录、零 API Key 开箱即用。不依赖任何大模型即可完成实时热点拉取、本地同题聚合、**8 档分类（含独立「AI 圈」跨板块聚合 + 独立体育 + 顶部公司/主题快捷筛选）**、三层递进式站内阅读（纯净增强 / 富媒体卡片与热搜同事件关联全文报道 / 受控单实例 `WebContentsView` 原貌网页模式）+ 外部浏览器打开原文、**应用内免 Key 免费直译（多路降级）**、`Ctrl+K` 全库 FTS 检索与关键词屏蔽/关心词置顶、今日晨报与离线精读。AI 研判、趋势推演、模拟群体访谈与 AI 精译/摘要严格是按需触发的可选增强层。

## 锁定技术基线

- **100% Local-First + Electron 主进程单栈**：**TypeScript + `node:sqlite`（WAL）+ Electron `net.fetch`**，零 Python/uv 运行时依赖，零遥测，全量本地缓存与历史落盘本机，API Key 经 `safeStorage` 加密存储，兼容系统代理；`electron/release-config.ts` 已绑定 GitHub 更新通道 `https://github.com/Lucy77m/GlassNews`（默认 `Lucy77m/GlassNews` GitHub Releases，保留最高优先级 `GLASSNEWS_UPDATE_FEED_URL` 且打包态仅放行 loopback，支持 `GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 显式关闭，开发态停在 `dev` 不请求 GitHub API）。
- **方案 B `4+1` 信息架构**：左侧 `220/56px` 导航为信息主区（① **实时热点** · 默认首页、② **平台与频道** 报摊/精读双态、③ **GitHub 开源**、④ **关注与收藏**）＋细线分隔可选增强区（⑤ **AI 研判台**，含 `多方研判` / `趋势推演` / `预测复盘`）。底栏呈现实时网络模式与信源健康状态。
- **双网络模式**：先打稳 **`纯国内直连`**（默认）开箱 100% 可用，再叠加显式切换的 **`全球全源`**（自动点亮中外温差/双语对照）。默认源以实网只读探针锁表 [tests/fixtures/sources-probe.json](../tests/fixtures/sources-probe.json) 为准，不扩默认源池。
- **亮色现代编辑大报 × 物理液态玻璃**：4 套矿石纸面、`44px` 无边框融合顶栏、双栏视图统一 `65% / 35%` 纵向细线中轴；`liquid-glass` 仅作焦点控件，同视口活跃 `[data-glass-host] ≤ 8`，1440×900 与 1180×760 稳定后静止与非玻璃区移鼠 WebGL2 绘制 = 0。
- **MIT 协议开源保洁**：只整合 MIT / Apache-2.0 / ISC / BSD 等宽松协议底座（`@mozilla/readability`、`linkedom` 等），隔离 GPL/AGPL 源码与登录墙违规爬虫；应用内原貌网页使用 `persist:reader-web` 独立沙箱分区。
- **持久层**：SQLite **schema v13**，工作台备份 **v4**（兼容读取 v1–v3，绝不导出凭据、离线正文、会话或图片），应用版本 **`0.1.1`（开发态，暂不发布）**，保留全部既有 IPC 通道。`src/mobile/` 持续冻结。

## Stage R14 新增验收样板（`v0.1.1` 开发版）

在既有「零配置免费热点闭环」不退化的前提下，新增五条必须自动化可验证的能力底线：

1. **三端跨平台**：Windows NSIS/Portable 既有门禁全绿之外，Linux x64 提供 AppImage + deb（含沙箱 AppRun、离线简体中文回退字体与 OFL 许可），macOS 提供 dmg（`arm64` / `x64`）配置与原生应用菜单；CI 为 Windows + Linux + macOS 三端非发布态矩阵。
2. **单源智能路由与安全护栏**：每个信源可在 `auto / direct / proxy` 间选择（`SettingsV1.network.sourceProxyModes` 可选字段）；仅传输层故障单次容错切换，HTTP 401/403/404/429/5xx 与解析空结果不切换；回环与私网/局域网恒直连；诊断不改写已保存配置；公开热榜经 `expectedDomains` 白名单校验协议与主机并计数拦截。
3. **原貌网页滚屏双语对照翻译 + 静音**：`persist:reader-web` `WebContentsView` 内通过隔离世界脚本实现视口优先、滚屏增量、纯 `textContent` 插入、可一键还原的双语对照；默认复用免 Key 多路免费直译并支持切到已配置 AI 精译；按 `(engine, model, targetLang, textHash)` 复用缓存、在途去重、导航/还原以 generation 取消；媒体播放可一键静音。
4. **四语界面**：`zh-CN / en-US / ja-JP / ko-KR` 词典键集 100% 等价、`{placeholder}` 一致，可在设置热切并同步 `html lang`，全壳层/视图/设置/弹窗/通知/托盘/时间格式化均走四语；非中文界面处于「纯国内直连」仅展示可关闭切换引导条，不静默改网络模式；免费直译目标语言补全韩语 `ko`。
5. **双通道本地零 Key MCP + CLI + Agent Skill**：纯 TypeScript 零新增重型依赖；Stdio MCP 与 `glassnews` CLI 可离线直读本机 SQLite v13 与清洗正文/免费直译；桌面端可选回环 HTTP（默认关闭、仅 `127.0.0.1`、常量时间 Bearer Token、拒绝跨域 `Origin`）开放 4 Resources + 19 工具（12 只读 / 5 写门控 / 2 AI 门控）；Token 仅经 `safeStorage` 存 `credentials.enc`；出口硬脱敏；随仓 `skills/glassnews-assistant/` 文档与代码同步校验并打包。

## 核心验收样板（零配置桌面闭环）

在完全不配置 API Key、不手动填写 RSS 地址的前提下，冷启动桌面端自动从「纯国内直连」默认公开源拉取实时热点并落盘本地 SQLite，完整跑通：

- **实时热点（65% 头版专题精读 + 自适应多源对照 + 35% 实时流与一键真刷新）**；
- **平台与频道（报摊总览 → 35% 单源列表 + 65% 内置干净本地正文阅读器与外链原文）**；
- **GitHub 开源（零登录榜单/搜索/README/Releases）**、**关注与收藏（追踪变化、晨报、高亮批注、离线快照、笔记库）**；
- `Ctrl+K` 全库检索、关键词屏蔽/关心词置顶、柔和骨架屏与离线诚实空态；
- 按需进入「AI 研判台」可带着真实入库信源发起可选 BYOK/Ollama 研判、趋势推演与复盘（未配置密钥时明确引导而非阻塞看新闻）。

## 硬禁忌与反例清单

1. **禁止 AI 凌驾于免费实时热点之上**：严禁要求用户填写 API Key 或安装 Ollama 才能获取热点、分类、聚题或阅读正文；严禁把侧栏/主操作区做成以 AI 推演为主、看新闻为辅。
2. **禁止假开关、生产假数据与伪刷新**：前端不得展示后端未实现的平台开关；生产首次启动或拉取失败不得静默用写死 Mock 假新闻冒充实时热点，不得保留「模拟拉取更新」按钮。
3. **禁止 GPL/AGPL 源码污染、登录墙侵入式爬虫与沙箱凭据串用**：严禁拷入 `MiroFish`、`BettaFish`、`TrendRadar`、`Folo`、`RSSHub` 源码，严禁引入 `NanmiCoder/MediaCrawler` 或绕过微博/X 登录墙的爬虫；`WebContentsView` 必须 `sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`、`webSecurity: true` 且绑定 `persist:reader-web`，分区 Cookie 不得被后台采集器读取。
4. **禁止暗黑赛博风与暗黑模式**：v1 明确亮色现代编辑大报，不做黑底霓虹与主题切换。
5. **禁止滥用 WebGL 折射与不安全富文本注入**：滚动新闻卡/列表不得套大量 WebGL2 玻璃；外部图片必须经本地代理转发；本地正文只渲染受控结构化 `ArticleBlock[]`，严禁未清洗 HTML 注入。
6. **禁止无出处 AI 瞎编与隐私外传**：现实事实锚点必须绑定真实 `SourceItem` ID 与可点原文 URL；合成内容必须显式标记「模拟推演 · 非真实发言」；严禁强制登录、云端托管、遥测或未经触发外传密钥/本地数据；备份 v4 不得包含密钥、密码、Cookie、离线正文或图片。
7. **禁止放宽性能/行数门禁**：`[data-glass-host] ≤ 8`、双尺寸静止/移鼠 0 次 WebGL2 绘制、`plans/` 顶层严格 2 份、`src/mobile/` 零改动、核心大文件行数上限与 React Doctor 0 错误不可删减或放宽断言。
8. **禁止 R14 越界与本末倒置**：单源代理切换严禁对 HTTP 4xx/5xx 或空解析结果重试换通路，严禁改写用户已保存路由设置；双语翻译严禁放宽 `persist:reader-web` 沙箱、严禁 `innerHTML` 注入译文、严禁默认走付费 AI；Agent/MCP 严禁默认开启回环服务、严禁监听 `0.0.0.0`、严禁把 Token/密钥/Cookie 写进 `settings.json`、日志、备份 v4 或工具输出；严禁在 Stage R14 执行 `git push` / `git tag` / Release 发布，严禁写入本机私密路径，严禁改动未跟踪文件 `docs/assets/social-preview.miora`。
9. **R15 范围不进本阶段**：热点生命周期/扩散轨迹、暖炭黑墨夜间纸面、专业源包、规则引擎与多渠道 Webhook 仅登记排队，不在 R14 实现或留空壳开关。

## 验收底线（v0.1.1 开发态）

- **静态与单测**：`pnpm typecheck`、`pnpm test`、`pnpm build` 全绿；新增行为必须有自动化回归。
- **桌面实窗**：`verify:desktop`、`verify:r7`、`verify:r9`、`verify:r10`、`verify:r11` 顺序通过（实窗脚本不得并发），双尺寸五视图+推演活跃宿主 `≤ 8`、稳定后静止与非玻璃区移鼠绘制 = 0、无控制台/页面错误与横向溢出。
- **信源**：`pnpm probe:sources --json` 实网只读通过；调整默认源必须先探针后锁表。
- **代码健康**：`react-doctor@0.9.23` 活跃桌面端 0 错误；非错误风格告警不阻塞 `v0.1.1-dev`（转入后续跟踪）。
- **持久层 / 打包**：SQLite v13 迁移与备份 v4 兼容/恢复测试通过；Windows 隔离打包输出唯一产物至 `release/`（NSIS 每用户非提权 + Portable），打包态 `verify-r9-desktop --packaged`、`test:e2e` 与 `verify:r11:portable` 通过；Linux AppImage/deb 打包产物与资源校验通过；`pnpm verify:skill-sync` 通过、`pnpm package:skill` 产出 `release/glassnews-skill-0.1.1.zip`。
- **仓库卫生**：全仓 Markdown 相对链接 0 死链；`plans/` 顶层严格 2 份；`sweep-workbench.ps1` 0 告警；`git diff -- src/mobile/` 为空；不推远端、不建 Tag、不发布 Release、不在本机执行系统级 NSIS 安装；未跟踪文件 `docs/assets/social-preview.miora` 保持原样。
- **绝不算通过**：不配置 API Key 无法刷到实时热点或完整阅读；UI 出现空壳开关或生产假新闻；出现暗黑赛博风、整屏玻璃掉帧、不安全 HTML 注入或 GPL/AGPL 源码；`plans/` 顶层出现第 3 份文档；删减/放宽既有零绘制或宿主上限断言；MCP 回环服务默认开启或可被跨域网页访问；四语词典缺键或出现 `{placeholder}` 不一致。
