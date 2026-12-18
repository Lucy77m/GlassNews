# Stage R23 Spec Handoff · 体验收口 / 闭环打通 / 工程拆弹

> 基线：提交 `dd19aa2`（Stage R22 收官，SQLite v21，Backup v4，46 MCP Tools / 8 Resources / 6 Prompts）。
> 本文件是 R23 的冻结契约摘要，实现与验收以本文件 + 验收报告（`docs/design/r23/acceptance.md`）为准。
> 应用版本保持 `0.1.1` 开发态，**严格零发布**（不 `git push` / 不打 tag / 不建 Release）。

## 1. 持久层（SQLite v22）

`electron/backend/r23-schema.ts` 导出 `migrateR23PolishAndCuration(db)`，幂等兼容 v13–v21，`schema_meta.version = '22'`：

```sql
-- 1. 最近阅读历史（仅本地，受 reading.recordHistory 控制，上限 2000 条，绝不进入 Backup v4）
CREATE TABLE IF NOT EXISTS reading_history (
  normalized_url TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'manual',
  source_label TEXT,
  topic_id TEXT,
  progress_ratio REAL NOT NULL DEFAULT 0,
  visit_count INTEGER NOT NULL DEFAULT 1,
  first_read_at TEXT NOT NULL,
  last_read_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reading_history_last_read ON reading_history(last_read_at DESC);

-- 2. 已保存搜索（纳入 Backup v4 data.r23）
CREATE TABLE IF NOT EXISTS saved_searches (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  query TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'all',
  filters_json TEXT NOT NULL DEFAULT '{}',
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_saved_searches_pinned_updated ON saved_searches(pinned DESC, updated_at DESC);

-- 3. 人工合并 / 拆分纠偏（纳入 Backup v4 data.r23，受 recluster.ts 与 storage-maintenance.ts 保护）
CREATE TABLE IF NOT EXISTS topic_curation_overrides (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('merge', 'split')),
  source_id TEXT,
  from_topic_id TEXT NOT NULL,
  to_topic_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  reverted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_topic_curation_active ON topic_curation_overrides(active, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_topic_curation_topics ON topic_curation_overrides(from_topic_id, to_topic_id);

-- 4. 本地导入文档（.md / .html / .txt，受控 ArticleBlock[] 离线落盘，上限 5 MB）
CREATE TABLE IF NOT EXISTS local_imported_docs (
  id TEXT PRIMARY KEY,
  doc_url TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('md', 'html', 'txt')),
  title TEXT NOT NULL,
  blocks_json TEXT NOT NULL,
  plain_text TEXT NOT NULL,
  byte_size INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_local_imported_docs_updated ON local_imported_docs(updated_at DESC);
```

- `article_highlights` 幂等 `ensureColumn` 追加 `category TEXT NOT NULL DEFAULT 'quote'`（取值 `fact | insight | quote | verify`）。
- `storage-maintenance.ts`：保护 `topic_curation_overrides`（`active = 1` 关联议题与来源）与 `local_imported_docs`；`reading_history` 按 2,000 条上限滚动修剪；`db-diagnostics.ts` 汇报 v22 新增表统计。
- Backup 保持 **v4**：新增可选 `data.r23`（`savedSearches`、`topicCurationOverrides`、受限的 `localImportedDocs`），**绝不导出 `reading_history`、`external_comment_cache`、`text_embeddings_cache`、离线正文/媒体、Cookie 或任何保险库密钥**。

## 2. SettingsV1 可选扩展（全部带默认值，兼容旧 `settings.json` 与备份 v1–v4）

