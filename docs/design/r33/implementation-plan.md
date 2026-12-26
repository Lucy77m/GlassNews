# R33 实施计划 · W0–W4 分波执行（纯桌面 · 每波独立本地提交）

> 依据[简报](brief.md)与[交接](spec-handoff.md)执行；各波验收结果回填至[验收账本](acceptance.md)与 [CURRENT](../../../plans/CURRENT.md)。

## 波次总览

| 波次 | 交付重点 | 波次必过门禁 | 提交边界 |
| --- | --- | --- | --- |
| **W0** | 立账本（5 份新文档 + INDEX/AGENTS/SPEC/CURRENT）+ `artifacts/r33/w0/` 基线快照（SHA-256、chunk 明细、冷启动基线） | 红线覆盖、Markdown 链接、核心行数、`sweep-workbench.ps1`、AGENTS ≤ 10 KB、SPEC ≤ 18 KB、`plans/` 顶层 2 份 | 仅文档；本地 commit，不 push |
| **W1** | 正文抽取提质（预处理 + 配方 + 打分 + 自定义选择器）与阅读器失败卡片闭环、四语键、离线夹具与单测 | `pnpm typecheck`、W1 定向单测、`pnpm verify:i18n`、`pnpm verify:skill-sync`、`check-design-tokens.mjs`、`check-core-line-limits.mjs`、`pnpm build`、`pnpm build:mobile` | 本地 commit，先红后绿日志存 `artifacts/r33/w1/` |
| **W2** | 5 项默认性能优化 + 轻负载模式（`lowLoadMode`）+ 冷静阅读模式（`calmMode`）+ 对应设置/命令面板入口与单测 | 同 W1 波次门禁 + 冻结边界核对 | 本地 commit，先红后绿日志存 `artifacts/r33/w2/` |
| **W3** | 包管理器清单脚本与 `v0.1.2` 清单刷新、签名/总览文档对齐、5 块日语精校 | W3 定向单测 + `sync-packaging-manifests.mjs --check` + `verify:i18n` + `tests/r14-i18n.test.ts` + `check-markdown-links.mjs` + `pnpm build` + `pnpm build:mobile` | 本地 commit，不向上游提 PR |
| **W4** | 新增实窗 spec、全量串行终检、同机前后交替冷启动与体积对照、账本回填 | 下方「W4 终检清单」全项执行并如实记账 | 本地收口 commit，严格零发布 |

---

## Wave 0 · 立账与旧机基线（本轮执行范围）

1. **先改账本**：新建 `docs/design/r33/{brief,spec-handoff,implementation-plan,acceptance}.md` 与 `docs/adr/r33-reading-extraction-and-desktop-performance.md`；登记至 `docs/INDEX.md`；同步 `AGENTS.md`、`plans/SPEC.md`、`plans/CURRENT.md`（写明「移动端暂停冻结直至用户指令解冻」与「严格零发布」，待验项记 `NOT_RUN`）。
2. **基线快照（存 `artifacts/r33/w0/`，不入库）**：
   - `frozen-hashes.json` / `SHA256SUMS.txt`：冻结目录逐文件 SHA-256 与汇总哈希（`src/mobile/`、`android/`、`src/components/liquid-glass/`、`src/styles/themes.css`、`src/styles/palette.ts`、`tests/fixtures/sources-probe.json`、R17/R24/R25/R26 冻结聚类语料），以及 `docs/assets/social-preview.miora` 的存在性如实记录。
   - `chunks.json` / `chunks.md`：`8273106` 桌面构建 `out/renderer/assets/` 各 chunk 字节数（原始与 gzip）及 JS/CSS/字体汇总。
   - `cold-start-baseline.json`：隔离临时 `userData`、离线合成新闻夹具（预置 SQLite v24 合成话题 + 关闭在线源与自动更新），共启动 9 次（第 1 次预热弃用，后 8 次有效），记录「启动到导航可见」与「启动到首条新闻可见」中位数与逐次样本；脚本 `measure-cold-start.mjs` 留档供 W4 同口径复用。
3. **门禁**：红线覆盖、链接、核心行数、`sweep-workbench.ps1` 与两份字节上限全过后做 W0 本地提交。

---

## Wave 1 · 支柱一：正文抽取提质 × 声明式站点配方 × 失败卡片闭环

