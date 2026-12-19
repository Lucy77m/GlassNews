# GlassNews Mobile Stage A3 — Spec Handoff

## 1. 范围边界与已锁定决策（D1–D8）

- **Stage A3 交付（全能力收口与生产就绪）**：
  - **W0（设计账本与门禁脚手架）**：`docs/design/mobile-a3/{brief,spec-handoff,implementation-plan}.md` + 2 篇 ADR（`mobile-a3-byok-dossiers-and-intelligence.md`、`mobile-a3-ecosystem-tablet-and-android-production.md`）；`package.json` 新增 `verify:mobile:a3`（指向 7 份 `tests/mobile-a3-*.test.ts`，W6 落地实体）；更新 `AGENTS.md` 目录索引与 `plans/CURRENT.md`。**不新增任何 `dependencies`**。
  - **W1（纯 TS 共享核心抽离 + 桌面零退化复用）**：抽离 `src/core/{report-diff-pure,rumor-pure,feed-sync-protocols-pure,feed-discovery-pure,web-watch-pure,search-watch-pure,byok-provider-pure,briefing-stats-pure}.ts`（零 `node:*` / `electron` / `linkedom` / `Buffer` / `process`），桌面 `electron/backend/` 对应文件改为薄壳复用；`core-portability` + `verify:r17/r18/r20/r21/r22` + `typecheck` + `build` 全绿零退化。**（已完成：提交 `feb8730`）**
  - **W2（移动端存储 schema v2 → v3 + 原生桥接）**：新增 13 张表、三驱动（SQLite / IndexedDB / InMemory）幂等迁移、启动自愈残留 `running` → `aborted`、留存保护与体检 API；扩展 `vault-bridge.ts`（4 前缀白名单）、`http-bridge.ts`（`createMobileByokFetch` / `createMobileFeedSyncFetchImpl`）、新增 `media-service-bridge.ts`、`app-shortcut-bridge.ts`。
  - **W3（移动端业务引擎）**：`front-page-diff-service` / `rumor-desk-service` / `dossier-service` / `feed-sync-service` / `watches-and-discovery-service` / `ai-assistant-service` / `briefing-and-stats-service` / `storage-maintenance-service`；升级 `webdav-sync-service`（dossier/dossier_item/web_watch/search_watch 原生双向合并、412 恢复、自动同步守卫）、`interop-service`（Backup v4 脱敏扩展）、`sync-service`、`audio-controller`。
  - **W4（Android 原生与工程加固）**：扩展 `VaultCryptoCodec.java` 4 前缀白名单；新增 `MediaPlaybackStateCodec` / `GlassNewsMediaService` / `GlassNewsMediaPlugin` / `ShortcutActionParser` / `GlassNewsAppShortcutsPlugin` / `res/xml/shortcuts.xml`；更新 `MainActivity` 与 `AndroidManifest`（严守 4 权限）；`build.gradle` 版本与无密钥 Release 签名脚手架；`proguard-rules.pro` R8 保活；清理 `ExampleUnitTest.java` 并补 JUnit 4；升级 `.github/workflows/android-debug.yml`。
  - **W5（四语词典 + 全量移动 UI + 平板自适应）**：`src/i18n/locales/{zh-CN,en-US,ja-JP,ko-KR}/mobile-a3.ts`；`MobileAdaptiveShell.tsx` 平板/折叠屏 65/35 双栏；R17 头版差异、风声观察室、副驾驶、精读微工具与按需 AI、选题单与 3:4 图卡、频道文件夹树/RSS 嗅探/FreshRSS & Miniflux/Search & Web Watch、晨报周报统计、设置 BYOK/WebDAV 自动同步 + 412 恢复/存储体检。
  - **W6（单测 + 双形态 E2E + 独立自审）**：7 份 `tests/mobile-a3-*.test.ts` + `e2e/mobile-a3.spec.ts`（手机 `390×844` 与平板 `820×1180` × 5 纸面 × 4 语言）+ `docs/design/mobile-a3/acceptance.md`。
  - **W7（D 盘真实构建 + 全量门禁 + 收官）**：`setup-android-toolchain-d.ps1 -Apply`（D 盘隔离）→ `build-android-debug.ps1 -RunTests` 跑通 `gradlew testDebugUnitTest assembleDebug` 与 `assembleRelease`（R8）；15 项门禁全量留证；真机手工交互如实标 `NOT_RUN`。

