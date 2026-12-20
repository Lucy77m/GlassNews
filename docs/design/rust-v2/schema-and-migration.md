# GlassNews Rust v2 — SQLite `STRICT` Schema v1 与迁移策略

> 上级规范：[SPEC.md](../../../plans/SPEC.md) · 相关：[架构设计](architecture.md) · [三层验证护栏](verification-and-rattle-guardrails.md) · [实施路线图](roadmap.md)

## 1. 为什么重铸 `STRICT` Schema v1（而不是直连 v23）

`v0.1.1` 的 SQLite v23 是从 v13 一路经历 R14–R24 共 10+ 轮增量补丁叠加出来的（60 张普通表 + 1 张 FTS5 虚表 = **61 张表**），存在历史冗余列、混合时间格式（部分 ISO 字符串与空串混杂）、弱类型列以及兼容旧迁的约束折衷。

Rust 分支已锁定**大胆重铸全新 SQLite `STRICT` Schema v1**，同时以**无损导入器**完整承接 `v0.1.1` 真实数据与 Backup v4：

- **强类型约束**：所有普通表启用 SQLite `STRICT` 模式，杜绝隐式类型转换脏数据。
- **统一时间语义**：所有时间戳统一为 `INTEGER`（Unix 毫秒 UTC）；与报道发布相关的表强制附带 `time_trust TEXT NOT NULL CHECK (time_trust IN ('source_published','source_updated','observed_only','unknown'))`，并在 SQL 层约束：当 `time_trust IN ('observed_only','unknown')` 时，`published_at_ms IS NULL`！**把 R17「绝不把采集时刻伪装成发布时间」写死在数据库不变量里。**
- **JSON 列强校验**：仍需存结构化载荷的列显式加 `CHECK (json_valid(col))`。
- **连接 PRAGMA 基线**：写连接强制 `PRAGMA foreign_keys = ON`、`PRAGMA journal_mode = WAL`、`PRAGMA synchronous = NORMAL`、`PRAGMA wal_autocheckpoint = 1000`、`PRAGMA journal_size_limit = 67108864`；只读 MCP/CLI 查询使用只读模式打开（不改 WAL，遇锁/新版返回标准错误码）。
- **独立开发目录**：默认落盘 `%APPDATA%\GlassNews-Rust\data\`，绝不触碰或覆盖正式版 `v0.1.1` 数据目录。

## 2. 61 张旧表 → 九域 `STRICT` Schema v1 全量映射

| 域 | 旧 SQLite v23 表（共 61 张） | Rust v2 归并策略与核心改进 |
| --- | --- | --- |
| **1. 采集与信源目录**（8 表） | `sources`, `source_rank_history`, `source_adapters_state`, `feeds`, `feed_sources`, `feed_groups`, `feed_group_members`, `current_board` | 归并整理为规范化强类型表；`sources` 显式拆分 `published_at_ms` + `captured_at_ms` + `time_trust` + `content_hash UNIQUE` + 可选音频附件列 + `external_item_id`/`comment_rss_url`；`feeds` 与 `feed_sources` 合并消除重复定义；外键级联清理 |
| **2. 聚题、观测与趋势**（9 表） | `topics`, `topic_sources`, `topic_identity_map`, `topic_curation_overrides`, `observation_runs`, `topic_observations`, `topic_snapshots`, `topic_changes`, `trend_daily_cache` | `topics` / `topic_sources` / `topic_curation_overrides` 保留人工合并/拆分可撤销纠偏语义；`topic_observations` 与 `topic_snapshots` 统一 `INTEGER` 时间戳索引，优化 30 天趋势与头版候选查询 |
| **3. 溯源、版本与传闻**（6 表） | `report_revisions`, `report_revision_stats`, `source_provenance`, `topic_rumor_state`, `evidence_exclusions`, `progress_receipts` | 仅在标题/公开导语/可信时间变化时追加 `report_revisions`；`source_provenance` 用枚举约束 `primary_clue / earliest_observed / secondary_quote / similar_reprint`；`topic_rumor_state` 保留手动覆写标记 `manual_override` 且重算不覆盖 |
| **4. 阅读、批注、音频与评论**（8 表） | `article_cache`, `article_highlights`, `read_items`, `reading_progress`, `reading_history`, `audio_playback_state`, `external_comment_cache`, `local_imported_docs` | `article_cache` 存结构化受控 `ArticleBlock[]` JSON（禁原始可执行 HTML）；`article_highlights.category` 强制 `CHECK (category IN ('fact','insight','quote','verify'))`；`reading_history` 设 ≤2000 裁剪与暂停开关；`external_comment_cache` 显式 `expires_at_ms` TTL |
| **5. 选题单、简报与检索**（10 表） | `topic_dossiers`, `dossier_items`, `dossier_drafts`, `daily_briefings`, `briefing_article_refs`, `weekly_reviews`, `saved_searches`, `search_index_docs`, `search_index_fts`（FTS5）, `index_pending` | 选题单内关联素材受留存保护触发器保护；`search_index_fts` 保持 FTS5 虚表（`STRICT` 不适用于虚拟表，独立定义）与 `search_index_docs` + `index_pending` 增量同步 |
| **6. 监测源、规则与自动化**（4 表） | `web_watch_sources`, `search_watch_feeds`, `rule_matches`, `webhook_deliveries` | 监测源与搜索源表**严禁出现任何 API Key 字段**；`rule_matches` 联合唯一键保障幂等；`webhook_deliveries` 仅记录渠道 ID/投递哈希/结果，**绝不存 Webhook URL 或 Token** |
| **7. 生态与跨设备同步**（5 表） | `feed_sync_accounts`, `feed_sync_item_map`, `feed_sync_outbox`, `local_sync_tombstones`, `local_sync_runs` | `feed_sync_accounts` 仅存非敏感元数据 + `vault_ref`（不存密码/Token）；`local_sync_tombstones` 带 `(entity_kind, entity_id, updated_at_ms, device_id)` 支持确定性 LWW 合并与 Kani 证明 |
| **8. 可选 AI 与向量缓存**（7 表） | `debate_runs`, `swarm_runs`, `swarm_interviews`, `interview_failed_usage`, `copilot_sessions`, `copilot_messages`, `text_embeddings_cache` | `copilot_sessions`/`debate_runs`/`swarm_runs` 强制状态机 `CHECK` 约束，启动时自动将残留 `running` 归一为 `aborted`；`swarm_interviews` 强制保留 `is_synthetic = 1` 标注字段；`text_embeddings_cache` 独立可清空 |
| **9. 元数据、工作台与稳态**（4 表） | `schema_meta`, `workspace_state`, `stability_events`, `health_snapshots` | `schema_meta` 锁定 `schema_version = 1`、`schema_family = 'rust-strict-v1'`；`stability_events` 上限 500、`health_snapshots` 上限 400（滚动裁剪） |

> 计数复核：8 + 9 + 6 + 8 + 10 + 4 + 5 + 7 + 4 = **61 张旧表**，100% 映射无遗漏（含 1 张 FTS5 虚表 `search_index_fts`）。

## 3. 核心表 `STRICT` DDL 示意（锚定设计原则）

```sql
CREATE TABLE sources (
  id                TEXT PRIMARY KEY,
  url               TEXT NOT NULL,
  platform          TEXT NOT NULL,
  region            TEXT NOT NULL CHECK (region IN ('cn','global')),
  detected_lang     TEXT,
  title             TEXT NOT NULL,
  excerpt           TEXT NOT NULL DEFAULT '',
  author_handle     TEXT,
  time_trust        TEXT NOT NULL CHECK (time_trust IN ('source_published','source_updated','observed_only','unknown')),
  published_at_ms   INTEGER,
  captured_at_ms    INTEGER NOT NULL,
  rank_current      INTEGER,
  rank_prev         INTEGER,
  rank_best         INTEGER,
  engagement_score  REAL NOT NULL DEFAULT 0,
  sentiment         TEXT NOT NULL,
  content_hash      TEXT NOT NULL UNIQUE,
  external_item_id  TEXT,
  comment_rss_url   TEXT,
  audio_url         TEXT,
  audio_mime        TEXT,
  audio_duration_s  INTEGER,
  raw_payload_json  TEXT NOT NULL CHECK (json_valid(raw_payload_json)),
  CHECK (
    (time_trust IN ('source_published','source_updated') AND published_at_ms IS NOT NULL)
    OR (time_trust IN ('observed_only','unknown') AND published_at_ms IS NULL)
  )
) STRICT;
```

## 4. 隐私隔离、Backup v4 与留存保护边界

完全继承 `v0.1.1` 的红线，并通过编译期导出白名单结构体强制执行：

| 类别 | 包含表 / 数据 | 规则 |
| --- | --- | --- |
| **永久受留存保护（不可自动清理）** | `topic_dossiers`、`dossier_items`、`article_highlights`、`topic_curation_overrides`、`local_imported_docs`、收藏、离线快照 | 自动留存默认关闭，仅建议预览；即使用户开启自动留存，也不得删除以上用户资产 |
| **允许进入 Backup v4 导出** | 工作台状态、关注、已读、高亮批注、选题单、保存搜索、规则/频道定义（不含 URL/密钥）、实体纠偏、同步元数据（不含凭据） | 与 `v0.1.1` Backup v4 格式兼容（兼容读取 v1–v4，含可选 `data.r16`…`data.r23`） |
| **严格禁止进入 Backup v4 / MCP 输出** | 全部密钥/口令/令牌/Cookie/会话、Webhook URL/Token/Secret、思源 Token、`tts-api-key:*`、`search-api-key:*`、`feed-sync-secret:*`、`webdav-sync-secret:*`、`smtp-secret:default`、`sync-passphrase:default`、离线正文与图片、`external_comment_cache`、`text_embeddings_cache`、`reading_history`、`stability_events`、`health_snapshots` | 由 `gn-domain` 白名单导出模型在类型层彻底剔除，杜绝黑名单漏字段 |

## 5. `v0.1.1` 无损导入器与凭据保险箱

1. **SQLite v23 → STRICT v1 导入器（`gn-db::import_v011`）**：
   - 以**严格只读**模式打开用户指定的 `v0.1.1` 库（绝不修改源库）。
   - 先验证完整性与版本（支持 v13–v23，或先提示版本不受支持）。
   - 在目标新库单事务内按九域依赖顺序迁移；ISO 字符串时间统一按 R17 `time-provenance` 规则转换，非法或超过未来 24h 的时间降级为 `unknown` / `published_at_ms = NULL`。
   - 迁移结束生成脱敏对比报告：每类用户资产（关注、已读、批注、选题单、实体纠偏、保存搜索、本地导入文档）源/目标行数与内容 SHA-256 哈希核对；失败时整体回滚且源库零改动。
2. **Backup v4 导入/导出**：
   - 兼容读取 `v0.1.1` 产出的 Backup v1–v4；导入时自动剥离任何意外混入的受保护字段，并将残留 `running` 会话归一为 `aborted`。
   - 导出的 Backup v4 可逆导入回 `v0.1.1` 桌面端。
3. **Windows 原生凭据保险箱（`gn-vault`）**：
   - 采用 Windows DPAPI（`CryptProtectData` / `CryptUnprotectData`，绑定当前用户上下文）或 Credential Manager，**彻底独立于 Electron Chromium OSCrypt `credentials.enc`**。
   - 保留完整受保护键前缀允许列表（`local-agent-token`、`webhook-secret:*`、`siyuan-api-token`、`tts-api-key:*`、`search-api-key:*`、`feed-sync-secret:*`、`webdav-sync-secret:*`、`smtp-secret:default`、`sync-passphrase:default`、`byok-api-key:*`）。
   - **从 `v0.1.1` 迁移时不会也无权自动破解或导入旧 `credentials.enc`**——在迁移向导里明确引导用户按需重填可选密钥（Zero-AI 核心功能无需任何密钥即可立即使用）。
