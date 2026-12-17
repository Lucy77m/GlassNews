# Stage R20 Implementation Plan（Phase 0 – Wave W7）

每个波次完成并通过本波次自验后单独提交至本地 `main`，严禁 push/tag/Release。

| 波次 | 范围 | 主要文件 | 自验 |
| --- | --- | --- | --- |
| Phase 0 | 基线锁、规格/ADR/术语、搜索源探针 | `artifacts/r20/baseline-sha256.txt`、`artifacts/r20/search-probe.json`、`docs/design/r20/*`、`docs/adr/r20-*`、`GLOSSARY.md`、`scripts/probe-search-r20.mjs` | `node scripts/probe-search-r20.mjs` 全通过；基线清单非空 |
| W1 | SQLite v19、保险库扩展、Backup v4、SettingsV1、测试版本断言更新、迁移测试 | `electron/backend/r20-schema.ts`、`electron/backend/database.ts`、`src/contracts/r20.ts`、`electron/settings-service.ts`、`electron/mcp/redaction.ts`、`electron/backup-service.ts`、`src/settings/{schema,defaults}.ts`、`tests/r20-migration-v19.test.ts` + 既有断言文件 | `pnpm typecheck`、`pnpm test -- tests/r20-migration-v19.test.ts` 与既有受影响测试 |
| W2 | 覆盖盲点引擎、Spotlight 层、Zero-AI 证据引擎、可选副驾驶后端 | `src/lib/coverage-lens.ts`、`src/lib/spotlight-match.ts`、`src/lib/highlight-anchor.ts`、`electron/backend/library-qa.ts`、`electron/backend/copilot-runner.ts`、`tests/r20-coverage-and-copilot.test.ts` | `pnpm test -- tests/r20-coverage-and-copilot.test.ts` |
| W3 | Selector 推导、网页监测引擎、搜索源引擎、同步与存储保护集成 | `src/lib/selector-infer.ts`、`electron/backend/web-watch-engine.ts`、`electron/backend/search-watch-engine.ts`、`electron/backend/sync-engine.ts`、`electron/backend/storage-maintenance.ts`、`tests/r20-web-watch-and-search.test.ts` | `pnpm test -- tests/r20-web-watch-and-search.test.ts` |
| W4 | TTS 服务、前端音频调度、原生 `Ctrl+F`、IPC/Preload/Platform、快捷键映射 | `electron/backend/tts-service.ts`、`src/lib/broadsheet-audio.ts`、`electron/reader-webview.ts`、`electron/ipc/reader-ipc.ts`、`electron/ipc/r20-experience-ipc.ts`、`electron/ipc/index.ts`、`electron/preload.ts`、`src/platform/r20-bridge.ts`、`src/lib/keymap.ts`、`tests/r20-tts-and-keymap.test.ts` | `pnpm test -- tests/r20-tts-and-keymap.test.ts`；`electron/main.ts` 仍 347 行 |
| W5 | 桌面 UI 全面落地与四语 i18n | `SplitWorkspace.tsx`、`CollapsedPeekRail.tsx`、`ReaderTabDeck.tsx`、`BroadsheetAudioBar.tsx`、`CopilotDrawer.tsx`、`CoverageBlindspotStrip.tsx`、`RankSparklinePopover.tsx`、`WebWatchPickerModal.tsx`、`SearchWatchPanel.tsx`、`TtsAudioSettings.tsx`、`ShortcutsSection.tsx`、`QuickCaptureModal.tsx`、`src/i18n/locales/*/r20.ts` | `pnpm typecheck`、`pnpm verify:i18n`、`pnpm build` |
| W6 | MCP 38 Tools / 6 Resources / 5 Prompts + CLI + Skill 同步 | `electron/mcp/{tools-registry,core-service,protocol}.ts`、`cli/index.ts`、`skills/**`、`tests/r20-mcp-extensions.test.ts` | `pnpm test -- tests/r20-mcp-extensions.test.ts`、`pnpm verify:skill-sync` |
| W7 | 性能基准、E2E、自审修复、全门禁、隔离打包与验收留证 | `scripts/benchmark-r20.mjs`、`tests/r20-performance.test.ts`、`e2e/r20-experience-and-watches.spec.ts`、`package.json`、`docs/design/r20/acceptance.md`、`plans/{SPEC,CURRENT}.md`、`AGENTS.md` | 全部门禁 + `release/r20/` 产物 + 双轮实窗 |

## 风险与顺序约束

1. `electron/main.ts` 禁止任何增长（347/350）；新增 IPC 只能走 `r20-experience-ipc.ts`。
2. `ArticleReaderPane.tsx` 不得继续堆砌；标签舱、播控条、副驾驶抽屉均做外围独立组件。
3. `SplitWorkspace` 默认状态（`splitRailPercent` 未设或 35）必须严格渲染 `minmax(0, 35%)` 且无额外网格列；折叠态拖拽把手与预览条使用叠层绝对定位，保证折叠 `[data-workspace-rail]` 宽度为 `0px`。
4. 新增 `[data-glass-host]` 必须为 0。
5. 桌面实窗脚本必须严格串行执行，禁止并发开窗。
