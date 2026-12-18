# GlassNews 当前开发状态（`mobile` 分支 · Mobile Stage A2 已收官 · 严格零发布）

- **当前阶段**：**Mobile Stage A2 已收官（Wave W0–W6 全部完成）**（基于 Mobile Stage A1 `3530eda` 与桌面 Stage R22 `dd19aa2`；`v0.1.1` 开发态；桌面端 R1–R22 零退化；`mobile` 分支严格零发布）
- **基线提交**：A1 收官 `3530eda` / 桌面 R22 收官 `dd19aa2`（SQLite v21，46 MCP Tools / 8 Resources / 6 Prompts）
- **当前数据库版本**：桌面端 SQLite **v21**（零破坏）；移动端 SQLite / IndexedDB **schema v2**（幂等升级完成，兼容旧 `'read_item'` 墓碑）
- **Mobile Stage A2 波次进度（Wave W0–W6）**：
  - [x] Wave W0（安装 5 个 MIT 依赖 `@noble/hashes` / `@capacitor/network` / `@capacitor/haptics` / `@capacitor/filesystem` / `@capacitor/splash-screen`，更新 `THIRD_PARTY_NOTICES.md`、`package.json` `verify:mobile:a2`，撰写 A2 设计文档与 2 篇 ADR，创建 D 盘可控工具链脚本 `scripts/setup-android-toolchain-d.ps1` 与升级 `scripts/build-android-debug.ps1`，更新 `AGENTS.md` 与 `plans/CURRENT.md`）
  - [x] Wave W1（抽离零 Node/Electron/linkedom/Buffer 纯 TS 核心至 `src/core/` + 桌面 R21 `bookmark`/`tracking` 可选参数零破坏互通）
  - [x] Wave W2（移动端存储幂等升级 schema v1 → v2 + `createSelfHostedMobileFetch` + Vault/TTS/ShareTarget/Device 原生桥接）
  - [x] Wave W3（移动端业务引擎：评论、WebDAV 同步、听读控制、划线批注、离线预缓存包与 Backup v4 脱敏扩展）
  - [x] Wave W4（3 个零第三方依赖 Java 插件与 `MainActivity` 注册、Manifest 加固、Adaptive Icon 与 SplashScreen、JUnit 4 单测与 CI 升级）
  - [x] Wave W5（四语 `mobile-a2.ts` 词典 + 全量移动端 UI 升级）
  - [x] Wave W6（6 份 A2 单测 + `e2e/mobile-a2.spec.ts` + 独立安全/互通自审 + 全量 12 项门禁 + `docs/design/mobile-a2/acceptance.md`）
- **Mobile Stage A2 验收留证**：[docs/design/mobile-a2/acceptance.md](../docs/design/mobile-a2/acceptance.md)（全部 PC 自动化门禁 PASS，`react-doctor` Score 86/100 Great；Gradle JUnit / APK 与真机验证如实标注 `NOT_RUN`）
- **Mobile Stage A1 验收留证**：[docs/design/mobile-a1/acceptance.md](../docs/design/mobile-a1/acceptance.md)
- **桌面端基线验收**：[docs/design/r22/acceptance.md](../docs/design/r22/acceptance.md)
- **发布状态**：仅本地 `mobile` 分支按波次提交，严格零 `git push` / 零 `git tag` / 零 GitHub Release。

## Mobile Stage A3 波次进度（进行中）

