# Stage R19 验收留证（Acceptance Report）

> 状态：Phase 0 至 Wave W6 已完成并本地提交；Wave W7 全量静态检查、单测、性能压测、Skill 隔离打包及 R7/R9/R10 桌面实窗已完成，其余打包态实窗与 Playwright E2E 待最终补跑。

## 1. 本地提交账本（`main`，严格零发布）

- `0c5c730` — Phase 0 规格、ADR、术语表、账本与基线 SHA-256 锁
- `1a05afc` — Wave W1 SQLite v18、dossier-store、防清理/重聚类保护与 Backup v4
- `d3aafcf` — Wave W2 Zero-AI 三平台创作流与 3:4 Canvas 信息图卡
- `4efcc96` — Wave W3 5 格式学术引用、Vault Dossiers 导出与思源回环直推
- `d5b1997` — Wave W4 零 AI 确定性自检与可选证据绑定 AI 润色
- `7fe40c8` — Wave W5 IPC/Preload、65/35 选题单 UI、全站入口、思源设置与四语 i18n
- `3c20a52` — Wave W6 MCP 33 Tools / 5 Resources / 4 Prompts、CLI 与 Skill 同步
- Wave W7 本地提交见 `git log -n 8 --oneline`

## 2. 自动化门禁实测矩阵

| 门禁 | 命令 | 状态 | 实测数据 |
|---|---|---|---|
| TypeScript 检查 | `pnpm typecheck` | `PASS` | 0 errors |
| 四语 i18n 覆盖 | `pnpm verify:i18n` | `PASS` | 226 桌面活跃文件 0 hardcoded warnings |
| Agent Skill 同步 | `pnpm verify:skill-sync` | `PASS` | 33 tools / 5 resources / 4 prompts |
| 桌面 + CLI 构建 | `pnpm build` | `PASS` | main 2,035.31 kB / preload 18.27 kB / renderer / cli |
| React Doctor | `npx --yes react-doctor@0.9.23 . --yes` | `PASS` | exit 0, 0 errors, 281 warnings, Score 63/100 (484 files) |
| 全量单测 | `pnpm test -- --maxWorkers=4` | `PASS` | 97 passed / 3 skipped (100 files), 721 passed / 16 skipped (737 tests), 0 failed |
| R17 回归 | `pnpm verify:r17` | `PASS` | 6 files, 33 tests |
| R18 回归 | `pnpm verify:r18` | `PASS` | 6 files, 19 tests |
| R19 套件 | `pnpm verify:r19` | `PASS` | 5 files, 14 tests |
| R19 性能压测 | `pnpm benchmark:r19` | `PASS` | packet 6.84ms / briefs 1.28ms / citations 1.40ms / cards+check 0.82ms |
| R7 桌面实窗 | `pnpm verify:r7` | `PASS` | 8/8 passed (idle=0, mouse=0, hosts=4, errors=0) |
| R9 桌面实窗 | `pnpm verify:r9` | `PASS` | 8/8 passed (exit 0, errors=0) |
| R10 桌面实窗 | `pnpm verify:r10` | `PASS` | exit 0 |
| Playwright E2E | `pnpm test:e2e` | `NOT_RUN` | `e2e/r19-creator-dossier.spec.ts` 已落盘，因单轮超时待单独串行补跑 |
| Skill 隔离打包 | `GLASSNEWS_SKILL_OUTPUT_DIR=release/r19 pnpm package:skill` | `PASS` | `release/r19/glassnews-skill-0.1.1.zip` (10,858 bytes, 2 files) |
| Windows 隔离打包 | `npx electron-builder --win nsis portable --publish never --config.directories.output=release/r19` | `NOT_RUN` | 待补跑 |
| 资源与许可证审计 | `node scripts/report-r11-resources.mjs release/r19` | `NOT_RUN` | 依赖 Windows 隔离打包 |
| 打包态桌面实窗 | `verify-r9-desktop.mjs --packaged`（针对 `release/r19`） | `NOT_RUN` | 依赖 Windows 隔离打包 |
| 便携版双轮实窗 | `verify-r11-portable.ps1 -Package release/r19/GlassNews-Portable-0.1.1-x64.exe` | `NOT_RUN` | 依赖 Windows 隔离打包 |

## 3. 核心文件行数与基线校验

- 核心文件行数：
  - electron/main.ts : 347
  - electron/backend-service.ts : 60
  - src/app/App.tsx : 291
  - src/components/reader/ArticleReaderPane.tsx : 485
  - src/components/settings/sections/SourcesSection.tsx : 272
  - src/views/swarm/SwarmView.tsx : 371
- `artifacts/r19/baseline-sha256.txt` 一致性：`PASS (20/20 matched)`
- `git diff -- src/mobile/` 为空：`PASS (empty)`
- `docs/assets/social-preview.miora` 未触碰：`True`
- `plans/` 顶层仅两份文件：`archive, CURRENT.md, SPEC.md`
