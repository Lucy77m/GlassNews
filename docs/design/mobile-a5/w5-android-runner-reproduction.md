# W5 Android 隔离来宾复跑

本页只说明如何产生 **模拟器证据**，不是物理设备或发布验收。无需历史的 `created-avds.json` 或 `debug-pair-receipt.json`。精确 Git 源码、当前管理员已批准的工具链及已校核的离线依赖需要另外备好；没有它们就停止，不把旧包复制成新包。

## 1. 预备

- Windows 的独立 D 盘仓库，本地 `mobile` 已包含要验证的 **40 位 Git commit**；不要清理正在用的仓库或任何已有 AVD。新的隔离目录放在自己的项目 `artifacts/mobile-a5/w5/` 下，不能是 junction。
- JDK 21: `D:\tools\jdk-21`；SDK: `D:\Android\Sdk`，已有 platform-tools、build-tools 37.0.0、android-37.0 SDK 平台、build-tools 36.0.0（见项目 `setup-android-toolchain-d.ps1 -CheckOnly`）、原版官方 Emulator 37.3.10 和 `system-images;android-37.0;default;x86_64` r6。若缺件或条款要重新接受，停在这一层。不要同意新条款、打开 Windows 虚拟化、启动用户账户或更新驱动来绕过。
- 准备已核来源的本地 pnpm 11.2.2 依赖 store（按锁文件，不跑项目安装脚本）以及独立的 Gradle 9.8.2 现有离线缓存（Android/AAPT2/本地 Maven 依赖闭包都可解析）。缓存可以重新从官方渠道在另外获准的预备阶段暖好，不需要本次历史构建。不要把实际用户的 Gradle init scripts、用户配置或签名信息复制进来。
- Emulator 的 `-accel-check` 应证明已有后端可用。三个固定 AVD 使用各自私有端口；发现既有进程占用时停止，绝不去默认 ADB 或别的设备。先在 approved mobile 工作区建好普通、非重解析且没有敏感文件的 artifacts/mobile-a5/w5 父目录。涉及本地文件或配对秘密的 r3 夹具，只在此下新建专属 RunId 子目录，创建时就限制为 owner + SYSTEM；原父目录的 ACL 不会被修改或提权，旧合成口令不可复用。

## 2. 产生本轮输入

```powershell
pwsh -NoProfile -File scripts/prepare-android-w5-avds.ps1 -DescribeOnly
pwsh -NoProfile -File scripts/prepare-android-w5-avds.ps1

$commit = '<本地 mobile 已提交的 40 位十六进制 SHA>'
$pnpmStore = 'D:\A5-offline\pnpm-store'   # 填专用 store 的根，而非 v11 子目录
$gradleHome = 'D:\A5-offline\gradle-home' # 预载已核 Gradle 及必要依赖
pwsh -NoProfile -File scripts/prepare-android-w5-debug-pair.ps1 -BuildCommit $commit -OfflinePnpmStore $pnpmStore -OfflineGradleHome $gradleHome -CheckOnly
pwsh -NoProfile -File scripts/prepare-android-w5-debug-pair.ps1 -BuildCommit $commit -OfflinePnpmStore $pnpmStore -OfflineGradleHome $gradleHome
```

`-DescribeOnly` 不写入或启机。AVD 准备只生成官方手机、平板、折叠三个 profile 及对应 `.ini/config.ini` 的字节哈希；不启动、不安装、不动之前的任何目录。失败原始输出保存在该轮创建目录，不复用半成品。两个 APK 从全新精确提交检出，保留 LF 和锁文件；已预载的 Gradle 不会触发 wrapper 分发下载。若官方 Maven 依赖对该缓存不齐，命令应失败；不要改仓库源、依赖版本、审计门槛或用在线模式掩盖它。每轮新的 ***仅调试*** 测试签名位于该隔离目录，不用于发布且不做交付。新 AVD 描述位于 `android-sdk-e102d7a/created-avds.json`，已校 APK、测试源码及 JVM 数见 `native-debug-<sha8>/debug-pair-receipt.json`。

## 3. 运行、证据和边界

两个诊断计划均须显式选择，默认套餐不执行。

- `-W5Shape phone -W5Plan bare-rotate` 核实应用和测试包均不存在，只在临时只读来宾打开系统设置，记录初始旋转模式、请求横屏、检查系统进程，最后尝试恢复自由旋转。检查系统日志中的实际方向变化及崩溃栈。仅有旋转锁定回读不代表横屏已渲染。
- `-W5Shape phone -W5Plan dns-only -W5ReadyStartupRunId <同一对 APK 的启动回执 ID>` 仅用于明确授权的 DNS 归因。无 Activity、无 HTTP 请求。测试先确认 API 37、ranchu、调试包且无活动网络。独占操作者仅在收到匹配的 DNS-only READY、核实本轮私有 ADB 端口、AVD、测试进程和运行 ID 后，才可临时启用该模拟手机 Wi-Fi。未获准则保持离线。测试等待有效网络，固定两域名，各解析一次，返回分类，不保存具体地址。结束后运行器关闭 Wi-Fi、复核离线及 JUnit，关闭自有实例。仅对应用测试路径作保证，不推断系统没有其他流量。

