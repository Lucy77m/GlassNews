<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-banner-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/hero-banner-light.svg">
  <img alt="GlassNews" src="docs/assets/hero-banner-light.svg">
</picture>

<h1>把全网热点揉成一份清爽桌面大报</h1>

把实时热榜、RSS 和 GitHub 动态聚成一份报纸。同一件事的多家报道放在一起，<br>读干净正文、双语对照、划线批注，再收进自己的资料库。需要深挖时，再接上你的 AI 模型或 MCP Agent。

**《信息 Is All You Need》**

[![最新版本](https://img.shields.io/badge/release-v0.2.0-2B61CC)](https://github.com/Lucy77m/GlassNews/releases/tag/v0.2.0)
[![支持平台](https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-Android%20companion-4A5568)](#download)
[![许可](https://img.shields.io/badge/license-MIT-2F6B4F)](LICENSE)
[![Stars](https://img.shields.io/github/stars/Lucy77m/GlassNews?style=flat&color=9A6B1F)](https://github.com/Lucy77m/GlassNews/stargazers)

[English](README.en.md) · [核心亮点](#features) · [立即下载](#download) · [界面预览](#shots) · [剪藏与 MCP](#connect) · [从源码运行](#dev)

</div>

![GlassNews 头版：左侧实时热点，右侧今天要闻](docs/assets/screenshot-realtime.png)

免注册，打开就能读。订阅、收藏、批注和资料库默认存在你的电脑里。

<a id="features" name="features"></a>
## 核心亮点

### 一屏看懂今天的大事

热榜和订阅自动按事件归拢。打开一个话题，就能看到谁先报道、怎样传开、各家标题和数字有什么不同，以及哪一类来源还没有跟进。

![专题页：七家来源的报道与传播路线](docs/assets/screenshot-topic.png)

### 像读报纸一样读正文

网页去掉广告和杂讯，留下干净正文，也能一键切回原貌网页。外文可以逐段对照免费直译。网页剪藏、PDF 和 `.eml` 邮件也能用同一个阅读器打开。

### 十套纸面，亮暗都舒服

默认是亮色大报，另有暖炭黑墨、藏青象牙、富士晨光等纸面。界面支持简体中文、英语、日语和韩语，也支持全键盘操作、减少动态效果和高对比度。

### 追项目，做笔记，找得回来

在应用里看 GitHub Trending、README 和 Releases。划线、批注、选题单、本地文档都进同一个资料库，`Ctrl+K` 能搜到，并直接跳到命中的那一句。

### 想深入时，再接 AI

看新闻不需要模型。需要多方研判、精译或趋势推演时，接入自己的大模型服务或本机 Ollama，由你手动启动。模拟内容会明确标注。

### 数据留在自己手里

资料默认保存在本机，可以备份，也可以通过文件夹、WebDAV 或局域网与其他设备同步。应用不含遥测。刷新来源和翻译需要联网，详见[隐私边界](SECURITY.md)。

<a id="download" name="download"></a>
## 下载 v0.2.0

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| **Windows x64** | [GlassNews-Setup-0.2.0-x64.exe](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/GlassNews-Setup-0.2.0-x64.exe) | 安装版，推荐 |
| Windows x64 | [GlassNews-Portable-0.2.0-x64.exe](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/GlassNews-Portable-0.2.0-x64.exe) | 便携版，免安装 |
| **macOS** | [GlassNews-0.2.0-arm64.dmg](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/GlassNews-0.2.0-arm64.dmg) | Apple 芯片 |
| macOS | [GlassNews-0.2.0-x64.dmg](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/GlassNews-0.2.0-x64.dmg) | Intel |
| **Linux x64** | [GlassNews-0.2.0-x86_64.AppImage](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/GlassNews-0.2.0-x86_64.AppImage) | AppImage |
| Linux x64 | [GlassNews-0.2.0-amd64.deb](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/GlassNews-0.2.0-amd64.deb) | Debian / Ubuntu |
| **浏览器剪藏** | [glassnews-clipper-chromium-0.2.0.zip](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/glassnews-clipper-chromium-0.2.0.zip) | Chrome、Edge、Brave 等 |
| 浏览器剪藏 | [glassnews-clipper-firefox-0.2.0.zip](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/glassnews-clipper-firefox-0.2.0.zip) | Firefox |
| Agent Skill | [glassnews-skill-0.2.0.zip](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/glassnews-skill-0.2.0.zip) | 给 AI Agent 的使用说明 |
| Android | [GlassNews-0.1.1-android.apk](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.1/GlassNews-0.1.1-android.apk) | 伴侣端，沿用 v0.1.1 |

> [!NOTE]
> 安装包没有做开发者签名，Windows 和 macOS 首次打开可能会拦截。请只从 [官方 Release](https://github.com/Lucy77m/GlassNews/releases/tag/v0.2.0) 下载，并先核对 SHA-256。

<details>
<summary><b>核对文件与各平台说明</b></summary>

从同一个 Release 下载 [SHA256SUMS.txt](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/SHA256SUMS.txt)，与**同名那一行**比对。不一致就不要运行。校验只能确认文件完整，不等于发布者签名。

```powershell
Get-FileHash .\GlassNews-Setup-0.2.0-x64.exe -Algorithm SHA256
```

```bash
sha256sum ./GlassNews-0.2.0-x86_64.AppImage
shasum -a 256 ./GlassNews-0.2.0-arm64.dmg
```

- **Windows**：SmartScreen 可能提示未知发布者。安装版可以检查并下载更新，由你确认后安装；便携版只提示，需要手动换文件。
- **macOS**：未做 Developer ID 签名和公证，Gatekeeper 可能阻止启动。移除隔离标记不会补上签名，请先核对来源与摘要。
- **Linux**：请用普通用户运行，并保留 Chromium 沙箱。更新需要手动替换，见 [Linux 说明](docs/linux-release.md)。
- **Android**：本次没有改动，继续使用 `v0.1.1` 签名 APK，最低支持 Android 8.0。请核对 [v0.1.1 的校验清单](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.1/SHA256SUMS.txt)。功能范围与桌面版不同。
- `latest.yml` 和 `.blockmap` 供 Windows 更新使用，不用下载。

</details>

<details>
<summary><b>从 v0.1.x 升级</b></summary>

1. 先在旧版里导出一份备份。
2. 安装或打开 v0.2.0，资料库会自动升级到 SQLite v25。升级前会另存一份 `pre-v25` 快照。
3. 收藏、高亮、笔记、关注、订阅、选题单和普通设置都会保留。

升级后请不要再用旧版本打开同一个资料库。完整变化见 [CHANGELOG](CHANGELOG.md)，升级验证结果见 [R44 验收记录](docs/design/r44/acceptance.md)。

</details>

<a id="shots" name="shots"></a>
## 界面预览

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screenshot-reader.png" alt="外文双语对照、划线与批注"><br><sub>外文双语对照、划线与批注</sub></td>
    <td width="50%"><img src="docs/assets/screenshot-charcoal.png" alt="暖炭黑墨，适合夜里读"><br><sub>暖炭黑墨，适合夜里读</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screenshot-channels.png" alt="报摊：每个来源一张卡，一眼扫完"><br><sub>报摊：每个来源一张卡，一眼扫完</sub></td>
    <td width="50%"><img src="docs/assets/screenshot-github.png" alt="GitHub 热榜与站内 README"><br><sub>GitHub 热榜与站内 README</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screenshot-workbench.png" alt="选题单：把报道、摘录和笔记放在一起"><br><sub>选题单：把报道、摘录和笔记放在一起</sub></td>
    <td width="50%"><img src="docs/assets/screenshot-swarm.png" alt="可选的趋势推演，结果标明为模拟"><br><sub>可选的趋势推演，结果标明为模拟</sub></td>
  </tr>
</table>

<details>
<summary><b>Android 伴侣端</b></summary>

<img src="docs/assets/screenshot-mobile.png" alt="Android 伴侣端的离线收藏" width="320">

</details>

<sub>桌面图拍自 v0.2.0 的真实窗口。图中的新闻、机构、人物、数字和 GitHub 仓库都是虚构的演示数据，来源名称只用于展示字标，与真实报道无关。Android 图拍自 v0.1.1 模拟器。</sub>

<a id="connect" name="connect"></a>
## 接上浏览器和 AI Agent

### 浏览器剪藏，约 30 秒装好

1. 下载并解压 Chromium 版 ZIP，打开 `chrome://extensions`，开启开发者模式。
2. 点「加载已解压的扩展程序」，选择解压后的文件夹，并保留这个文件夹。
3. 选中一段文字，按 `Ctrl+Shift+Y`，在 GlassNews 里确认后收下。

Firefox 请打开 `about:debugging#/runtime/this-firefox`，用「临时载入附加组件」选择 ZIP，重启浏览器后要重新载入。

| 权限 | 用来做什么 |
| --- | --- |
| `activeTab` | 只在你点击扩展、右键或按快捷键时读取当前页 |
| `contextMenus` | 在右键菜单里添加剪藏入口 |
| `scripting` | 从当前页取出选中文字或正文 |
| `storage` | 保存扩展自己的设置和配对口令 |

扩展不读 Cookie，也不在后台浏览。更多说明见[扩展文档](extensions/glassnews-clipper/README.md)。

### MCP 与命令行

1. 打开「设置 → 效率与连接 → 高级自动化与外部集成」，启用本地回环端点。
2. 选择 Claude Desktop、Cursor、Codex 或 OpenClaw，复制带令牌的配置。Claude Desktop 还需要安装 Node.js。
3. 粘贴到对应客户端并重启，保持 GlassNews 运行，就能问：“今天有哪些事被多家媒体同时报道？”

共有 51 个工具、9 个资源和 7 个提示词。读取类工具可以直接使用；写入、推送和模型调用默认关闭，需要你分别允许。工具清单见 [Agent Skill](skills/glassnews-assistant/SKILL.md)。`glassnews` 命令行不随安装包提供，需要[从源码构建](#dev)，再运行 `node out/cli/glassnews.mjs`。

<a id="architecture" name="architecture"></a>
## 技术架构

```mermaid
flowchart LR
  Sources["公开热榜 · RSS · GitHub · 公开评论"] --> Desktop["Electron 主进程<br/>抓取、归拢、正文提取"]
  Clip["浏览器剪藏 · PDF · 邮件"] --> Desktop
  Desktop <--> DB["本机 SQLite · schema v25"]
  Desktop --> UI["React 界面"]
  DB --> Tools["CLI · MCP · Agent Skill"]
  DB <-->|"由你发起的备份、同步、传输"| Other["其他电脑 · Android"]
```

默认启用 30 个国内来源，切换到全球模式后共 59 个。另有 11 套默认关闭的专业源包、95 条精选报刊目录和 12 路只读公开评论。这些数字有重叠，来源可用性也会变化。

<a id="dev" name="dev"></a>
## 从源码运行

需要 Node.js 24 和 pnpm 11（CI 固定 `11.2.2`）。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

测试、打包与代码约定见[贡献指南](CONTRIBUTING.md)。

<a id="faq" name="faq"></a>
## 常见问题

**免费直译是离线的吗？** 不是。待译文字会发给翻译服务。可以在设置里关闭自动翻译；读过的内容会存在本机，断网也能看。

**没有 AI 模型能用吗？** 能。热点、正文、搜索、批注、直译和剪藏都不需要模型。

**能看登录后才能看的内容吗？** GlassNews 只抓取公开内容，不会绕过登录墙。你可以用剪藏扩展，保存自己正在看的网页。

**Android 会在后台访问局域网吗？** 不会。只有你主动发起局域网配对或连接私有 WebDAV 时，系统才会询问权限。

<a id="roadmap" name="roadmap"></a>
## 路线与反馈

看看[路线图](docs/roadmap.md)和[变更记录](CHANGELOG.md)。遇到问题或有想法，欢迎到 [Issues](https://github.com/Lucy77m/GlassNews/issues) 告诉我们，请不要上传个人数据库或密钥。安全问题请按[安全政策](SECURITY.md)私下报告。

GlassNews 使用 [MIT 许可](LICENSE)。
