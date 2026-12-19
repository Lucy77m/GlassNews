# ADR: Mobile Stage A2 — 合规外部热议、原生听读播客、Android 原生融入与 D 盘工具链边界

- **状态**：Accepted（Mobile Stage A2）
- **背景**：移动端完成基础 4 Tab 阅读闭环后，高频日常使用面临四类缺口：缺少多平台真实网友讨论与轻量去噪视图、缺少通勤场景下的语音听读与播客续播、缺少系统分享接收与大文件无损导出等 Android 原生融入，以及宿主机缺少本地 JDK 17/21 与 Android SDK 且严禁污染 C 盘或系统全局环境变量。
- **决策**：
  1. **R22 外部真实评论纯 TS 共享化（D6）**：
     - 将 `electron/backend/comments/` 完整抽入零 Node/Electron/linkedom 依赖的 `src/core/comments/`（用 `sha256Hex`/`sha1Hex` 替换 `node:crypto`），保留 12 路公开只读 Provider、L2 聚题、按需 HN 反查、L3 登录墙诚实降级与纯文本 XSS 净化；桌面端改为薄壳复用并保持 R22 70+ 单测零回归。
     - 移动端 SQLite v2 补齐 `sources.external_item_id`、`sources.comment_rss_url` 与 `external_comment_cache`（15 分钟 TTL、LRU ≤ 500，绝不导出到 Backup v4 或 WebDAV 同步）。评论仅在精读器正文底部与话题详情页按需点击展开，严禁后台静默拉取，支持免 Key 评论直译。
  2. **原生 TTS + RSS 播客续播 + 全局迷你听读条（D5）**：
     - 编写零第三方依赖 `GlassNewsTtsPlugin.java`（系统 `android.speech.tts.TextToSpeech` + `UtteranceProgressListener` + `AudioManager` 音频焦点，来电/抢占自动暂停）；Web 预览降级 `speechSynthesis` 并在不可用时诚实提示。
     - 复用 `validatePodcastAudio`（仅 `https://` 与合法 `audio/*` MIME/扩展名）支持 RSS 播客附件 `-15s/+30s`、`0.8x–2.0x` 与断点落库同步；底部全局挂载跨 Tab 不中断的 `MobileAudioMiniBar.tsx` 并接入 `navigator.mediaSession`。
  3. **Android 原生质感四件套与最小权限红线（D8）**：
     - 保持 `AndroidManifest.xml` 权限严格仅 `INTERNET` 与 `ACCESS_NETWORK_STATE`（不申请 `POST_NOTIFICATIONS` 与 Foreground Service），保持 `allowBackup="false"`、`usesCleartextTraffic="false"`、`CapacitorHttp.enabled: false`、`loggingBehavior: 'none'`。
     - 追加 `ACTION_SEND` `text/plain` 意图过滤器与 `GlassNewsShareTargetPlugin.java` + `ShareUrlExtractor.java` 处理冷/热启动分享，所有提取 URL 强制通过 `assertSafePublicUrl` 后直达精读器。
     - 使用 `@capacitor/filesystem` Cache 目录 + `FileProvider` 文件 URI 经 `Share` 无损导出大备份/OPML（突破 512KB Binder 限制），导出后清理临时文件。
     - 基于 `build/icon.svg` 定制编辑大报矿石纸面 Adaptive Icon 与 `@capacitor/splash-screen`（`#F3F4F6` 防白闪），接入 `@capacitor/haptics` 与 `@capacitor/network`（蜂窝省流与冷启动 Wi-Fi 优先 15 分钟防抖刷新）。
  4. **D 盘隔离工具链与可复现验证（D9）**：
     - 全部 Android 构建工具链路径严格限定在 D 盘：`D:\tools\jdk-21`、`D:\Android\Sdk`、`D:\Android\.android`（`ANDROID_USER_HOME`）、`D:\Android\.gradle`（`GRADLE_USER_HOME`），绝不写 C 盘缓存、绝不静默修改系统全局环境变量。
     - 提供 `scripts/setup-android-toolchain-d.ps1`（默认 `-CheckOnly`，仅显式 `-Apply` 才下载解压至 D 盘并输出进程级环境脚本 `D:\Android\use-android-env.ps1`）与兼容 PS 5.1/7 的 `scripts/build-android-debug.ps1`（自动识别 D 盘路径与设置进程级缓存变量，支持 `-RunTests`）。
- **后果**：移动端在保持 Zero-AI First、最小权限与 0 WebGL2 的前提下，获得完整的热议、听读、去噪与系统级原生体验，同时宿主机环境保持零污染与可复现。
