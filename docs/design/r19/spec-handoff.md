# Stage R19 规格与实现交接（Spec Handoff）

## 1. 锁定架构决策

| 编号 | 模块 | 锁定规格 |
|---|---|---|
| D1 | 桌面入口与导航 | 左侧「关注与收藏（`watchlist`）」新增第 4 个 `ContextTab`「选题单（`dossiers`）」，渲染 65/35 `src/views/watchlist/dossier/DossierWorkspace.tsx`；头版概览、实时精读、风声传闻观察室、正文阅读器、高亮墙与收藏文章提供无玻璃 `<AddToDossierButton />`。严守 `4+1` 导航与 `[data-glass-host] ≤ 8`。 |
| D2 | 持久层 SQLite v18 & Backup v4 | `electron/backend/r19-schema.ts` 幂等兼容 v13–v17 → v18，建 `topic_dossiers`、`dossier_items`、`dossier_drafts` 三表（启动自愈将残留 `running` 置为 `aborted`）。纳入 `storage-maintenance.ts` 与 `recluster.ts` 保护。`BACKUP_SCHEMA_VERSION` 维持 `4`，可选扩展 `data.dossiers`，旧 v1–v4 备份向后兼容；导出剥离思源 Token 并置 `hasTokenConfigured = false`。 |
| D3 | Zero-AI 三平台创作流 & 图卡 | 纯 TS 零 DOM `src/lib/creator-briefs.ts` 输出公众号 MD + `buildWeChatSafeHtml()`（严格 `escapeHtml`、白名单语义标签、禁止 `<a>` 外链、自动上标 `[1]` + 文末参考清单，经 `clipboard:write-rich` 复制，React DOM 严禁 `dangerouslySetInnerHTML`）、B 站分镜与时间戳、小红书短文案。`src/lib/export-xhs-cards.ts` 纯 2D Canvas 渲染 3:4（`1080×1440`）5 纸面多页 PNG 图卡。含 `unverified`/`debunked` 议题必带中性风险/辟谣标注。 |
| D4 | 学术引用、Vault 与思源直推 | `src/lib/citation-export.ts` 输出 CSL-JSON / BibTeX / RIS / GB/T 7714-2015 / APA 7，严守 R17 时间诚实（仅 `source-published`/`source-updated` 写出版日期，`unknown` 省略或写 `n.d.`，仅写访问日期）。`vault-export-service.ts` 新增 `'dossier'` 落盘 `Dossiers/`（`glassnews_id: "dossier:<id>"`）。`electron/backend/siyuan-exporter.ts` 默认关闭、严格仅放行本机回环（`127.0.0.1` / `localhost` / `[::1]`，`http:`，`redirect: 'error'`，8s），Token 存 `safeStorage` `siyuan-api-token` 并加入 `isProtectedVaultKey()` 与 `redaction.ts`。 |
| D5 | MCP 33 Tools / 5 Resources / 4 Prompts | 新增 3 只读工具（`list_dossiers` / `get_dossier_packet` / `build_creator_brief`）、2 写门控工具（`save_dossier` / `export_dossier_to_vault`，禁任意路径）、1 Resource（`glassnews://dossiers`）、4 Prompts（`wechat_article` / `bilibili_script` / `xiaohongshu_cards` / `fact_check_dossier`）。`protocol.ts` 声明 `capabilities.prompts = { listChanged: false }` 并实现 `prompts/list` 与 `prompts/get`。同步 CLI 与 `SKILL.md` 过 `verify:skill-sync`。 |
| D6 | 零 AI 自检 + 可选证据绑定 AI | `src/lib/dossier-self-check.ts` 确定性校验引用标号、无依据数字/日期、传闻未标注与未知时间断言。`electron/backend/dossier-ai-runner.ts` 复用 `callStructuredProvider` + `reportModel` + `AbortSignal` + `dossierTokenBudget` 硬上限，输出白名单校验并标明「AI 辅助草稿 · 请人工复核」，单测全程本地 Mock。 |

## 2. IPC 与设置契约

- 新 IPC 全部由 `electron/ipc/r19-dossier-ipc.ts` 注册并挂入 `electron/ipc/index.ts`（`electron/main.ts` 0 行增长）：
  - `dossier:list`、`dossier:get-packet`、`dossier:create`、`dossier:update`、`dossier:delete`
  - `dossier:add-item`、`dossier:remove-item`、`dossier:reorder-items`、`dossier:update-item-note`
  - `dossier:export-vault`、`dossier:save-file`、`dossier:save-png-cards`
  - `dossier:siyuan-test`、`dossier:siyuan-list-notebooks`、`dossier:siyuan-export`、`dossier:siyuan-set-token`、`dossier:siyuan-clear-token`
  - `dossier:run-ai-outline`、`dossier:run-ai-fact-check`、`dossier:abort-ai`
  - `clipboard:write-rich`
- `SettingsV1` 向后兼容可选扩展：
  - `vault.dossiersDir?: string`（默认 `'Dossiers'`）
  - `vault.siyuan?: { enabled?: boolean; baseUrl?: string; notebookId?: string; notebookName?: string; basePath?: string; hasTokenConfigured?: boolean }`（默认关闭，默认端口 `127.0.0.1:6806`）
  - `ai.dossierTokenBudget?: number`（默认 `6000`）

## 3. 行数、性能与安全门禁

- 核心文件行数上限：`electron/main.ts ≤ 350`（零增长）、`electron/backend-service.ts ≤ 250`、`src/app/App.tsx ≤ 450`、`src/components/reader/ArticleReaderPane.tsx ≤ 500`、`src/components/settings/sections/SourcesSection.tsx ≤ 420`、`src/views/swarm/SwarmView.tsx ≤ 380`。
- 性能达标阈值（`scripts/benchmark-r19.mjs`）：`listDossiers` P95 ≤ 100ms、`buildDossierPacket` P95 ≤ 120ms、`buildCreatorBrief + citations` P95 ≤ 50ms，且头版/传闻/溯源/趋势零回退。
- 相关 ADR：[r19-dossiers-and-exports.md](../../adr/r19-dossiers-and-exports.md) · [r19-mcp-prompts-and-grounded-ai.md](../../adr/r19-mcp-prompts-and-grounded-ai.md)