- `desktop.enableProtocolHandler?: boolean`（默认 `true`）
- `reading.recordHistory?: boolean`（默认 `true`）
- `reading.includeDeepLinkInExports?: boolean`（默认 `true`）
- `reading.onboardingDismissed?: boolean`（默认 `false`）
- `reading.readerFontFamily?: 'serif' | 'sans' | 'mono'`（默认 `serif`）
- `reading.readerMeasure?: 'narrow' | 'standard' | 'wide'`（默认 `standard`）
- `backup?: { autoBackup?: { enabled: boolean; cadence: 'daily' | 'weekly'; keepCount: number; lastRunAt?: string } }`（默认 `enabled: false`、`daily`、`keepCount: 5`，范围 3–20）

## 3. 发现性收口（W2）

- 设置中心顶栏跨 8 分节实时搜索（`settings-search-index.ts` + `SettingsOverlay.tsx`）：支持中/英/日/韩同义词命中、`仅看已修改项` 筛选；点击结果自动切换分节、展开 `SourcesSection` 折叠分组并平滑滚动高亮。
- `SourcesSection` 13 个面板归并为 4 组可折叠手风琴：信源发现与专业包（默认展开）、平台热榜与官方订阅、第三方同步与监测源、信源体检与排障；顶部保留网络模式与分类分布常驻可见。
- 全库检索扩展（`search-operators.ts` + `search-index.ts`）：索引类型扩至 `dossier / rumor / weekly_review / directory / comment / local_doc`；确定性语法 `platform:` / `domain:` / `tag:` / `unread:true` / `since:24h|7d|30d` / `has:comment` / `entity:`；`saved_searches` CRUD + 调用台保存/置顶/一键调用；动作清单补齐 R15–R23 高频入口。
- 无弹窗冷启动场景快配条（`QuickSetupStrip.tsx`）：国内日常极速 / 全球科技与 AI / 创作者与研究者 + 不再提示；任何网络模式切换必须显式确认，严禁静默修改。
- `HelpGlossaryModal` 全面翻新：覆盖 R14–R23 核心概念与分组快捷键速查表（含 `Home` / `g g` / `G` / `J/K` / `M` / `C` / `Ctrl+W` / `Ctrl+F` / `?`），全局 `?` 唤起且忽略输入框与阻塞弹窗。

## 4. 外部知识闭环（W3）

- `electron/deep-link-service.ts`：只读路由 `topic/<id>`、`dossier/<id>`、`entity/<name>`、`rumors`、`radar`、`search?q=`、`article?url=` 与剪藏路由 `clip?url=&title=`；`article` / `clip` 的 `url` 经严格公网 `http/https` SSRF 白名单校验（硬拒回环、私网、云元数据、IPv6 字面量、非标准端口、凭据与 `file:/javascript:/data:`）；**`clip` 严禁静默写库或静默抓网**，仅拉起主窗并预填 `QuickCaptureModal` 由用户确认；便携版（`isPortableBuild()`）严禁调用 `app.setAsDefaultProtocolClient('glassnews')` 或写注册表。
- 设置 → 桌面行为提供零安装剪藏 Bookmarklet 复制卡片与协议开关。
- `electron/backend/local-doc-importer.ts`：`.md/.html/.txt`（≤ 5 MB）在主进程清洗为受控 `ArticleBlock[]` 落盘 `local_imported_docs`（`local-doc://<id>`）并入检索索引；前端 0 处 `dangerouslySetInnerHTML`。
- `QuickCaptureModal.tsx` 重构：底部主动作改为「立即干净精读 / 存入稍后读 / 加入选题单」（支持选择已有或新建，修复硬建域名同名 Dossier 缺陷），AI 研判/推演退居次级；支持本地文档选择与拖拽导入。
- 导出回跳链：Vault / 思源 / 单文件大报 HTML / Webhook 在 `reading.includeDeepLinkInExports !== false` 时附带 `glassnews://topic/<id>` 或 `glassnews://dossier/<id>`；**公众号安全 HTML（`creator-briefs.ts`）严禁任何 `<a>` 外链与 `glassnews://` 链接**（回归单测）。

## 5. 每日精读闭环（W4）

