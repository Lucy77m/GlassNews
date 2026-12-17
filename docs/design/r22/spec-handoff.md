# Stage R22 Spec Handoff · 全站回顶与键盘速览流 / 双轨新闻源扩容与报刊目录 / 合规外部真实热议 / SQLite v21

> 基线：提交 `34007a9`（Stage R21 收官，SQLite v20，Backup v4，43 MCP Tools / 7 Resources / 6 Prompts）。
> 本文件是 R22 的冻结契约摘要，实现与验收以本文件 + 验收报告为准。

## 1. 持久层（SQLite v21）

`electron/backend/r22-schema.ts` 导出 `migrateR22Discussions(db)`：

- `sources` 幂等 `ensureColumn` 追加：`external_item_id TEXT`（原站条目 ID，供 V2EX / 懂球帝 / 少数派 / 掘金 / 澎湃 / HN 等原生评论精准定位）、`comment_rss_url TEXT`（标准 RSS `<wfw:commentRss>` 评论订阅地址）。
- 新表 `external_comment_cache`（仅缓存按需拉取的公开评论）：

```sql
CREATE TABLE IF NOT EXISTS external_comment_cache (
  cache_key TEXT PRIMARY KEY,
  scope_kind TEXT NOT NULL,         -- 'article' | 'topic'
  target_id TEXT NOT NULL,          -- normalized url or topic_id
  payload_json TEXT NOT NULL,
  comment_count INTEGER NOT NULL DEFAULT 0,
  fetched_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_external_comment_cache_expires
  ON external_comment_cache(expires_at);
```

- `schema_meta.version = '21'`；幂等兼容 v13–v20；纳入 `storage-maintenance.ts` 过期清理（TTL 20 分钟、LRU ≤ 1,500）与 `db-diagnostics.ts` 统计。
- Backup 保持 **v4**：`external_comment_cache` 属可再生公网缓存，绝不写入备份。

## 2. 全站统一防遮挡回顶与键盘速览流

- `src/components/common/ScrollToTopButton.tsx`（纯 CSS 零玻璃、新增 `[data-glass-host]` 为 0）：
  - 滞回阈值 `scrollTop >= 360` 显示、`<= 220` 隐藏；`requestAnimationFrame` 节流并在卸载时清理；
  - `settings.appearance.motion === 'off'` 或 `prefers-reduced-motion: reduce` 自动降级 `behavior: 'auto'`，否则 `smooth`；
  - 点击后 6 秒可取消的「回到原位」撤销胶囊（再次滚动 > 120px 或切换条目立即消失）；
  - 可选 `showProgressRing` 28×28 纯 SVG 阅读进度环，使用 `var(--accent)` 墨色，零 WebGL；
  - 严禁全局 `fixed`：锚定滚动容器外层 `relative` 容器内（`absolute right-4 bottom-4 z-20`），绝不遮挡 `加载更多专题` footer、原生滚动条或中央停靠的 `BroadsheetAudioBar`（音频条激活时经 `--gn-audio-dock-offset` 自动上移主栏回顶按钮）。
- 直接内置进 `src/components/common/RailColumn.tsx`，一次性覆盖 `LiveWireRail`、`ChannelsView`、`WatchlistRail`、`DossierWorkspace` 侧栏、`DebateView` 侧栏、`SwarmView` 侧栏、`LedgerDetailRail`、`SettingsInspector`。
- 覆盖主区与弹窗：`ArticleReaderPane`（带进度环）、`PulseView` 话题详情、`FrontPageOverview`、`BurstRadarView`、`DifferenceEvidence`、`ProgressWorkspace`、`RumorDeskWorkspace`（左右双栏）、`NewsstandOverview`、`GitHubView`、`GitHubRepoReaderPane`（带进度环）、`DossierWorkspace` 主区、`HighlightsTab`、`TrackedTopicDetail`、`DebateView` 主区、`SwarmView` 主区、`LedgerListPane`、`SettingsOverlay`、`DailyBriefingModal`、`CopilotDrawer`、`ChangeLogDrawer`、`ContrastDrawer`、`InterviewDrawer`、`ExportPreviewModal`、`HelpGlossaryModal`。
- 原貌网页（`WebContentsView`）：`electron/reader-webview.ts` 新增 `scrollToTop(smooth?: boolean): Promise<boolean>`，经 `executeJavaScriptInIsolatedWorld` 执行受控只读 `window.scrollTo`（不暴露 IPC / Node）；经 `electron/ipc/reader-ipc.ts` + `electron/preload.ts` 暴露 `readerWeb.scrollToTop()`；`ArticleToolbar.tsx` 原貌网页模式顶栏提供回顶图标按钮。
- 清理重复盲点条：移除 `src/views/pulse/LiveWireRail.tsx` 窄栏顶部重复的 `<CoverageBlindspotStrip>`，仅保留 `PulseView.tsx` 65% 主栏展示。
- 键盘速览工作流：`src/lib/use-editorial-navigation-keys.ts` 接入 `src/lib/keymap.ts`（新增可选槽位 `scrollToTop`、`toggleDiscussions`，向后兼容旧 `settings.json`）：`Home` / 连按 `g g`（600ms）回顶、`G` 到底、`J/K` 上下切换条目、`M` 切换已读、`C` 展开/滚动至真实热议；严格忽略输入框/可编辑元素与阻塞弹窗态。

