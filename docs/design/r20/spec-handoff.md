# Stage R20 Spec Handoff · 精读舱 / 听读 / 副驾驶 / 网页监测与搜索源

> 基线：提交 `858498c`（Stage R19 收官，SQLite v18，Backup v4，33 MCP Tools / 5 Resources / 4 Prompts）。
> 本文件是 R20 的冻结契约摘要，实现与验收以本文件 + [acceptance.md](acceptance.md) 为准。

## 1. 持久层（SQLite v19）

`electron/backend/r20-schema.ts` 导出 `migrateR20Experience(db)` 与 `healInterruptedCopilotMessages(db)`：

| 表 | 关键列 | 说明 |
| --- | --- | --- |
| `web_watch_sources` | `page_url UNIQUE`, `item_selector`, `title_selector`, `link_selector`, `summary_selector`, `date_selector`, `category`, `region`, 健康列 | 声明式无脚本网页监测源 |
| `search_watch_feeds` | `query`, `exclude_terms_json`, `provider`, `custom_template_url`, `language`, `freshness_days`, 配额列 `daily_quota_limit/daily_requests_used/quota_date` | 主题搜索源（3 零 Key + 3 可选 Key 提供方） |
| `copilot_sessions` | `title`, `scope_kind`, `scope_entity_id`, `scope_url` | 副驾驶会话 |
| `copilot_messages` | `session_id REFERENCES copilot_sessions(id) ON DELETE CASCADE`, `role`, `mode`, `content`, `citations_json`, `provider_id`, `model`, `status`, `token_budget`, `tokens_used`, `usage_estimated`, `error_code`, `error_message` | 副驾驶消息（Zero-AI 本地证据 + 可选 BYOK 追问） |

- 迁移幂等，兼容 v13/v14/v15/v16/v17/v18 → v19，`schema_meta.version = '19'`。
- 启动自愈：`UPDATE copilot_messages SET status='aborted', error_code=COALESCE(error_code,'aborted') WHERE status='running'`。

## 2. 凭据隔离与脱敏

- `electron/settings-service.ts`：
  - `TTS_API_KEY_PREFIX = 'tts-api-key:'`，`readTtsApiKey(scope)` / `saveTtsApiKey(scope, key)` / `deleteTtsApiKey(scope)`；
  - `SEARCH_API_KEY_PREFIX = 'search-api-key:'`，`readSearchApiKey(provider)` / `saveSearchApiKey(provider, key)` / `deleteSearchApiKey(provider)`；
  - 两者全部纳入 `isProtectedVaultKey()`，不列出、不误删。
- `electron/mcp/redaction.ts`：脱敏 `tts-api-key:*`、`search-api-key:*`、`tvly-...`、`BSA...`；`SAFE_METRIC_KEYS` 增加 `hasCloudKeyConfigured` / `hasLocalKeyConfigured` / `hasApiKeyConfigured`。
- `electron/backup-service.ts`：`BACKUP_SCHEMA_VERSION = 4`、`SUPPORTED_BACKUP_SCHEMA_VERSIONS = [1,2,3,4]` 不变；`data.r20` 可选块；导出时剥离全部 TTS/Search Key 状态标志并清洗 URL/文本；导入把残留 `running` 归一化为 `aborted`。

## 3. SettingsV1 扩展（全部可选、旧配置可读）

- `appearance.splitRailPercent?`（26–45，默认 35）
- `reading.spotlightKeywords?`、`reading.tts?`（`BroadsheetTtsSettings`）
- `sources.searchProviders?`
- `byok.copilotTokenBudget?`（默认 6000）
- `shortcuts.keymap?`（9 项高频热键自定义）

## 4. Zero-AI 读感引擎与双层级副驾驶

- `src/lib/coverage-lens.ts`：基于去重转载后的独立信源，确定性计算 5 维度覆盖（`primary` / `cn_mainstream` / `cn_social` / `tech_dev` / `global_media`），输出中性盲点提示，严禁政治立场标签。
- `src/lib/spotlight-match.ts` + `src/lib/highlight-anchor.ts`：`buildAnnotatedSegments` 增加第 3 个纯视觉层 `spotlightSpans`；过滤 <2 字噪词、单段上限 16 处；绝不改变用户划词偏移。
- `electron/backend/library-qa.ts`：`askLocalLibrary(db, query)` 聚合 `search_index`（FTS5）、`report_revisions`、`source_provenance` + `topic_rumor_state`、`article_highlights`，输出带 `[S1]..[Sn]` 引用、时间线摘要与传闻/未知时间诚实提示的结构化证据包。
- `electron/backend/copilot-runner.ts`：可选 BYOK/Ollama 追问，复用 `callStructuredProvider`、`byok.slots.reportModel`、`AbortSignal` 与 `copilotTokenBudget` 硬预算；输入严格锚定 `library-qa.ts` 证据；引用 ID 白名单；异常终态落库 `failed`/`aborted`。

