# GlassNews Mobile Stage A3 — 详细实施方案（Implementation Plan）

> 工作树与分支：`D:\GlassNews-mobile`（分支 `mobile`，严格独立于 `D:\GlassNews` 的 `main`）
> 基线：桌面 R22（SQLite v21）+ Mobile A1 `3530eda` + Mobile A2 `8b5ab0c`；A2 审查修复 Pre-Wave `6e568d0`；W1 纯核心抽离 `feb8730`
> 版本态：`0.1.1` 开发态 · **Mobile Stage A3**（严格零发布）

## 1. 目标与波次总览

Stage A3 完成移动端「全能力收口与生产就绪」：深度情报（R17 头版差异 + R15 微标、R18 风声观察室、R21 晨报周报统计）、R19 跨端选题单与轻创作、严格可选 BYOK AI 四件套、生态订阅（FreshRSS/Miniflux、feed_groups、RSS 嗅探、Search/Web Watch）、平板/折叠屏 65/35 大屏自适应与精读深水区、存储体检、Android 锁屏听读与零权限 App Shortcuts、R8/Release 加固，并首次在 D 盘隔离工具链跑通真实 Gradle JUnit + Debug/R8 构建。

| 波次 | 主题 | 关键产出 | 状态 |
| --- | --- | --- | --- |
| Pre-Wave | 基线收口 | 提交 18 个 A2 审查修复文件 `6e568d0` | 已完成 |
| **W0** | 设计账本 / ADR / 门禁脚手架 | 3 篇设计文档 + 2 篇 ADR + `verify:mobile:a3` + AGENTS/CURRENT 更新 | 本轮完成 |
| **W1** | 纯 TS 共享核心抽离 + 桌面零退化 | `src/core/` 8 个 `*-pure` 模块 + 桌面薄壳 | 已完成 `feb8730` |
| W2 | 存储 v2→v3 + 原生桥接 | 12 张新表 + 三驱动迁移 + vault/http/media/shortcut 桥 | 待办 |
| W3 | 移动业务引擎 | 8 个 service + webdav/interop/sync/audio 升级 | 待办 |
| W4 | Android 原生与工程加固 | MediaService/AppShortcuts/权限/Release/R8/JUnit/CI | 待办 |
| W5 | 四语 + 全量 UI + 平板自适应 | `mobile-a3.ts` + `MobileAdaptiveShell` + 各视图升级 | 待办 |
| W6 | 单测/E2E/自审 | 7 份 `mobile-a3-*.test.ts` + `e2e/mobile-a3.spec.ts` + acceptance | 待办 |
| W7 | D 盘真实构建 + 全量门禁 + 收官 | toolchain -Apply + JUnit/Debug/R8 + 15 门禁留证 | 待办 |

## 2. W0 交付明细（本轮）

```text
docs/design/mobile-a3/brief.md
docs/design/mobile-a3/spec-handoff.md
docs/design/mobile-a3/implementation-plan.md
docs/adr/mobile-a3-byok-dossiers-and-intelligence.md
docs/adr/mobile-a3-ecosystem-tablet-and-android-production.md
package.json          # 新增 "verify:mobile:a3"
AGENTS.md             # 第 2 节目录索引追加 A3 文档与 ADR
plans/CURRENT.md      # 标记 Stage A3 W0/W1 进度（plans/ 顶层仍仅 SPEC.md + CURRENT.md）
```
- `verify:mobile:a3` 指向 7 份 `tests/mobile-a3-*.test.ts`（W6 落地实体）：
  `mobile-a3-core-and-front-page` · `mobile-a3-storage-v3-and-maintenance` · `mobile-a3-dossiers-and-cards` · `mobile-a3-feed-sync-and-watches` · `mobile-a3-byok-and-copilot` · `mobile-a3-briefing-and-stats` · `mobile-a3-native-vault-media-shortcuts`。

## 3. W1 已完成明细（纯核心抽离）

