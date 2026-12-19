# GlassNews Mobile A4 验收记录

本地 mobile 分支，版本 0.1.1，移动端 schema v4，桌面 schema v21。验收范围依据 [A4 交接规范](spec-handoff.md) 与 [实施计划](implementation-plan.md)。本轮仅本地验证，未推送、未打标签、未发布。

## 波次台账

| 波次 | 本地提交 | 交付 |
| --- | --- | --- |
| W0 | 428f552 | A4 设计文档、3 篇 ADR、验收入口与账本 |
| W1 | 6df6215 | A3 缺陷清零，选题单/阅读器/原生音频/搜索/生态/副驾驶/WebDAV/存储体检闭环 |
| W2 | b8f4dd9 | 纯 TS 智能频道、规则与局域网迁移核心，移动端存储 schema v4 |
| W3 | 57bda5b | 移动端业务引擎与桌面局域网直传服务（`electron/main.ts` 零改动） |
| W4 | 79c36fd | Android 6 权限原生层：后台 JobScheduler、局域网 Pinning、头版小组件、预测返回与 Edge-to-Edge |
| W5 | 8de9c0e | 四语 `mobile-a4` 词典、智能频道/规则/局域网/连播队列/引导/手势/灯箱与自适应壳 |
| W6 | 380a5e0 | 冷启瘦身、latin `.woff2` 字体、严格 CSP、视图拆瘦与 Release 流水线 |
| W7 | 617630a | 8 份 A4 单测、手机/平板 E2E、Espresso 冒烟与设备验证脚本 |
| W8 | 本记录所在提交 | 全量门禁实测、Android Debug/Release/androidTest 构建、AVD 尝试与验收记录 |

## 串行门禁

本次原始日志保留在本地忽略目录 `artifacts/mobile-a4/logs/`。跳过的测试不计入通过数。

