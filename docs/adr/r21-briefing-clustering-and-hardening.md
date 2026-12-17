# ADR R21-02 · 大报出版自动化、聚类双轨与工程清债

- 状态：已采纳（Stage R21）
- 日期：2026-12-17

## 背景

GlassNews 在 R17–R20 累积了日报、周报、选题单导出、聚类与 MCP 能力，但缺少：可无人值守的多时段出版与邮件投递、单文件可归档的大报 HTML/PDF、播客收听、批量整理与本地统计、SQLite 体检；同时聚类 Zero-AI 规则在 `rumor_to_debunked` 上召回不足，且若干核心文件长期超长、React Doctor 存在安全与无障碍告警。

## 决策

1. **24h 时间轴调度 + 纯 TS SMTP**
   - `schedule-engine.ts` 支持 24h 多时段档位（`briefing` 晨报 / `weekly` 周报），以 `slotId+dateKey` 去重持久化，接入 `background-sync.ts`；
   - `smtp-client.ts` 纯 TS `node:net` / `node:tls`：SMTPS 465 与 STARTTLS 587，`rejectUnauthorized: true`，`AUTH PLAIN/LOGIN`，RFC 2047 UTF-8 主题，`multipart/alternative`；头字段禁止 `\r` / `\n` 防 CRLF 注入，单封 ≤ 2 MB，遵守静默时段与限流；密码仅存 `safeStorage` `smtp-secret:default`。
2. **7 天本地周报 + 大报 HTML/PDF**
   - `weekly-review.ts` Zero-AI 确定性生成 7 天本地复盘并落库 `weekly_reviews`（受留存保护）；
   - `broadsheet-html-exporter.ts` 生成零 `<script>`、零 `on*`、零远程 CDN/字体、100% `escapeHtml` 的自包含大报 HTML（5 纸面 + `@media print`）；PDF 由隐藏沙箱离屏窗口（`sandbox: true`, `javascript: false`, `nodeIntegration: false`, `webSecurity: true`）调用 `printToPDF`。
3. **播客 / 整理 / 统计 / 体检**
   - `feed-parser.ts` / `source-utils.ts` 解析 `<enclosure type="audio/*">`、`media:content`、`<itunes:duration>`，仅 `https://` + 合法 `audio/*` MIME 或扩展名白名单入库；
   - `reading-stats.ts` 本地 7/30 天阅读量、连续天数、领域/域名分布、高噪零点击源清单；
   - `batch-triage.ts` 按 24h/7d/频道/分类批量标已读、批量入选题单/离线缓存、死链源一键停用；
   - `db-diagnostics.ts` 表统计、`PRAGMA integrity_check`、`VACUUM`、FTS5 重建与同步队列状态。
4. **聚类双轨（零作弊）**
   - Zero-AI 仅基于 128 对 `tuning` 集与通用 IR/语言学原理升级特征（静态新闻词频稀有度/IDF 先验、中英文事件动作谓词家族规范化、通用跨语种实体/机构别名、单一泛实体低特征收紧）；
   - `report-diff.ts` `detectStatus` 允许辟谣方合法引用“网传/传闻/rumor/leak”作为被否定对象，同时保持同文本自相矛盾拦截（`hard_neg_dual_status` 0 FP、`rumor_to_debunked` 召回目标 ≥ 92%）；
   - 可选语义向量重排 `embedding-reranker.ts` 默认关闭，支持 Ollama `/api/embed` 与 OpenAI `/v1/embeddings`，哈希缓存于 `text_embeddings_cache`，仅对边界对 `0.14 ≤ lexical < 0.36` 触发，8s 超时回退词法分；`pnpm verify:r18:quality` 结果如实落盘 `artifacts/r21/quality-report.json`。
5. **MCP 43 Tools / 7 Resources / 6 Prompts**
   - 新增只读 `list_feed_sync_accounts` / `get_reading_stats` / `generate_weekly_review`；写门控 `export_briefing_html`（仅允许写入已绑定 Vault 安全子目录，严禁任意路径）与 `trigger_local_sync`（仅触发已预配置同步，禁止覆盖路径/URL/口令）；Resource `glassnews://reading-stats`；Prompt `weekly_intelligence_review`。
6. **工程清债**
   - 拆分 9 个超长非玻璃核心文件（保留既有导出签名与测试兼容）；`debate-runner.ts` / `provider.ts` 使用显式字段白名单构造器 `omitResponseFormat` 清零安全告警；清理 27 个无障碍告警与循环查找、`async-defer-await` 等风格告警，React Doctor 达成 0 errors / 0 security / 0 accessibility / Score ≥ 85/100。

## 后果

- `electron/main.ts` 保持 347/350 行；新增 IPC 独立于 `r21-ecosystem-ipc.ts`；`src/components/liquid-glass/` 零改动。
- 冻结聚类验证集只读不动（SHA-256 `8c67c6b7...`），未达标如实标注 `WARN_NOT_MET`。
- 性能基准新增 4 项并保留 R18/R19/R20 既有 11 项零回归。
