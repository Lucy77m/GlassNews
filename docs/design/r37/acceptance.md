# R37 验收 · 收得进

基线 `main@ff70999`。只做本地验证，原始记录在 `artifacts/r37/`。未实测记 `NOT_RUN`，未达标记 `WARN_NOT_MET`。[计划](implementation-plan.md) · [交接](spec-handoff.md)

| 项目 | 通过标准 | 状态 |
| --- | --- | --- |
| W0 | 核对基线、冻结清单与文档账本，静态与移动基线通过 | `PASS` |
| W1 | 协议校验、回环桥安全边界、凭据脱敏/剥离、本地文档分页与筛选 | `PASS`（16/16 定向单测） |
| W2 | 双浏览器 MV3 扩展权限白名单、四语等价、提取/构建审计 | `PASS`（17/17 定向单测） |
| W3 | 确认前零写库零外发，确认后稍后读/选题单/本地快照闭环与设置引导 | `PASS`（7/7 定向单测 + 100% 缩放隔离实窗 e2e 1/1） |
| W4 | 顺序批量导入与取消、左侧栏检索/筛选/超 200 篇分页/入选题单与性能 | `PASS`（6/6 定向单测 + 100% 缩放隔离实窗 e2e 1/1） |
| W5 | 真实 Chromium 扩展实跑、全量串行终检、冻结 0 差异与账本收口 | `PASS`（真实扩展实窗 1/1、100% 全量实窗 66/66、全量单测 347 文件 / 2,269 项、性能 9 项、R9 8/8、R10 14/14、R21 40/40、R7 8/8；原生 150% DPI 仅扩展用例通过，W3/W4 实窗 `WARN_NOT_MET`） |

## 已知基线

[R36](../r36/acceptance.md) 在 `ff70999` 本地收口：100% 缩放 R36 5/5、R9 8/8、R10 14/14、R21 40/40 全过，369 项冻结 0 diff，移动首屏 521,516 B；`verify-r7` 实网流式重排与 150% DPI 1px 舍入如实记 `WARN_NOT_MET`。R37 不发布、不使用用户数据库。

## 实测记录

### W0

- 起点 `main@ff70999` 工作区干净（`## main...origin/main [ahead 23]`，ahead 为本地提交、零推送）。核对了 `deep-link-service.ts`（`MAX_URL_LENGTH=2048`，`clip` 仅 `url/title`，公网校验完备）、`capture-ipc.ts`（`r23:local-docs-list/get/import/remove` 等）、`QuickCaptureModal.tsx`（333/340 行，已拆 `useCapturePanel`/`CaptureTarget`/`CaptureFields`）、`LocalDocsPane.tsx`（单文件选择）、`WatchlistRail.tsx`（本地文档子视图仅一行提示）、`settings-service.ts`（`isProtectedVaultKey` 与 safeStorage 密钥库）、`local-doc-importer.ts`（`listLocalDocs` 无分页）。
- `artifacts/r37/w0/frozen.txt` 覆盖 R36 全部 369 项并以当前哈希复算 0 差异，另纳入 `package.json`、`pnpm-lock.yaml`、`tests/r30/windows-native-and-drop.test.ts`，共 372 行（368 实际文件 + 4 缺席项）。
- 建立 R37 文档账本（简报/交接/计划/验收/ADR）并更新 `AGENTS.md`、`plans/SPEC.md`、`plans/CURRENT.md`、`docs/INDEX.md`、`docs/roadmap.md`。基线静态与移动构建结果见 `artifacts/r37/w0/*.log`。

### W1

