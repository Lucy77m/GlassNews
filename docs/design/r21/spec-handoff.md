# Stage R21 Spec Handoff · 生态互联 / Local-First 同步 / 大报出版自动化 / 播客整理统计 / 聚类双轨 / 工程清债

> 基线：提交 `ea8060a`（Stage R20 收官，SQLite v19，Backup v4，38 MCP Tools / 6 Resources / 5 Prompts）。
> 本文件是 R21 的冻结契约摘要，实现与验收以本文件 + [acceptance.md](acceptance.md) 为准。

## 1. 持久层（SQLite v20）

`electron/backend/r21-schema.ts` 导出 `migrateR21Ecosystem(db)` 与 `healInterruptedR21Jobs(db)`：

- `sources` 幂等 `ensureColumn` 追加：`audio_url TEXT`、`audio_mime TEXT`、`audio_duration_sec INTEGER`。
- 新表：
  - `feed_groups`（OPML/同步分组树：`id`, `name`, `parent_id`, `sort_order`, `source`, `created_at`, `updated_at`）
  - `feed_group_members`（`group_id`, `feed_url`, `feed_title`, `created_at`，主键 `(group_id, feed_url)`）
  - `feed_sync_accounts`（`provider` = `freshrss` / `miniflux`，`base_url`, `username`, `enabled`, `allow_lan_self_hosted`, 同步健康列）
  - `feed_sync_item_map`（`account_id`, `remote_id`, `local_source_id`, `remote_state`, `synced_at`，主键 `(account_id, remote_id)`）
  - `feed_sync_outbox`（`id`, `account_id`, `remote_id`, `action` = `mark_read` / `unread` / `star` / `unstar`, `payload_json`, `attempts`, `last_error`, `created_at`，索引 `account_id, created_at`）
  - `audio_playback_state`（`audio_url` 主键，`kind` = `article` / `podcast`，`position_sec`, `duration_sec`, `rate`, `updated_at`）
  - `weekly_reviews`（`id`, `week_key UNIQUE`, `range_start`, `range_end`, `generated_at`, `payload_json`, `topic_ids_json`）
  - `local_sync_tombstones`（`entity_kind`, `entity_id`, `deleted_at`, `device_id`，主键 `(entity_kind, entity_id)`）
  - `local_sync_runs`（`id`, `mode` = `folder` / `webdav`, `status` = `running` / `completed` / `failed` / `aborted`, `started_at`, `completed_at`, `stats_json`, `error_message`）
  - `text_embeddings_cache`（`text_hash` 主键，`model`, `vector_json`, `dimensions`, `created_at`, `last_used_at`）
- `schema_meta.version = '20'`；`healInterruptedR21Jobs` 把残留 `local_sync_runs.status = 'running'` 置为 `'aborted'`。
- `storage-maintenance.ts`：`weekly_reviews.topic_ids_json` 关联议题纳入留存保护；清理上限 `text_embeddings_cache` LRU ≤ 20,000、`local_sync_runs` ≤ 100、`local_sync_tombstones` 90 天。

## 2. 凭据隔离、脱敏与备份

- `electron/settings-service.ts`：
  - 前缀：`FEED_SYNC_SECRET_PREFIX = 'feed-sync-secret:'`、`WEBDAV_SYNC_SECRET_PREFIX = 'webdav-sync-secret:'`、`SMTP_SECRET_KEY = 'smtp-secret:default'`、`SYNC_PASSPHRASE_KEY = 'sync-passphrase:default'`；
  - 读写删 API：`readFeedSyncSecret / saveFeedSyncSecret / deleteFeedSyncSecret`、`readWebdavSyncSecret / saveWebdavSyncSecret / deleteWebdavSyncSecret`、`readSmtpSecret / saveSmtpSecret / deleteSmtpSecret`、`readSyncPassphrase / saveSyncPassphrase / deleteSyncPassphrase`；
  - 全部纳入 `isProtectedVaultKey()`，`listCredentialSummaries()` 跳过，`clearAllCredentialsVault()` 不误删。
- `electron/mcp/redaction.ts`：新增前缀脱敏 `feed-sync-secret:`、`webdav-sync-secret:`、`smtp-secret:`、`sync-passphrase:`，`Basic <b64>`、`GoogleLogin auth=`、`X-Auth-Token`；`SAFE_METRIC_KEYS` 增加 `hasSecretConfigured`、`hasPasswordConfigured`、`hasPassphraseConfigured`、`hasFeedSyncSecretConfigured`、`hasWebdavSecretConfigured`、`hasSmtpSecretConfigured`、`passphraseProtected` 等安全布尔字段。
- `electron/backup-service.ts`：`BACKUP_SCHEMA_VERSION = 4` 不变，新增可选 `data.r21`（`feedGroups`、`feedGroupMembers`、`feedSyncAccounts`（剥离密钥与状态标志）、`audioPlaybackState`、`weeklyReviews`、`localSyncTombstones`）；导出剥离 `text_embeddings_cache` 与 `feed_sync_outbox`、所有密钥/口令状态；导入把残留 `running` 归一化为 `aborted`。

## 3. SettingsV1 扩展（全部可选、带默认值、旧配置与备份 v4 可读）