| # | 检查 | 实测 |
| --- | --- | --- |
| 1 | `pnpm verify:mobile:a1` | PASS 5 文件 23/23 |
| 2 | `pnpm verify:mobile:a2` | PASS 6 文件 26/26 |
| 3 | `pnpm verify:mobile:a3` | PASS 7 文件 35/35 |
| 4 | `pnpm verify:mobile:a4` | PASS 8 文件 36/36 |
| 5 | `pnpm mobile:sync` 与产物扫描 | PASS，32 个 JS 文件。`linkedom`、`ipcRenderer`、`electron/main`、`__gn_dev_fetch`、`__GN_MOBILE_TEST_FETCH_BASE__` 均 0；`node:` 模块协议引用 0；首屏入口 `assets/index-DSCr_5Ck.js` 498,935 字节 ≤ 800 KB；`.woff` 0 个，`.woff2` 8 个（均为 latin 子集） |
| 6 | `pnpm test:e2e:mobile` | PASS 7/7，43.1 秒。覆盖 A1 双视口矩阵、完整阅读闭环、A2，A3 手机/平板 × 5 纸面 × 4 语言矩阵，A4 手机 390×844 与平板 820×1180（保活、双栏独立滚动、手势、引导、智能频道、规则、阅读器工具、队列、搜索与局域网迁移） |
| 7 | `pnpm typecheck` | PASS，web 与 node 双工程 |
| 8 | `pnpm verify:i18n` | PASS，扫描 391 个活跃桌面文件，硬编码中文 UI 告警 0 |
| 9 | `pnpm verify:skill-sync` | PASS，46 工具 / 8 资源 / 6 提示，文档同步 |
| 10 | `npx --yes react-doctor@0.9.23 . --yes` | PASS，Score 91/100，0 errors / 0 security / 0 accessibility，仅 103 条可维护性警告 |
| 11 | `pnpm verify:r17` | PASS 6 文件 33/33 |
| 12 | `pnpm verify:r18` | PASS 6 文件 19/19 |
| 13 | `pnpm verify:r20` | PASS 6 文件 31 通过 / 1 跳过（既有性能测试） |
| 14 | `pnpm verify:r21` | PASS 6 文件 32 通过 / 1 跳过（既有性能测试） |
| 15 | `pnpm verify:r22` | PASS 7 文件 70 通过 / 1 跳过（既有性能测试） |
| 16 | `pnpm exec vitest run --maxWorkers=4` | PASS，142 文件 974 项通过；3 个性能测试文件 20 项跳过 |
| 17 | `pnpm build` | PASS，主进程、preload、渲染进程与 `out/cli/glassnews.mjs` 构建完成。保留既有 `net-client` 动态/静态混合导入提示，不影响产物 |
| 18 | 静态红线 | PASS。`MobileApp.tsx` 229/350、`MobileReaderView.tsx` 321/450；对比基线 `216b45a`，`electron/main.ts`（347 行）与 `src/components/liquid-glass/` 均 0 diff；`plans/` 顶层仅 `SPEC.md` 与 `CURRENT.md`；`src/mobile/` 115 个文件中 `dangerouslySetInnerHTML`、可执行 `localStorage`、`window.confirm`、裸 `target="_blank"`、`@/data/mock`、`data-glass-host`、字面 hex 色值、小于 12px 字号均为 0；`package.json` 仅新增 2 条脚本，无依赖改动；Android Gradle 未新增任何运行时依赖 |
| 19 | `pwsh.exe -NoProfile -File scripts/build-android-debug.ps1 -RunTests` | PASS。JUnit 7 套件 38/38；合并清单与 aapt2 双重核验精确 6 权限 |
| 20 | `pwsh.exe -NoProfile -File scripts/build-android-release.ps1` | PASS。R8 Release 成功；合并清单与 aapt2 双重核验精确 6 权限；首屏 JS 498,935 ≤ 819,200 字节；APK、AAB 均在 30 MB 预算内；已输出 SHA-256 并归档 `mapping.txt` |
| 21 | `gradlew assembleDebugAndroidTest` | PASS，BUILD SUCCESSFUL |
| 22 | `pwsh.exe -NoProfile -File scripts/verify-android-device.ps1 -TryHeadlessAvd` | NOT_RUN（退出码 2）。无在线 adb 设备，D 盘 SDK 未安装 `emulator` 包（无 `D:\Android\Sdk\emulator\emulator.exe`），无 AVD。未执行设备端 Espresso，不计为通过 |

