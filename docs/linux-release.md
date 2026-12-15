# GlassNews Linux x64 适配与验收

对照：Windows v0.1.0（Git 标签 `v0.1.0`）。不改动已发布的安装包、更新源或主分支，不部署，不推送。Linux x64 先验证 Debian 系及独立发行包；未实测的环境不列为已支持。

| 门禁 | 应收证据 | 当前状态 |
| --- | --- | --- |
| 源码和原有逻辑 | 冻结依赖、类型检查、单测、构建、现有桌面门禁 | 待实测 |
| Linux 桌面 | 普通用户启动、窗口与关闭/唤回、快捷键、托盘及自启能力说明 | 待实测 |
| 零 AI 主流程 | 热点取数、清洁正文、搜索、快捕和收藏 | 待实测 |
| 本地数据 | SQLite v13，备份 v4，关闭重开及还原，凭据不随备份外流 | 待实测 |
| 发行包 | Linux x64 可安装包与独立包，实际启动和校验和 | 待实测 |
| 安全与回归 | 浏览器隔离、无生产假数据、软件密码库不降级、Windows 更新通道不变 | 待实测 |

静态验证不代替已打包应用的启动，测试源不代替默认真实信源验证。宿主网络、FUSE、桌面服务或打包工具不可用时，记录实际报错与未覆盖范围。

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
- AppImage 使用系统字体补足中文；如果出现方框，请从发行版的软件源安装 Noto CJK 字体。
- Linux 首版不会自动读取 Windows 更新包；Linux 发布前更新页面只能查看当前公开版本。AppImage 不写自启动项；是否展示托盘、桌面通知、全局快捷键由本机桌面服务决定。没有系统密钥环时，仍可免费阅读和使用免密钥功能，但不会落盘明文模型密钥。
- AppImage 表示可单文件运行，不表示把数据库写回 AppImage 文件。迁移工作台使用应用内导出/导入；备份有意排除密钥、Cookie 和离线正文。

`pnpm verify:linux:resources` 会运行**本地刚构建的** AppImage 来解包核验；不要对来源不明的下载运行此脚本。

## 复验

使用普通用户、空的测试配置，先运行静态和单测门禁，再顺序跑实窗回归；不要并发打开会争抢焦点的脚本。验收应分别记录默认真实信源与测试数据结果。

```bash
xvfb-run -a -s '-screen 0 1600x1000x24' env \
  GLASSNEWS_DISABLE_UPDATE_CHANNEL=1 \
  GLASSNEWS_TEST_EXE=release/linux-unpacked/glassnews pnpm test:e2e
```

虚拟显示验证不代替 GNOME/KDE 原生 Wayland、系统托盘、密钥环或长时间使用实测。
