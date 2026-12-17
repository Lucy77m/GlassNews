# Stage R19 分波次实施计划（Implementation Plan）

| 波次 | 目标 | 主要文件 | 验证点 |
|---|---|---|---|
| Phase 0 | 基线 SHA-256 锁与规格落盘 | `artifacts/r19/baseline-sha256.txt`、`docs/design/r19/*`、`docs/adr/r19-*`、`GLOSSARY.md`、`AGENTS.md`、`plans/{SPEC,CURRENT}.md` | 文档齐备、基线哈希锁定 |
| Wave W1 | SQLite v18 + `dossier-store` + 保护与 Backup v4 | `src/contracts/dossier.ts`、`electron/backend/r19-schema.ts`、`electron/backend/dossier-store.ts`、`database.ts`、`storage-maintenance.ts`、`recluster.ts`、`backup-service.ts`、`src/settings/{schema,defaults}.ts` | v13–v17→v18 迁移、Backup v4 兼容、保护机制 |
| Wave W2 | Zero-AI 三平台创作流 + 3:4 Canvas 图卡 | `src/lib/creator-briefs.ts`、`src/lib/export-xhs-cards.ts` | 公众号安全 HTML 无 `<a>` 外链、B 站分镜、小红书文案与图卡 |
| Wave W3 | 学术引用 + Obsidian/Zotero + 思源回环直推 | `src/lib/citation-export.ts`、`electron/vault-export-service.ts`、`src/contracts/r8.ts`、`electron/backend/siyuan-exporter.ts`、`electron/settings-service.ts` | R17 时间诚实、SSRF 仅本机回环、`siyuan-api-token` 隔离 |
| Wave W4 | Zero-AI 确定性自检 + 可选证据绑定 AI | `src/lib/dossier-self-check.ts`、`electron/backend/dossier-ai-runner.ts` | 确定性自检、白名单引用校验、AbortSignal、Mock 单测 |
| Wave W5 | IPC/Preload + 65/35 选题单 UI + 全站入口 + 思源设置 + 四语 i18n | `electron/ipc/r19-dossier-ipc.ts`、`electron/ipc/index.ts`、`electron/preload.ts`、`src/platform/dossier-bridge.ts`、`src/components/dossier/AddToDossierButton.tsx`、`src/views/watchlist/dossier/*`、`src/components/settings/sections/SiyuanExportSettings.tsx`、`src/i18n/locales/*/dossier.ts` | `pnpm typecheck`、`pnpm verify:i18n`、行数红线 |
| Wave W6 | MCP 33 Tools / 5 Resources / 4 Prompts + CLI + Skill 同步 | `electron/mcp/{tools-registry,protocol,core-service,redaction}.ts`、`electron/ipc/mcp-ipc.ts`、`cli/index.ts`、`scripts/generate-skill-docs.mjs`、`skills/glassnews-assistant/SKILL.md` | `pnpm verify:skill-sync`、`GLASSNEWS_SKILL_OUTPUT_DIR=release/r19 pnpm package:skill` |
| Wave W7 | 全量测试 + 压测 + 串行实窗/E2E + `release/r19/` 隔离打包 + 验收账本 | `tests/r19-*.test.ts`、`scripts/benchmark-r19.mjs`、`e2e/r19-creator-dossier.spec.ts`、`package.json`、`docs/design/r19/acceptance.md`、`plans/CURRENT.md` | 全门禁 PASS、打包双轮验收、基线 SHA-256 100% 一致 |
