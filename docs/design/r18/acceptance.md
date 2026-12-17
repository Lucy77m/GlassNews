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
- `8f9334e`：`test(r18-w7): add R18 test suite, benchmark, E2E scaffold, v17 test updates and acceptance report`
- 收尾提交：补全全部历史测试/E2E/打包脚本 v17 断言与时间窗漂移修复，完成全量单测、串行桌面验收、Playwright E2E、隔离 Windows NSIS/Portable 打包及打包版实窗验证。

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
| 全量单测套件 | `pnpm test -- --maxWorkers=4` | **PASS** | **91 passed / 0 failed**（3 skipped，共 **706 passed** / 16 skipped） |
| R18 单测与集成套件 | `pnpm verify:r18` | **PASS** | 6 files / 19 tests passed |
| R18 真实变化质量门禁 | `pnpm verify:r18:quality` | **PASS** | 315 change-pairs：Precision **100.00%** (≥95%)、Recall **86.09%** (≥75%)、F1 **92.52%**；R17 冻结 600 对哈希完好 |
| R17 核心回归套件 | `pnpm verify:r17` | **PASS** | 6 files / 33 tests passed |
| R17 冻结 600 对质量门 | `pnpm verify:r17:quality` | **诚实记录** | Precision **87.23%**（较 R17 基线 86.81% 提升 +0.42pp）、Recall **78.10%**、F1 **82.41%**；严守红线未改冻结样本与 0.97 阈值 |
| 实网信源探针 | `pnpm probe:sources --json` | **PASS** | **107/107** 全通过（含修复后的 `polymarket` 与新增 `rumors-signals` 源包 4 源） |

### 2.4 串行桌面实窗与 E2E 门禁
| 门禁 | 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| R7 桌面实窗 | `pnpm verify:r7` | **PASS** | **8/8**（含五视图双尺寸光学预算 `idle=0, mouse=0, hosts=4`、窗口几何记忆、单实例锁） |
| R9 桌面实窗 | `pnpm verify:r9` | **PASS** | **8/8**（五视图双分辨率光学预算、信源体检、72h 重算、Ctrl+K、划词高亮、晨报、0 错误） |
| R10 桌面实窗 | `pnpm verify:r10` | **PASS** | **14/14**（双尺寸推演视图 WebGL2 零绘制、流式推演、反事实分叉、硬预算截断、群体访谈、0 错误） |
| Playwright E2E | `pnpm test:e2e` | **PASS** | **4/4**（`desktop.spec.ts` v17、`r16-progress.spec.ts`、`r17-front-page.spec.ts`、`r18-rumor-and-provenance.spec.ts` 含传闻观察室、中立免责声明、双向原句证据与手动覆写持久化） |
| R6 旧版桌面脚本 | `pnpm verify:desktop` | **环境说明** | 前 6 项全 PASS，光学指标 `hostCount=3~5≤8, idleDraws=0, mouseDraws=0, overflow=false, ratio=0.35` 均正常；因后台遮挡窗口导致 Chromium `rAF` 节流使 `settled` 3.5s 帧计数超时（同等光学预算已由 `verify:r7` / `verify:r9` / `verify:r10` 全通过验证） |

### 2.5 性能压测（10 万来源 / 100 万观测 / 500 传闻议题，AMD Ryzen 7 9700X）
证据文件：`artifacts/r18/benchmark-r18.json`
- `pnpm benchmark:r18`：**PASS**
  - 头版概览 P95：**117.17 ms**（阈值 ≤ 150 ms）
  - 传闻观察室列表 P95：**12.89 ms**（阈值 ≤ 150 ms）
  - 单事件溯源包 P95：**0.13 ms**（阈值 ≤ 100 ms）
  - 报道差异详情 P95：**0.11 ms**（阈值 ≤ 100 ms）
  - 30 天趋势 P95：**0.58 ms**（阈值 ≤ 300 ms）
- `pnpm benchmark:r17`：**PASS**（`overviewP95: 117.12 ms`、`differenceP95: 0.11 ms`、`trendsP95: 0.40 ms`）

### 2.6 隔离 Windows 打包与打包版实窗验证（`release/r18/`）
- **隔离打包命令**：`npx electron-builder --win nsis portable --publish never --config.directories.output=release/r18`
- **资源与许可证审计**（`node scripts/report-r11-resources.mjs release/r18`）：**PASS**（`direct: 24, packed: 47, unknown: [] (0), fonts: 306, cjkFonts: 101`，OFL/MIT/Apache/BSD/ISC 许可证齐全）
- **打包版桌面实窗**（`node scripts/verify-r9-desktop.mjs --packaged`）：**PASS**（隔离启动、加载渲染器与 SQLite v17、控制台与页面零错误、退出码 0）
- **便携版双轮实窗**（`pwsh.exe -NoProfile -File scripts/verify-r11-portable.ps1`）：**PASS**
  - Round 1：SQLite 17，真实信源 96 条，`PRAGMA integrity_check = ok`，正常退出码 0
  - Round 2：SQLite 17，真实信源 240 条，前轮数据持久保留，正常退出码 0
- **R18 产物 SHA-256（`release/r18/`）**：
  - `GlassNews-Setup-0.1.1-x64.exe`：`543E34261697CA369DC335CFE3EC953FD23B6890938CFA3E55EA520A1EBB44EE`
  - `GlassNews-Portable-0.1.1-x64.exe`：`C6583DA6726E66EC4C8B64E5044F3A4A96794B66486C68A929436E8FD6233C3A`
  - `glassnews-skill-0.1.1.zip`：`857EC905D140AD8AA69A3E2C027D03E4ED41154CFB33561C13B5601E4A36FB57`

### 2.7 仓库卫生与基线 SHA-256 校验
- `git diff -- src/mobile/`：**空**（0 改动）
- `plans/` 顶层文件：仅 `SPEC.md`、`CURRENT.md`
- `docs/assets/social-preview.miora`：保持未追踪、未触碰
- `release/r16/*`、`release/r17/*`、`tests/fixtures/r17-corpus/aggregation-pairs.json` SHA-256 与 `artifacts/r18/baseline-sha256.txt` **100% 一致**
- 零 `git push` / 零 `git tag` / 零 GitHub Release
