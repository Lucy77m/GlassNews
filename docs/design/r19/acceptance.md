# Stage R19 验收留证（Acceptance Report）

> 状态：**全部门禁 100% 通过（Phase 0 – Wave W7 完结，严格零发布）**。

## 1. 本地提交账本（`main`，严格零发布）

- `0c5c730` — Phase 0 规格、ADR、术语表、账本与基线 SHA-256 锁
- `1a05afc` — Wave W1 SQLite v18、dossier-store、防清理/重聚类保护与 Backup v4
- `d3aafcf` — Wave W2 Zero-AI 三平台创作流与 3:4 Canvas 信息图卡
- `4efcc96` — Wave W3 5 格式学术引用、Vault Dossiers 导出与思源回环直推
- `d5b1997` — Wave W4 零 AI 确定性自检与可选证据绑定 AI 润色
- `7fe40c8` — Wave W5 IPC/Preload、65/35 选题单 UI、全站入口、思源设置与四语 i18n
- `3c20a52` — Wave W6 MCP 33 Tools / 5 Resources / 4 Prompts、CLI 与 Skill 同步
- `e25ce52` — Wave W7 单元/性能/E2E 套件、文案与 Design Token 守卫修复
- `7bd7216` — Wave W7 首次 E2E、`release/r19/` 打包、打包态/便携版双轮实窗与验收留证
- 审查修复与复验最终提交见 `git log -n 10 --oneline`

## 2. 自动化门禁实测矩阵

| 门禁 | 命令 | 状态 | 实测数据 |
|---|---|---|---|
| TypeScript 检查 | `pnpm typecheck` | `PASS` | 0 errors |
| 四语 i18n 覆盖 | `pnpm verify:i18n` | `PASS` | 226 桌面活跃文件 0 hardcoded warnings |
| Agent Skill 同步 | `pnpm verify:skill-sync` | `PASS` | 33 tools / 5 resources / 4 prompts |
| 桌面 + CLI 构建 | `pnpm build` | `PASS` | main / preload / renderer / cli 全部通过 |
| React Doctor | `npx --yes react-doctor@0.9.23 . --yes` | `PASS` | exit 0, 0 errors, 281 warnings, Score 63/100 |
| 全量单测 | `pnpm test -- --maxWorkers=4` | `PASS` | 97 passed / 3 skipped (100 files), 722 passed / 17 skipped (739 tests), 0 failed |
| R17 回归 | `pnpm verify:r17` | `PASS` | 6 files, 33 tests |
| R18 回归 | `pnpm verify:r18` | `PASS` | 6 files, 19 tests |
| R19 套件 | `pnpm verify:r19` | `PASS` | 5 files, 15 tests |
| R19 性能压测 | `pnpm benchmark:r19` | `PASS` | 10k topics / 100k sources / 1M obs / 500 rumor / 50 dossiers：P95 list 0.33ms / packet 2.41ms / brief+cit 0.48ms / cards+check 0.12ms；R18 零退化（frontPage 148.08ms / rumors 16.27ms / provenance 0.23ms / diff 0.09ms / trends30d 0.78ms） |
| R7 桌面实窗 | `pnpm verify:r7` | `PASS` | 8/8 passed (idle=0, mouse=0, hosts=4, errors=0) |
| R9 桌面实窗 | `pnpm verify:r9` | `PASS` | 8/8 passed (exit 0, errors=0) |
| R10 桌面实窗 | `pnpm verify:r10` | `PASS` | 14/14 passed (exit 0, errors=0) |
| Playwright E2E | `pnpm test:e2e` | `PASS` | 5/5 passed (29.7s, 含 `e2e/r19-creator-dossier.spec.ts`) |
| Skill 隔离打包 | `GLASSNEWS_SKILL_OUTPUT_DIR=release/r19 pnpm package:skill` | `PASS` | `release/r19/glassnews-skill-0.1.1.zip` (10,858 bytes, 2 files) |
| Windows 隔离打包 | `npx electron-builder --win nsis portable --publish never --config.directories.output=release/r19` | `PASS` | NSIS + Portable 输出至 `release/r19/` |
| 资源与许可证审计 | `node scripts/report-r11-resources.mjs release/r19` | `PASS` | direct 24 / packed 47 / unknown 0 / fonts 306 / cjkFonts 101 |
| 打包态桌面实窗 | `GLASSNEWS_TEST_EXE=release/r19/win-unpacked/GlassNews.exe node scripts/verify-r9-desktop.mjs --packaged` | `PASS` | 3/3 passed (exit 0, SQLite v18, errors=0) |
| 便携版双轮实窗 | `pwsh.exe -NoProfile -File scripts/verify-r11-portable.ps1 -Package release/r19/GlassNews-Portable-0.1.1-x64.exe` | `PASS` | Round 1: SQLite 18, 191 sources, exit 0; Round 2: SQLite 18, 240 sources, exit 0 |

