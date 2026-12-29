# ADR · R37 浏览器伴侣扩展与受控批量采集

2026-12-29。基线 `main@ff70999`，见[实施计划](../design/r37/implementation-plan.md)和[验收](../design/r37/acceptance.md)。

- **外部传入只预填**。`glassnews://clip`、本机回环桥与伴侣扩展都不直接写库或代为联网抓取；统一推送渲染进程拉起 `QuickCaptureModal`，由用户显式点击确认后才落入稍后读、选题单或经清洗的本地文档。这样能保证 Zero-AI First 与「零静默」边界可被实窗直接验证。
- **零常驻权限优先，回环桥默认关闭**。Chromium/Firefox MV3 扩展只申请 `activeTab`、`scripting`、`contextMenus`、`storage`：仅用户点击或右键时注入当前页，不做后台遍历，因此无需 `<all_urls>`、`tabs`、`cookies` 或 `webRequest`。回环桥按需开启，仅绑 `127.0.0.1`，全端点校验 Host、Origin 白名单与 `timingSafeEqual` Token，用于把纯净快照随剪藏带入本机，而不是作为默认通道。
- **口令最小可见面**。配对 Token 仅存 `safeStorage`（`clipper-bridge-token:default`），加入受保护保险箱键，MCP 与诊断脱敏，Backup v4 导出剥离口令并强制 `enabled:false`/`hasTokenConfigured:false`；复制口令由主进程写剪贴板，设置页不长期持有明文。
- **协议链有界**。`clip` 路由上限 4,096 字符且 `quote` ≤ 1,200 字符，超长由扩展截断并在界面标记；`feed` 与 `url` 共用公网 SSRF 白名单。超限或非公网页面走离线兜底（复制纯文本摘录包或下载干净 `.html` 拖入），不诱导用户绕过校验。
- **批量导入顺序执行**。PDF 解析走独立进程，单批 ≤ 20 个文件且逐个顺序导入、可随时取消，避免并发峰值；分页与筛选在主进程按需计算，保留 `listLocalDocs()` 原接口，左侧栏以每页 50 条突破原 200 条限制。
- **契约不动**。SQLite v25、Backup v4、MCP 51/9/7、版本、依赖与移动端冻结保持不变；仅两条受控 `r37:*` IPC，全窗拖拽仍守 R30 的单文件断言。