- [x] Wave W1（抽离 8 个纯 TS 共享核心至 `src/core/`：`report-diff-pure` / `rumor-pure` / `feed-sync-protocols-pure` / `feed-discovery-pure` / `web-watch-pure` / `search-watch-pure` / `byok-provider-pure` / `briefing-stats-pure`；桌面 `electron/backend/` 相应模块改为薄壳复用。门禁：`core-portability` 3/3、`typecheck` PASS、`verify:r17/r18/r20/r21/r22` 全绿零退化、`build` PASS；`electron/main.ts` 0 diff（314 行）、`src/components/liquid-glass/` 与 `src/mobile/` 0 diff）
- [x] Wave W0（3 篇设计文档 `docs/design/mobile-a3/{brief,spec-handoff,implementation-plan}.md` + 2 篇 ADR（BYOK/选题单与情报、生态/平板/Android 生产）+ `package.json` 新增 `verify:mobile:a3` + `AGENTS.md` 目录索引与 `plans/CURRENT.md` 更新，已完成）
- [x] Wave W2（移动端存储幂等升级 **Schema v2 → v3**：三驱动同步新增 13 张表（`report_revisions` / `source_rank_history` / `topic_rumor_state` / `topic_dossiers` / `dossier_items` / `feed_sync_accounts` / `feed_sync_item_map` / `feed_sync_outbox` / `web_watch_sources` / `search_watch_feeds` / `copilot_sessions` / `copilot_messages` / `weekly_reviews`），启动 `copilot_messages` 残留 `running`→`aborted` 自愈，新增 `getStorageStats` / `cleanupStorageByCategory` / `runIntegrityCheck` / `vacuum` 存储体检 API，`retention.ts` 保护选题单引用素材；`vault-bridge` 白名单扩展至 4 前缀 + `byokApiKeyVaultKey` / `feedSyncSecretVaultKey`；`http-bridge` 新增 `createMobileByokFetch` / `createMobileFeedSyncFetchImpl`（https-only、拒绝 loopback 与 3xx）；新增 `media-service-bridge.ts` / `app-shortcut-bridge.ts`）
- [x] Wave W3（移动端业务引擎：`front-page-diff-service` / `rumor-desk-service` / `dossier-service` / `feed-sync-service` / `watches-and-discovery-service` / `ai-assistant-service` / `briefing-and-stats-service` / `storage-maintenance-service`；升级 `webdav-sync-service`（`dossier` / `dossier_item` / `web_watch` / `search_watch` 原生双向合并、`dossier_draft` 唯一透传、412 冲突恢复与自动同步守卫）、`interop-service`（Backup v4 `data.dossiers` / `data.r20` / `data.r21` 脱敏扩展）、`sync-service`（派生 R17/R18 + 生态同步钩子）、`audio-controller`（媒体服务桥接）。门禁：`typecheck` PASS、`verify:mobile:a1` 23/23、`verify:mobile:a2` 26/26、A3 端到端冒烟 PASS）
- [x] Wave W4（Android 原生与工程加固：`VaultCryptoCodec` 4 前缀白名单（`webdav-sync-secret` / `sync-passphrase` / `byok-api-key` / `feed-sync-secret`，与 `vault-bridge.ts` 完全一致）、新增 `MediaPlaybackStateCodec` + `GlassNewsMediaService`（原生 `MediaSession` + `Notification.MediaStyle` + `FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK`，`START_NOT_STICKY` 绝不常驻）+ `GlassNewsMediaPlugin`、`ShortcutActionParser` + `GlassNewsAppShortcutsPlugin` + `res/xml/shortcuts.xml`（4 快捷方式零权限）、`MainActivity` 注册 5 插件并分发快捷方式 Intent、`AndroidManifest.xml` 严守 4 权限（`INTERNET` / `ACCESS_NETWORK_STATE` / `FOREGROUND_SERVICE` / `FOREGROUND_SERVICE_MEDIA_PLAYBACK`）并注册 MediaService、`build.gradle` `versionCode 101` / `versionName "0.1.1"` + 无密钥 Release 签名脚手架（gitignored `keystore.properties` 或 `GLASSNEWS_*` 环境变量）、`proguard-rules.pro` R8 保活、删除 `ExampleUnitTest.java` 并补齐 `MediaPlaybackStateCodecTest` / `ShortcutActionParserTest` / `VaultCryptoCodecTest` 4 前缀、四语 `values{,-zh-rCN,-ja,-ko}/strings.xml` 媒体与快捷方式标签、`.github/workflows/android-debug.yml` 升级 A3 门禁 + R8 Release 校验 + 4 权限核验；A2 静态护栏测试同步演进至 4 权限/5 插件基线。门禁：`typecheck` PASS、`verify:mobile:a1` 23/23、`verify:mobile:a2` 26/26；真实 Gradle JUnit/APK/R8 构建留待 W7 D 盘工具链实测）
- [ ] Wave W5–W7（四语 `mobile-a3` UI、7 份 A3 单测与 E2E、D 盘真实构建与收官验收，待续）