新增 `src/core/`（零 Node/Electron/linkedom/Buffer/process，已过 `mobile-a1-core-portability`）：
- `report-diff-pure.ts`（含 R17 确定性评分 `scoreFrontPageHeadline` + R15 微标 `computeLifecycleBadges` / `computeClusterLifecycleBadges` / `platformKeyOf`）
- `rumor-pure.ts`（`classifySourceRumorSignal` / `classifyRumorDomain` / `resolveRumorTransition` / `RUMOR_NEUTRAL_DISCLAIMER`）
- `feed-sync-protocols-pure.ts`（FreshRSS/Miniflux 客户端，注入式 fetch，纯 `bytesToBase64` 替代 `Buffer`）
- `feed-discovery-pure.ts`（`dom-parser` + `feed-parser` + `watch-net-pure` 重写）
- `web-watch-pure.ts`（静态无脚本清洗 + 预览树 + 选择器测试，`dom-parser` + `selector-infer`）
- `search-watch-pure.ts`（零 Key URL 构建 + 排除/新鲜度/去重过滤）
- `byok-provider-pure.ts`（结构化 LLM 协议层 {openai/anthropic/ollama} + 辩论 Prompt + 副驾驶证据 Prompt 白名单校验 + 脱敏 + usage + 注入式 fetch）
- `briefing-stats-pure.ts`（日期/ISO 周键、确定性导语、连续阅读天数、日桶、域名分布）

桌面薄壳化 13 文件（导出/行为不变）：`report-diff`、`report-history`、`front-page`、`lifecycle`、`rumor-engine`、`feed-sync-protocols`、`feed-discovery`、`web-watch-engine`、`search-watch-engine`、`provider`、`briefing`、`reading-stats`、`weekly-review`。

## 4. W2 施工清单（存储 v3 + 原生桥接）

- `src/mobile/storage/schema.ts`：`MOBILE_SCHEMA_VERSION = 3`；新增 12 张表 DDL 与 Row 类型；`MobileSettings` / `DEFAULT_MOBILE_SETTINGS` 增量带默认值可选字段（`byokEnabled`、`byokProviders`、`byokActiveProviderId`、`byokCopilotTokenBudget`、`byokCommentTokenBudget`、`hideUnverifiedRumorsInFeed`、`readerFontFamily`、`readerLineHeight`、`webdavAutoSync`、`webdavAutoSyncWifiOnly`、`searchHistory`）。
- `driver.ts` / `capacitor-sqlite-driver.ts` / `indexeddb-driver.ts` / `retention.ts`：三驱动幂等迁移、`copilot_messages` `running`→`aborted` 自愈、12 张表 CRUD、留存保护（选题单引用/`pinned_offline`/`web_watch_sources`/`search_watch_feeds`/`weekly_reviews`）、存储统计 + `PRAGMA integrity_check`/`VACUUM` 封装。
- `vault-bridge.ts`：4 前缀白名单正则 + `byokApiKeyVaultKey` / `feedSyncSecretVaultKey`。
- `http-bridge.ts`：`createMobileByokFetch` / `createMobileFeedSyncFetchImpl`（强制 `https://`，显式 `allowLanSelfHosted` 放行 RFC1918/Tailscale，硬拒 loopback 与 3xx，BYOK 45s / 自托管 15s）。
- 新增 `media-service-bridge.ts`、`app-shortcut-bridge.ts`（Web 预览优雅降级 no-op）。

## 5. W3 施工清单（业务引擎）

`front-page-diff-service`（R17 头版 + `report_revisions`/`source_rank_history`）、`rumor-desk-service`（保留 `manual_override`）、`dossier-service`（CRUD + 一键收集 + `dossier-self-check` + `citation-export` + `export-xhs-cards` 3:4 PNG）、`feed-sync-service`（Keystore 凭据 + Outbox 先 flush 后 pull + 分类映射 `feed_groups`）、`watches-and-discovery-service`（RSS 嗅探 + Search/Web Watch CRUD 与静态预览）、`ai-assistant-service`（`askMobileLocalLibrary` 默认 Zero-AI + 四个按需 BYOK 增强）、`briefing-and-stats-service` + `storage-maintenance-service`。升级 `webdav-sync-service`（原生双向合并 + 412 恢复 + 防抖自动同步守卫）、`interop-service`（Backup v4 全凭据/评论缓存剥离）、`sync-service`、`audio-controller`（绑定 media-service-bridge）。