## 3. 双轨新闻源大扩容 + 精选报刊目录 + 报摊文件夹树

- `SourcePackDefinition.networkMode` 从 `'global'` 扩展为 `NetworkMode`（`'cn-direct' | 'global'`），同步修改 `src/contracts/source-packs.ts`、`src/contracts/sync-options.ts`、`src/lib/channel-directory.ts`、`src/components/settings/sections/sources/SourcePacksPanel.tsx`、`scripts/probe-sources.mjs`：
  - `cn-direct` 源包在两种网络模式下启用即生效；`global` 源包仅 `global` 模式下生效；严禁静默修改用户网络模式。
- 默认开箱源不变（纯国内 27 / 全球 56）；新增 6 套默认关闭的可选专业源包（全部严格 `https://`）：
  1. `cn-tech-indie`（`cn-direct`）：Solidot 奇客、雷锋网、数字尾巴 DGtle、小众软件 Appinn、威锋网
  2. `cn-business-macro`（`cn-direct`）：虎嗅、钛媒体、创业邦、中新网财经、中新网国际
  3. `cn-culture-community`（`cn-direct`）：零登录 JSON 适配器 `zhihu_daily`（知乎日报，`https://news-at.zhihu.com/api/4/news/latest`，`expectedDomains: ['zhihu.com']`）、豆瓣影评、豆瓣书评、中新网文化、中新网生活
  4. `global-tech-engineering`（`global`）：TechCrunch、Wired、404 Media、NVIDIA Blog、LWN.net、Phoronix、DEV.to
  5. `global-security-infra`（`global`）：Krebs on Security、The Hacker News、Schneier on Security、Trail of Bits Blog、Google Security Blog、GitHub Blog、Rust Blog、Kubernetes Blog
  6. `global-world-design-gaming`（`global`）：SCMP 南华早报、CNA 亚洲新闻台、France 24、The Economist (Finance)、Smashing Magazine、Dezeen、PC Gamer、Gematsu
- `src/contracts/source-directory.ts`：本地静态只读验证目录（60+ 条实测 HTTPS 源），记录含 `id / label / url / description / networkTier / category / language / packId? / capabilities: ('comments' | 'podcast' | 'fulltext' | 'official')[]`。
- `src/components/settings/sections/sources/SourceDirectoryPanel.tsx`：关键词搜索 + 网络模式/分类/能力过滤 + 一键订阅/取消（可直接写入 `cnRssPresets` / `globalRssPresets` / `customRssUrls`，绝不重复添加）+ 可选加入本地 `feed_groups` 文件夹；「平台与频道」报摊顶栏提供直达入口。
- 报摊落地 R21 `feed_groups` 文件夹树 + 能力微标：`NewsstandOverview.tsx` / `ChannelsView.tsx` 接入 `r22:feed-groups-list`，按嵌套文件夹路径筛选、一键同步文件夹、批量标文件夹已读；卡片与目录显示克制能力微标（公开评论 / 播客音频 / 纯净全文）。
- 先探针后锁表：施工期实网 `pnpm probe:sources --json`（全部适配器 + 预设 + 11 套源包 + 目录源）100% 通过后 `--write-lock` 更新 `tests/fixtures/sources-probe.json`。

## 4. 合规三层外部真实网友评论系统（Real External Public Discussions）

`electron/backend/comments/{types,sanitize,cache-store,providers-cn,providers-global,aggregator,comment-synthesis}.ts`：

- **按需触发**：绝不后台静默拉取；SQLite v21 TTL 缓存（20 分钟，LRU ≤ 1,500）；单域 800ms 限流；同 key 在途请求 singleflight 去重。
- **L1 12 路公开免登录只读评论**：
  - 国内直连 6 路：`V2EX`（`/api/replies/show.json`）、`少数派 SSPai`（`/api/v1/comment/user/article/hot/page/get`）、`掘金 Juejin`（`/interact_api/v1/comment/list`）、`澎湃新闻 ThePaper`（`/comment/news/comment/talkList`）、`懂球帝 Dongqiudi`（`/v2/article/{id}/comment`，同步补全 `dongqiudi.ts` 的 `externalId`）、`B站热门 Bilibili`（`/x/v2/reply?type=1&oid={aid}&sort=2`，非 0 风控码立即诚实降级，严禁破解 WBI 或读 Cookie）；
  - 全球与标准 6 路：`Hacker News`（Algolia `/api/v1/items/{id}` 树状嵌套）、`Lobsters`（`/s/{shortId}.json`）、`DEV.to`（`/api/comments?a_id={id}`）、`Lemmy`（`/api/v3/comment/list`）、`GitHub Issues`（官方 REST API，可选复用已有 `github-pat` 且绝不泄露）、标准 RSS 2.0 `<wfw:commentRss>`（`feed-parser.ts` 提取并过 SSRF 校验，落库 `sources.comment_rss_url`）。