- 新增 `src/contracts/r37.ts`、`electron/backend/public-url.ts`（纯 Node 公网 URL 校验，`deep-link-service.ts` 原导出保持兼容）、`electron/clipper-bridge.ts`、`electron/ipc/domains/r37-capture-ipc.ts`、`src/platform/r37-bridge.ts`；`electron/ipc/index.ts` 注册 `registerR37CaptureIpc`，`preload.ts` 暴露 `r37` 桥，`main.ts` 保持 314 行 0 行新增。
- `glassnews://clip` 升级：仅 clip 路由上限 4,096 字符（其余仍 2,048），`quote` ≤ 1,200 字符且禁控制字符，`intent` 严格白名单，`feed` 走公网 SSRF 校验；`DeepLinkRoute` clip 分支与 runtime 原始 URL 保留扩展字段，仍零写库零抓网。
- 本机回环桥默认关闭、仅绑 `127.0.0.1`、默认端口 47,621（可配 1024–65,535）；全端点强校 `Host === 127.0.0.1:<port>`、Origin 白名单（空或 `chrome-extension://` / `moz-extension://`，硬拒 http/https/null/file）与 `X-GlassNews-Clipper-Token`（常量时间比较），合法扩展 Origin 回显 CORS 与 `Vary: Origin`，仅放行扩展预检；`POST /v1/clip` 强制 `application/json`、载荷 ≤ 2 MB（超限 413）、快照 ≤ 1.5 MB、限流 15 次/分钟（429）、待确认队列 ≤ 20 条（超限 429），校验通过只入内存待确认队列并尝试聚焦主窗推送 `r37:clip-incoming`，退出经 `registerShutdownTask` 关闭。
- 配对 Token `clipper-bridge-token:default` 仅存 `safeStorage`（`gnc_` 前缀随机值），加入 `isProtectedVaultKey`、MCP 文本/载荷脱敏、Backup v4 `stripSecretsDeep` 强制 `enabled:false` / `hasTokenConfigured:false` 并剥离一切 token；`desktop.clipperBridge` 以可选字段接入设置模式/清洗（旧设置精确形状与旧单测不变，缺失时由 `resolveClipperBridgeSettings` 回落默认 `{ enabled: false, port: 47621 }`）。
- 本地文档导入器保留 `listLocalDocs()` 原 200 条接口，新增 `queryLocalDocsPage()` 支持 5 格式真实计数、标题/文件名/作者多词检索与任意偏移分页；`LocalDocImportInput` 新增 `sourceUrl`/`author`/`publishedAt`/`clipOrigin`，公网 URL、来源标签严格校验，出版时间仅接受明确 ISO 日期/时间，缺失或无效时不伪造 `published_at`，只在 `sourceMeta` 写 `capturedAt` 与 `sourceUrl`。
- 定向单测 `tests/r37/clipper-bridge-security.test.ts` 9/9 + `tests/r37/deep-link-and-local-docs-query.test.ts` 7/7 共 16/16 通过（错 Token 401、错 Host 403、网页/null/file Origin 403、扩展 Origin CORS/预检、错 Content-Type 415、非法载荷 400、超 2 MB 413、15/min 429、20 条队列上限、Token 轮换即时吊销、仅 127.0.0.1、Backup v4 零 token、MCP 脱敏、受保护保险箱键、230 篇文档超 200 条分页与筛选）。类型、四语、Skill 同步、设计变量、核心行数、红线、链接、桌面构建与移动构建通过；移动入口 `assets/index-3SDhg-9j.js` 521,884 B（≤ 819,200 B）；冻结 372 项 0 差异。

### W2

