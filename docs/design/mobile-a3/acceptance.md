# GlassNews Mobile A3 验收记录

本地 mobile 分支，版本 0.1.1，移动端 schema v3，桌面 schema v21。验收范围依据 [A3 交接规范](spec-handoff.md) 与 [实施计划](implementation-plan.md)。未推送、未打标签、未发布。

## 波次台账

| 波次 | 本地提交 | 交付 |
| --- | --- | --- |
| 前置 | 6e568d0 | A2 审查修复 |
| W0 | 4a02d75 | 方案、ADR 和验收入口 |
| W1 | feb8730 | 纯 TS 共享核心 |
| W2 | afe6a53 | 存储 v3 与桥接 |
| W3 | 3228cad | 业务引擎与互通 |
| W4 | 858f986 | 原生媒体、快捷方式和 Release 脚手架 |
| W5 | cbba77d | 四语移动界面与平板双栏 |
| W6 | c163fe6 | A3 单测和手机、平板端到端矩阵 |
| W7 | 本记录所在提交 | 审查修复、全量回归、Android 构建核验 |

## 串行门禁

本次日志保留在本地忽略目录 `artifacts/mobile-a3/`。跳过的测试不计入通过数。

| # | 检查 | 实测 |
| --- | --- | --- |
| 1 | pnpm verify:mobile:a1 | PASS 23/23 |
| 2 | pnpm verify:mobile:a2 | PASS 26/26 |
| 3 | pnpm verify:mobile:a3 | PASS 35/35，共 7 个文件 |
| 4 | pnpm mobile:sync 与产物扫描 | PASS，按 A2 模块协议口径检查。9 个 JS 文件中 linkedom、ipcRenderer、electron/main、__gn_dev_fetch、__GN_MOBILE_TEST_FETCH_BASE__ 均为 0。Node 模块协议引用为 0，字面扫描差异见下文 |
| 5 | pnpm test:e2e:mobile | PASS 5/5，12.9 秒。A3 覆盖 390×844 和 820×1180、5 纸面与 4 语言 |
| 6 | pnpm typecheck | PASS，web 和 node |
| 7 | pnpm verify:i18n | PASS，扫描 354 文件，硬编码中文告警 0 |
| 8 | pnpm verify:skill-sync | PASS，46 工具、8 资源、6 提示 |
| 9 | npx --yes react-doctor@0.9.23 . --yes | PASS 85/100，错误、安全、无障碍均 0。仍有可维护性 105、缺陷提示 3、性能 7 |
| 10 | pnpm verify:r17 / r18 / r20 / r21 / r22 | PASS，依次通过 33、19、31、32、70 项，后三组各跳过 1 项 |
| 11 | pnpm exec vitest run --maxWorkers=4 | PASS，134 文件 938 项通过，3 文件 20 项跳过，26.38 秒 |
| 12 | pnpm build | PASS，桌面应用及 CLI 构建完成。net-client 同时被动态和静态导入，构建器提示不会拆为单独分块 |
| 13 | 静态边界 | PASS，MobileApp 349/350、MobileReaderView 444/450、electron/main.ts 347/350。对比 6e568d0，main.ts 和 liquid-glass 无差异。plans 顶层 2 份文件。移动端裸色值、小于 12px 字号、危险 HTML 注入、可执行 localStorage 均 0，3 处 localStorage 仅为注释 |
| 14 | JUnit、assembleDebug、合并清单与 APK | PASS 18/18，Debug APK 签名有效，两种构建的合并清单及 APK 均只请求 4 项权限 |
| 15 | assembleRelease、minifyReleaseWithR8 | PASS，R8 首次实编译成功，复测 UP-TO-DATE，生成 12,447,223 字节 mapping.txt |

**扫描口径**　交接要求 `node:` 零命中。原样子串扫描为 70 处，逐类核对为 DOM 文本定位和图标对象的 node 属性，以及 Readability 的诊断文案。引号或模板字符串开头的 `node:` 模块标识符为 0。按字面标准此项有偏差，未改写第三方代码或混淆属性来消除命中。

## 安全、互通与质量复核

