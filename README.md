<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-banner-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/hero-banner-light.svg">
  <img alt="GlassNews" src="docs/assets/hero-banner-light.svg">
</picture>

<h1>《信息 Is All You Need》</h1>

一份给新闻读者的本地大报。看今天在发生什么，也读清楚它为什么重要。

**Zero-AI First · 100% Local-First · [MIT](LICENSE)**

[English](README.en.md) · [为什么](#why) · [下载安装](#download) · [界面预览](#shots) · [4+1 玩法](#features) · [架构](#architecture) · [源码构建](#dev) · [常见问题](#faq) · [路线与反馈](#roadmap)

</div>

<a id="why" name="why"></a>
## 为什么做 GlassNews？

打开十个热榜，不如把同一件事放在一起读。GlassNews 把公开热榜和 RSS 拉到本机，按话题整理好。你从头版打开一条报道，读完干净正文，留下批注或收藏，下次还能搜回来。

看新闻不需要注册、登录或填模型 Key。默认是亮色报纸，也可以切换到**暖炭黑墨**。阅读库默认留在本机。刷新和免费直译会联网；工作台同步与自配模型要由你启用。

<a id="download" name="download"></a>
## 下载 v0.1.2

> [!IMPORTANT]
> **v0.1.2（桌面版）已发布。** 选择下表对应平台的文件，并用同一 [v0.1.2 Release](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.2) 的校验清单核对 SHA-256。本版为桌面端体验更新，**Android 伴侣端无改动，继续使用 [v0.1.1 签名 APK](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.1)**。较早的 [v0.1.0](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.0) 仍仅提供 Windows x64 版。

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| Windows x64 | [GlassNews-Setup-0.1.2-x64.exe](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/GlassNews-Setup-0.1.2-x64.exe) | 安装版，适合日常使用 |
| Windows x64 | [GlassNews-Portable-0.1.2-x64.exe](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/GlassNews-Portable-0.1.2-x64.exe) | 便携版，无需安装 |
| Linux x64 | [GlassNews-0.1.2-x86_64.AppImage](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/GlassNews-0.1.2-x86_64.AppImage) | AppImage |
| Linux x64 | [GlassNews-0.1.2-amd64.deb](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/GlassNews-0.1.2-amd64.deb) | Debian / Ubuntu 安装包 |
| macOS | [GlassNews-0.1.2-arm64.dmg](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/GlassNews-0.1.2-arm64.dmg) | Apple Silicon（ARM64） |
| macOS | [GlassNews-0.1.2-x64.dmg](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/GlassNews-0.1.2-x64.dmg) | Intel（x86_64） |
| Agent Skill | [glassnews-skill-0.1.2.zip](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/glassnews-skill-0.1.2.zip) | 可选的 Agent 接入说明与工具索引 |
| Android（沿用 v0.1.1） | [GlassNews-0.1.1-android.apk](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.1/GlassNews-0.1.1-android.apk) | 维护者签名的 APK（本版未改动） |

- **Windows：**安装版可手动下载更新，再由你确认安装；便携版只检查和提示，需要手动换文件。发行包未做代码签名，SmartScreen 可能提示。请只从官方 Release 下载，摘要不符就不要运行。
- **Linux：**以普通用户运行并保留 Chromium 沙箱。更新检查由你发起，选本机对应格式手动替换，不自动安装。见 [Linux 说明](docs/linux-release.md)。
- **macOS：**DMG 未做 Developer ID 签名及公证，Gatekeeper 可能阻止启动。`xattr -dr com.apple.quarantine` 会移除隔离标记，不能补上签名或公证；不要把它当成默认安装步骤。请先核对来源与摘要。
- **Android：**伴侣端继续使用 `v0.1.1`（版本号 `102`，最低 API 26），请核对 [v0.1.1 SHA256SUMS.txt](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.1/SHA256SUMS.txt)。调试包和模拟器预览不是签名发行包，也不代表每台实体设备已测。可以看热点、管理订阅、离线阅读已保存内容和听读；桌面端与伴侣端的功能范围不同。

> [!TIP]
> 从同一 Release 下载 [SHA256SUMS.txt](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/SHA256SUMS.txt)，把文件的 SHA-256 与**同名那一行**比对。它验证文件完整性，不等于发布者签名。例如：

```powershell
Get-FileHash .\GlassNews-Setup-0.1.2-x64.exe -Algorithm SHA256
```

```bash
sha256sum ./GlassNews-0.1.2-x86_64.AppImage
shasum -a 256 ./GlassNews-0.1.2-arm64.dmg
```

`latest.yml` 和 `GlassNews-Setup-0.1.2-x64.exe.blockmap` 供 Windows 更新通道使用，不用手动安装；`latest.yml` 的 SHA-512 用于验证安装包内容。

**从 Windows v0.1.0 / v0.1.1 升级：**先导出备份，再在原配置上启动新版。SQLite 迁移从 v13/v23 升级至 v24，迁移前会留快照，Backup 仍为 v4。升级验证使用隔离样本，检查收藏、高亮、笔记、关注、订阅和非凭据设置是否保留；结果见[R32 验收账本](docs/design/r32/acceptance.md)。不要拿旧程序直接打开已升级的库。

<a id="shots" name="shots"></a>
## 界面预览

| 场景 | 预览 |
| --- | --- |
| 浅色纸面的 65/35 头版与实时流（编读演示） | ![浅色纸面的 65/35 头版与实时流（编读演示）](docs/assets/screenshot-realtime.png) |
| 精选目录、订阅与加入文件夹 | ![精选目录、订阅与加入文件夹](docs/assets/screenshot-channels.png) |
| 多标签、正文尾部、直译完成提示与公开评论 | ![多标签、正文尾部、直译完成提示与公开评论](docs/assets/screenshot-reader.png) |
| GitHub Trending 与站内 README | ![GitHub Trending 与站内 README](docs/assets/screenshot-github.png) |
| 可选的趋势推演与分叉（本机回环演示） | ![可选的趋势推演与分叉（本机回环演示）](docs/assets/screenshot-swarm.png) |
| 暖炭黑墨夜间纸面（编读演示） | ![暖炭黑墨夜间纸面（编读演示）](docs/assets/screenshot-charcoal.png) |
| 选题单工作台（本地演示素材） | ![选题单工作台（本地演示素材）](docs/assets/screenshot-workbench.png) |
| Android 伴侣端的离线收藏（模拟器） | ![Android 伴侣端的离线收藏（模拟器）](docs/assets/screenshot-mobile.png) |

桌面图来自打包的 Windows v0.1.1，头版和暖炭黑墨使用同一组本地合成新闻作演示。精读样本为 [SQLite 官方正文](https://sqlite.org/testing.html) 与 [Hacker News 公开讨论](https://news.ycombinator.com/item?id=38963383)；图中是文章尾部、免 Key 直译完成提示和一条实时取得的公开评论。选题单是工作台图，风声观察与爆发榜是另两场景。Swarm 是本机回环演示，未调用联网模型，不是真实发言或实际舆情。

移动图来自离线的 Android 17（API 37）AOSP 模拟器，实装 Debug APK 后在真实收藏页显示 4 条导入的合成收藏。不是签名发行包、实体设备或联网验收。

<a id="features" name="features"></a>
## 桌面 4+1：先读新闻，再选工具

| 视图 | 能做什么 |
| --- | --- |
| **实时热点** | 在 65/35 双栏里看头版和实时流。把同一事件的报道放在一起，核对原文、扩散时间与重要变化。 |
| **平台与频道** | 在报摊逛目录、订阅 RSS，再用文件夹整理。开多个阅读标签，读提取到本机的正文，按需拉取公开评论或使用免 Key 直译。 |
| **GitHub 开源** | 无需登录就能看 Trending、读 README、查 Releases。收藏和追踪留在本地；GitHub 服务的限流仍然适用。 |
| **关注与收藏** | `Ctrl+K` 搜正文和收藏，用选题单整理证据与出处；从实时热点打开风声与传闻观察室、24h 爆发榜，补查来源。 |
| **可选 AI 研判台** | 自配模型后，手动启动多方研判、AI 精译或 Swarm 分叉推演。模拟内容明确标注，不替代事实核验或预测结果。 |

- **双网络模式：**纯国内直连默认 27 个源；切换全球全源后默认共 56 个。244 个探针条目、11 套默认关闭的专业源包、99 条精选目录不是三个可相加的数字；公开源的可用性会变。12 路评论只读接入，需登录的内容不会绕过。
- **阅读和整理：**保存时可做高亮批注或离线快照。简体中文、英语、日语、韩语四种界面语言，支持键盘操作、焦点提示、减少动态效果和高对比度。
- **本地资料：**提供导出备份、文件夹或 WebDAV 同步，以及 Android 与桌面间的按需局域网传输。异常退出时检查数据库，必要时使用恢复或安全模式。除非你主动导出、传输或同步，阅读库默认留在设备上。
- **给 Agent 的接口：**桌面 MCP 提供 51 个工具、9 个资源、7 个提示词；CLI 与 [Agent Skill](skills/glassnews-assistant/SKILL.md) 入口另有说明。HTTP 回环默认关闭，写入、推送和模型调用各有门控。

<a id="architecture" name="architecture"></a>
## 架构

```mermaid
flowchart LR
  Sources["公开热榜 · RSS · 公开评论"] --> Desktop["Electron 主进程 · 受控网络"]
  Desktop <--> DB["本机 SQLite WAL · schema v24"]
  Desktop --> UI["React · 65/35 编辑大报"]
  DB --> Tools["CLI · MCP · 可选 Agent Skill"]
  DB <-->|"用户选择的备份 / 传输 / 同步"| Phone["Android · Capacitor · 本地存储"]
```

<a id="dev" name="dev"></a>
## 从源码运行

推荐用 Node.js 24 和 pnpm 11（CI 固定 `11.2.2`）。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm typecheck` 和 `pnpm test` 用于本地验证；Electron 真实窗口测试须串行。Android 源码入口、各平台打包以及许可检查见 [贡献指南](CONTRIBUTING.md)。

<a id="faq" name="faq"></a>
## 常见问题

**免 Key 直译是不是完全离线？** 不是。默认会为可见标题和打开的文章联网请求免费直译，将待译文本发给翻译服务；你可以在设置中关闭自动直译。刷新公开源同样要联网，已落盘的内容仍可在本地读。

**Android 会在后台索取局域网权限吗？** 不会。清单声明 7 项权限：`INTERNET`、`ACCESS_NETWORK_STATE`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`、`RECEIVE_BOOT_COMPLETED`、`ACCESS_LOCAL_NETWORK`。最后一项只在你主动发起前台局域网配对或私有 WebDAV、且系统要求时申请。Android 手动检查更新，不会自动下载或安装 APK。

<a id="roadmap" name="roadmap"></a>
## 路线与反馈

见 [变更记录](CHANGELOG.md)、[验收账本](docs/design/r28/acceptance.md) 与 [签名和分发边界](docs/CODE_SIGNING.md)。欢迎在 [Issues](https://github.com/Lucy77m/GlassNews/issues) 分享阅读体验，不要上传个人数据库或密钥。安全问题请按 [安全政策](SECURITY.md) 私下报告。