- **明确不做**：桌面重型多轮 Swarm、手机端公众号复杂排版器、思源回环直推、侵入式风控绕过爬虫、GPL/AGPL 源码、任何新第三方运行时依赖。

## 2. 不可违背的红线与验证门禁

- **Keystore 硬件保险箱双端镜像白名单**（`VaultCryptoCodec.java` 与 `src/mobile/native/vault-bridge.ts` 完全一致）：
  `^(?:webdav-sync-secret|sync-passphrase|byok-api-key|feed-sync-secret):[A-Za-z0-9._-]{1,80}$`
- **零明文凭据**：全仓 `src/mobile/` 0 处可执行 `localStorage`；所有密钥/口令绝不落入 SQLite 明文表、Backup v4、WebDAV 同步包或日志；`external_comment_cache` 绝不导出、绝不参与同步。
- **核心文件行数与 UI 护栏**：`src/mobile/MobileApp.tsx ≤ 350`；`src/mobile/views/MobileReaderView.tsx ≤ 450`；`electron/main.ts ≤ 350`（0 增长）；全 `src/mobile/`：0 处 `@/data/mock`、0 处 `dangerouslySetInnerHTML`、0 处 `liquid-glass`（`[data-glass-host] === 0`）、0 处裸 hex、0 处 `< 12px` 字体、全部可交互触控目标 `≥ 44px`、0 处硬编码中文 UI（全部走 `src/i18n/locales/{zh-CN,en-US,ja-JP,ko-KR}/mobile-a3.ts`）。
- **React Doctor**：`react-doctor@0.9.23` 必须 0 errors / 0 security / 0 accessibility 且 Score ≥ 85/100（消除渲染期 `ref.current` 写入与循环内串行 `await`）。
- **全站 HTTPS**：WebDAV / FreshRSS / Miniflux / BYOK / Ollama 仅允许 `https://`（公网默认放行，显式局域网开关才放行 `https://` RFC1918/Tailscale），硬拒 loopback 与 HTTP 3xx（`disableRedirects: true` / `redirect: 'error'`）；`AndroidManifest.xml` 与 `network_security_config.xml` 的 `cleartextTrafficPermitted="false"` 绝不放宽。
- **隔离与零发布**：仅改 `D:\GlassNews-mobile` 本地 `mobile` 分支，严禁触碰 `D:\GlassNews`（`main`）；严禁 `git push` / `git tag` / `gh release create`；`plans/` 顶层仅 `SPEC.md` 与 `CURRENT.md`；`src/components/liquid-glass/` diff 必须为空；提交作者统一 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`。

## 3. 移动端 SQLite Schema v3 契约（W2 落地）

`MOBILE_SCHEMA_VERSION` 由 `2` 升至 `3`，三驱动（`capacitor-sqlite-driver.ts`、`indexeddb-driver.ts`、`driver.ts` InMemory）同步幂等迁移，v1/v2 旧库无损升级。`sources` 幂等追加 `external_item_id` / `comment_rss_url`；新增 13 张表：

| 新表 | 用途 | WebDAV 同步 | Backup v4 |
| --- | --- | --- | --- |
| `report_revisions` | R17 报道版本历史（仅标题/导语/可信时间变化时追加） | 否 | 否 |
| `source_rank_history` | R15 排名快照（`new`/`surging`/`evergreen`） | 否 | 否 |
| `topic_rumor_state` | R18 传闻自动状态 + 本地手动覆写 | 否 | 否 |
| `topic_dossiers` | R19 多素材选题单（对齐桌面 R21 `dossier`） | **是** | **是**（`data.dossiers`） |
| `dossier_items` | R19 选题单条目（`dossier_item`） | **是** | **是**（`data.dossiers`） |
| `feed_sync_accounts` | FreshRSS/Miniflux 账号元数据（无密钥） | 否 | 元数据脱敏（`hasSecretConfigured:false`） |
| `feed_sync_item_map` | 远端 itemId ↔ 本地 `normalized_url` 映射 | 否 | 否 |
| `feed_sync_outbox` | 离线标已读/星标待冲刷队列 | 否 | 否（导出剥离） |
| `web_watch_sources` | R20 声明式无脚本网页监测源 | **是** | **是**（`data.r20`） |
| `search_watch_feeds` | R20 零 Key 主题搜索源 | **是** | **是**（`data.r20`） |
| `copilot_sessions` / `copilot_messages` | R20 副驾驶会话与消息（启动自愈 `running`→`aborted`） | 否 | 可选脱敏 |
| `weekly_reviews` | R21 晨报/周报缓存 | 否 | 可选（`data.r21`） |

## 4. Desktop ↔ Mobile WebDAV 双向字段对齐矩阵（以 `electron/backend/local-sync-merge.ts` 为准）

- `dossier` / `dossier_item` / `web_watch` / `search_watch`：移动端升级为 SQLite v3 原生实体，序列化/反序列化键名必须与桌面 R21 `buildLocalSyncEnvelope` 100% 字段对齐。
- `dossier_draft`：**继续留存 `sync_passthrough_entities` 无损透传**，防止手机同步误删桌面已生成的复杂创作草稿（移动端 `DESKTOP_PASSTHROUGH_KINDS` 收窄为 `new Set(['dossier_draft'])`）。
- 字段级 LWW + 墓碑合并删除不可复活；时间戳同分按 `deviceId` 决胜；凭据/口令/Cookie/离线正文/缓存绝不进入同步包。

## 5. Android 权限与安全增量

- 权限总数从 2 个严格限定为 **4 个**：`INTERNET`、`ACCESS_NETWORK_STATE`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`（**严禁 `POST_NOTIFICATIONS`、`WorkManager`**）。
- 保持 `android:allowBackup="false"`、`android:usesCleartextTraffic="false"`、`network_security_config`（`cleartextTrafficPermitted="false"`）、`CapacitorHttp.enabled: false`、`loggingBehavior: 'none'`。
- 前台媒体服务仅在播放时启动，停止/播完立即 `stopForeground(STOP_FOREGROUND_REMOVE)` + `stopSelf()`。

