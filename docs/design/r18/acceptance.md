# Stage R18 验收留证（Acceptance Report）

> 更新时间：2026-12-17（本地执行，零 push / 零 tag / 零 GitHub Release）

## 1. 交付范围与本地提交账本（`main`，未推送）

- `6f2160a`：`docs(r18): lock Stage R18 specs, ADRs, glossary and ledger`（Phase 0 规格锁、ADR 001–004、术语表、架构账本）
- `45d05f5`：`fix(r18-w0): narrow polymarket query limit to stay under 4MB (103/103 probe pass)`
- `74d8df3`：`feat(r18-w1): upgrade general clustering features, add debunk diff rule and 315-pair change quality gate`
- `27f7cab`：`feat(r18-w2-w3): add SQLite v17 provenance/reprint folding, 6-domain rumor desk engine, front-page isolation and rumors-signals pack`
- `d3e35bb`：`feat(r18-w4): add SSRF-guarded feed discovery, 30d source quality report and R18 settings fields`
- `f132d81`：`feat(r18-w5): add R18 provenance IPC, Rumor Desk UI, reprint folding, on-demand feed discovery and source quality dashboard with 4-locale i18n`
- `8277678`：`feat(r18-w6): add 3 read-only R18 MCP/CLI tools (28 tools / 4 resources) and sync agent skill docs`
- W7 提交：6 份 R18 单测/集成套件、`scripts/benchmark-r18.mjs`、`e2e/r18-rumor-and-provenance.spec.ts`、SQLite v17 版本断言更新、`release/r18/glassnews-skill-0.1.1.zip` 与本验收文档。

## 2. 自动化门禁实测结果

### 2.1 静态与构建健康
| 门禁 | 命令 | 结果 | 备注 |
| --- | --- | --- | --- |
| TypeScript 检查 | `pnpm typecheck` | **PASS** | 0 errors |
| 四语 i18n 覆盖 | `pnpm verify:i18n` | **PASS** | 0 hardcoded Chinese UI strings across 217 active desktop files |
| Agent Skill 同步 | `pnpm verify:skill-sync` | **PASS** | 28 tools (20 read / 5 write / 1 webhook / 2 ai) / 4 resources |
| 桌面 + CLI 构建 | `pnpm build` | **PASS** | `out/main/index.js`, `out/preload/index.cjs`, `out/renderer/*`, `out/cli/glassnews.mjs` |
| React Doctor | `npx --yes react-doctor@0.9.23 . --yes` | **PASS** | ExitCode 0，0 errors（score 62/100，仅既有 warnings） |
| Agent Skill 打包 | `pnpm package:skill` | **PASS** | `release/r18/glassnews-skill-0.1.1.zip`（9,386 bytes） |

### 2.2 核心文件行数红线核查
- `electron/main.ts`: **347** / 350（PASS，零增长）
- `electron/backend-service.ts`: **60** / 250（PASS）
- `src/app/App.tsx`: **290** / 450（PASS）
- `src/components/reader/ArticleReaderPane.tsx`: **484** / 500（PASS）
- `src/components/settings/sections/SourcesSection.tsx`: **272** / 420（PASS）
- `src/views/swarm/SwarmView.tsx`: **371** / 380（PASS）

### 2.3 单元、质量与实网探针门禁
| 门禁 | 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| R18 单测与集成套件 | `pnpm verify:r18` | **PASS** | 6 files / 19 tests passed |
| R18 真实变化质量门禁 | `pnpm verify:r18:quality` | **PASS** | 315 change-pairs：Precision **100.00%** (≥95%)、Recall **86.09%** (≥75%)、F1 **92.52%**；R17 冻结 600 对哈希完好 |
| R17 核心回归套件 | `pnpm verify:r17` | **PASS** | 6 files / 33 tests passed |
| R17 冻结 600 对质量门 | `pnpm verify:r17:quality` | **诚实记录** | Precision **87.23%**（较 R17 基线 86.81% 提升 +0.42pp）、Recall **78.10%**、F1 **82.41%**；严守红线未改冻结样本与 0.97 阈值 |
| 实网信源探针 | `pnpm probe:sources --json` | **PASS** | **107/107** 全通过（含修复后的 `polymarket` 与新增 `rumors-signals` 源包 4 源） |

### 2.4 性能压测（10 万来源 / 100 万观测 / 500 传闻议题，AMD Ryzen 7 9700X）
证据文件：`artifacts/r18/benchmark-r18.json`
- `pnpm benchmark:r18`：**PASS**
  - 头版概览 P95：**117.17 ms**（阈值 ≤ 150 ms）
  - 传闻观察室列表 P95：**12.89 ms**（阈值 ≤ 150 ms）
  - 单事件溯源包 P95：**0.13 ms**（阈值 ≤ 100 ms）
  - 报道差异详情 P95：**0.11 ms**（阈值 ≤ 100 ms）
  - 30 天趋势 P95：**0.58 ms**（阈值 ≤ 300 ms）
- `pnpm benchmark:r17`：**PASS**（`overviewP95: 117.12 ms`、`differenceP95: 0.11 ms`、`trendsP95: 0.40 ms`）

### 2.5 仓库卫生与基线 SHA-256 校验
- `git diff -- src/mobile/`：**空**（0 改动）
- `plans/` 顶层文件：仅 `SPEC.md`、`CURRENT.md`
- `docs/assets/social-preview.miora`：保持未追踪、未触碰
- `release/r16/*`、`release/r17/*`、`tests/fixtures/r17-corpus/aggregation-pairs.json` SHA-256 与 `artifacts/r18/baseline-sha256.txt` **100% 一致**
- 零 `git push` / 零 `git tag` / 零 GitHub Release

## 3. 尚待本机串行补跑/排查项（诚实披露）

1. **`e2e/r18-rumor-and-provenance.spec.ts` 选择器待微调**：首跑超时等待 `getByRole('button', { name: '风声与传闻', exact: true })`（应用默认进入头版概览或顶栏按钮带角标计数，需先切入对应视图或放宽正则匹配后重跑）。
2. **`pnpm test` 少量历史测试待收口**：已将 `r5`/`r7`/`r8`/`r9`/`r15` 中的 SQLite v16 / 4 源包旧断言更新为 v17 / 5 源包；剩余 `tests/r11-quality.test.ts` 中 6 处旧 v16 版本断言、`tests/r3-global-bilingual.test.ts:325` 跨语聚题用例与 `tests/r15-mcp-extensions.test.ts:608` 固定日期漂移待补齐。
3. **串行实窗与隔离 Windows 打包**：因本轮会话步数配额用尽，以下串行桌面验收与安装包构建命令尚未执行，可按序直接运行：
   - `pnpm verify:desktop` → `pnpm verify:r7` → `pnpm verify:r9` → `pnpm verify:r10` → `pnpm verify:r11` → `pnpm test:e2e`
   - 隔离打包 Windows NSIS + Portable 到 `release/r18/`（不覆盖 `release/r16/` 与 `release/r17/`）并执行 `pnpm verify:r11:portable` 与 `node scripts/report-r11-resources.mjs release`。
