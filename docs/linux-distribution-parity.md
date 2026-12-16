# GlassNews v0.1.0 发行包能力对照

基线是 [公开 Windows v0.1.0 发行](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.0)，不改其版本、标签或发行附件。Linux 第三轮在独立 Linux 适配工作线上验证，已随 Stage R14 合入 `main`（开发态 `0.1.1`，未发布）。核对公开附件和运行实际安装器是两种不同的证据。

Linux 版的更新设置只在主动点击后查询官方发布记录，匹配本机发行格式（`amd64.deb` 或 `x86_64.AppImage`）；不自动下载安装，不安装任何 Windows 资产。没有相符的包时明确提示；无法获取可靠的发布元数据时明确报错，不能当成已是最新版。安装包可能未签名，发行页下载后仍需对照校验值。本地显式禁用开关和已有回环测试通道保持不变。

## Windows 实物核对

标签 `v0.1.0` 指向源码 `57e1bcc36114ccfcfae3ef803a47f17d5de4eb89`。从公开 Release 读取并重新下载所有五个附件；文件长度、Github Release API 的 SHA-256 与附件 `SHA256SUMS.txt` 逐一相符（清单自身用 API 的 SHA-256 核对），安装器的 SHA-512 另与 `latest.yml` 匹配。

| Windows 公开附件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| Setup x64 | 133,012,955 | `5a92d0a8af5836b7937b320a38f36f8f61c8ae8da599a99852b5f7346d4a1b08` |
| Portable x64 | 119,477,933 | `4b36bb665a72f6bb95e8846d9df390e5717dc80ca5972c618c3f46e5caa958c4` |

只用归档工具读取两份 NSIS 包，未运行 Windows 程序：内含相同的 x86-64 PE 应用、相同的 `app.asar`（`856ad46f7dec1c862a8e7cd2463797ada0c86f4d0ea6ec1ac5fec961d766c035`），都包含指向 `Lucy77m/GlassNews` 的 GitHub 更新配置。PE 文件的证书表为空。Setup 含 NSIS 卸载器，Portable 无卸载器。标签内五张 Windows 参考截图均是 1440×900，对应实时热点、频道、GitHub、正文与趋势推演；不是本轮重跑的截图。以下 Windows 安装/自启行为依据公开文档与标签配置，不冒充实测。

| 体验 | Windows Setup / Portable | Linux .deb / AppImage |
| --- | --- | --- |
| 安装与卸载 | 每用户交互安装、桌面和开始菜单快捷方式，卸载保留数据 / 不安装、删除 EXE 即可 | `apt install ./GlassNews-0.1.0-amd64.deb` 安装全局桌面入口；应用始终普通用户运行，卸载保留数据 / 不安装；给 AppImage 加执行权限，优先 FUSE，缺 FUSE 可显式解包运行 |
| 菜单与自启 | 开始菜单、设置写入自启 / 不支持自启 | GTK/XDG 应用菜单、自启可见或隐藏 / 不改系统菜单与自启，避免固定到临时挂载路径 |
| 托盘、最小化、快捕 | Windows Shell、通知区域和快捷键 | .deb 在真实 Xfce 托盘、通知、GTK 启动器、Ctrl+Shift+G 和密钥环有实物证据；其他桌面服务不等同于 Windows。Wayland 基础启动已验，尚不能据此承诺所有桌面快捷键。 |
| 发行更新 | Setup 通过 `latest.yml` 检查、下载、重启安装；Portable 只检查 | 两种格式从应用内手动检查各自 Linux x64 资产；检查仅查元数据，不下载、不安装，用户手动核对校验值与替换/重装。当前 Windows-only 发布不会显示为 Linux 可更新。 |
| 签名与沙箱 | 公开 EXE 未签名，SHA-256 用于确认文件一致；Setup 更新元数据提供 SHA-512 | 本地候选未做签名；须核对 SHA-256，默认不放宽 Chromium 沙箱。仓库未发布 Linux 自动安装或签名更新渠道。 |
| 私人数据与迁移 | 系统账户保存配置，凭据用系统加密；包名“Portable”不保证数据在 EXE 中 | 仍保留本机配置，凭据要求可用系统密钥环；两个格式共享相同应用内容与路径约定。工作台备份 v4 迁移不含凭据、Cookie 或离线快照。 |
| 界面与字体 | 标签截图为 1440×900、四张主视图/阅读与 AI 推演参考；实际渲染取决于系统字体与 GPU | Linux 需分别验证同尺寸样式、实际中文 glyph、紧凑屏、键盘和滚动；软件回退不能证明硬件 WebGL2 性能对齐。 |
| 不在本轮覆盖内 | 未运行 Windows 安装器，不声称 Windows 10/11 新行为回归通过 | 未在所有 Linux 发行版、GNOME/KDE 或硬件上实测；不改变主分支和公开 Windows 发布。 |