- **L2 同事件跨平台热议聚合**：话题含多个来源时聚合簇内所有支持公开评论的兄弟来源评论并明确标注平台；提供按需「检索全网公开讨论（HN）」Algolia URL 反查。
- **L3 诚实空态与登录墙防火墙**：微博/知乎/抖音/小红书/X/Reddit 等登录墙平台返回 `noticeCode: 'login_wall'` + 「该平台评论需登录后查看 · GlassNews 不绕过登录墙」+ 原貌网页/外部浏览器按钮；无评论媒体如实说明并优先展示 L2 兄弟社区热议。
- **XSS / SSRF 硬护栏**：评论正文 100% `stripHtmlToPlainText()` 纯文本净化并仅以 React 文本节点渲染（严禁 `dangerouslySetInnerHTML`）；单条 ≤ 2000 字符、单线程 ≤ 120 条、嵌套 ≤ 3 层；全部评论请求与 `<wfw:commentRss>` 走公网 SSRF 护栏（硬拒回环/私网/云元数据 `169.254.169.254` / `0.0.0.0` / `fe80::` / `file:` / `javascript:` / `data:`，`redirect: 'manual'` ≤ 3 跳，≤ 1.5 MB / ≤ 8s）。
- **UI**：`src/components/comments/{ExternalCommentsPanel,CommentThreadItem,CommentSynthesisBar}.tsx` 挂载于 `ArticleReaderPane` 正文底部与 `PulseView` 话题详情页（`ArticleReaderPane.tsx ≤ 500` 行）；常驻声明「外部真实网友公开评论 · 均来自第三方原站公开接口，不代表本应用立场」；平台筛选、热评/最新排序、≤3 层折叠、免 Key 免费直译、摘录至 R19 选题单；可选 AI 观点提炼（`comment-synthesis.ts`，手动触发、仅已配置 BYOK/Ollama、默认 `commentSynthesisTokenBudget: 4000`、`AbortSignal`、强制 `[C1]..[Cn]` 真实评论 ID 白名单并标注「基于真实公开评论提炼 · 非模拟推演」，单测全程 Mock）。

## 5. IPC / Preload / Bridge

- `electron/ipc/r22-discussions-ipc.ts`（经 `electron/ipc/index.ts` 注册，`electron/main.ts` 保持 347/350 零增长）：`r22:comments-fetch-article`、`r22:comments-fetch-topic`、`r22:comments-synthesize`、`r22:feed-groups-list`、`r22:feed-groups-assign`。
- `electron/preload.ts` 新增 `r22` 命名空间与 `readerWeb.scrollToTop`；`src/platform/r22-bridge.ts` 暴露类型安全 `getR22Bridge()`。

## 6. MCP / CLI（46 Tools / 8 Resources / 6 Prompts）

- 新增 `electron/mcp/handlers/discussions.ts`：只读 `get_article_comments`（CLI `comments-article`，默认读本地缓存，`allowLiveFetch` 默认 `false`）、`get_topic_discussions`（CLI `comments-topic`）、`browse_source_directory`（CLI `source-directory`）；Resource `glassnews://source-directory`。
- 同步 CLI 与 `skills/glassnews-assistant/`，通过 `pnpm verify:skill-sync`（CLI bundle 0 `from "electron"`）。

## 7. SettingsV1 可选扩展（带默认值，旧配置与备份 v4 可读）

- `byok.commentSynthesisTokenBudget?: number`（默认 `4000`）。
- `sources.enabledSourcePacks` 支持 6 个新 `SourcePackId`（全部默认关闭）。
- `shortcuts.keymap` 支持可选槽位 `scrollToTop`、`toggleDiscussions`。

## 8. 四语词典与门禁

- 新增 `src/i18n/locales/{zh-CN,en-US,ja-JP,ko-KR}/r22.ts` 挂载进四语入口，`pnpm verify:i18n` 0 告警。
- 核心文件行数：`electron/main.ts ≤ 350`（0 增长）、`backend-service.ts ≤ 250`、`App.tsx ≤ 450`、`ArticleReaderPane.tsx ≤ 500`、`SourcesSection.tsx ≤ 420`、`SwarmView.tsx ≤ 380`。
- 新增 `[data-glass-host]` 严格为 0（总数 ≤ 8）；1440×900 与 1180×760 五纸面静止/非玻璃区移鼠 WebGL2 绘制为 0；`src/components/liquid-glass/` 0 行改动。
