# ADR · Mobile A3 — 生态订阅、平板自适应与 Android 生产加固（D5 / D6 / D7 / D8）

- **状态**：Accepted（Stage A3，`v0.1.1` 开发态，零发布）
- **日期**：2026-12-18
- **影响范围**：`src/core/{feed-sync-protocols-pure,feed-discovery-pure,web-watch-pure,search-watch-pure}.ts`、`src/mobile/{engine,native,views}/**`、`android/**`、`scripts/setup-android-toolchain-d.ps1`、`scripts/build-android-debug.ps1`、`.github/workflows/android-debug.yml`。

## 背景

移动端需补齐全站 HTTPS 生态订阅（FreshRSS/Miniflux 双向同步、`feed_groups` 文件夹树、按需站内 RSS 嗅探、零 Key 主题搜索源与声明式网页监测）、平板/折叠屏大屏自适应与精读深水区、存储体检；同时首次在本地 D 盘隔离工具链跑通真实 Gradle JUnit + Debug/R8 构建，并严控 Android 权限与 R8 保活。

## 决策

1. **生态订阅与第三数据源（D5）**
   - FreshRSS（Google Reader API）与 Miniflux v1 REST 客户端抽入 `feed-sync-protocols-pure.ts`，统一注入式 `FeedSyncFetchImpl`（`redirect: 'error'` + `assertSafeSelfHostedUrl`）。离线 `feed_sync_outbox` 联网时**先 flush 后 pull**；凭据仅存 Keystore `feed-sync-secret:<accountId>`；远端分类映射 `feed_groups`；单账号隔离容错。
   - 频道 Tab 补 `feed_groups` 文件夹树；R18 按需站内 RSS/Atom/JSON 嗅探（`feed-discovery-pure.ts`，SSRF + ≤2 MB + ≤8s + ≤3 跳，仅点击触发、绝不后台静默爬取）。
   - R20 零 Key 主题搜索源（`search-watch-pure.ts`：`bing-news-rss`/`google-news-rss`/`custom-rss-template` 必含 `{query}` 且过 SSRF）；`web_watch` 与桌面 WebDAV 双向同步 + 移动端纯 `DOMParser` 静态无脚本抓取（`web-watch-pure.ts` 经 `dom-parser` + `selector-infer`，剥离 `script/noscript/template/iframe/object/embed/form/meta-refresh`、`on*`、`javascript:`，仅 `dateSelector` 合法才 `source-published` 否则 `unknown`）+ 手动/JSON 配方编辑与静态预览。
2. **全站零明文 HTTPS 红线（D5）**
   - WebDAV / FreshRSS / Miniflux / BYOK / Ollama **全部只允许 `https://`**：公网默认放行；显式开启局域网开关（`allowLanSelfHosted`）才放行 `https://` RFC1918/Tailscale。硬拒 loopback 与一切 HTTP 3xx（`disableRedirects: true` / `redirect: 'error'`）。**绝不放宽** `AndroidManifest.xml` 与 `network_security_config.xml` 的 `cleartextTrafficPermitted="false"`。
3. **平板/折叠屏自适应与存储体检（D6）**
   - `≥ 768px`：35% 列表 + 65% 精读/详情双栏（纵向 `1px solid var(--rule-strong)` 细线中轴 + 正文最大行宽 `max-w-[740px]`）；`< 768px` 保持单栏 4 Tab；全程 0 `[data-glass-host]`。
   - 精读器微工具（安全 `<mark>` 页内查找 0 `dangerouslySetInnerHTML`、目录跳段、衬线与行距、阅读时长、上下篇连读、沉浸式收顶栏）；搜索最近 8 条历史 + 分范围筛选；WebDAV 切前台防抖自动同步 + 仅 Wi-Fi + HTTP 412 冲突「拉取合并后重试」；设置页存储占用可视化清理（保护已固定离线与选题单素材）+ `PRAGMA integrity_check`/`VACUUM`。
4. **Android 锁屏听读 + 零权限快捷方式（D7）**
   - 权限严格 4 个：`INTERNET`、`ACCESS_NETWORK_STATE`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`；**严禁 `POST_NOTIFICATIONS` 与 `WorkManager`**。
   - 自研零第三方依赖 `GlassNewsMediaService` + `GlassNewsMediaPlugin`（`MediaSession` + `Notification.MediaStyle` + `FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK`），仅播放时启动前台服务，停止/播完立即 `stopForeground(STOP_FOREGROUND_REMOVE)` + `stopSelf()`，绝不常驻。
   - 零权限 `shortcuts.xml` + `GlassNewsAppShortcutsPlugin`（`front-page`/`rumor-desk`/`search`/`library`），仅接受内部固定白名单 action。
5. **Release/R8 加固与 D 盘隔离工具链（D8）**
   - 对齐 `versionName "0.1.1"` / `versionCode 101`；无密钥 Release 签名脚手架，仅读环境变量或 gitignored `android/keystore.properties`（`.gitignore` 忽略 `android/keystore.properties`/`*.jks`/`*.keystore`），**严禁向仓内提交任何 keystore/密码**；`proguard-rules.pro` 补全 `com.glassnews.app.mobile.**`、`@CapacitorPlugin`、`@PluginMethod`、`GlassNewsMediaService` 保活。
   - **已获用户明确授权**执行 `setup-android-toolchain-d.ps1 -Apply`：严格仅写 `D:\tools\jdk-21`、`D:\Android\Sdk`、`D:\Android\.android`、`D:\Android\.gradle`；严禁写 C 盘缓存、严禁改系统环境变量/注册表。运行 `build-android-debug.ps1 -RunTests` 跑通真实 `gradlew testDebugUnitTest assembleDebug` 与 `assembleRelease`（R8）。
   - 若 `android-37`（`compileSdkVersion = 37`）在 Google SDK 仓库有特殊包名/预览通道，先 `sdkmanager --list` 查明真实包名并如实适配，不私自降低安全目标。

## 后果

- **正面**：生态订阅与第三数据源全协议打通且守住 HTTPS/SSRF 红线；大屏体验与精读深水区完整；Android 权限最小化、听读不常驻、快捷方式零权限；首次具备真实 Gradle 单测与 R8 Release 编译证据。
- **约束/风险**：FreshRSS/Miniflux 协议为纯 TS 自研，需单账号隔离容错与 Outbox 去重；纯 `DOMParser` 抓取不执行目标 JS、不读 `persist:reader-web` Cookie；412 冲突须显式提示并提供一键重合并；真机/模拟器手工项（Keystore 硬件芯片、锁屏物理按键、系统分享面板）在 PC 阶段如实标 `NOT_RUN`。
- **迁移**：SQLite v3 幂等兼容 v1/v2；旧 `settings.json` 与 Backup v4 继续可读；`release/r22/` 等历史产物保持原样。