## 5. 第三数据源

- `src/lib/selector-infer.ts`：纯 TS 自研。1 点推导（重复容器 + 标题/链接/日期/摘要 Selector）+ 可选第 2 点 LCA 校准 + 覆盖率统计 + JSON 配方校验。
- `electron/backend/web-watch-engine.ts`：复用 `assertSafeDiscoveryUrl`；`redirect: 'manual'` 逐跳校验 ≤3；≤2 MB、≤8s；`linkedom` 解析，剥离 `<script>/<iframe>/<object>/<embed>/<form>/<meta http-equiv=refresh>` 与 `on*` 属性与 `javascript:` 协议；输出 `SanitizedPreviewNode[]`（前端零 `dangerouslySetInnerHTML`）；`previewWebWatchPage` / `testWebWatchSelectors` / `syncWebWatchSource` / CRUD。日期仅当 `dateSelector` 解析出合法日期才设置 `source-published`，否则 `unknown`。
- `electron/backend/search-watch-engine.ts`：
  - 零 Key：`bing-news-rss`（解包 Bing 跳转真实链接）、`google-news-rss`（全球模式）、`custom-rss-template`（含 `{query}` 且过 SSRF）；
  - 可选 BYOK（默认关闭）：`tavily`、`brave`、`deepseek-web` / `custom-search-api`；Key 仅读 `safeStorage` `search-api-key:<provider>`；强制 `https://` 公网校验；`daily_quota_limit` 硬上限与按日复位；统一 `excludeTerms`、URL 规范化、R17 诚实时间解析。
- 同步集成：启用中的 `web_watch_sources` 与 `search_watch_feeds` 并入 `syncBackendAll`；单源隔离容错、支持 `sourceProxyModes` 路由、断路器冷却；入库后参与聚类、规则、Webhook、报摊与存储保护。

## 6. 听读与阅读体验

- `electron/backend/tts-service.ts`：`local-tts`（仅 loopback，显式 `allowLanLocalTts` 才放行私网；硬拒绝 `169.254.169.254`/`0.0.0.0`/非 http(s)；`redirect: 'error'`；15s / 15 MB；可选 `tts-api-key:local`）、`openai-tts`（公网 https，`tts-api-key:cloud`）、`edge-online`（默认关闭，纯 TS 轻量客户端，失败返回明确降级标识）、`testTtsConnection`。
- `src/lib/broadsheet-audio.ts`：统一前端调度器（`system` Web Speech API 声线匹配 + `<audio>` 播放主进程合成流；逐段高亮、队列连播、0.8x–2.0x、跨视图不中断、无系统声线诚实提示）。
- `electron/reader-webview.ts` + `reader-ipc.ts`：`findInPage` / `stopFindInPage` 与 `reader-web:find-result` 推送；导航/隐藏自动清理。
- UI：`CollapsedPeekRail`、`ReaderTabDeck`、`BroadsheetAudioBar`、`CopilotDrawer`、`CoverageBlindspotStrip`、`RankSparklinePopover`、`WebWatchPickerModal`、`SearchWatchPanel`、`TtsAudioSettings`、升级 `ShortcutsSection` 与 `QuickCaptureModal`。

## 7. MCP / CLI / Skill（38 Tools / 6 Resources / 5 Prompts）

- 只读：`ask_local_library`（CLI `ask`）、`get_topic_coverage`（`coverage`）、`list_web_watches`（`web-watches`）、`list_search_watches`（`search-watches`）。
- 写门控：`save_search_watch`（`save-search-watch`，受 `agentApi.allowWrites` 门控；拒绝传入 API Key 或私网 URL）。
- Resource：`glassnews://watches`；Prompt：`blindspot_analysis`。
- 全部输出经 `redactSensitivePayload` 硬脱敏；`pnpm verify:skill-sync` 通过。

## 8. 验收底线

- `pnpm typecheck`、`pnpm verify:i18n`、`pnpm verify:skill-sync`、`pnpm build`、React Doctor 0 errors、`pnpm test`、`verify:r17/r18/r19/r20`、`benchmark:r20`、`probe:sources --json`、串行 `verify:r7 → r9 → r10 → test:e2e` 全绿。
- `artifacts/r20/baseline-sha256.txt` 100% 匹配；核心文件行数不超限；`git diff -- src/mobile/` 为空；`plans/` 顶层仅 2 份；`docs/assets/social-preview.miora` 未触碰。
- 隔离打包输出至 `release/r20/`，报告未知许可证 0，打包态与便携版双轮实窗验证 SQLite v19 与 `PRAGMA integrity_check = ok`。