- 新增 MIT 扩展源码 `extensions/glassnews-clipper/`（`LICENSE`、`README.md`、`src/manifest.chromium.json`、`src/manifest.firefox.json`、`src/extract.js`、`src/clip-builder.js`、`src/background.js`、`src/popup.{html,css,js}`、`src/_locales/{zh_CN,en,ja,ko}/messages.json`），零外部运行时依赖。
- 双 Manifest 均为 MV3，`permissions` 精确 `activeTab`/`scripting`/`contextMenus`/`storage` 四项，无 `host_permissions`、`content_scripts`、`<all_urls>`、`tabs`、`cookies`、`webRequest`、`nativeMessaging`；Chromium 用 `service_worker=background.js`，Firefox 用 `scripts=[clip-builder.js, background.js]` 与 `browser_specific_settings.gecko`；声明 4 条意图命令（`clip-read` 默认 `Ctrl+Shift+Y`）与 4 项右键子菜单（干净精读/稍后读/选题单/订阅 RSS），均由用户主动触发后打开扩展弹窗并预填选中文字与意图。
- `extract.js`（仅用户主动触发注入当前页）：公网 `http/https` 校验（`chrome://`/`about:`/`file://` 归 `unsupported_scheme`，本机/私网/保留地址归 `private_host`，均诚实提示不支持）；规范标题、划词摘录（空白折叠、控制字符清除、≤1,200 标记截断）、`author` 与仅显式有效日期的 `publishedAt`（缺失/非法不伪造）、`<link rel="alternate" type="application/rss+xml|atom+xml">` 公网候选（去重、≤10）；按需纯净主体快照剥离 `script`/`style`/`iframe`/`form`/`svg`/`on*`/`javascript:`/追踪像素，超 1.5 MB 自动裁剪并标记截断，零 Cookie 读取、零网络调用。
- `clip-builder.js` 纯函数：与 `src/contracts/r37.ts` 常量对齐；`buildClipProtocolUrl` 有界 `glassnews://clip`（≤4,096、`quote`≤1,200 标记截断、超限依次收窄摘录/标题/丢弃 RSS 或诚实返回 `link_too_long`，经桌面 `parseGlassNewsDeepLink` 互通验证）；`buildBridgeClipPayload` 校验 `url`/`feeds` 公网合法性、去重上限、标题/摘录截断标记与快照 1.5 MB/NUL/`<script` 边界；便携零协议输出本地化纯文本剪藏包与转义、带 CSP 且无脚本的离线干净 `.html` 及安全文件名。
- `popup` 采用亮色编辑大报克制纸面风格：可编辑标题/摘录与计数、RSS 候选单选、4 种意图动作、可选「经已配对本机回环桥附带纯净快照」（`127.0.0.1` 仅回环、`X-GlassNews-Clipper-Token` 头部、诚实区分 401/403/413/429 与队列满/网络失败）、零协议兜底（复制链接与摘录 / 下载 `.html`）、折叠式配对配置（端口 1024–65535 校验、口令本地保存/清除与 `/v1/ping` 连通测试）。`background.js` 承载右键菜单与快捷键，仅通过 `storage.session` 传递待处理选中文字/意图，不做后台访问。
- 新增 `scripts/build-clipper.mjs`（纯 Node 内置模块，零新依赖）一键输出 `out/extensions/chromium/` 与 `out/extensions/firefox/`，构建末尾强制审计：双 Manifest 权限白名单与禁项扫描、四语键集/占位符引用与 `content` 等价、弹出页无内联脚本/远程资源、JS 语法与零 Cookie/零额外网络 API/零 `eval`/零 `innerHTML` 赋值；已用负例验证审计会拒绝增权、host 通配、缺键与占位符漂移。
- 定向单测 `tests/r37/clipper-extension.test.ts` 17/17 通过（含 4,096 字符预算、1,200 摘录截断、桌面协议解析互通、回环载荷、便携包、离线 HTML 转义与 CSP、元信息诚实、快照清洗/1.5 MB 裁剪、非公网页面矩阵与四语键集）；R37 三文件合计 33/33 通过；`pnpm typecheck`、`pnpm verify:i18n`、设计变量、核心行数、红线覆盖、Markdown 链接通过；`pnpm build:mobile` 首屏 `assets/index-3SDhg-9j.js` 521,884 B（≤ 819,200 B），冻结资产 0 diff；Firefox 真浏览器与日韩母语校对留待 W5 记为 `NOT_RUN`。

### W3

