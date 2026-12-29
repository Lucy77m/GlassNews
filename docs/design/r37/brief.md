# R37 · 收得进：外部网页到本机资料库的采集闭环

基线 `main@ff70999`，2026-12-29。仅桌面，本地开发，不发布。参见[交接](spec-handoff.md)、[实施计划](implementation-plan.md)、[验收](acceptance.md)和[决策](../../adr/r37-browser-clipper-and-batch-capture.md)。

读到一篇值得留下的外部网页，最顺手的动作在浏览器里：选中一句话，点一下，它应该进入 GlassNews。现在 `glassnews://clip` 只能带标题和链接，浏览器书签脚本也只是跳转；本机资料库一次只能导入一个文件，左侧栏「本地文档」只有一行提示。R37 把这条链路接完：双浏览器伴侣扩展、可选的 `127.0.0.1` 回环接收端、升级后的确认面板，以及受控的批量导入与本地文档库左侧栏管理。

## 为什么做这条路径

- R23 的 `glassnews://clip` 与采集面板只接受链接和标题；R36 已让本机资料（含本地导入文档）可被 `Ctrl+K` 我的知识库与文内查找直达，缺的是把外部网页安全、可确认地送进这套检索。
- `LocalDocsPane` 一次仅支持单文件选择，`listLocalDocs()` 最多返回 200 条，左侧栏本地文档页签当前仅有一行提示。
- [Obsidian Web Clipper](https://obsidian.md/clipper) 与 [Readwise Reader](https://readwise.io/read) 的公开说明都把「浏览器内划词摘录 + 明确选择去向」作为入口。GlassNews 沿用其交互直觉，但坚持零常驻权限、零静默写库、零云端。

## 边界

多种导入方式最终都汇入既有 `QuickCaptureModal`：外部传入只预填，由用户点击确认后才写库；可选本机回环桥默认关闭，只绑 `127.0.0.1`，口令只存 `safeStorage`；伙伴扩展仅申请 `activeTab`、`scripting`、`contextMenus`、`storage`，不做后台爬站。SQLite v25、Backup v4、MCP 51/9/7、版本、依赖、移动端与共享核心均不变。
