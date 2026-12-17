# R18 验收记录

> 状态口径：`PASS`（已实跑且达标）、`FAIL`（已实跑未达标，严禁改阈值掩盖）、`NOT_RUN`（尚未执行）。

## 1. 基线保护与静态门禁

| 检查项 | 状态 | 结果 / 证据 |
|---|---|---|
| R16 / R17 产物与冻结 600 对聚合集 SHA-256 基线保护 | NOT_RUN | `artifacts/r18/baseline-sha256.txt` |
| `pnpm typecheck` | NOT_RUN | web + node 双工程 0 错误 |
| `pnpm verify:i18n` | NOT_RUN | 四语键集等价、0 硬编码中文 |
| `pnpm verify:skill-sync` | NOT_RUN | 28 tools / 4 resources 同步 |
| `pnpm build` | NOT_RUN | main / preload / renderer + `out/cli/glassnews.mjs` |
| `npx --yes react-doctor@0.9.23 . --yes` | NOT_RUN | 0 errors |
| 核心文件行数门禁 | NOT_RUN | `main ≤ 350`, `backend-service ≤ 250`, `App ≤ 450`, `ArticleReaderPane ≤ 500`, `SourcesSection ≤ 420`, `SwarmView ≤ 380` |

## 2. 数据质量、单测与性能门禁

| 检查项 | 状态 | 结果 / 证据 |
|---|---|---|
| `pnpm probe:sources --json` | NOT_RUN | 含修复后 `polymarket` 与 `rumors-signals` 100% 通过 |
| `pnpm test` | NOT_RUN | 全量 Vitest 单测 |
| `pnpm verify:r16` / `pnpm verify:r17` / `pnpm verify:r18` | NOT_RUN | 回归与 R18 新增套件全绿 |
| `pnpm verify:r17:quality`（冻结 600 对聚合集，目标 P≥97% / R≥90%） | NOT_RUN | 哈希不变、严禁改阈值，如实记录 P/R 与误差归因 |
| `pnpm verify:r18:quality`（真实公开 ≥300 对变化集，目标 P≥95% / R≥75%） | NOT_RUN | `artifacts/r18/quality-report.json` |
| `pnpm benchmark:r17` & `pnpm benchmark:r18` | NOT_RUN | 头版 ≤150ms、传闻列表 ≤150ms、溯源包 ≤100ms、差异 ≤100ms、30 天趋势 ≤300ms |

## 3. 实窗回归与隔离打包（严禁并发开窗，严守零发布）

| 检查项 | 状态 | 结果 / 证据 |
|---|---|---|
| `pnpm verify:desktop` | NOT_RUN | 亮色 + 暖炭黑墨，宿主 ≤ 8，静止/移鼠 WebGL2 绘制 = 0 |
| `pnpm verify:r7` / `verify:r9` / `verify:r10` / `verify:r11` | NOT_RUN | 串行通过 |
| `pnpm test:e2e`（含 `r17-front-page` & `r18-rumor-and-provenance`） | NOT_RUN | 源码态与打包态均通过 |
| 隔离打包 `release/r18/` + `glassnews-skill-0.1.1.zip` | NOT_RUN | 保留 `release/r16/`、`release/r17/` 原样不变 |
| 打包态 `verify-r9-desktop --packaged` & `verify:r11:portable` | NOT_RUN | 两轮重启 SQLite v17 保留验证 |
| `report-r11-resources.mjs release` | NOT_RUN | unknown license = 0 |
| 仓库卫生（`src/mobile/` 空 diff、`plans/` 顶层 2 文件、`social-preview.miora` 未跟踪、零 push/tag/Release） | NOT_RUN | 终检复核 |