- 新增 `src/lib/capture-clip.ts`（纯函数：意图/文本清洗、公网 URL 校验、RSS 候选去重上限 10、快照 1.5 MB/NUL 边界与转义、`<title>` 包装与文件名）、`src/components/modals/CaptureClipPreview.tsx`、`src/components/settings/sections/ClipperCompanionCard.tsx`、四语 `src/i18n/locales/{zh-CN,en-US,ja-JP,ko-KR}/r37.ts` 与 `src/styles/desktop/r37-capture.css`（仅 `@layer gn-components`，78/380 行，0 新增玻璃宿主）。
- `src/lib/capture-intent.ts`、`useDeepLinkRouting.ts`、`useCapturePanel.ts`、`CaptureFields.tsx` 统一消费 `glassnews://clip` 与 `r37:clip-incoming`：无论目标为已有或新选题单，确认面板均展示来源 URL、可编辑标题、可编辑划词摘录、高亮推荐意图、发现的 RSS 候选（显式点击“订阅此 RSS 源”经冻结 `@/core/url-safety` 校验后写入 `settings.sources.customRssUrls` 并移除 disabled 项）与可选本地快照；`useCapturePanel` 以 `peekCaptureIntent` + effect 单次消费避免渲染重试丢失意图，回环桥待确认队列按载荷 ID 去重。
- 确认前仅预填内存状态，SQLite 与外部网络请求严格 0；确认后：稍后读把摘录写入 `savedArticle.note`，选题单把摘录写入 `DossierItem.excerpt`；附带快照时由用户显式选择“以本地快照导入并精读”或“仅按公网链接处理”，导入以转义标题包装的纯净 HTML 经 `local-doc-importer` 落为 `local-doc://` 并带 `sourceUrl`/`clipOrigin`，随后直接打开 `ArticleReaderPane` 且接入 R36 Ctrl+K 我的知识库检索/命中段落高亮直跳。`QuickCaptureModal.tsx` 保持 333/340 行，仅添加底部动作 `data-capture-action` 标记。
- `ClipperCompanionCard.tsx` 集成进 `DesktopBehaviorSettings.tsx` 与 `settings-search-index.ts`（锚点 `diagnostics-clipper-companion`）：展示协议状态、Chromium/Firefox 离线加载说明与“打开扩展目录”；默认关闭的“本机回环接收端（127.0.0.1）”开关、1024–65535 端口校验与运行状态、复制配对口令（仅 `safeStorage`/剪贴板，不写入设置/SQLite/日志）、重置口令立即吊销旧配对；保留并升级书签，复制时自动附带当前页与选中文字（空白折叠、控制字符清除、≤1,200 字符 `quote`）。原 `DesktopBehaviorSettings.tsx` 中重复书签代码已移除。
- 定向单测 `tests/r37/capture-confirm.test.ts` 7/7 通过；R37 全部 4 文件 40/40 通过；关联回归 `r12-phase3-capture-ipc`、`r23-deeplink-and-local-doc`、`r23-settings-and-search`、`r23-cross-module`、`r29-settings-focus` 合计 94 passed / 4 skipped。
- 实窗 `e2e/r37-clipper-confirm.spec.ts` 在 100% 缩放隔离用户数据目录通过（1/1）：`glassnews://clip` 预填与回环桥推送均校验字段/意图/RSS/快照，数据库快照与请求监视确认确认前零写库零外发；确认后校验稍后读 `note`、选题单 `excerpt` 且不误入稍后读、快照入 `local-doc://` 并在正文阅读器显示原文、Ctrl+K 我的知识库检索 `QCP-9371` 直跳与命中 `1 / 1` 高亮；校验回环桥默认关闭、端口应用、开关、口令复制、`/v1/ping` 200、设置 JSON 无口令、重置后旧口令 401 新口令 200、关闭后连接拒绝与设置持久化；无横向溢出、玻璃宿主 ≤8、错误日志为空，截图 `artifacts/playwright-scale-100/` 下 `r37-clipper-confirm.png`。
- 静态与构建：`pnpm typecheck`、`pnpm verify:i18n`、`pnpm verify:skill-sync`（51/9/7）、设计变量、核心行数、Markdown 链接（219/882）、红线覆盖通过；`pnpm build` 通过；`pnpm build:mobile` 首屏 `assets/index-zQkpNGfk.js` 521,884 B（≤ 819,200 B）；React Doctor 本地受跟踪源码 0 errors/security/a11y，可维护性告警桌面 7/10、总计 15/17（另有 1 条来自被忽略的旧生成物 `artifacts/r37/w1/out-prev/`，官方分 `NOT_RUN`）；移动端/共享核心/玻璃/主题/源表/依赖/旧测试/`electron/main.ts` 均 0 diff。

### W4

