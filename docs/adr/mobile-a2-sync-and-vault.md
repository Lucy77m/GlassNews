# ADR: Mobile Stage A2 — R21 WebDAV 端到端加密同步、桌面互通与 Android Keystore 硬件保险箱

- **状态**：Accepted（Mobile Stage A2）
- **背景**：Stage A1 仅支持本地 OPML 2.0 与 Backup v4 手动导入导出。用户需要在手机与桌面间跨设备持续同步收藏、追踪、划线批注、已读状态、听读断点、分组与偏好子集，同时严守 100% Local-First、零官方云端、零明文凭据与不误删桌面独有数据（选题单、网页监测源、搜索监测源）的安全红线。
- **决策**：
  1. **桌面 ↔ 手机字节级兼容的端到端加密（D3）**：
     - 引入 MIT `@noble/hashes@^2.5.1`（显式从 `@noble/hashes/scrypt.js` 导入），使用异步 `scryptAsync(N=16384, r=8, p=1, dkLen=32, maxmem=64*1024*1024)` 派生 32 字节密钥，避免阻塞 WebView 主线程。
     - 使用 WebCrypto `AES-GCM`（12 字节随机 IV、16 字节 `authTag`、AAD 固定为 `glassnews-sync-v1`）。由于 WebCrypto `encrypt()` 输出为 `ciphertext || authTag` 拼接，而桌面 `node:crypto` 分离存储 `ciphertext` 与 `authTag`，纯 TS 模块 `src/core/sync-crypto-pure.ts` 精准拆/合末 16 字节，保证与 `electron/backend/sync-crypto.ts` **双向字节级互解**。
  2. **无损透传与桌面零破坏互通补齐（D3）**：
     - 移动端仅解析并合并自身管理的实体（`bookmark / tracking / highlight / read_state / audio_state / feed_group / feed_group_member / settings_subset`）与不可复活墓碑；所有桌面独有实体（`dossier / dossier_item / dossier_draft / web_watch / search_watch`）原样存入 `sync_passthrough_entities` 表并在回传时无损带回，杜绝手机覆盖同步误删桌面工作台数据。
     - 桌面端在 `electron/backend/local-sync-merge.ts`、`local-sync-engine.ts` 与 `electron/ipc/r21-ecosystem-ipc.ts` 通过**可选参数**接入 `workspace-service.ts` 的 `savedArticles` 与 `trackings`，既打通真实双向同步，又保持既有 R21 无参调用与单测 100% 兼容、不改桌面 SQLite v21。
  3. **自托管局域网 WebDAV 安全隔离（D3）**：
     - 独立封装 `createSelfHostedMobileFetch`，仅在用户显式开启「允许局域网自托管 WebDAV」时放行 `https://` RFC1918 地址，并强制 `disableRedirects: true`、遇 `3xx` 直接报错绝不跟随，防止跨主机重定向泄露 `Authorization: Basic`；常规新闻采集 `createMobileFetch` 继续剥离 `Authorization`/`Cookie`。
  4. **零第三方依赖 Android 硬件加密保险箱（D4）**：
     - 自研 `GlassNewsVaultPlugin.java` + `VaultCryptoCodec.java`，基于 `AndroidKeyStore` 不可导出 AES-256-GCM 密钥与 12 字节随机 IV，密文落盘于 `MODE_PRIVATE` `SharedPreferences`，仅放行 `webdav-sync-secret:*` 与 `sync-passphrase:*` 白名单键。
     - Web 预览与 Playwright 环境下仅降级至进程内存 `Map` 并展示诚实提示，严禁将任何密码、口令或密钥写入 `localStorage`、SQLite 明文表、Backup v4、日志或同步包。
- **后果**：手机与桌面可通过任意标准 WebDAV 服务完成端到端加密双向同步，零明文凭据落盘，且对桌面既有 R21 契约与独有工作台数据保持零破坏。