- `electron/backend/reading-history.ts` + `ReadingHistoryPane.tsx`：防抖记录与进度、裁剪 ≤ 2,000 条、搜索/删单条/暂停开关/清空，接入 `WatchlistView`「收藏文章」子筛选与 `Ctrl+K` 检索。
- `AudioQueueDrawer.tsx` + `BroadsheetAudioBar.tsx` / `broadsheet-audio.ts`：待播队列（排序/移除/切换/清空）、播客断点历史一键续播（`audio_playback_state`）、睡眠定时（关闭 / 15 / 30 / 60 分钟 / 本篇结束，防定时器泄漏）。
- `single-article-exporter.ts` + `ArticleToolbar`：单篇纯净 Markdown、零 JS 纯净 HTML（100% `escapeHtml`）、离屏无 JS 沙箱 PDF；字体风格（衬线/无衬线/等宽）与栏宽三档热切。
- `HighlightToolbar` + `HighlightsTab`：`fact / insight / quote / verify` 四类批注筛选与 Markdown / JSON 导出。

## 6. 信号升维与纠偏（W5）

- `electron/backend/entity-profile.ts` + `EntityArchiveWorkspace.tsx`：Zero-AI 确定性实体 7/30 天全景档案（议题时间轴、内联 SVG 每日热度折线、传闻核验账本、报道差异汇总、覆盖盲点与中外温差、关联 GitHub 仓库与选题单），入口三处（实体标签 / `Ctrl+K` `entity:<name>` / 个人主线），支持转个人主线、建选题单、导出 Markdown 简报。
- `electron/backend/topic-curation.ts`：事务性 `mergeTopics` / `splitTopicSource` / `revertTopicCuration` 写入 `topic_curation_overrides`；`recluster.ts` 与 `sync-engine.ts` 保真人工合拆结果。
- **聚类零作弊攻坚**：冻结验证集 `tests/fixtures/r17-corpus/aggregation-pairs.json`（SHA-256 `8c67c6b7e0a7ac5374aa06bd361d661f739381b466364d20b38613a88677ba27`）、`clustering-golden.json`、`change-pairs.json` 只读；仅基于 `tuning` 集与通用跨语实体对齐本体、时间跨度衰减、Stratum 2 低重叠泛化实体惩罚改进；97% P / 90% R 门槛不放宽，未达标如实记 `WARN_NOT_MET`。
- `scripts/probe-comments.mjs`（`pnpm probe:comments --json`）：12 路公开只读评论 Provider + 登录墙诚实降级用例，零登录、零 Cookie、严格 SSRF，落盘 `artifacts/r23/probe-comments.json`。
- `ExternalCommentsPanel.tsx`：客户端零网络开销排序（默认/最高赞/最新/最多回复）、关键词即时过滤、只看高赞讨论。

## 7. 跨模块打通与 R23 IPC（W6）

- `debate-runner.ts` / `swarm-prompts.ts`：自动优先 R18 去重一手来源、注入 `unverified` / `debunked` 风险指令、默认关闭的可选「附带已缓存真实公开评论摘要（≤ 15 条，明确与模拟推演隔离）」；单测全程 Mock。
- `DebateView` / `SwarmView`（≤ 330 行）/ `LedgerView` / `GitHubRepoReaderPane` 挂载无玻璃 `<AddToDossierButton />`。
- `electron/backend/github-topic-links.ts`：GitHub 顶栏「追踪仓库新 Release 聚合提示条」+ 仓库精读页底部 Zero-AI 本地相关实时热点。
- `electron/ipc/r23-experience-ipc.ts` 统一挂载 R23 全部 IPC（经 `electron/ipc/index.ts` 注册），`electron/preload.ts` 新增 `r23` 命名空间，`src/platform/r23-bridge.ts` 提供 `getR23Bridge()`。

## 8. 首包拆包、质量清债与四语（W7）