- 新增 `src/lib/local-doc-batch-import.ts`（单批 ≤ 20、读字节前先验格式与单文件上限、严格顺序递归推进、可随时取消、逐条如实结果：已导入 / 已更新 / 超限 / 扫描件 PDF / 不支持格式 / 失败 / 已取消）、`src/lib/local-doc-drop-zone.ts`（入口同步注册的 window 捕获监听仅接管已注册批量拖放区，全窗拖拽单文件规则与 `useWindowDropImport.ts` / `window-drop-input.ts` 零改动）、`src/views/watchlist/LocalDocsBatchPanel.tsx`、`src/views/watchlist/LocalDocsRail.tsx`。
- `useLocalDocsData.ts` 升级为分页检索状态机（每页 50 条、标题/文件名/作者多词检索、5 格式真实计数、`useRequestScope` 防过期响应、批量队列与取消）；`LocalDocsPane.tsx` 拆分 `LocalDocsReadingView` / `LocalDocsDropZone` / `LocalDocsLibrary`，接入 `<input type="file" multiple>`、文档页专属批量拖放区与队列面板；`LocalDocsViews.tsx` 在文档条目提供无玻璃 `AddToDossierButton(itemKind="saved", entityId/url=doc.docUrl)`（阅读头部沿用既有入口）；`WatchlistRail.tsx` / `WatchlistView.tsx` / `watchlist-rail-types.ts` 接入左侧栏（搜索框、5 格式筛选芯片带全库真实计数、50 条分页与“加载更多”突破 200 条上限、点击同步精读）；`QuickCaptureModal` 经 `useCapturePanel.ts` / `CaptureFields.tsx` 复用同一批量队列与拖放区（`QuickCaptureModal.tsx` 保持 333 行 0 改动，`electron/main.ts` 保持 314 行 0 改动）。
- 四语 `r37.ts` 补齐 34 个本地文档检索与批量队列键（占位符等价），`r37-capture.css` 扩至 194/380 行（全部位于 `@layer gn-components`，0 新增 `[data-glass-host]`，无 `dangerouslySetInnerHTML`）。
- 定向单测 `tests/r37/local-docs-batch-and-perf.test.ts` 6/6 通过：规划阶段零字节读取、超 20 文件截断并计数、严格串行与导入/更新/扫描件/读后膨胀超限/空文件/失败映射、取消后未开始条目全为已取消且未读未写、3,000 篇本地文档分页与筛选 36 次采样 p50 1.75ms / p95 2.54ms（≤ 40ms）、逐页取完 3,000 条无重复。R37 全部 5 文件 46/46；关联回归 `r23-deeplink-and-local-doc`、`r34/local-doc-pdf-eml`、`r30/windows-native-and-drop` 共 37/37 通过。
- 实窗 `e2e/r37-batch-and-library.spec.ts` 在 100% 缩放隔离用户目录通过（1/1，14.9s）：混合 6 文件批量导入如实呈现已导入 / 已更新 / 扫描件 PDF / 已导入 / 不支持格式 / 超限且失败项不落库；点击成功条目直达本地阅读器并校验阅读头部加入选题单入口；专属拖放区一次拖入 2 个文件成功（全窗规则不变）；大 PDF 导入中取消后 7 条未开始文件全为已取消且零落库、在飞文件如实记录；注入 240 篇历史归档后共 246 篇；左侧栏搜索 `alice` 24 篇、多词精确到 1 篇、5 格式芯片计数与数据库全库计数一致（PDF 26 篇）、5 次“加载更多”翻完全部 246 篇并打开最旧 `seed-0001` 显示唯一正文；列表条目加入选题单写入 `dossier_items`（`item_kind=saved`、`entity_id=url=local-doc://…`）；`studio-white` / `charcoal-ink` × 1440×900 / 1180×760 均 0 横向溢出、玻璃宿主 ≤ 8。回归实窗 `r37-clipper-confirm` 1/1 与 `r36-passage-jump` 2/2 通过。
- 静态与构建：`pnpm typecheck`、`pnpm verify:i18n`、`pnpm verify:skill-sync`（51/9/7）、`check-design-tokens`、`check-core-line-limits`、`check-markdown-links`（219/882）、`check-redline-coverage`、`check-licenses` 通过；`pnpm build`、`pnpm build:mobile` 首屏 `assets/index-CxpGE0Rm.js` 521,884 B（≤ 819,200 B）；React Doctor 本地受跟踪源码 0 errors/security/a11y，可维护性告警桌面 8/10、总 15/17（另有 1 条来自被忽略的旧生成物 `artifacts/r37/w1/out-prev/`，官方分 `NOT_RUN`）；移动端/共享核心/玻璃/主题/源表/依赖/旧测试/`electron/main.ts` 均 0 diff。

