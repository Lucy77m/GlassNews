# GlassNews 当前开发状态（Stage R21 已完结 · 严格零发布）

- **当前阶段**：Stage R21（`v0.1.1` 开发态 · 生态互联 / Local-First 跨设备同步 / 大报出版自动化 / 播客·整理·统计 / 聚类双轨攻坚 / 工程大清债，**已全部验收通过，严格零发布**）
- **基线提交**：`ea8060a`（Stage R20 收官，SQLite v19，38 MCP Tools / 6 Resources / 5 Prompts）；R21 波次提交：`05ab9f8`（W0）→ `ae3d52f`（W1）→ `4152e4d`（W2）→ `3cb16b7`（W3）→ `ee5ac51`（W4）→ `fdfc21c`（W5）→ `95ea10a`（W6）→ `475f65d`（W7）→ W8 验收留证提交（见 `git log --oneline -1`）
- **当前数据库版本**：SQLite **v20**（`feed_groups`、`feed_group_members`、`feed_sync_accounts`、`feed_sync_item_map`、`feed_sync_outbox`、`audio_playback_state`、`weekly_reviews`、`local_sync_tombstones`、`local_sync_runs`、`text_embeddings_cache`；`sources` 追加音频列；幂等兼容 v13–v19 迁移，备份保持 v4 可选扩展 `data.r21` 向后兼容）
- **当前 MCP / CLI 工具面**：**43 Tools / 7 Resources / 6 Prompts**（新增 `list_feed_sync_accounts` / `get_reading_stats` / `generate_weekly_review`、写门控 `export_briefing_html` / `trigger_local_sync`、`glassnews://reading-stats`、`weekly_intelligence_review`）
- **波次进度**：
  - [x] Phase 0 / Wave W0（基线 SHA-256 锁、R21 规格/brief/实施计划、2 篇 ADR、术语表扩展）
  - [x] Wave W1（SQLite v20 + 4 类受保护保险库键隔离 + Backup v4 `data.r21` + SettingsV1 可选扩展 + 14 个旧版本迁移断言同步）
  - [x] Wave W2（OPML 2.0 嵌套文件夹树 + FreshRSS/Miniflux 双向同步 + outbox 重放 + SSRF 护栏）
  - [x] Wave W3（Local-First 跨设备同步：scrypt + AES-256-GCM、字段级 LWW + 墓碑、文件夹原子同步、纯 TS WebDAV 乐观锁）
  - [x] Wave W4（7 天周报、大报 HTML/PDF、纯 TS SMTP、24h 定时调度、播客附件解析、本地阅读统计、批量整理、SQLite 体检、R21 IPC/Preload 桥）
  - [x] Wave W5（播客直通听读条、单文/晨报/周报导出动作、批量整理与阅读统计 UI、24h 时间轴/SMTP/同步/体检设置面板、四语 `r21.ts`）
  - [x] Wave W6（Zero-AI 聚类通用特征升级与辟谣语境修复、可选 Embedding 重排层、MCP 43 Tools / 7 Resources / 6 Prompts + Skill 同步）
  - [x] Wave W7（9 个超长非玻璃核心文件拆分 + React Doctor 0 errors / 0 security / 0 accessibility / Score 86/100）
  - [x] Wave W8（性能压测、E2E、5 纸面×4 语×双尺寸视觉矩阵、独立自审修复、全门禁、`release/r21/` 隔离打包、打包态与便携版双轮实窗、验收留证）
- **验收报告**：[docs/design/r21/acceptance.md](../docs/design/r21/acceptance.md)（门禁实测、基准、聚类双轨如实账本、React Doctor 前后对比、9 文件拆分行数、`release/r21/` SHA-256）
- **发布状态**：仅本地 `main` 分支按波次提交，严格零 `git push` / 零 `git tag` / 零 GitHub Release；未跟踪文件 `docs/assets/social-preview.miora` 保持原样。