1. **设置契约（零 SQLite / IPC 改动）**：在 `src/settings/schema.ts`、`src/settings/sanitize-preferences.ts`、`src/settings/sanitize-settings.ts` 为 `SettingsV1['reading']` 增加 `customSiteSelectors?: Record<string, string>`（默认 `{}`；严格清洗域名 ≤100 条、选择器 ≤256 字符、拒控制字符/伪协议/非法语法）。
2. **主进程抽取升级（全部在 `electron/backend/`）**：
   - `electron/backend/article-recipes.ts`（≤ 350 行）：懒加载属性归一 `src`（公网安全 URL 校验）与纯图片 `<noscript>` 展开、噪点容器剥离；覆盖任务书列出的 20 个高频公开站点（36氪、IT之家、少数派、澎湃、掘金、量子位、极客公园、财联社、华尔街见闻、虎嗅、品玩、InfoQ、Substack、Medium 公开页、arXiv abs/html、GitHub Blog、Cloudflare Blog、TechCrunch、The Verge、Ars Technica）的声明式配方；静态 JSON 状态（`__INITIAL_STATE__` / `__NUXT__` / `window.__data`）纯 `JSON.parse` 解析禁 `eval`；`linkedom` 校验执行用户自定义选择器。
   - `electron/backend/article-quality.ts`（≤ 250 行）：对 `custom_selector`（若有）、`site_recipe`、预处理后 `readability`、`json_ld / state_json` 候选确定性打分（净字数、有效段落数、链接密度惩罚、Cookie/验证模板词惩罚、标题相关度）择优。
   - `electron/backend/article-reader.ts`：在登录墙与 WAF 三项检查后读取 `readStoredSettings()` 中当前主机选择器接入多候选；自定义空匹配回退并给非阻塞提示；先核对 `article_cache` DDL 决定 `content_source` 是否扩展，绝不升库。
3. **阅读器交互**：`src/components/reader/ArticleReaderContent.tsx` 失败卡片按钮直达；「更多」菜单与 `src/components/reader/SiteSelectorModal.tsx`（R31 弹层栈 + `useDialogFocus`、就地校验、Esc 逐层关、保存/清除后写设置并立即 `handleForceRefresh()`）；四语词典补齐并过 `verify:i18n`。
4. **离线回归**：`tests/fixtures/r33-extraction/` 样本集 + `tests/r33/article-extraction.test.ts`（先红后绿），覆盖任务书列出的全部场景。

---

## Wave 2 · 支柱二（旧机性能 & 轻负载模式）× 支柱三（冷静阅读模式）

1. **5 项默认结构优化**：
   - `src/app/hooks/useBackendSync.ts`：`listClusters` 与 `getSyncStatus` / `listAdapterStatuses` 并行启动，`listClusters` 返回即刻提交首屏；消除启动及切 `view` / 更新 `adapterStatuses` 的重复 `listFeeds()`。
   - `electron/main.ts`：`runPostSyncAlertCheck(stored ?? {})` 延后至窗口创建后 `setImmediate` 空闲拍；移动前核实并保持 `tests/r23-deeplink-and-local-doc.test.ts:614` 的 `≤ 315` 行断言。
   - `src/app/components/ActiveViewRouter.tsx` 的 `WatchlistView` 改经 `src/app/components/lazy-collection-view.ts` 懒加载（不触发文案守卫）；按 W0 chunk 分布优化 `electron.vite.config.ts` 分包，不改 `src/i18n/index.ts` 同步导出。
   - `electron/reader-webview.ts`：`clearPage()` / `close()` 后可取消闲置定时器（默认 `90_000 ms`，`desktop.lowLoadMode === true` 时 `15_000 ms`）到期销毁空闲 `WebContentsView`（保留已生效代理状态），`open()` 按需重建，`open()` / `destroy()` 清定时器防竞态。
   - `electron/backend/sync-engine.ts`：`runWithConcurrency` 任务完成间隙 `setImmediate` 让出；动态并发上限默认 `6`、轻负载 `3`。
2. **轻负载模式 `SettingsV1.desktop.lowLoadMode`（默认 `false`）**：4 项真实效果（并发 6→3、WebView 回收 90s→15s、`src/settings/apply.ts` `resolveMotionAttr()` 强制 `'off'` 且不覆盖原 `appearance.motion`、暂停非手动自动标题批量直译与晨报自动离线抓图但保留手动）；`DesktopBehaviorSettings.tsx` 加设置行（锚点 `desktop-low-load`，四语搜索索引同步）。
3. **冷静阅读模式 `SettingsV1.reading.calmMode`（默认 `false`）**：入口为「设置 → 阅读」实际文件 `src/components/settings/sections/reading-export/ReadingDefaultsSection.tsx`（任务书简称 `ReadingDefaultsSection.tsx`，锚点 `reading-calm-mode`）与 `Ctrl+K`（`src/components/modals/paletteWorkspace.ts` / `paletteActions.ts`）。开启后静默：① `src/components/shell/SidebarNavigation.tsx` 视图数字角标与折叠态计数圆点；② `src/components/shell/CategoryNavList.tsx` 分类右侧计数；③ `src/views/pulse/LiveWireHeader.tsx` 专题总数；④ `src/views/pulse/LiveWireRow.tsx` 单条序号（`01`）/ 上升排名（`↑N`）/ 连榜轮次 / 未读更新数与 `ArticleReaderPane.tsx` 副标题热度分。保留「只看未读」、已读降权与滚动续读。
4. **测试**：`tests/r33/performance-and-low-load.test.ts` 与 `tests/r33/calm-mode.test.ts`，先红后绿，过 W2 门禁与移动构建。