- 修正仅可信时间变化时漏记报道版本、错误使用发布时间作为观测时间和重复采集产生重复排名记录的问题。新增时间修正及幂等回归用例。
- 订阅账号落库前拒绝带用户信息、查询参数或片段的地址，拒绝回环与未经允许的私网地址。同步错误不把服务端原文写入库，保存凭据失败及账号同步失败不再报成功。增加不安全地址零落库测试。
- 复用有并发上限的队列，保持 FreshRSS 写入顺序，减少重复读取分类、排名和版本表。IndexedDB 存储统计直接计数。副驾驶保留先持久化再发起请求的顺序，复用本轮确定的模型和预算。
- A1/A2 的 RSS 测试使用独立定位符，避免新增的服务地址输入框干扰。原有阅读、翻译、收藏及离线断言保留。
- WebDAV、备份、评论及订阅协议按现有自动化用例验证。未使用真实付费模型或外部账号，未把模拟服务测试计作跨设备实测。
- 校对 Capacitor 源码后修正 R8 保活规则中的 PluginMethod 包名。根据 [官方 sdkmanager 用法](https://developer.android.com/tools/sdkmanager) 执行包列表核对，API 37 的实际包名为 `platforms;android-37.0`。工具链探针检查平台 jar、构建工具及 adb，识别带 JVM 环境提示的版本输出，安装只接受指定包所需许可。
- 首次原生单测 18 项中 3 项失败。将 Apache-2.0 的 Android JSON 实现仅加入 JVM 测试类路径，替代 android.jar 空桩。正无穷时长按 86400 秒封顶，负值与 NaN 仍为 0。未放宽原断言。复测媒体 8、分享 4、快捷方式 3、保险箱 3 项全过。
- 首次合并出现 8 项权限请求。移除库带入的震动、生物识别、指纹和动态接收器权限请求，触感反馈改为系统 View.performHapticFeedback。AndroidX 仍声明应用自有的签名权限，但 APK 没有申请它。构建脚本增加合并清单精确集合检查，另用 aapt2 逐包验证 INTERNET、ACCESS_NETWORK_STATE、FOREGROUND_SERVICE、FOREGROUND_SERVICE_MEDIA_PLAYBACK。
- 工具链实际为 Temurin 21.0.13.1、Gradle 9.8.2、Android 平台 37.0 rev 2、Platform Tools 37.0.4、Build Tools 37.0.0 及 AGP 实际请求的 36.0.0。SDK、Gradle 及 Java 临时目录设置在 D 盘，未修改系统环境变量。下载重试后核对官方校验值，安装探针和已安装清单均通过。未做全系统文件写入追踪，不能证明其他进程没有写入 C 盘。
- 构建提示 Gradle 10 不兼容的弃用项，以及 libsqlcipher.so 未剥离符号、按原样打包。当前版本构建成功。

## 本地产物

两个 APK 的 versionName 为 0.1.1，versionCode 为 101，compileSdk 和 targetSdk 为 37。产物不纳入版本控制。

| 相对路径 | 字节 | SHA-256 |
| --- | ---: | --- |
| android/app/build/outputs/apk/debug/app-debug.apk | 16256084 | 8301426452DC7BFB25E73D31A44006376104855D78105FF8D62CA2FC052E4E76 |
| android/app/build/outputs/apk/release/app-release-unsigned.apk | 11267914 | 29C2F996FA39DB284B0C04BCD1F51110BDE82C3FD32932BECB2698C7139555C0 |

## NOT_RUN 与手测清单

本轮完成 15 项自动化检查。未在真机或模拟器上运行以下流程，未验证正式签名和分发。

1. 在旧版及新版 Android 上安装 Debug，验证 v2 升级、离线重启、Keystore 硬件支持和清理后数据保护。
2. 验证锁屏 TTS 与播客播放、硬件媒体键、音频中断、播放结束后前台服务退出。
3. 验证触感反馈跟随系统偏好、快捷方式冷暖启动、系统分享接收与图卡分享，尤其关注 Android 13 以下的接收器行为。
4. 在平板和折叠屏真机上检查旋转、分屏和折叠后的选中项与滚动位置。用隔离测试账号验证 WebDAV 冲突恢复和 FreshRSS/Miniflux 离线队列。