独立手机 `-W5Plan monkey` 先从真实设置页写入一条当轮合成关键词，复核同一来宾原生库、主界面及引导已消失，再等显示服务报告唯一的 MainActivity 前台焦点。种子 20261219，120 个事件，间隔参数 90 ms；排除系统键、切应用和硬件键盘翻盖。保留详细完成标记，注入失败、权限错误、读日志失败均不能算成功。压力窗口单独查系统进程、应用崩溃、ANR 和 StrictMode；准备阶段的系统异常另列。旋转仍须单独执行 `-W5Plan phone-rotate`。

```powershell
pwsh -NoProfile -File scripts/verify-android-device.ps1 -TryHeadlessAvd -W5Shape phone -W5BuildCommit $commit
pwsh -NoProfile -File scripts/verify-android-device.ps1 -TryHeadlessAvd -W5Shape tablet -W5BuildCommit $commit
pwsh -NoProfile -File scripts/verify-android-device.ps1 -TryHeadlessAvd -W5Shape fold -W5BuildCommit $commit
```

一次仅一台**确切预设**，不枚举其它设备，不调用默认 5037 或使用主机档案。每轮先证明 App 未已安装、核对 AVD 身份和已指认的 emulator 进程树；切断来宾 Wi‑Fi/移动数据并证实无默认网络，才安装合成调试 APK。启动时 OS 自身网络记录另列，不声称一直没有流量。清理只关闭本轮独占启动的模拟器与 ADB，不清除用户设备或数据。

如单项失败，可在另一个新来宾用 `-W5Plan` 定位：`baseline` 不安装 App，在 34 秒以上观察 Android 系统进程、`bare-screen` 验证无 App 的 Android 截图读回、`inspect` 收集真实冷启及合成来宾的有限 App 日志、`fold-state` 仅折叠原生状态；startup 是导航及固定原生库 stat 取证；这些各自均不等于整项功能通过。`matrix`、`phone-notice`、`phone-recovery`、`phone-rotate`、`monkey` 是隔离专项。若需诊断 GPU，只用官方进程级渲染选项 `-W5Gpu swiftshader|swangle|lavapipe|host`，写下实际日志中的后端，不能只看你传的参数或把非 PNG 内容当截图。host 只应在已有 GPU/驱动支持且当前来宾已证实图形读回故障时，用于一次隔离对照，不安装或修改任何主机驱动、权限、Hypervisor 或全局设置。不要为了截图更改 CPU、宿主驱动或信任设置。普通 guest UiAutomation 仍是首选；若明示选择 -W5VisualCaptureMode operator-png，须由当前同一 owned Android 的实际屏幕在每个已验证的 UI 状态保持并逐帧传递 nonce。它和仅冷启用的宿主截图不同，不能把一次诊断图代作矩阵。

- 每项在 `device-<shape>-<nonce>` 保存原输出和 `w5-device-receipt.json`。失败、设备不可达、系统主动重启、应用实际失败分开写。在首页未就绪时只能记录 Monkey 的限定事件和异常，不能认定常用功能跑压通过。
- 设备图放在 `artifacts/mobile-a5/screens/` 各自子目录。按 [实际截图矩阵](w5-visual-matrix.md) 的校验器复核 PNG、同一两 APK 的 SHA、Android 模式/姿态、真实 UI testids。视觉测试可能产出原件但尚未完成矩阵，不能算已完成。
- 公共样本、一次性文件互通和 LAN 流程是另外的显式授权阶段。固定参数 file-interop / lan-interop / public-probe 还需要提出同一 APK+test APK 的 -W5ReadyStartupRunId，并先核读实际启动与原生 SQLite 证明。文件另需本轮新 32 位 -W5FileFixtureRunId 和已批准清单 SHA（早先 r3 已消耗，不复用），LAN 不改默认路由或防火墙，公开样本必须显式独立授予一个范围且脚本不会开启任何网络；没到门禁则不跑。默认运行器只测试离线合成来宾。参见 [公开样本](w5-public-probes-and-manual-checklist.md) 和 [文件互通](w5-android-file-interop.md)。
- 折叠连续性用显式 -W5Shape fold -W5Plan hinge-continuity。只在同一台已证的新来宾里先用真实设置导入三条当轮合成收藏，再保持真正前台收藏页面，只有收到同 nonce READY 才改实际铰链状态 3→1，并独立回读 Android committed state。不会第二次导入、重启或模拟尺寸。真实 UI 与两张原图分别核验；单独 unfolded 样本、同一机型分开启动的两个姿势、或仅角度回读不算切换连续性，也不证明外屏。
- 官方参考：[受支持的模拟器图形后端](https://developer.android.com/studio/run/emulator-acceleration)、[指定序号的官方折叠与展开](https://developer.android.com/blog/posts/emulator-control-for-adaptive-app-development)、[AOSP 设备状态查询](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/services/core/java/com/android/server/devicestate/DeviceStateManagerShellCommand.java)。
