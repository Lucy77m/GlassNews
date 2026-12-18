# GlassNews Mobile Stage A4 — Spec Handoff

## 1. 范围边界与波次交付

- **W0（设计账本与门禁入口）**：`docs/design/mobile-a4/{brief,spec-handoff,implementation-plan}.md` + 3 篇 ADR + `package.json` 新增 `verify:mobile:a4` / `build:mobile:release`（不改 `dependencies`）+ `AGENTS.md` 索引 + `plans/CURRENT.md`。
- **W1（A3 清债 + 12 项未接线引擎闭环）**：图卡二进制写入与选题单闭环、`MobileConfirmSheet` / `MobileAddToDossierSheet`、原生媒体毫秒/耳机暂停/`onSeekTo`、TTS 播完停服务、`AUDIOFOCUS_GAIN`、快捷方式原子分发、阅读器排版变量与 7 项微工具、传闻过滤、搜索四语与范围、Outbox 回推、账号/文件夹/Watch 管理、副驾驶持久化与中止、WebDAV 自动同步与 412 恢复、BYOK 测试与清除、存储体检四语、清除裸 `<a target="_blank">`、修复 `async-await-in-loop`。
- **W2（纯核心 + SQLite v4）**：`src/core/smart-channel-and-rules-pure.ts`、`src/core/lan-transfer-protocol-pure.ts`；三驱动 schema v3→v4 幂等迁移（6 张新表）；`MobileSettings` A4 可选默认字段；留存与清理分类扩展。
- **W3（移动业务引擎 + 桌面局域网直传）**：`smart-channel-service`、`automation-rules-service`、`offline-image-cache-service`、`audio-queue-service`、`lan-transfer-client-service`、`widget-snapshot-service`；`sync-service` / `webdav-sync-service` / `interop-service` 扩展；桌面 `electron/backend/lan-transfer-server.ts` + `electron/ipc/lan-transfer-ipc.ts` + `LanMobileTransferCard`。
- **W4（Android 原生层）**：`BackgroundSyncConfigCodec` + `GlassNewsBgSyncJobService` + `GlassNewsBgSyncPlugin`；`LanPinningVerifier` + `GlassNewsLanTransferPlugin`；`WidgetSnapshotCodec` + `GlassNewsFrontPageWidgetProvider` + `GlassNewsWidgetPlugin` + 布局/信息 XML；`MainActivity` 8 插件 / 预测返回 / Edge-to-Edge Insets；Manifest 精确 6 权限；`versionCode 102`；R8 保活；四语 strings；JUnit 4 扩充。
- **W5（四语词典 + 全量 UI）**：`mobile-a4.ts` 四语；`MobileSmartChannelsView`、`MobileRulesView`、`MobileLanTransferSheet`、`MobileAudioQueueSheet`、`MobileOnboardingModal`、`SwipeableMobileRow`、`MobilePinchLightbox`；独立双栏滚动与 Tab 保活；`MobileSettingsTab` 新卡片。
- **W6（瘦身/字体/CSP/Doctor/Release 流水线）**：`mobile-i18n-loader.ts`、`React.lazy`、`manualChunks`、latin-only woff2、严格 CSP、拆瘦组件、`react-doctor ≥ 90`、`scripts/build-android-release.ps1`。
- **W7（单测/E2E/androidTest/设备脚本/自审）**：8 份 `tests/mobile-a4-*.test.ts`、`e2e/mobile-a4.spec.ts`、`GlassNewsMobileSmokeTest.java`、`scripts/verify-android-device.ps1`。
- **W8（全量 18 项门禁 + 验收）**：串行实测留证 `artifacts/mobile-a4/`，撰写 `docs/design/mobile-a4/acceptance.md`。

## 2. 不可违背红线

- 行数：`MobileApp.tsx ≤ 350`（目标 ≤ 260）、`MobileReaderView.tsx ≤ 450`（目标 ≤ 340）；`electron/main.ts` 0 diff；`src/components/liquid-glass/` 0 diff。
- 全 `src/mobile/`：0 `dangerouslySetInnerHTML`、0 可执行 `localStorage`、0 `window.confirm`、0 裸 `<a target="_blank">`、0 裸 hex、0 `< 12px` 字体、可交互触控目标 `≥ 44px`、0 `@/data/mock`、0 `[data-glass-host]`、0 硬编码中文 UI（四语 100% 走词典）。
- 零新增 npm / Gradle 运行时依赖；`plans/` 顶层仅 `SPEC.md` 与 `CURRENT.md`；未跟踪 `docs/assets/social-preview.miora` 原样。
- 凭据零明文：任何密钥/口令/配对码绝不写入 `settings.json`、SQLite 明文表、Backup v4、WebDAV 同步包、日志或局域网审计表；`external_comment_cache` 不导出不同步。
- 6 权限精确集合；`allowBackup="false"`、`usesCleartextTraffic="false"`、`cleartextTrafficPermitted="false"`、`CapacitorHttp.enabled: false`、`loggingBehavior: 'none'` 不放宽。
- Windows 含嵌套引号/正则管道/中文 UTF-8 的 PowerShell 一律写入临时 `.ps1` 经 `pwsh.exe -NoProfile -File` 执行；D 盘工具链仅写 `D:\tools\jdk-21`、`D:\Android\Sdk`、`D:\Android\.android`、`D:\Android\.gradle`。

