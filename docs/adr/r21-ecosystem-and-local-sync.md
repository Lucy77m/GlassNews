# ADR R21-01 · 生态互联与 Local-First 跨设备同步

- 状态：已采纳（Stage R21）
- 日期：2026-12-17

## 背景

用户在多设备与自托管阅读生态（FreshRSS / Miniflux / WebDAV / 本地同步文件夹）之间希望保持已读状态、收藏、高亮、选题单与分组一致，同时坚持 GlassNews「100% Local-First、零官方云端、零遥测、零凭据外泄」的底线。R16 曾冻结云同步，R21 以「不依赖官方服务器、用户自持存储」的 Local-First 方式解冻个人知识资产同步。

## 决策

1. **FreshRSS / Miniflux 双向同步（可选账号，零配置默认关闭）**
   - R43 更正：桌面只同步已读，收藏不同步，用户决定不再补做，见 [R43 ADR](r43-data-safety-and-honest-results.md)。
   - `feed-sync-protocols.ts` 纯 TS 实现 Google Reader API（`ClientLogin` / `subscription/list` / `stream/contents/reading-list` / `token` / `edit-tag`）与 Miniflux v1 REST（`X-Auth-Token` 或 Basic；`/v1/categories`、`/v1/feeds`、`/v1/entries`、`PUT /v1/entries`、`PUT /v1/entries/:id/bookmark`）；
   - `feed-sync-engine.ts` 通过 `ingestWatchItems()` 入库（保留真实 `publishedAt` 与音频 enclosure），分类映射 `feed_groups`；本地已读/收藏先写 `feed_sync_outbox`，同步先 flush outbox 再拉远端，支持断网重放与单账号隔离容错；启用账号并入 `syncBackendAll`；
   - 凭据仅经 `safeStorage` 存 `feed-sync-secret:<accountId>`，纳入 `isProtectedVaultKey()`、脱敏与备份剥离。
2. **OPML 2.0 嵌套文件夹树**
   - `src/lib/opml.ts` 新增 `parseOpmlTree(xml)`（任意深度 `<outline>` 文件夹，保留 `parseOpmlUrls()` 兼容）、`buildOpmlDocumentV2()`（导出分组树 + 注释元数据）与迁移包导入/导出。
3. **Local-First 跨设备同步**
   - **同步载体**：本地同步文件夹（`glassnews-sync/manifest.json` + `devices/<deviceId>.json` 原子写入重命名防冲突）与 WebDAV（纯 TS RFC 4918 `PROPFIND` / `MKCOL` / `GET` / `PUT` + `ETag` / `If-Match` 乐观锁）；
   - **同步范围**：仅个人知识资产（书签/追踪、三色高亮、已读状态、选题单与草稿、监测源/搜索源、OPML 分组、音频断点、脱敏设置子集）；严格排除密钥/Token/Cookie/离线正文图片/原始热榜大表/向量缓存；
   - **合并语义**：字段级 LWW + `local_sync_tombstones` 删除墓碑（删除不可复活），同时间戳按 `deviceId` 确定性决胜；`local_sync_runs` 审计，启动自愈残留 `running` → `aborted`；
   - **端到端口令加密（可选）**：`sync-crypto.ts` 纯 `node:crypto` `scryptSync` + AES-256-GCM（12B IV + 16B AuthTag），错误口令/密文篡改硬拒；口令仅存 `safeStorage` `sync-passphrase:default`，绝不写入同步包或设置文件。
4. **SSRF 护栏**
   - `assertSafeSelfHostedUrl(url, { allowLan })`：仅 `https://` 公网 + 显式 loopback（`127.0.0.1` / `localhost` / `[::1]`），仅显式 `allowLanSelfHosted` 放行 RFC1918 私网；硬拒绝 `169.254.169.254`、`0.0.0.0`、`fe80::`、`file:`、`javascript:`、`data:`、`gopher:`；所有请求 `redirect: 'error'`。

## 后果

- SQLite 增量至 v20（新增 10 张表与 `sources` 音频列）；Backup 保持 v4 并新增可选 `data.r21`，导出剥离 `text_embeddings_cache`、`feed_sync_outbox` 与全部密钥/口令状态。
- 新增 4 类受保护保险库前缀；`redaction.ts` 同步扩展。
- 未配置任何账号、WebDAV 或口令时，既有免费热点/阅读/听读/导出/统计 100% 开箱可用。