## 6. 全量验证门禁（W6–W7 全绿必需，串行实测)

1. `pnpm verify:mobile:a1` / `verify:mobile:a2` / `verify:mobile:a3`
2. `pnpm mobile:sync` + 扫描 `dist-mobile/assets/*.js`（`linkedom` / `ipcRenderer` / `electron/main` / `node:` / `__gn_dev_fetch` / `__GN_MOBILE_TEST_FETCH_BASE__` 均 0 命中）
3. `pnpm test:e2e:mobile`（A1 + A2 + A3 全绿）
4. `pnpm typecheck` / `pnpm verify:i18n` / `pnpm verify:skill-sync`
5. `npx --yes react-doctor@0.9.23 . --yes`（0 errors / 0 security / 0 accessibility / Score ≥ 85）
6. `pnpm verify:r17` / `verify:r18` / `verify:r20` / `verify:r21` / `verify:r22`
7. `pnpm exec vitest run --maxWorkers=4` / `pnpm build`
8. 架构/行数/安全静态红线核查（`MobileApp.tsx ≤ 350`、`MobileReaderView.tsx ≤ 450`、`electron/main.ts` 0 diff、`liquid-glass` 0 diff、`plans/` 顶层 2 份、0 裸 hex / 0 `<12px` / 0 `dangerouslySetInnerHTML` / 0 `localStorage`）
9. `pwsh.exe -NoProfile -File scripts/build-android-debug.ps1 -RunTests`（真实 JUnit 4 + Debug APK PASS + 4 权限核验）
10. Gradle R8 Release 编译校验（`assembleRelease` / `minifyReleaseWithR8` 无混淆缺类错误）

## 7. D 盘隔离工具链边界

- 默认 `-CheckOnly`；`-Apply` 仅写 `D:\tools\jdk-21`、`D:\Android\Sdk`、`D:\Android\.android`、`D:\Android\.gradle`；严禁写 C 盘缓存、严禁改系统环境变量/注册表。
- 未装真机/模拟器时，Keystore 硬件芯片、锁屏物理按键、系统分享面板等手工项如实标 `NOT_RUN`，不得宣称已完成。