- `React.lazy` + 动态 `import()` + `electron.vite.config.ts` `manualChunks`：`out/renderer/assets/index-*.js` ≤ 1.8 MB（≤ 1,843,200 bytes）；严禁删减 `@fontsource-variable/noto-sans-sc` 离线字体子集。
- React Doctor 目标：0 errors / 0 security / 0 accessibility 且 Score ≥ 92/100（从 R22 的 86/100 推进）；`src/components/liquid-glass/` 0 行改动。
- `electron/auto-backup-service.ts`（默认关闭、滚动保留近 5 份零密钥 v4 快照于 `userData/auto-backups/`、原子重命名、便携版/测试态自动跳过）与 `electron/diagnostic-bundle.ts`（强制经 `redaction.ts` 全量脱敏，0 凭据/Token/私密路径泄露）。
- 四语 `src/i18n/locales/{zh-CN,en-US,ja-JP,ko-KR}/r23.ts` 键集 100% 等价，`pnpm verify:i18n` 0 告警。
- MCP 扩至 **51 Tools / 9 Resources / 7 Prompts**：新增只读 `get_entity_profile` / `list_reading_history` / `list_saved_searches` / `get_diagnostic_summary` + 写门控 `curate_topic_cluster` + Resource `glassnews://entities` + Prompt `entity_30d_brief`；同步 CLI 与 `skills/glassnews-assistant/**` 过 `pnpm verify:skill-sync`。

## 9. 性能预算（W8，24 项）

R23 新增 5 项（其余 19 项 R18–R22 零回归）：

| 指标 | P95 预算 |
| --- | --- |
| `buildEntityProfile30d`（100k sources / 1M obs 规模） | ≤ 80 ms |
| `parseAndSearchWithOperators`（FTS5 + 语法过滤） | ≤ 50 ms |
| `queryReadingHistory`（2,000 条记录检索分页） | ≤ 20 ms |
| `mergeAndSplitTopicCuration`（合并 + 拆分 + 撤销事务） | ≤ 40 ms |
| `importLocalMarkdownDoc`（50 KB Markdown 清洗落盘） | ≤ 35 ms |

验证套件：`tests/r23-migration-v22.test.ts`、`tests/r23-settings-and-search.test.ts`、`tests/r23-deeplink-and-local-doc.test.ts`、`tests/r23-reading-and-audio.test.ts`、`tests/r23-entity-curation-clustering.test.ts`、`tests/r23-backup-diagnostics-mcp.test.ts`、`tests/r23-performance.test.ts` 与 `e2e/r23-polish-deeplink-curation.spec.ts`。

## 10. 行数、光学与仓库卫生

- 核心文件行数：`electron/main.ts ≤ 315`、`ArticleReaderPane.tsx ≤ 430`、`SwarmView.tsx ≤ 330`、`App.tsx ≤ 450`、`SourcesSection.tsx ≤ 420`、`electron/backend-service.ts ≤ 250`。
- 左侧 `4+1` 导航不增一级入口；禁止修改 `src/components/liquid-glass/`；新增 `[data-glass-host]` 严格为 0（同视口 ≤ 8）。
- 双尺寸（1440×900 / 1180×760）× 5 纸面 × 4 语视觉矩阵 40/40；静止与非玻璃区移鼠 WebGL2 绘制严格为 0。
- `git diff -- src/mobile/` 为空；零新增重型依赖；零 GPL/AGPL 源码；不调用真实付费 AI API（单测 100% Mock）。
- 打包产物仅输出至 `release/r23/`；`release/r16..r22/` 既有哈希零变动；未跟踪文件 `docs/assets/social-preview.miora` 保持原样；`plans/` 顶层严格仅 `SPEC.md` 与 `CURRENT.md`。
- 未实测项（R17 真人 30 秒任务与竞品对照、可选 Embedding 真外部提供方、Linux/macOS 实机与代码签名）继续如实标记 `NOT_RUN`。
