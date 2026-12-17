# Stage R21 Brief · 生态互联 × Local-First 跨设备同步 × 大报出版自动化 × 播客/整理/统计 × 聚类双轨攻坚 × 工程大清债（v0.1.1 开发态 · 严格零发布）

## 1. 阶段目标

在不破坏 R0–R20 全部既有能力与门禁的前提下，把 GlassNews 从「零 Key 可精读、可听读、可查证」推进到「可互联、可同步、可出版、可整理、可持续维护」的桌面情报工作台：

1. **生态互联**：FreshRSS / Miniflux 双向阅读状态同步（Google Reader API 与 Miniflux v1 REST），OPML 2.0 嵌套文件夹树导入导出；不配置任何账号时全部既有功能 100% 可用。
2. **Local-First 跨设备同步**：本地同步文件夹（分设备文件 + 原子重命名）与纯 TypeScript RFC 4918 WebDAV 客户端（`ETag` / `If-Match` 乐观锁），可选端到端口令加密（`scrypt` + AES-256-GCM），字段级 LWW + 删除墓碑确定性合并；仅同步个人知识资产，绝不外泄密钥。
3. **大报出版自动化**：24h 多时段定时档位（`slotId+dateKey` 去重）、Zero-AI 7 天本地周报、单文件零 JS 大报 HTML 与沙箱离屏原生 PDF 导出、纯 TS SMTP（SMTPS 465 / STARTTLS 587）邮件投递。
4. **播客 / 整理 / 统计 / 体检**：RSS 音频附件解析与安全白名单入库、播客直通听读条与断点续播、本地阅读统计（7/30 天、连续天数、领域/域名分布、高噪零点击源）、批量整理与死链源一键停用、SQLite 体检（`integrity_check` / `VACUUM` / FTS5 重建）。
5. **聚类双轨攻坚（零作弊）**：Zero-AI 通用算法升级（仅基于 128 对 `tuning` 集与通用 IR/语言学原理）、修复 `report-diff` 辟谣引用传闻对象的合法语境、可选语义向量重排层（默认关闭、边界对触发、缓存、超时回退）；如实报告 `PASS` 或 `WARN_NOT_MET`。
6. **MCP 43 Tools / 7 Resources / 6 Prompts**：只读 `list_feed_sync_accounts` / `get_reading_stats` / `generate_weekly_review`，写门控 `export_briefing_html` / `trigger_local_sync`，Resource `glassnews://reading-stats`，Prompt `weekly_intelligence_review`。
7. **工程大清债**：拆分 9 个超长非玻璃核心文件，清零 React Doctor 安全与无障碍告警，达成 0 errors / 0 security / 0 accessibility / Score ≥ 85/100。

## 2. 核心决策

- SQLite 增量迁移至 **v20**（`electron/backend/r21-schema.ts`，幂等兼容 v13–v19，`healInterruptedR21Jobs` 把残留 `running` 的 `local_sync_runs` 归一化为 `aborted`）。
- Backup 保持 **v4**，`data` 新增可选 `r21` 块；导出剥离全部密钥/口令状态、`text_embeddings_cache` 与 `feed_sync_outbox`，导入归一化残留 `running`。
- 新增 4 类受保护保险库键：`feed-sync-secret:<accountId>`、`webdav-sync-secret:<profileId>`、`smtp-secret:default`、`sync-passphrase:default`，全部纳入 `isProtectedVaultKey()`、`redaction.ts` 与备份剥离。
- 全部 R21 IPC 位于 `electron/ipc/r21-ecosystem-ipc.ts`，经 `electron/ipc/index.ts` 挂载；`electron/main.ts` 保持 347/350 行零增长。
- 所有协议客户端（Google Reader API、Miniflux v1、WebDAV RFC 4918、SMTP RFC 5321/3207、OPML 2.0、AES-256-GCM）纯 TypeScript / Node 内置模块自研，零新增重型依赖、零 GPL/AGPL 源码。
- 新增 `[data-glass-host]` 严格为 0；核心文件行数上限不变；`src/components/liquid-glass/` 严禁修改。

## 3. 不做的事

- 不修改 `tests/fixtures/r17-corpus/aggregation-pairs.json` 与 `tests/fixtures/r18-change-corpus/change-pairs.json`，不查看或特化冻结 600 对验证集，不放宽 97% P / 90% R 门槛。
- 不引入任何 GPL/AGPL 源码、不引入新的重型 npm 依赖。
- 不改变默认 27 源（纯国内）/ 56 源（全球）与 4 套可选源包锁表结果。
- 不 `git push`、不打 tag、不创建 GitHub Release；打包产物只落在 `release/r21/`；不修改 `release/r16..r20/` 既有产物。
