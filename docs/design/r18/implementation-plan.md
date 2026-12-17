# R18 波次实施索引

> 版本态：`v0.1.1` 本地开发态（零发布：`git push` / `git tag` / Release 禁止；`src/mobile/` 零改动；备份维持 v4）

| Wave | 核心交付 | 主要模块 |
|---|---|---|
| **Phase 0** | 提交 R16/R17 干净基线；落盘 `docs/design/r18/`、`docs/adr/r18-*.md`、`GLOSSARY.md` 与 `AGENTS.md` / `plans/` 现行账本 | `docs/design/r18/*`, `docs/adr/r18-*.md`, `GLOSSARY.md`, `AGENTS.md`, `plans/*` |
| **W0** | 修复 `polymarket` 4MB 限制（恢复 103/103 探针）；记录 R16/R17 产物及冻结 600 对聚合集只读 SHA-256 基线 | `electron/backend/sources/global/polymarket.ts`, `artifacts/r18/baseline-sha256.txt` |
| **W1** | 通用化升级同题聚合（早报黑洞拦截、高 IDF 专名权重、词形缩写归一、互斥动作、跨语种增强）；采集冻结 ≥300 对真实公开变化集与 `verify:r18:quality` | `electron/backend/clustering-features.ts`, `clustering.ts`, `clustering-ontology.ts`, `scripts/collect-r18-change-corpus.mjs`, `tests/r18-quality.gate.ts` |
| **W2** | SQLite v17 增量迁移（`source_provenance`、`topic_rumor_state`）；4-gram Shingle / 64-bit SimHash 转载分组与一手出处线索；接入头版覆盖去重 | `electron/backend/r18-schema.ts`, `provenance.ts`, `src/contracts/provenance.ts`, `database.ts`, `storage-maintenance.ts`, `recluster.ts`, `front-page.ts` |
| **W3** | 扩展 `report-diff.ts` `debunk` 规则；`rumor-engine.ts` 6 档分类 + 5 态状态机 + 双向证据 + 手动覆写；头版隔离与 24h 实锤/辟谣进变化位；可选源包 `rumors-signals`（先探针后锁表） | `electron/backend/rumor-engine.ts`, `report-diff.ts`, `front-page.ts`, `sync-engine.ts`, `src/contracts/source-packs.ts` |
| **W4** | 按需点击触发的站内 RSS/Atom/JSON 嗅探（SSRF 硬防护）；本地 30 天信源信噪比体检与高频未订阅一手域名推荐；阅读降噪与隐藏话题/降权源设置 | `electron/backend/feed-discovery.ts`, `source-quality.ts`, `src/settings/schema.ts`, `src/settings/defaults.ts` |
| **W5** | 5 个新 IPC（`r18-provenance-ipc.ts`，`main.ts` 零增长）；`RumorDeskWorkspace`、`RumorEvidencePanel`、`FeedDiscoveryButton`、`FeedDiscoveryPanel`、`SourceQualityPanel`、实时流传闻角标/开关、多源转载折叠、四语 i18n | `electron/ipc/r18-provenance-ipc.ts`, `src/platform/provenance-bridge.ts`, `src/views/pulse/*`, `src/components/reader/FeedDiscoveryButton.tsx`, `src/i18n/locales/*` |
| **W6** | MCP / CLI / Skill 扩展 3 个零 Key 只读工具（25 → 28 Tools：`list_rumors`, `get_topic_provenance`, `get_source_quality`）并按 Q8 锁定 R19 证据包契约 | `electron/mcp/tools-registry.ts`, `core-service.ts`, `cli/*`, `skills/glassnews-assistant/*` |
| **W7** | `verify:r18`、`benchmark:r18`、桌面 E2E `e2e/r18-rumor-and-provenance.spec.ts`、串行实窗回归、隔离打包 `release/r18/` 与验收收口 | `tests/r18-*.test.ts`, `scripts/benchmark-r18.mjs`, `e2e/r18-rumor-and-provenance.spec.ts`, `release/r18/` |
