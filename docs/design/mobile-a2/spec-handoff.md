# GlassNews Mobile Stage A2 — Spec Handoff

## 1. 范围边界与已锁定决策（D1–D9）

- **Stage A2 交付**：
  - **W0（依赖、文档与 D 盘工具链）**：新增 5 个 MIT `dependencies`（`@noble/hashes@^2.5.1`、`@capacitor/network@^9.0.2`、`@capacitor/haptics@^9.0.0`、`@capacitor/filesystem@^9.0.0`、`@capacitor/splash-screen@^9.0.2`），更新 `THIRD_PARTY_NOTICES.md`、`package.json`（`verify:mobile:a2`）、设计文档与 2 篇 ADR、D 盘工具链脚本 `scripts/setup-android-toolchain-d.ps1` 与升级 `scripts/build-android-debug.ps1`。
  - **W1（纯 TS 共享核心抽离 + 桌面 R21 零破坏互通）**：抽离 `src/core/{watch-net-pure,comments/*,sync-crypto-pure,webdav-client-pure,local-sync-merge-pure,provenance-pure,podcast-audio-pure,keyword-filter}.ts`（零 Node/Electron/linkedom/Buffer 污染），桌面端薄壳复用零退化；在 `electron/backend/local-sync-merge.ts`、`local-sync-engine.ts`、`electron/ipc/r21-ecosystem-ipc.ts` 通过可选参数接入 `savedArticles` 与 `trackings`，不改桌面 SQLite v21。
  - **W2（移动端存储 schema v1 → v2 + 原生桥接）**：`sources` 幂等追加 5 列 + 8 张新表（`article_highlights`、`reading_progress`、`audio_playback_state`、`feed_groups`、`feed_group_members`、`external_comment_cache`、`sync_passthrough_entities`、`local_sync_runs`），三驱动（SQLite / IndexedDB / InMemory）同步落实；实现 `createSelfHostedMobileFetch`（`disableRedirects: true` 遇 3xx 直接报错）、`vault-bridge.ts`、`tts-bridge.ts`、`share-target-bridge.ts` 并升级 `device-bridge.ts`。
  - **W3（移动端业务引擎）**：`comments-service.ts`、`webdav-sync-service.ts`、`audio-controller.ts`、`highlights-service.ts`、`offline-pack-service.ts`，升级 `sync-service.ts` 与 `interop-service.ts`（Backup v4 绝不导出密钥/口令/评论缓存）。
  - **W4（3 个零第三方依赖 Android Java 插件 + 图标/启动页 + JUnit + CI）**：`VaultCryptoCodec` + `GlassNewsVaultPlugin`、`GlassNewsTtsPlugin`、`ShareUrlExtractor` + `GlassNewsShareTargetPlugin`（在 `MainActivity.onCreate` 于 `super.onCreate` 前注册并重写 `onNewIntent`）；`AndroidManifest.xml` 仅追加 `ACTION_SEND` `text/plain`（权限严守 2 个）；定制编辑大报矿石纸面 Adaptive Icon 与 `SplashScreen`（`#F3F4F6`）；JUnit 4 单测与 `.github/workflows/android-debug.yml` 升级。
  - **W5（四语词典 + 全量移动端 UI 升级）**：`src/i18n/locales/{zh-CN,en-US,ja-JP,ko-KR}/mobile-a2.ts`；路由/Tab `scrollY` 恢复与 6s 双向回顶胶囊、全局 `MobileAudioMiniBar.tsx`、分享接收直达精读器、轻量去噪三件套、增量加载/未读筛选/批量已读、精读器进度条/断点/3 色划线批注/灯箱/蜂窝省流/听读高亮/按需热议、收藏第 5 分段「划线批注」+ 离线预缓存、设置模块化卡片。
  - **W6（单测、E2E、独立自审与全量门禁）**：6 个 `tests/mobile-a2-*.test.ts`、`e2e/mobile-a2.spec.ts`、独立安全/互通自审与 `docs/design/mobile-a2/acceptance.md`。
- **明确延后至 Stage A3**：BYOK AI、选题单（Dossiers）、独立风声观察室、网页监测源、FreshRSS/Miniflux。

## 2. 不可违背的红线与验证门禁

- **隔离与零发布**：仅修改 `D:\GlassNews-mobile` 本地 `mobile` 分支，严禁触碰 `D:\GlassNews`（`main`），严禁 `git push` / `git tag` / `gh release create`；`plans/` 顶层仅保留 `SPEC.md` 与 `CURRENT.md`；提交作者统一 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`。
- **光学、安全与行数**：`[data-glass-host] === 0`；0 `dangerouslySetInnerHTML`；0 裸 hex；字体 `≥ 12px`；触控目标 `≥ 44px`；`src/mobile/MobileApp.tsx ≤ 350`；`electron/main.ts ≤ 350`（0 行增长）；`src/components/liquid-glass/` 0 改动；严禁明文凭据写 `localStorage` / SQLite / Backup v4 / 日志 / 同步包；`external_comment_cache` 不导出不参与同步；Android 权限仅 `INTERNET` 与 `ACCESS_NETWORK_STATE`，保持 `allowBackup="false"`、`usesCleartextTraffic="false"`、`CapacitorHttp.enabled: false`、`loggingBehavior: 'none'`。
- **D 盘工具链边界**：绝不静默修改系统全局环境变量，绝不往 C 盘安装 JDK/SDK 或写缓存；全部路径锁定在 `D:\tools\jdk-21`、`D:\Android\Sdk`、`D:\Android\.android`、`D:\Android\.gradle`；未安装时本地 Gradle/真机验证如实标 `NOT_RUN`。
- **全量门禁**：`pnpm verify:mobile:a1`、`pnpm verify:mobile:a2`、`pnpm mobile:sync`（+ 产物泄漏扫描）、`pnpm test:e2e:mobile`、`pnpm typecheck`、`pnpm verify:i18n`、`pnpm verify:skill-sync`、`npx --yes react-doctor@0.9.23 . --yes`（0 errors / 0 security / 0 accessibility / Score ≥ 85）、`pnpm verify:r21`、`pnpm verify:r22`、`pnpm exec vitest run --maxWorkers=4`、`pnpm build`、`pwsh.exe -NoProfile -File scripts/build-android-debug.ps1 -CheckOnly -RunTests`、`scripts/setup-android-toolchain-d.ps1 -CheckOnly`。