---

## Wave 3 · 支柱四：包清单脚本 × 签名文档 × 日语 × 总览同步

1. `scripts/sync-packaging-manifests.mjs`（零依赖，支持 `--version <ver> --sums <SHA256SUMS.txt>`、`--check`、`--json`）同步并校验三份清单；按 [R32 验收](../r32/acceptance.md) 已公开核验的 `v0.1.2` SHA-256 刷新 `packaging/manifests/scoop/glassnews.json`、`winget/Lucy77m.GlassNews.yaml`、`homebrew/glassnews.rb`（具体字段以各包管理器实际产物名为准：Setup `.exe`、AppImage/deb、DMG 等脚本映射需逐一核对现有清单字段），清除全部 `0.1.1` 与 `TO_BE_FILLED`；新增 `tests/r33/packaging-manifests.test.ts`。
2. `docs/CODE_SIGNING.md` 清理遗留 `v0.1.1` 现行口径（保留历史事实）并补 SignPath 申请前本地可复现构建自查表；确认 `.github/workflows/signpath-release.yml.example` 未激活；对齐 `docs/DESIGN.md` 与 `docs/roadmap.md` 至 R32/R33。
3. 精校 `src/i18n/locales/ja-JP/` 的 `modals.ts`、`aiDesk.ts` 及 `r21.ts`/`r22.ts`/`r23.ts` 相关词条：统一术语、消除生硬机翻与简体字残留，四语键集与 `{var}` 占位符 100% 等价；**日语母语校对如实记 `NOT_RUN`**。
4. 过 W3 门禁后本地提交。

---

## Wave 4 · 全量串行收口验收与账本回填（严格零发布）

1. 新增 `e2e/r33-extraction-performance-calm.spec.ts`（离线本地 HTTP 夹具 + 隔离临时 `userData`），验证配方与懒加载还原、失败卡片按钮、自定义选择器保存/生效/清除、原貌网页闲置回收后恢复、轻负载与冷静模式切换及重启持久化、玻璃宿主 ≤ 8、静止/非玻璃区移鼠绘制 = 0、0 控制台/页面错误。
2. **W4 终检清单（原始日志存 `artifacts/r33/w4/`）**：
   - 静态/卫生：`pnpm typecheck`、`pnpm verify:i18n`、`pnpm verify:skill-sync`、`check-design-tokens.mjs`、`check-core-line-limits.mjs`、`check-redline-coverage.mjs`、`check-markdown-links.mjs`、`sync-packaging-manifests.mjs --check`、`sweep-workbench.ps1`、`pnpm audit:prod`。
   - 单测：`pnpm exec vitest run --maxWorkers=2`（可分片 / `--maxWorkers=1`）+ 单独 `pnpm test:perf`。
   - 构建与边界：`pnpm build`、`pnpm build:mobile`（首屏 ≤ 819,200 B、移动变量零漂移）、`git diff 8273106` 核对全部冻结路径 0 diff、SQLite 24 / Backup 4 / MCP 51-9-7 / 266 IPC 无增删。
   - 同机前后交替冷启动（`8273106` 基线构建 vs W4 构建，各 ≥ 8 次弃首次，复用 W0 脚本口径）与包体/chunk 对照。
   - 可选只读 Readability 抽样（公网可达才跑，禁 `--write-lock`，受限则 `NOT_RUN` / `WARN_NOT_MET`）。
   - React Doctor：`npx --yes react-doctor@0.9.23 . --yes --no-telemetry --no-supply-chain --no-score --no-cache`（0 error/security/a11y、桌面 ≤10 / 总 ≤17，官方分 `NOT_RUN`）。
   - **严格串行实窗队列（依次执行，不并发）**：`pnpm exec playwright test e2e/r33-extraction-performance-calm.spec.ts --workers=1` → `pnpm test:e2e --workers=1` → `node scripts/verify-r21-visual-matrix.mjs` → `pnpm verify:r7` → `pnpm verify:r9` → `pnpm verify:r10`。
3. 回填 `acceptance.md` 与 `CURRENT.md`，确认工作区干净后做 W4 本地收口提交。