### W5

- `node scripts/build-clipper.mjs` 重新构建 `out/extensions/chromium/` 与 `out/extensions/firefox/`，构建末尾审计 PASS（2 目标 · 权限白名单 `activeTab/contextMenus/scripting/storage` · 四语 `en/ja/ko/zh_CN`）。
- 新增 `e2e/r37-browser-extension.spec.ts` 并实跑通过（独立 2/2：17.5s / 18.8s；100% 全量实窗内 17.7s；原生 150% DPI 1/1 通过）：Playwright `chromium.launchPersistentContext` + `--load-extension=out/extensions/chromium` 加载**未改动的构建产物**（Chromium 161；`GLASSNEWS_CHROMIUM_EXE` 可覆盖，缺省自动回退到已安装的 `ms-playwright/chromium-*`），以 `--host-resolver-rules` 把 `r37-e2e.example` 映射到本地回环测试页（URL 为公网形态，扩展的私网拒绝规则不被绕过）；通过系统级 `Ctrl+Shift+Y` 真实触发 MV3 命令（授予 activeTab）打开真实扩展弹窗窗口。实测覆盖：运行时 Manifest 精确 4 项权限且无 `host_permissions`/`content_scripts`/可选权限；标题/作者/出版时间/划词摘录提取；RSS 候选只保留 2 条公网源（`127.0.0.1` 与 `192.168.1.20` 被过滤）；生成两条有界 `glassnews://clip` 协议链（read 与改标题/摘录后的 later，均 ≤4,096、无控制字符、字段与公网 URL 校验一致）；离线干净 `.html` 兜底下载（`default-src 'none'` CSP、无 `<script>/<iframe>/<form>/<input>/<button>`、追踪像素与私网图片被剥离、公网图片保留、无 `__gnEvil`/`127.0.0.1`）；真实 `ClipperBridgeServer` 连通（错口令界面 401 报错 → 正确口令 ping 200 → 附带快照的 dossier 剪藏 202 入待确认队列 1 条，快照 ≤1.5 MB 且无脚本/样式/表单/追踪像素/私网资源、保留正文与公网图片）；原始 HTTP 硬拒（非法 Host 403、DNS 重绑定 Host 403、网页 Origin 403 且无 `Access-Control-Allow-Origin`、`null` Origin 403、错口令 401 且无 ACAO 与 `Connection: close`、缺口令 401；合法扩展 Origin 200 并回显 ACAO + `Vary: Origin`；扩展预检 OPTIONS 204 / 网页预检 403）；网页内 `fetch` 探测被浏览器拒绝；打开 `http://127.0.0.1:<port>/local` 后弹窗诚实显示不支持且不展示剪藏表单。
- 静态与治理门禁（串行，全部退出 0，日志在 `artifacts/r37/w5/logs/`）：`pnpm typecheck`；`pnpm verify:i18n`（0 硬编码中文 / 685 文件）；`pnpm verify:skill-sync`（51/9/7）；`check-design-tokens`（全 0）；`check-core-line-limits`（`electron/main.ts` 314/350、`QuickCaptureModal.tsx` 333/340、`DossierWorkspace.tsx` 108/380，全部在限内）；`check-markdown-links`（219 份 / 884 链接 / 0 死链，文档收口后复跑）；`check-redline-coverage`（10 阶段 / 58 条 / 60 句）；`check-licenses`（424 包 / unknown=0 / forbidden=0）；`sweep-workbench`（0 告警）；`pnpm audit:prod`（0/0/0/0/0）。
- React Doctor 0.9.23 离线（`--no-telemetry --no-supply-chain --no-score --no-cache`）：清理 W1 遗留的被忽略旧生成物 `artifacts/r37/w1/out-prev/`（其历史 bundle 曾触发 1 条安全告警）后扫描 1,371 个文件，剩 **15 项（全部为可维护性告警）**：11 条高控制流复杂度 + 4 条超大组件，桌面 8 / 移动 7（≤10 / ≤17），**0 errors / 0 security / 0 a11y / 0 bugs / 0 perf**；R37 新增源码未引入告警；官方在线评分 `NOT_RUN`。
- 双构建与冻结边界：`pnpm build`、`pnpm build:mobile` 均通过；移动入口 `dist-mobile/assets/index-CxpGE0Rm.js` **521,884 B**（≤ 819,200 B）；`artifacts/r37/w0/frozen.txt` 372 项（368 实文件全部哈希一致 + 4 项预期缺席）**0 差异**；`git diff ff70999 -- src/mobile android src/core src/components/liquid-glass package.json pnpm-lock.yaml` 为空（0 文件差异）。
- 全量单测（`pnpm exec vitest run --maxWorkers=1`）：首轮 346 通过 / 1 失败文件（`tests/r31/layer-stack.test.ts` 命令面板用例冷加载 `CommandPaletteModal` 超 10s，与 R36 W5 记录的同一现象一致），该文件单独重跑 **7/7 通过**（约 2s）；随后全量重跑 **347 文件通过 / 4 跳过（351），2,269 项通过 / 22 跳过 / 0 失败**，耗时 299.02s（`artifacts/r37/w5/logs/vitest-all.log`）。
- 独立性能（`pnpm test:perf`）：**5/5 文件、9 通过 / 1 跳过 / 0 失败**（9.94s）；R36 3,000 条中位 **44.1ms** / 最大 48.4ms（≤100ms）；4,000 万字文档回查 1,503.4ms / 136 检查点 / 最长 20.7ms / 堆增量约 7.96 MB；R35 偏好重排 5.7ms；R9 Golden F1 = 1.0。
- 100% 缩放全量实窗（`pnpm test:e2e:100`）：首轮 64 通过 / 2 失败（旧用例 `e2e/r16-progress.spec.ts:63`「已看完本批」竞态与 `e2e/r35-explainable-signal.spec.ts` 的 `resizeR29` 等待超时，均为既有长跑偶发）；两文件单独重跑 **7/7 通过**（1.1m）；随后整套重跑 **66/66 通过**（9.6m），R37 三条实窗用例（`r37-batch-and-library` 9.3s、`r37-browser-extension` 17.7s、`r37-clipper-confirm` 13.7s）一次通过。
- 光学与核心实窗（100% 缩放口径，`node --import ./scripts/qa/force-scale-100.mjs <脚本>` 严格串行）：**R9 8/8 通过**、**R10 14/14 通过**、**R21 40 组视觉矩阵 40/40 通过**（5 纸面 × 4 语 × 双尺寸全部 `hosts=4 overflow=0 idle=0 move=0 css=0/0`）、**R7 8/8 通过**（R7.1–R7.8 全部 PASS，本轮无 `WARN_NOT_MET`）。直接执行不带缩放参数的 `pnpm verify:r9` 会因本机原生 150% DPI 出现 1180×760→761 的既有 1px 舍入，已如实记录并按 100% 标准口径重跑。
- 原生 150% DPI 抽测 R37 新增实窗：`e2e/r37-browser-extension.spec.ts` **1/1 通过**；`r37-clipper-confirm.spec.ts` 与 `r37-batch-and-library.spec.ts` 在开头的 `devicePixelRatio === 1` 隔离断言处即失败（100% 缩放专项前置条件，未实际检视 150% 布局）→ 记 `WARN_NOT_MET`；其余旧套件未在 150% 重跑 → `NOT_RUN`。

## 未实测项（`NOT_RUN`）

- 安装包内的 PDF 独立进程与 CMap 路径（严格零发布、未打包，发布前须实测）。
- Firefox 真浏览器加载与运行（仅通过构建审计、静态/单测与 Manifest 审计）。
- 日语、韩语文案的母语校对；macOS / Linux 实窗；React Doctor 官方在线评分。
- 非 R37 旧 E2E 套件在原生 150% DPI 下的完整复跑（沿用 R35/R36 口径）。