## 3. `release/r19/` 隔离产物清单与 SHA-256

| 产物 | 体积 | SHA-256 |
|---|---|---|
| `release/r19/GlassNews-Setup-0.1.1-x64.exe` | 138485451 bytes (132.07 MB) | `87eba0104e799dd079ae8987dd66ecabfa879eea5b148e751f919a7b27c647c4` |
| `release/r19/GlassNews-Portable-0.1.1-x64.exe` | 124360608 bytes (118.60 MB) | `f57f08511847d16c527776ce46e5e49c1292f744a93596f6d5137a7064944124` |
| `release/r19/glassnews-skill-0.1.1.zip` | 10858 bytes (0.01 MB) | `9a78575ad9e4f7d6848b5d3d08758e97b434d42df57a3879a4d1f96c484f6476` |

## 4. 核心文件行数与基线校验

- 核心文件行数：
  - `electron/main.ts`: 347 / 350（0 增长，与基线 `d0bbfb9` 差异为 0 行）
  - `electron/backend-service.ts`: 60 / 250（0 增长）
  - `src/app/App.tsx`: 291 / 450
  - `src/components/reader/ArticleReaderPane.tsx`: 485 / 500
  - `src/components/settings/sections/SourcesSection.tsx`: 272 / 420
  - `src/views/swarm/SwarmView.tsx`: 371 / 380
- `artifacts/r19/baseline-sha256.txt` 一致性：`PASS (20/20 matched)`
- `git diff -- src/mobile/` 为空：`PASS (empty)`
- `docs/assets/social-preview.miora` 未触碰：`True`
- `plans/` 顶层仅两份文件：`CURRENT.md, SPEC.md`（另含既有 `archive/` 目录）

## 5. 全面审查修复摘要（Phase 1–4）

- **P0 修复**：`resolvePacketForMcp(topicId)` 统一委托 `buildDossierPacketForTopic(db, topicId, 'research')` 消除转载过滤与字段分叉；`tests/r19-performance.test.ts` 补齐常驻 `:memory:` 冒烟与 `GLASSNEWS_R19_BENCHMARK=1` 全量 10k/100k/1M/500/50 P95 + R18 零退化压测并落盘 `artifacts/r19/benchmark-r19.json`。
- **P1 修复**：公众号 HTML 辟谣横幅去重与 `skippingSourceTail` 章节重置；R17 时间诚实性自检放宽至所有非 `source-published`/`source-updated` 依据并统一三平台引用标题识别；信息图卡单张 PNG 下载与四语 i18n 补齐；AI 润色补齐 token 预算硬上限与异常 `catch` 终态落库；IPC 补齐非 Ollama 无 API Key 拦截、`note` 条目允许无 `entityId`、思源 `enabled` 门控；MCP `fact_check_dossier` 注入已保存 `draftMarkdown`。
- **P2 修复**：Backup v4 恢复将残留 `running` 草稿归一化为 `aborted`；导出对话框修正 `.csl.json` 复合扩展名保留与 PNG 目录导出路径约束 + 原子落盘；MCP `save_dossier` 按 `addTopicIds` 回填标题与摘要；收藏文章元信息栏补齐紧凑型「加入选题单」入口。