## 6. W4 施工清单（Android 原生与工程加固）

`VaultCryptoCodec.java`（4 前缀）、`MediaPlaybackStateCodec.java`、`GlassNewsMediaService.java`、`GlassNewsMediaPlugin.java`、`ShortcutActionParser.java`、`GlassNewsAppShortcutsPlugin.java`、`res/xml/shortcuts.xml`；`MainActivity` 注册 5 插件 + 分发分享/快捷方式 Intent；`AndroidManifest.xml` 严守 4 权限并注册 MediaService（`foregroundServiceType="mediaPlayback"`）；`build.gradle` `versionCode 101` / `versionName "0.1.1"` + 无密钥 Release 签名脚手架（`.gitignore` 忽略 `android/keystore.properties`/`*.jks`/`*.keystore`）；`proguard-rules.pro` R8 保活；删除 `ExampleUnitTest.java` 并补 JUnit 4（VaultCodec/Shortcut/MediaCodec）；`.github/workflows/android-debug.yml` 升级。

## 7. W5 施工清单（四语 + UI + 平板自适应）

`src/i18n/locales/{zh-CN,en-US,ja-JP,ko-KR}/mobile-a3.ts` 全量键集等价；`mobile.css` + `MobileAdaptiveShell.tsx`（<768px 单栏 4 Tab / ≥768px 35% + 65% 双栏 + `max-w-[740px]`，0 WebGL 玻璃）；`MobileApp.tsx ≤ 350`（`MobileStackRoute` 增 `rumor-desk`/`copilot`/`dossier`/`briefing`）；`MobileHotTab`/`MobileHotFrontPage`（R17 头版 + 微标 + 传闻角标）、`MobileRumorDeskView`、`MobileCopilotView`、`MobileChannelsTab`（文件夹树/RSS 嗅探/FreshRSS·Miniflux/Search·Web Watch）、`MobileReaderView ≤ 450`（拆出 `MobileReaderToolsBar`）、`MobileCommentsPanel`（AI 观点提炼 + 摘录）、`MobileTopicDetailView`（多视角研判卡 + 差异块 + 入单）、`MobileLibraryTab`（选题单/晨报周报入口）、`MobileSettingsTab`（BYOK/WebDAV 自动同步 + 412 恢复/存储体检）。

## 8. W6 施工清单（单测 + E2E + 自审）

7 份单测：core-and-front-page（R17 权重/差异防误报/辟谣语境/R15 微标/R18 传闻 + `src/core` 零 Node 门禁）、storage-v3-and-maintenance、dossiers-and-cards（桌面 R21 `buildLocalSyncEnvelope` ↔ 移动 `buildMobileSyncEnvelope` 双向字段互认 + `dossier_draft` 透传 + 学术引用时间诚实 + 3:4 图卡风险横幅）、feed-sync-and-watches、byok-and-copilot（全 Mock，零真实付费调用）、briefing-and-stats、native-vault-media-shortcuts（4 前缀 / Media 状态机 / Shortcut / 412 / Backup v4 剥离）。`e2e/mobile-a3.spec.ts` 覆盖 `390×844` 与 `820×1180` × 5 纸面 × 4 语言（0 横向溢出 / 0 glass / 0 XSS / 0 console·page errors）。

## 9. W7 施工清单（D 盘真实构建 + 收官）

`setup-android-toolchain-d.ps1 -Apply`（仅 D 盘，核验未写 C 盘、未改系统环境变量）→ `build-android-debug.ps1 -RunTests`（`gradlew testDebugUnitTest assembleDebug`，核查 merged manifest 权限严格 4 个）→ `gradlew assembleRelease`（R8 无缺类）；顺序跑完 15 项门禁并写入 `docs/design/mobile-a3/acceptance.md`；真机手工项如实标 `NOT_RUN`。

## 10. 验证计划

见 `spec-handoff.md` 第 6 节；W6–W7 全绿为收官前提。任何门禁如实交账，缺陷标 `WARN`/`NOT_RUN` 不得虚报。
