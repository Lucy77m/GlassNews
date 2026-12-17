# Stage R22 Implementation Plan（Phase 0 – Wave W8）

每个波次完成并通过本波次自验后单独提交至本地 `main`，严禁 push/tag/Release；提交作者/提交者统一 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`。

| 波次 | 范围 | 主要文件 | 自验 |
| --- | --- | --- | --- |
| W0 | 基线锁、规格/brief/实施计划、2 篇 ADR、术语表 | `artifacts/r22/baseline-sha256.txt`、`docs/design/r22/*`、`docs/adr/r22-*`、`GLOSSARY.md` | 基线清单非空且覆盖 `release/r16..r21`；文档相对链接 0 死链 |
| W1 | SQLite v21 迁移、`<wfw:commentRss>`、`dongqiudi` `externalId`、存储/体检接入、全部 `20→21` 断言同步 | `electron/backend/r22-schema.ts`、`electron/backend/database.ts`、`electron/backend/storage-maintenance.ts`、`electron/backend/db-diagnostics.ts`、`electron/backend/feed-parser.ts`、`electron/backend/sources/cn/dongqiudi.ts`、`electron/backend/topic-store.ts`、`electron/backend/source-utils.ts`、`src/settings/{schema,defaults}.ts`、18+ 断言文件、`tests/r22-migration-v21.test.ts` | `pnpm test -- tests/r22-migration-v21.test.ts`；既有断言全绿 |
| W2 | 全站回顶与键盘流：`ScrollToTopButton`、`RailColumn` 内置回顶、`WebContentsView` `scrollToTop` + `ArticleToolbar`、全站 20+ 容器接入、移除 `LiveWireRail` 重复盲点条、`useEditorialNavigationKeys` + `keymap` | `src/components/common/ScrollToTopButton.tsx`、`RailColumn.tsx`、`ArticleReaderPane.tsx`（≤500）、`ArticleToolbar.tsx`、全部长滚动视图/弹窗、`electron/reader-webview.ts`、`electron/ipc/reader-ipc.ts`、`electron/preload.ts`、`src/lib/use-editorial-navigation-keys.ts`、`src/lib/keymap.ts`、`tests/r22-scroll-and-navigation.test.ts` | `pnpm typecheck`、`pnpm test -- tests/r22-scroll-and-navigation.test.ts`、`pnpm build` |
| W3 | `SourcePackDefinition` 双轨 `cn-direct`/`global` + 6 套新专业源包 + `zhihu_daily` 适配器 + 60+「精选报刊目录」`source-directory.ts` + `SourceDirectoryPanel` + 报摊 `feed_groups` 文件夹树 + 能力微标 + 实网探针 100% 全绿并 `--write-lock` | `src/contracts/{source-packs,sync-options,source-directory}.ts`、`src/lib/channel-directory.ts`、`src/components/settings/sections/sources/{SourcePacksPanel,SourceDirectoryPanel}.tsx`、`electron/backend/sources/.../zhihu-daily.ts`、`scripts/probe-sources.mjs`、`NewsstandOverview.tsx`、`ChannelsView.tsx`、`tests/fixtures/sources-probe.json`、`tests/r22-sources-and-directory.test.ts` | `pnpm test -- tests/r22-sources-and-directory.test.ts`；`pnpm probe:sources --json` 100% 通过后锁表 |
| W4 | 外部真实评论后端引擎（12 路 Provider、L2 聚合与 HN URL 反查、L3 诚实降级、SSRF/XSS 净化、SQLite TTL 缓存、单域限流、singleflight、可选 AI 观点提炼）+ R22 IPC + preload + bridge | `electron/backend/comments/{types,sanitize,cache-store,providers-cn,providers-global,aggregator,comment-synthesis}.ts`、`electron/ipc/r22-discussions-ipc.ts`、`electron/ipc/index.ts`、`electron/preload.ts`、`src/platform/r22-bridge.ts`、`tests/r22-comments-{engine,security}.test.ts` | `pnpm test -- tests/r22-comments-engine.test.ts tests/r22-comments-security.test.ts`；`electron/main.ts` 行数不变 |
| W5 | 评论前端组件接入 `ArticleReaderPane` 与 `PulseView`（免 Key 直译 + 摘录至 R19 选题单）+ 四语 `r22.ts` 全量接入 | `src/components/comments/{ExternalCommentsPanel,CommentThreadItem,CommentSynthesisBar}.tsx`、`ArticleReaderPane.tsx`、`PulseView.tsx`、`src/i18n/locales/*/r22.ts`、四语入口 | `pnpm verify:i18n`；`pnpm typecheck`；`pnpm build` |
| W6 | MCP 扩至 46 Tools / 8 Resources / 6 Prompts + CLI + Skill 同步 | `electron/mcp/handlers/discussions.ts`、`electron/mcp/{tools-registry,core-service,protocol}.ts`、`cli/index.ts`、`skills/glassnews-assistant/**`、`tests/r22-mcp-and-skill.test.ts` | `pnpm verify:skill-sync`、`pnpm test -- tests/r22-mcp-and-skill.test.ts` |
| W7 | 性能基准（4 项新增 + R18–R21 15 项零回归）、`verify:r22` / `benchmark:r22` 脚本、E2E 规格 | `scripts/benchmark-r22.mjs`、`package.json`、`e2e/r22-navigation-sources-comments.spec.ts` | `pnpm benchmark:r22`、`pnpm verify:r22`、`pnpm test:e2e` |
| W8 | 独立 P0–P2 自审修复；全量静态/单测/质量门禁/实网探针/串行实窗（`verify:desktop` / `verify:r7` / `verify:r9` / `verify:r10` / 5×4×2 视觉矩阵 40/40）；`release/r22/` 隔离打包（NSIS + Portable + Skill，许可证审计 0 未知，打包态与双轮便携实窗 SQLite 21）；验收报告与文档刷新 | `docs/design/r22/acceptance.md`、`artifacts/r22/*`、`AGENTS.md`、`plans/SPEC.md`、`plans/CURRENT.md`、`docs/roadmap.md` | 全部门禁 100% 绿，严格零发布，`release/r16..r21/` 哈希零变动 |

## 风险与顺序约束

1. `electron/main.ts` 禁止任何增长（347/350）；新增 IPC 只能走 `r22-discussions-ipc.ts`。
2. 严禁修改 `src/components/liquid-glass/`；新增 `[data-glass-host]` 必须为 0；`git diff -- src/mobile/` 必须为空。
3. 评论渲染严禁 `dangerouslySetInnerHTML`；严禁读取 `persist:reader-web` Cookie 或绕过任何登录墙；严禁后台静默批量拉取评论。
4. 所有评论请求与 `<wfw:commentRss>` 走公网 SSRF 护栏（硬拒回环/私网/元数据，`redirect: 'manual'` ≤ 3 跳，≤ 1.5 MB / ≤ 8s）。
5. 新增源包全部默认关闭、先实网探针 100% 通过后锁表；不改变默认 27/56 开箱集。
6. 冻结验证集（`aggregation-pairs.json` SHA-256 `8c67c6b7e0a7ac5374aa06bd361d661f739381b466364d20b38613a88677ba27`）只读不改。
7. 桌面实窗脚本与 E2E 必须严格串行执行，禁止并发开窗；PowerShell 复杂脚本写入 UTF-8 `.ps1` 并以 `pwsh.exe -NoProfile -File` 运行。