## 3. 移动端 SQLite Schema v4 契约

`MOBILE_SCHEMA_VERSION` 由 `3` 升至 `4`，三驱动同步幂等迁移，v1/v2/v3 旧库无损升级（老库有数据时自动 `onboardingCompleted = true`）。新增 6 张表：

| 新表 | 用途 | 同步/备份 |
| --- | --- | --- |
| `smart_channels` | 自定义智能频道（include/exclude 关键词、分类、平台、最低热度、传闻过滤） | WebDAV 双向（LWW + 墓碑） |
| `local_automation_rules` | 本地 If-Then 规则（条件、动作、静默时段、冷却、每日上限） | WebDAV 双向（LWW + 墓碑） |
| `rule_match_logs` | 规则命中日志（唯一索引 `(rule_id, entity_key)` 去重） | 否 |
| `audio_play_queue` | TTS/播客连播队列（排序、当前项、断点） | 否 |
| `offline_image_cache` | 离线图片 LRU 缓存索引（`(pinned, last_accessed_at)`） | 否 |
| `lan_transfer_runs` | 局域网迁移审计（仅计数/耗时/结果，绝无明文密钥/配对码） | 否 |

`MobileSettings` 新增可选默认字段：`onboardingCompleted`、`backgroundSyncEnabled`、`backgroundSyncIntervalMinutes`、`backgroundSyncWifiOnly`、`notificationsEnabled`、`quietHoursStart`、`quietHoursEnd`、`dailyNotificationCap`、`sleepTimerMinutes`、`swipeGesturesEnabled`、`offlineImageCacheMaxMb`（默认 80）。`MobileTombstoneKind` 扩展 `'smart_channel' | 'automation_rule'`。

## 4. 桌面 ↔ 移动局域网直传与 `.gnxfer` 协议

- 桌面端纯 `node:crypto` 生成临时 ECDSA P-256 自签 X.509 v3 DER 证书，仅绑定 RFC1918/Tailscale 私有网卡随机端口，5 分钟或 1 次同步完成即自动关闭。
- 配对 URI：`gnpair://v1?host=...&port=...&fp=...&code=...`；仅 RFC1918/Tailscale 私有 IP、合法端口、64 位 hex 证书 SHA-256 指纹、高熵配对码；硬拒公网与回环。
- Android 端 `LanPinningVerifier` 以自定义 `X509TrustManager` 仅放行证书 SHA-256 指纹与 `fp` 字节级相等的临时证书；应用层再以配对码派生密钥执行 AES-256-GCM；硬拒 HTTP 3xx。
- `.gnxfer` 迁移包：口令派生（PBKDF2-SHA256）+ AES-256-GCM，可选「仅非敏配置 + 数据」或「含口令保护的 WebDAV / FreshRSS / BYOK 凭据快照」（导入直落 Keystore，不落 SQLite）。

## 5. 全量验证门禁（W8）

1. `pnpm verify:mobile:a1` / `a2` / `a3` / `a4`
2. `pnpm mobile:sync` + 扫描 `dist-mobile/assets/*.js`（0 禁用导入/Node 模块协议；首屏主 chunk ≤ 800 KB；0 冗余 `.woff`）
3. `pnpm test:e2e:mobile`（A1–A4 全绿）
4. `pnpm typecheck` / `pnpm verify:i18n` / `pnpm verify:skill-sync`
5. `npx --yes react-doctor@0.9.23 . --yes`（0 errors / 0 security / 0 accessibility，Score ≥ 90）
6. `pnpm verify:r17` / `r18` / `r20` / `r21` / `r22`
7. `pnpm exec vitest run --maxWorkers=4` + `pnpm build`
8. 静态架构/行数/安全红线核查
9. `pwsh.exe -NoProfile -File scripts/build-android-debug.ps1 -RunTests`
10. `pwsh.exe -NoProfile -File scripts/build-android-release.ps1`（R8 APK + `.aab` + 6 权限 + SHA-256 + 体积预算）
11. `gradlew assembleDebugAndroidTest`
12. `pwsh.exe -NoProfile -File scripts/verify-android-device.ps1 -TryHeadlessAvd`（不可行如实 `NOT_RUN`）

## 6. 零发布与提交规范

- 本地按 W0–W8 逐波提交（9 个提交），作者与提交者统一 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`。
- 严禁 `git push` / `git tag` / `gh release create` 或修改远端；未跟踪文件保持原样不提交不删除。
