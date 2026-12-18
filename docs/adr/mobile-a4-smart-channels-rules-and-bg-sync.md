# ADR · Mobile A4 — 智能频道、本地 If-Then 规则与后台同步（JobScheduler）

- **状态**：Accepted（Stage A4，`v0.1.1` 开发态，零发布）
- **日期**：2026-12-18
- **影响范围**：`src/core/smart-channel-and-rules-pure.ts`、`src/mobile/engine/{smart-channel-service,automation-rules-service}.ts`、`src/mobile/storage/**`、`android/app/src/main/java/com/glassnews/app/mobile/**`、`AndroidManifest.xml`。

## 背景

移动端需要自定义智能频道（按关键词/分类/平台/热度/传闻状态动态聚合）与本地 If-Then 规则（条件 + 动作：星标、入选题单、离线缓存、通知摘要），并支持后台定时拉取关注源生成合批摘要。约束：零新增 Gradle 运行时依赖、严守 6 权限（严禁 `WAKE_LOCK`）、后台不唤醒 WebView、凭据零明文。

## 决策

1. **纯 TS 规则核心**：`smart-channel-and-rules-pure.ts` 零 Node/Electron，提供智能频道匹配器与 If-Then 求值器（支持跨午夜静默时段、冷却期、每日上限、唯一去重键 `(rule_id, entity_key)`），供移动端与单测直接复用。
2. **SQLite / IndexedDB schema v4**：新增 `smart_channels`、`local_automation_rules`、`rule_match_logs`（唯一索引去重）、`audio_play_queue`、`offline_image_cache`、`lan_transfer_runs`；三驱动幂等迁移并兼容 v1–v3 旧库（老库自动置 `onboardingCompleted = true`）。`MobileTombstoneKind` 扩展 `'smart_channel' | 'automation_rule'`，经 WebDAV 字段级 LWW + 墓碑合并；`rule_match_logs` / `offline_image_cache` / `lan_transfer_runs` 不同步不导出。
3. **后台定时摘要用原生 API 26+ `JobScheduler` 替代 `WorkManager`**：不引入 `androidx.work:work-runtime`，避免带入 `WAKE_LOCK` 等多余权限。`GlassNewsBgSyncJobService` 以 `JobInfo.Builder.setPersisted(true)`、可配 `NETWORK_TYPE_UNMETERED`（仅 Wi-Fi）、`setRequiresBatteryNotLow(true)` 调度；纯 Java `HttpsURLConnection`（`setInstanceFollowRedirects(false)` + 严格仅公网 HTTPS SSRF 校验）+ `XmlPullParser` 解析关注 RSS/Atom，按静默时段/每日限额/关键词规则发**单条合批摘要通知**，命中结果写入 `background_sync_inbox.json` 供 `sync-service` 消费。Android 13+ 仅在用户主动开启通知时申请 `POST_NOTIFICATIONS`；`RECEIVE_BOOT_COMPLETED` 仅用于重调度持久任务。
4. **配置桥接**：TS 侧 `automation-rules-service` 生成脱敏 `background_sync_config.json`（仅 URL 列表、间隔、静默时段、限额，绝无凭据/密钥），经 `GlassNewsBgSyncPlugin` 交给原生。后台服务不加载 WebView，不读取 Keystore。
5. **去重与限流**：规则命中以 `(rule_id, entity_key)` 唯一索引幂等落库；静默时段与 `dailyNotificationCap` 在 TS 与原生两侧一致求值；跨午夜静默时段统一按分钟区间判断。

## 后果

- **正面**：零新增依赖、零 `WAKE_LOCK`，权限保持在精确 6 项；智能频道与规则可离线可用且在 WebDAV 多设备间合并；后台摘要不唤醒 WebView、不落凭据。
- **约束/风险**：原生 RSS 解析仅支持标准 RSS 2.0/Atom 公开源，复杂站点需以 TS 侧同步兜底；`JobScheduler` 实际触发时机受系统 Doze 影响，验收以单测与静态权限断言为准，真机后台调度行为若未实测如实标 `NOT_RUN`。
- **迁移**：v1–v3 旧库无损升级 v4；旧 `settings.json` 与 Backup v4 保持兼容，新增字段均为带默认值可选字段。
