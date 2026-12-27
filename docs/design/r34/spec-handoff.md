# R34 交接 · SQLite v25、受控 IPC、许可防火墙与冻结边界

> 上游简报见[简报](brief.md)，分波步骤见[计划](implementation-plan.md)，验收账本见[验收](acceptance.md)。基线：`main@f8a755e`。

## 1. 起点与不可变基线

- 起点提交：`f8a755e`（`main`，R33 W4 收口后干净工作区）。
- 桌面版本保持 `0.1.2`，Android 沿用 `v0.1.1`；各波仅本地 commit，严格零发布。

## 2. 持久层、MCP、IPC 与设置契约

- **SQLite v25**：
  - 新增 `electron/backend/migrations/r34-schema.ts` 接入 `electron/backend/database.ts`：
    1. 安全重建 `local_imported_docs`（完整保留既有行），扩展 `format` 约束为 `CHECK (format IN ('md', 'html', 'txt', 'pdf', 'eml'))`，新增 `author TEXT`、`published_at TEXT`、`page_count INTEGER`、`source_meta_json TEXT NOT NULL DEFAULT '{}'`。
    2. 为 `article_highlights` 幂等追加 `review_count INTEGER NOT NULL DEFAULT 0`、`last_reviewed_at TEXT`、`next_review_at TEXT`、`review_muted INTEGER NOT NULL DEFAULT 0`，并建索引 `idx_article_highlights_review (review_muted, next_review_at, created_at DESC)`。
    3. 写入 `schema_meta('version', '25')`，支持 `v13–v24 → v25` 幂等迁移。
  - `electron/db-snapshot.ts`：当库版本 `< 25` 时自动备份 `pre-v25-<ts>-<uuid>.db`，`listSnapshots` 兼容列出 `pre-v23-`、`pre-v24-` 与 `pre-v25-`。
- **Backup v4**：保持版本号 `4`、兼容读取 v1–v4，无损往返 `local_imported_docs` 新字段与 `article_highlights` 复习字段，仍绝不导出凭据、离线正文缓存、图片/评论/嵌入缓存、阅读历史与稳定性/健康表。
- **MCP 51 Tools / 9 Resources / 7 Prompts 不增删**：`electron/mcp/core-service.ts` 仅将 `SUPPORTED_SCHEMA_VERSION` 升至 `25`，并确保既有 `ask_local_library` / `list_local_docs` 兼容 `pdf`/`eml` 与 `library`/`dossier` 范围参数。
- **IPC 契约（266 既有零删改 + 5 个 `r34:*` 受控桌面通道）**：
  - 全部经 `electron/ipc/r34-knowledge-ipc.ts` → `electron/ipc/index.ts` 与 `registerTrustedIpc` 注册，同步暴露于 `electron/preload.ts`、`src/env.d.ts`、`src/platform/r34-bridge.ts`，绝不扩大 `electron/main.ts`（守 `≤ 315` 行断言）：
    1. `r34:framing-lens`（确定性五维多视角报道对照）
    2. `r34:framing-brief`（按需可选 AI 分歧简报，校验 `reportModel` 与 `[S#]` 引用）
    3. `r34:context-recall`（Zero-AI 历史记忆回流查询）
    4. `r34:highlight-review-list`（今日待回顾高亮精选列表）
    5. `r34:highlight-review-act`（记录 `remembered` / `snooze_1d` / `mute` / `unmute`）
- **`SettingsV1` 可选默认值扩展**：仅在 `reading` 新增 `showDailyReviewInBriefing?: boolean`（默认 `true`，三处清洗器同步并在「设置 → 阅读」可开关）。

## 3. 依赖许可防火墙与共享层隔离

- 仅允许在桌面主进程 `electron/backend/` 引入：
  - `unpdf`（MIT；底层 `pdfjs-dist` Apache-2.0，零原生二进制）
  - `postal-mime`（MIT-0，零运行时依赖）
- 严禁在 `src/core/` 或 `src/mobile/` 导入；安装后必过 `node scripts/check-licenses.mjs` 与 `pnpm audit:prod`（0 漏洞），并在 `THIRD_PARTY_NOTICES.md` 登记归属。
- `local-doc://` 经 `electron/backend/article-reader.ts` 零网络直读 `getLocalDoc(id)` 返回 `ArticleDocument`，不写外部 `article_cache`、不触发外网请求；HTML 邮件简报一律剥离 `<script>`/`<style>`、1×1 跟踪像素与常见退订页脚后转受控 `ArticleBlock[]`，渲染层 0 `dangerouslySetInnerHTML`。

## 4. 冻结资产、样式与实窗纪律

- **0 diff 冻结路径**：`src/mobile/`、`android/`、`src/components/liquid-glass/`、`src/styles/global/themes.css`、`src/styles/palette.ts`、`tests/fixtures/sources-probe.json`、R17/R24/R25/R26 冻结聚类语料、`artifacts/r28/`、默认 27/56 源 / 11 套全关源包 / 99 目录 / 12 评论源。
- **样式与玻璃**：新样式仅写入 `src/styles/desktop/*.css`（单文件 ≤ 380 行）且全入 `@layer gn-components`；`check-design-tokens.mjs` 全 0；0 新增 `[data-glass-host]`；守全部核心行数上限与 `AGENTS.md ≤ 10 KB`、`plans/SPEC.md ≤ 18 KB`。
- **Windows 实窗与 150% DPI**：实窗前统一大写盘符 `D:\GlassNews`；单测固定 `--maxWorkers=1`（性能用 `pnpm test:perf` 单跑）；实窗严格串行单窗队列；严禁修改既有旧脚本，宿主 150% DPI 下 `setContentSize(1180, 760)` 舍入为 `1180×761` 触发的旧脚本失败原样保留首红日志并记 `WARN_NOT_MET`；R34 新增 `e2e/r34-framing-docs-recall.spec.ts` 适配 150% DPI 并 100% PASS。
