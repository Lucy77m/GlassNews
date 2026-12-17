# ADR R20-02 · 声明式无脚本网页监测器与零 Key / BYOK 主题搜索源

- 状态：已采纳（Stage R20）
- 日期：2026-12-17

## 背景

大量有价值的信息源不提供 RSS/Atom。用户希望监测任意公开网页的列表更新，并用主题关键词追踪公开新闻搜索。直接抓取网页执行 JS 或使用第三方抓取服务会引入脚本执行面、登录墙绕过、GPL/AGPL 污染与 SSRF 风险。GlassNews 需要一条 100% 纯 TypeScript、零脚本执行、零重依赖、合规且可解释的第三数据源路径。

## 决策

### 1. 声明式无脚本网页监测器（Visual Web Watch）

- **纯本地推导**：`src/lib/selector-infer.ts` 仅依据静态 HTML 结构实现 1 点推导（重复容器 + 标题/链接/日期/摘要 Selector）与可选第 2 点 LCA 校准，输出覆盖率统计与可导入/导出的 JSON 配方。
- **无脚本预览**：主进程使用 `linkedom` 解析 HTML，剥离 `<script>` / `<iframe>` / `<object>` / `<embed>` / `<form>` / `<meta http-equiv="refresh">`、全部 `on*` 事件属性与 `javascript:` 协议链接；仅生成结构化 `SanitizedPreviewNode[]` 供前端以 React 树渲染点选（严禁 `dangerouslySetInnerHTML`，零脚本执行面）。
- **SSRF 与资源护栏**：复用 `assertSafeDiscoveryUrl`，仅公网 `http/https`，禁私网/回环/云元数据/URL 凭据；`redirect: 'manual'` 逐跳校验，最多 3 跳；响应体 ≤2 MB；超时 ≤8s；绝不读取 `persist:reader-web` Cookie 或复用其会话。
- **R17 时间诚实**：仅当 `dateSelector` 解析出合法发布时间才写 `source-published`，否则为 `unknown`，界面不得显示“报道于”。
- **同步集成**：启用的网页监测源并入正常同步队列，单源隔离容错，遵循 `sourceProxyModes` 路由与断路器冷却；入库后参与聚类、规则引擎、Webhook、报摊与存储保护。

### 2. 零 Key 默认 + 可选 BYOK 主题搜索源

- **零 Key 默认提供方**（开箱可用，当前网络实网探针通过，见 `artifacts/r20/search-probe.json`）：
  - `bing-news-rss`：安全解包 Bing News 跳转链接得到真实目标 URL；
  - `google-news-rss`：全球全源模式使用；
  - `custom-rss-template`：用户自定义模板必须包含 `{query}` 且通过 SSRF 校验。
- **可选 BYOK 提供方**（默认全部关闭、按需显式开启并诚实提示外发与计费）：
  - `tavily`、`brave`、`deepseek-web` / `custom-search-api`；
  - API Key 仅经 Electron `safeStorage` 存入 `credentials.enc` 的 `search-api-key:<provider>`，绝不进入 `settings.json`、SQLite、Backup v4、日志或 MCP 返回值；
  - 请求端点强制 `https://` 公网校验，拒绝私网/元数据地址；
  - 严格执行单日请求配额 `daily_quota_limit`（按日计数 `quota_date` 复位），超限直接拒绝并提示，不静默消耗配额。
- **统一后处理**：`excludeTerms` 排除词过滤、URL 规范化去重、R17 诚实时间解析（无有效日期一律 `unknown`）。

### 3. MCP / CLI 暴露边界

- 新增只读工具 `list_web_watches` / `list_search_watches` 与写门控工具 `save_search_watch`（受 `agentApi.allowWrites` 门控）；
- `save_search_watch` 的输入契约**不包含任何 API Key 字段**，且拒绝私网 URL；任何输出经 `redactSensitivePayload` 硬脱敏；
- 新增 `glassnews://watches` 资源与 `blindspot_analysis` Prompt。

## 后果

- SQLite v19 新增 `web_watch_sources` 与 `search_watch_feeds` 表；Backup v4 可选 `data.r20`。
- 不改变既有 107 源（27 默认国内 + 其他全球/源包）锁定表；搜索源是独立第三数据源。
- 不引入 GPL/AGPL 代码，不新增重型依赖；所有网页监测抓取均为声明式 GET，不执行目标页面 JS。
