# GlassNews Linux x64 适配与验收

## 当前版本：v0.2.0（Linux x86_64，待发布）

从同一 [v0.2.0 Release](https://github.com/Lucy77m/GlassNews/releases/tag/v0.2.0) 下载 [AppImage](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/GlassNews-0.2.0-x86_64.AppImage) 或 [Debian/Ubuntu .deb](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/GlassNews-0.2.0-amd64.deb)，按 [SHA256SUMS.txt](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/SHA256SUMS.txt) 核对所下载的同名文件。没有 Linux ARM64 包；v0.2.0 的 Linux 包要在发布前由 CI 构建并实跑，目前是 NOT_RUN；上一版的结果见 [R32 验收](design/r32/acceptance.md)。

- Debian/Ubuntu：核对后可运行 `sudo apt install ./GlassNews-0.2.0-amd64.deb`，再以普通用户打开应用。
- AppImage：核对后 `chmod +x ./GlassNews-0.2.0-x86_64.AppImage`，以普通用户启动。缺 FUSE 可使用 `APPIMAGE_EXTRACT_AND_RUN=1 ./GlassNews-0.2.0-x86_64.AppImage`；不要以 root 启动应用，也不要关闭 Chromium 沙箱。
- 更新由你主动检查和手动替换相同格式的包，不会自动安装。以下早期试用记录不构成 v0.2.0 对未测硬件或桌面环境的承诺。

## 早期 Linux v0.1.0 适配历史

此后的历史包名和命令仅用于对应旧提交。第二轮的安装包、改动和范围见 [Linux x64 第二轮打磨与对照验收](archive/linux-parity-r2.md)。

对照：Windows v0.1.0（Git 标签 `v0.1.0`）。不改动已发布的安装包、更新源或主分支，不部署，不推送。Linux x64 先验证 Debian 系及独立发行包；未实测的环境不列为已支持。

| 门禁 | 应收证据 | 当前状态 |
| --- | --- | --- |
| 源码和原有逻辑 | 冻结依赖、类型检查、单测、构建、现有桌面门禁 | 类型检查、59 文件 / 484 用例与 Linux 构建通过；旧实窗矩阵尚未全跑 |
| Linux 桌面 | 普通用户启动、窗口与关闭/唤回、快捷键、托盘及自启能力说明 | Debian 13.8 实装 .deb、FUSE 原样启动 AppImage，各 7/7 离线实窗，无渲染进程或主进程 IPC 异常。普通用户保留 Chromium 沙箱。两包另做首次刷新尚在进行时关窗，正常退出、释放文件描述符且数据库检查通过；.deb 另测 XDG 自启。 |
| 零 AI 主流程 | 热点取数、清洁正文、搜索、快捕和收藏 | 云端独立探针 56/56 已启用通过；总计 88/89，未启用 NYT World 本次返回 403。Linux 实窗离线完成快捕 → 搜索 → 缓存正文 → 收藏；联网冷启动仍未核实 |
| 本地数据 | SQLite v13，备份 v4，关闭重开及还原，凭据不随备份外流 | 两包均验证 v12 → v13、全文索引、收藏、缓存正文、备份 v4 导出与新档还原、SQLite 完整性和外键；.deb 卸载保留用户数据库。 |
| 发行包 | Linux x64 可安装包与独立包，实际启动和校验和 | .deb、AppImage 和解包应用已构建；内容、桌面入口、SQLite FTS5 及 SHA-256 均通过 |
| 安全与回归 | 浏览器隔离、无生产假数据、软件密码库不降级、Windows 更新通道不变 | 单测与 Linux 退化处理通过；Windows 未重新打包发布 |

测试样文通过 SQLite v12 测试夹具带入，不在生产包中。实际卸载时系统的 update-alternatives 报移除已失效目标的提示，退出码为 0；已确认桌面入口、二进制链接与包记录清除，用户数据库保留。虚拟机提供 CPU 渲染，WebGL2 被 Chromium 禁用，不能用回退界面的结果证明硬件 WebGL2 性能。

### 对照产物

Linux 适配提交 `6ba34e3`，本批二进制对应修复提交 `403c9c8`。第一轮实窗虽然通过 UI 断言，但日志抓到一次恢复/退出时，未完成的正文请求试图写已关闭的 SQLite。普通启动后快速退出还抓到后台 RSS 同步的同类问题，并确认离线图片保存走的是相同生命周期。修复后旧任务在关闭或恢复工作台时取消，不重开数据库、不写新档的缓存与索引。新增 11 个回归用例，实窗监控也会因主进程 IPC 异常而失败。已公开的 Windows 标签与 GitHub 更新通道未动。

| Linux x64 产物 | 字节 | SHA-256 |
| --- | ---: | --- |
| `GlassNews-0.1.0-amd64.deb` | 112723160 | `e102f16ca772aca1340f74aa8b5a2c3d5eb7c11e6974eb45fa23283697cd888e` |
| `GlassNews-0.1.0-x86_64.AppImage` | 131262285 | `6de4e198008370a7d957533cf26a514eb7632249958e1a7c28b5e4a1d4453cc8` |

## 本地构建与运行

建议在 Linux x86-64 的正常桌面会话里，用 Node 24 和 pnpm 11：

```bash
pnpm install --frozen-lockfile
pnpm exec install-electron
pnpm typecheck
pnpm test
pnpm package:linux
(cd release && sha256sum -c SHA256SUMS-linux.txt)
```

- `.deb` 适用于 Debian 系测试机：`sudo apt install ./release/GlassNews-0.1.0-amd64.deb`，再从应用菜单打开。建议在测试机或虚拟机安装，不要在已有用户配置的环境上跑验收。
- AppImage 不要求安装应用：给产物添加执行权限后从普通用户桌面运行。若发行版缺 FUSE，可用 `APPIMAGE_EXTRACT_AND_RUN=1 ./release/GlassNews-0.1.0-x86_64.AppImage` 解包启动；环境变量也会传给应用发起的重启，并不会关闭 Chromium 沙箱。遇到系统沙箱限制优先用发行版适配的安装包，**不要以 root 运行、添加 `--no-sandbox` 或关闭系统安全机制**。
- 第三轮起，两包均内置 Noto Sans SC Variable 中文回退字体，可离线显示，不要求安装整套系统 CJK 字体。发行版的 Noto CJK 字体可补充其他字形及正文衬线。内置字体的 OFL 许可证随包提供。
- 第三轮起，“检查更新”仅手动查看同一格式的官方 Linux x64 发布，不自动下载或安装。没有可用元数据时会说明失败；不会读取 Windows 更新包。AppImage 不写自启动项；是否展示托盘、桌面通知、全局快捷键由本机桌面服务决定。没有系统密钥环时，仍可免费阅读和使用免密钥功能，但不会落盘明文模型密钥。
- AppImage 表示可单文件运行，不表示把数据库写回 AppImage 文件。迁移工作台使用应用内导出/导入；备份有意排除密钥、Cookie 和离线正文。

`pnpm verify:linux:resources` 会运行**本地刚构建的** AppImage 来解包核验；不要对来源不明的下载运行此脚本。

## 复验

使用普通用户、空的测试配置，先运行静态和单测门禁，再顺序跑实窗回归；不要并发打开会争抢焦点的脚本。验收应分别记录默认真实信源与测试数据结果。

```bash
xvfb-run -a -s '-screen 0 1600x1000x24' pnpm verify:linux --offline
# 用空配置复验首次刷新尚未结束时退出
xvfb-run -a -s '-screen 0 1600x1000x24' pnpm verify:linux --offline --quick-close
# 有可用真实新闻源的桌面环境再跑联网门禁
xvfb-run -a -s '-screen 0 1600x1000x24' pnpm verify:linux
```

双尺寸可选门禁：`xvfb-run -a -s '-screen 0 1600x1000x24' node scripts/archive/verify-linux-visual.mjs --screenshots`。Linux .deb 安装目录在 1440×900、1180×760 的实时热点、频道、GitHub、收藏与 AI 研判首屏（未运行模型）共 10 次检查均通过，整页横向溢出为 0，活跃玻璃宿主最多 6 个；WebGL2 在本虚拟机不可用，回退界面正常，未把它记作硬件性能通过。

AppImage 还通过了无 FUSE 环境变量模式的解包启动，应用发起重启后实际观察到新 AppImage 进程和窗口；重启后调试连接未建立，未计为完整交互验收。

另外用 Weston 14.0.2 的纯 Wayland 会话启动同一 .deb（无 X11、应用默认参数），验证真实 Wayland 协议、渲染沙箱、离线空态、SQLite v13 完整性、Ctrl+K 与关闭退出 0。这个基础验证不代替 GNOME/KDE 的真实桌面托盘、密钥环或长时间实测。

## 早期适配当时尚未覆盖的环境

- 在目标 Linux 桌面的真实网络上，从空档验证默认热榜、手动刷新、正文和原文跳转。独立信源探针不能代替这一步。
- 在实际 GNOME/KDE、目标显卡与正常密钥环环境验证窗口、托盘、自启、快捷键及 WebGL2 稳定后零空转绘制。
- 如需正式发布单独的 Linux 预览版，单独确认标签和发布流程，不替换现有 Windows Release、`latest.yml` 或 Windows 下载入口。Linux 目前走手动更新。