**权限明细**　Debug 与 Release 的合并清单和 aapt2 均只包含 6 项：`INTERNET`、`ACCESS_NETWORK_STATE`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`、`RECEIVE_BOOT_COMPLETED`。

## 体积对比（A3 → A4）

| 项 | A3 | A4 | 变化 |
| --- | ---: | ---: | ---: |
| 移动端首屏 JS 入口 | 2,115,850 字节 | 498,935 字节 | −1,616,915 字节（−76.4%） |
| 字体文件 | 80 个 `.woff2` + 40 个 `.woff` | 8 个 latin `.woff2` + 0 个 `.woff` | 仅保留 latin `.woff2` |
| Debug APK | 16,256,084 字节 | 16,292,699 字节 | +36,615 字节（+0.23%，含新原生层与界面） |
| Release APK | 11,267,914 字节 | 10,276,314 字节 | −991,600 字节（−8.80%） |
| Release AAB | 未产出 | 7,354,371 字节 | 本轮新增产物 |

首屏瘦身来自 `mobile-i18n-loader`（首屏仅打入 `zh-CN`，其余三语动态分块：en-US 272,952 B、ja-JP 332,901 B、ko-KR 298,566 B）、二级视图 `React.lazy` 与 `manualChunks`。Release APK 缩小主要来自 latin `.woff2` 字体裁剪与首屏 JS 拆分。

## 本地产物

版本 `versionName 0.1.1`、`versionCode 102`。产物不纳入版本控制。Release APK 为未签名包（未配置发布密钥），AAB 为 `bundleRelease` 本地构建产物，未用于分发。

| 相对路径 | 字节 | SHA-256 |
| --- | ---: | --- |
| `android/app/build/outputs/apk/debug/app-debug.apk` | 16,292,699 | 5C37398D5980FF7253E2161CD70736C576279C6D2AA4490D314DBC85F5E8A398 |
| `android/app/build/outputs/apk/release/app-release-unsigned.apk` | 10,276,314 | 146EF500CCDF726DA6D079812F6FC55D5279CDC9ECD5631DC67A434297A1339A |
| `android/app/build/outputs/bundle/release/app-release.aab` | 7,354,371 | D1B9AA04F8A4F484B8D6B762FED05F08D6E1D17B3D5D88970D7691217DE0E486 |
| `android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk` | 600,439 | D1DD6E5D4909E7438CED2A94FF9814FCEEA0D7532832E6A35333F1862B1F9818 |
| `artifacts/mobile-a4/release/mapping.txt` | 12,542,346 | C1EF66EC1CD78588EC2F7938F00BDFC13ECD37FA975C7B0B5CB7ADD76AD4F949 |

## 安全、隐私与质量复核

- 静态扫描确认 `src/mobile/` 无危险 HTML 注入、可执行 `localStorage`、`window.confirm`、裸外链新窗口、Mock 数据引用、玻璃宿主、字面 hex 色值和过小字号；A4 新增确认弹层与入单弹层走原生 `<dialog>`。
- 存储升级为 schema v4，新增表与 R21/R22 本地知识资产保持单机边界；`external_comment_cache` 不导出不同步；密钥与配对码不落 SQLite 或明文表。
- Android 清单精确 6 权限已由合并清单与 aapt2 双重核验，`usesCleartextTraffic="false"`、`allowBackup="false"` 与网络配置未放宽；无新增第三方 Gradle 运行时依赖，后台调度使用 API 26+ 内置 `JobScheduler`。
- 桌面回归 R17/R18/R20/R21/R22 与全仓 Vitest 全部通过，跳过项均为既有性能测试；`electron/main.ts` 与 `src/components/liquid-glass/` 相对 A3 基线零差异。
- 未调用任何真实付费模型或外部账号；桌面局域网 HTTPS 服务仅在单元测试回环与本机自签流程中验证，未做跨物理设备的真机直传测试。未把模拟服务测试计作真机或生产分发验证。

## NOT_RUN 与手测清单

本轮完成 21 项自动化/构建检查，第 22 项设备验证如实记为 NOT_RUN。未在真机或模拟器上运行以下流程，未验证正式签名与分发：

1. 在真机或 AVD 上安装 Debug，运行 `connectedDebugAndroidTest` 验证 6 项运行时权限、8 个插件注册、预测性返回与 Edge-to-Edge/IME Insets。
2. 首启两步引导、5 纸面 × 4 语言实时切换、左滑已读/右滑收藏与 3 秒撤销、双指缩放灯箱在真实触摸屏上的手感与 44px 触控目标。
3. 后台 JobScheduler 摘要任务在 Doze/非计费网络/静默时段下的实际触发与 Android 13+ 通知权限申请流程。
4. 头版桌面小组件在真实桌面上的刷新、4×2 缩放与白名单点击跳转。
5. 锁屏/耳机控制下的 TTS 与播客连播、15/30/45/60 分钟睡眠定时、拔耳机暂停与 `seekTo` 拖动进度。
6. 桌面与 Android 之间真实局域网配对码 + 证书指纹 Pinning 双向同步、`.gnxfer` 加密迁移包含凭据导入 Keystore，以及 WebDAV 412 冲突恢复。
7. 使用隔离测试账号验证 FreshRSS/Miniflux 双向 outbox、RSS 嗅探订阅、Search Watch 与 Web Watch 实网抓取。
8. 正式 Release 签名、`.aab` 上传与分发渠道安装验证。