- `briefing.scheduleSlots?: BriefingScheduleSlot[]`（24h 多时段档位：`id`, `time`, `enabled`, `kind` = `briefing` / `weekly`, `days` 0–6, `emailEnabled`）
- `briefing.smtp?: SmtpSettings`（`enabled`, `host`, `port`, `security` = `tls` / `starttls`, `username`, `from`, `to[]`, `subjectPrefix`, `hasPasswordConfigured`）
- `sync?: LocalSyncSettings`（`enabled`, `mode` = `folder` / `webdav`, `folderPath`, `webdav?: { url, username, remotePath, allowLanSelfHosted, hasSecretConfigured }`, `passphraseProtected`, `hasPassphraseConfigured`, `deviceName`）
- `byok.embeddingRerank?: EmbeddingRerankSettings`（`enabled` 默认 `false`, `provider` = `ollama` / `openai`, `baseUrl`, `model`, `allowLan`, `timeoutMs` 默认 8000）

## 4. 同步协议与 SSRF 护栏

- `electron/backend/url-safety.ts`：`assertSafeSelfHostedUrl(url, { allowLan })` 仅允许 `https://` 公网 + 显式 loopback（`127.0.0.1` / `localhost` / `[::1]`），仅 `allowLan === true` 放行 RFC1918 私网；永远拒绝 `169.254.169.254`、`0.0.0.0`、`fe80::`、`file:`、`javascript:`、`data:`、`gopher:`；请求 `redirect: 'error'`。
- FreshRSS（Google Reader API）：`POST /api/greader.php/accounts/ClientLogin`、`GET subscription/list`、`GET stream/contents/reading-list`、`GET token`、`POST edit-tag`；认证 `Authorization: GoogleLogin auth=...`。
- Miniflux v1：`X-Auth-Token` / Basic，`/v1/categories`、`/v1/feeds`、`/v1/entries`、`PUT /v1/entries`、`PUT /v1/entries/:id/bookmark`。
- 双向同步：先 flush `feed_sync_outbox` 再拉远端；远端入库经 `ingestWatchItems()`（保留真实 `publishedAt` 与音频 enclosure），分类映射至 `feed_groups`；启用账号并入 `syncBackendAll`；单账号隔离容错。
- Local-First 同步：`sync-crypto.ts`（`scryptSync` + AES-256-GCM 12B IV + 16B AuthTag，错误口令/篡改硬拒）；`local-sync-merge.ts`（仅个人知识资产，字段级 LWW + 墓碑确定性合并，删除不可复活，同时间戳按 `deviceId` 决胜）；`webdav-client.ts`（RFC 4918 `PROPFIND` / `MKCOL` / `GET` / `PUT` + `ETag` / `If-Match`）；`local-sync-engine.ts`（`glassnews-sync/manifest.json` + `devices/<deviceId>.json` 原子重命名，`local_sync_runs` 审计）。
- SMTP：`smtp-client.ts` 纯 TS `node:net` / `node:tls`，强制 TLS/STARTTLS（465/587，`rejectUnauthorized: true`），`AUTH PLAIN/LOGIN`，RFC 2047 UTF-8 主题，`multipart/alternative`，头字段禁止 `\r` / `\n`，单封 ≤ 2 MB，遵守静默时段与限流。
- 播客音频 URL：仅 `https://` + 合法 `audio/*` MIME 或 `.mp3/.m4a/.ogg/.opus/.wav/.aac` 白名单，禁止私网与本地协议。
- 大报 HTML：100% `escapeHtml()`，零 `<script>`、零 `on*`、零外部远程 CDN/字体；PDF 使用隐藏离屏窗口（`sandbox: true`, `javascript: false`, `nodeIntegration: false`, `webSecurity: true`）。

## 5. 聚类双轨与 MCP 扩展

- Zero-AI：仅基于 128 对 `tuning` 集与通用 IR/语言学原理；`report-diff.ts` `detectStatus` 允许辟谣方合法引用“网传/传闻/rumor/leak”作为被否定对象，保持同文本自相矛盾拦截。
- 可选 Embedding 重排：`embedding-reranker.ts` 默认关闭，支持 Ollama `/api/embed` 与 OpenAI `/v1/embeddings`，`text_embeddings_cache` 哈希缓存，仅边界对 `0.14 ≤ lexical < 0.36` 触发，超时 8s 回退词法分。
- MCP 43 Tools / 7 Resources / 6 Prompts：新增只读 `list_feed_sync_accounts` / `get_reading_stats` / `generate_weekly_review`，写门控 `export_briefing_html`（仅 Vault 安全子目录）/ `trigger_local_sync`（仅触发已预配置同步），Resource `glassnews://reading-stats`，Prompt `weekly_intelligence_review`。

## 6. 工程清债与 UI

- 9 个超长非玻璃核心文件拆分，保留全部既有导出签名与测试兼容。
- React Doctor 0 errors / 0 security warnings / 0 accessibility warnings / Score ≥ 85/100。
- 播客直通听读条、单文 PDF / 大报 HTML 导出、批量整理与阅读统计、24h 可视化定时时间轴、SMTP 投递卡、FreshRSS/Miniflux 同步面板、OPML 2.0 文件夹树、Local-First 同步面板、SQLite 体检面板；四语 `r21.ts` 键集 100% 等价。
