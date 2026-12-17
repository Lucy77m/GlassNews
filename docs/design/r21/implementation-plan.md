# Stage R21 Implementation Plan（Phase 0 – Wave W8）

每个波次完成并通过本波次自验后单独提交至本地 `main`，严禁 push/tag/Release。

| 波次 | 范围 | 主要文件 | 自验 |
| --- | --- | --- | --- |
| W0 | 基线锁、规格/brief/实施计划、2 篇 ADR、术语表 | `artifacts/r21/baseline-sha256.txt`、`docs/design/r21/*`、`docs/adr/r21-*`、`GLOSSARY.md` | 基线清单非空；`pnpm typecheck` |
| W1 | SQLite v20、保险库隔离、Backup v4 `data.r21`、SettingsV1、版本断言同步 | `src/contracts/r21.ts`、`electron/backend/r21-schema.ts`、`electron/backend/database.ts`、`electron/backend/storage-maintenance.ts`、`electron/settings-service.ts`、`electron/mcp/redaction.ts`、`electron/backup-service.ts`、`src/settings/{schema,defaults}.ts`、`tests/r21-migration-v20.test.ts` | `pnpm test -- tests/r21-migration-v20.test.ts`；既有断言同步 |
| W2 | OPML 2.0 嵌套树、FreshRSS/Miniflux 双向同步 | `src/lib/opml.ts`、`electron/backend/url-safety.ts`、`electron/backend/feed-sync-protocols.ts`、`electron/backend/feed-sync-engine.ts`、`tests/r21-feed-sync-and-opml.test.ts` | `pnpm test -- tests/r21-feed-sync-and-opml.test.ts` |
| W3 | Local-First 同步（加密、合并、WebDAV、引擎） | `electron/backend/sync-crypto.ts`、`local-sync-merge.ts`、`webdav-client.ts`、`local-sync-engine.ts`、`tests/r21-local-sync.test.ts` | `pnpm test -- tests/r21-local-sync.test.ts` |
| W4 | 周报、大报 HTML/PDF、SMTP、24h 调度、播客附件、阅读统计、批量整理、体检、R21 IPC | `electron/backend/{weekly-review,broadsheet-html-exporter,smtp-client,schedule-engine,reading-stats,batch-triage,db-diagnostics}.ts`、`electron/backend/{feed-parser,source-utils}.ts`、`electron/ipc/r21-ecosystem-ipc.ts`、`electron/ipc/index.ts`、`electron/preload.ts`、`src/platform/r21-bridge.ts`、`tests/r21-briefing-smtp-audio.test.ts` | `pnpm test -- tests/r21-briefing-smtp-audio.test.ts` |
| W5 | 桌面 UI 集成与四语 `r21.ts` | `BroadsheetAudioBar.tsx`、`src/lib/broadsheet-audio.ts`、`ArticleToolbar.tsx`、`ChannelsView.tsx`、`LiveWireRail.tsx`、`ReadingStatsCard.tsx`、`DailyBriefingModal.tsx`、设置分节、`src/i18n/locales/*/r21.ts` | `pnpm typecheck`、`pnpm verify:i18n`、`pnpm build` |
| W6 | 聚类双轨攻坚 + MCP 43/7/6 | `electron/backend/{clustering,clustering-features,clustering-ontology,report-diff,embedding-reranker}.ts`、`electron/mcp/{tools-registry,core-service,protocol}.ts`、`cli/index.ts`、`skills/**`、`tests/r21-clustering-and-mcp.test.ts` | `pnpm verify:r18:quality`、`pnpm test -- tests/r21-clustering-and-mcp.test.ts`、`pnpm verify:skill-sync` |
| W7 | 9 文件拆分 + React Doctor 清债 | `electron/backup-service.ts`、`electron/mcp/core-service.ts`、`electron/backend/article-reader.ts`、`LedgerView.tsx`、`ByokSection.tsx`、`ReadingExportSection.tsx`、`WatchlistView.tsx`、`OpticsDiagnosticsSection.tsx`、`CommandPaletteModal.tsx` | `pnpm typecheck && pnpm test && pnpm build`；React Doctor ≥ 85/100 |
| W8 | 性能压测、E2E、5×4 视觉矩阵、自审、全门禁、`release/r21/` 打包与验收留证 | `scripts/benchmark-r21.mjs`、`tests/r21-performance.test.ts`、`e2e/r21-ecosystem-and-polish.spec.ts`、`scripts/verify-r21-visual-matrix.mjs`、`docs/design/r21/acceptance.md`、`plans/*`、`AGENTS.md` | 全部门禁 + `release/r21/` 产物 + 双轮便携实窗 |

## 风险与顺序约束

1. `electron/main.ts` 禁止任何增长（347/350）；新增 IPC 只能走 `r21-ecosystem-ipc.ts`。
2. 严禁修改 `src/components/liquid-glass/`；新增 `[data-glass-host]` 必须为 0。
3. 所有协议客户端纯 TypeScript 自研，零新增重型依赖，零 GPL/AGPL 源码。
4. 聚类零作弊：冻结 600 对验证集只读不拟合，仅用 128 对 tuning 集与通用 IR/语言学原理。
5. 桌面实窗脚本与 E2E 必须严格串行执行，禁止并发开窗。
