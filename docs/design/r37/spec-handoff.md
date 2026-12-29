# R37 交接 · 采集闭环契约

[简报](brief.md) · [计划](implementation-plan.md) · [验收](acceptance.md) · [ADR](../../adr/r37-browser-clipper-and-batch-capture.md)

## 范围和行为

| 入口 | 输入 | 行为 |
| --- | --- | --- |
| `glassnews://clip` | `url`、`title`、`quote`、`intent`、`feed` | 统计字符上限 4,096；`quote` ≤ 1,200 且禁控制字符；`intent` 严格白名单；`feed` 走公网链接校验；只预填确认面板 |
| 本机回环桥 `POST /v1/clip` | JSON（≤ 2 MB） | 默认关闭；仅绑 `127.0.0.1`，默认端口 `47621`（可配 `1024–65535`）；全端点校验 Token、Host 与 Origin |
| 浏览器伴侣扩展 | 当前页标题/链接/划词/元信息/RSS/干净快照 | 用户主动点击或右键菜单触发；无 `<all_urls>`；可走协议链或已配对回环桥，也可离线导出 |
| 确认面板 | 预填的链接、标题、摘录、意图、RSS 候选、可选快照 | 点击确认前不写库、不联网；确认后按去向写入稍后读备注、选题单摘录或本地文档 |
| 本地文档库 | 搜索、5 格式筛选、分页、批量导入（单批 ≤ 20） | 左侧栏检索与格式计数；每页 50 条可继续加载；顺序导入并逐条如实报结果 |

- 回环桥 `/v1/clip` 限流 15 次/分钟（超限 `429`），待确认队列 ≤ 20 条；超 2 MB 返回 `413`；错 Token `401`，非法 Host/Origin `403`，均 `Connection: close` 且不回显细节。请求体通过校验后只通过主窗口事件 `r37:clip-incoming` 预填面板。
- 扩展提取只读用户当前页 DOM：剥离脚本、样式、框架、表单与跟踪像素，快照 ≤ 1.5 MB；不读取 Cookie，不在后台访问页面；`chrome://`、`about:`、`file://`、本机与私网地址如实提示不支持。
- 归属与隐私：配对 Token 键 `clipper-bridge-token:default` 只存 `safeStorage`，纳入受保护保险箱键、MCP 脱敏与 Backup v4 剥离（导出时 `enabled: false`、`hasTokenConfigured: false`）；MCP 与诊断零回显。
- 既有契约：SQLite v25、Backup v4、MCP 51/9/7、桌面 `0.1.2` 与 5 种本地文档格式不变；仅新增 `r37:clipper-bridge` 与 `r37:local-docs-query` 两条 IPC；`main.ts` 0 行新增；全窗拖拽仍保持单文件规则。

## 工程约束

- 新样式只入 `src/styles/desktop/r37-capture.css`（`@layer gn-components`，≤ 380 行），0 新增 `[data-glass-host]`，禁 `dangerouslySetInnerHTML`。
- 扩展位于 `extensions/glassnews-clipper/`，MIT，纯内置模块构建 `node scripts/build-clipper.mjs`；四语键集 100% 等价；不增 npm 依赖。
- `src/mobile/`、`android/`、`src/core/`、`src/components/liquid-glass/`、主题变量、源表与冻结语料只读；Windows 实窗统一大写 `D:\GlassNews`、100% 缩放口径严格串行，旧脚本、断言和阈值保留。
