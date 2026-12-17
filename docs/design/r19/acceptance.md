# Stage R19 验收留证（Acceptance Report）

> 状态：Phase 0 规格已锁定，各项自动化与实窗门禁待 Wave W7 实测回填。

## 1. 本地提交账本（`main`，严格零发布）

- 待回填

## 2. 自动化门禁实测矩阵

| 门禁 | 命令 | 状态 | 实测数据 |
|---|---|---|---|
| TypeScript 检查 | `pnpm typecheck` | `NOT_RUN` | — |
| 四语 i18n 覆盖 | `pnpm verify:i18n` | `NOT_RUN` | — |
| Agent Skill 同步 | `pnpm verify:skill-sync` | `NOT_RUN` | — |
| 桌面 + CLI 构建 | `pnpm build` | `NOT_RUN` | — |
| React Doctor | `npx --yes react-doctor@0.9.23 . --yes` | `NOT_RUN` | — |
| 全量单测 | `pnpm test -- --maxWorkers=4` | `NOT_RUN` | — |
| R17 回归 | `pnpm verify:r17` | `NOT_RUN` | — |
| R18 回归 | `pnpm verify:r18` | `NOT_RUN` | — |
| R19 套件 | `pnpm verify:r19` | `NOT_RUN` | — |
| R19 性能压测 | `pnpm benchmark:r19` | `NOT_RUN` | — |
| R7 桌面实窗 | `pnpm verify:r7` | `NOT_RUN` | — |
| R9 桌面实窗 | `pnpm verify:r9` | `NOT_RUN` | — |
| R10 桌面实窗 | `pnpm verify:r10` | `NOT_RUN` | — |
| Playwright E2E | `pnpm test:e2e` | `NOT_RUN` | — |
| Skill 隔离打包 | `GLASSNEWS_SKILL_OUTPUT_DIR=release/r19 pnpm package:skill` | `NOT_RUN` | — |
| Windows 隔离打包 | `npx electron-builder --win nsis portable --publish never --config.directories.output=release/r19` | `NOT_RUN` | — |
| 资源与许可证审计 | `node scripts/report-r11-resources.mjs release/r19` | `NOT_RUN` | — |
| 打包态桌面实窗 | `verify-r9-desktop.mjs --packaged`（针对 `release/r19`） | `NOT_RUN` | — |
| 便携版双轮实窗 | `verify-r11-portable.ps1`（针对 `release/r19`） | `NOT_RUN` | — |

## 3. 核心文件行数与基线校验

- 核心文件行数：`NOT_RUN`
- `artifacts/r19/baseline-sha256.txt` 一致性：`NOT_RUN`
- `git diff -- src/mobile/` 为空：`NOT_RUN`
- `docs/assets/social-preview.miora` 未触碰：`NOT_RUN`
- `plans/` 顶层仅两份文件：`NOT_RUN`
