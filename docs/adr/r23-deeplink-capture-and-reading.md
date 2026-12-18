# ADR R23-01 · `glassnews://` 深度链接、零静默剪藏与本地文档精读

- 状态：已采纳（Stage R23）
- 日期：2026-12-18

## 背景

桌面用户希望在浏览器中把外部文章「一键交给 GlassNews 剪藏」、从导出文档或外部笔记跳回本地事件/选题单/实体，并直接精读本地 `.md` / `.html` / `.txt` 文档。与此同时，GlassNews 的硬红线要求：严格 SSRF 防护、绝不静默写库或静默抓网、便携版严禁写系统注册表、公众号安全 HTML 绝不出现 `<a>` 外链、本地文档渲染零 `dangerouslySetInnerHTML`、阅读历史永不进入备份。

## 决策

1. **路由契约与解析边界**
   - 只读路由：`topic/<id>`、`dossier/<id>`、`entity/<name>`、`rumors`、`radar`、`search?q=`、`article?url=`；
   - 剪藏路由：`clip?url=&title=`（仅预填，不落库、不抓网）。
   - 输入长度 ≤ 2,048 字符，去除控制字符，ASCII/UTF-8 规范化；未知路由安全丢弃并记日志（不含 URL 查询中的敏感参数）。
2. **SSRF 与协议白名单**
   - `article` 与 `clip` 的 `url` 参数必须通过严格公网 `http:` / `https:` 校验（复用 `assertSafePublicCommentUrl` 级别的判定）：硬拒回环（`127.0.0.1`、`localhost`、`[::1]`）、RFC1918 私网、云元数据（`169.254.169.254`）、`0.0.0.0`、IPv6 字面量、IPv4-mapped 私网、非标准端口、带凭据 URL 与 `file:` / `javascript:` / `data:` 等非 HTTP 协议。
3. **`clip` 严禁静默写入或抓取**
   - 收到 `glassnews://clip?...` 时服务端只做协议与 URL 校验，绝不写入 SQLite、绝不发起网络请求；仅唤起并聚焦主窗，在渲染器就绪后投递 `{ kind: 'clip', url, title }`，由 `QuickCaptureModal` 预填「仅导入链接模式」并等待用户显式确认。
4. **便携版与协议注册隔离**
   - 仅当 `!isPortableBuild()` 且设置 `desktop.enableProtocolHandler !== false` 时才调用 `app.setAsDefaultProtocolClient('glassnews')`（Windows 可附带启动参数）；`isPortableBuild()` 为真时**严禁调用注册 API 或写注册表**，并跳过启动注册。
   - 冷启动 `process.argv`、Windows/Linux `second-instance` 与 macOS `open-url` 统一进入挂起队列（仅保留最近有限条去重），待渲染进程发送 `deep-link:ready` 后派发，避免启动竞态丢失链接。
5. **零安装浏览器剪藏书签（Bookmarklet）**
   - 设置 → 桌面行为提供 Bookmarklet 代码（`javascript:` 协议在用户手动拖入书签栏时执行，仅拼接当前页面 `location.href` 与 `document.title` 后跳转 `glassnews://clip?...`）；GlassNews 本身不注入任何脚本、不申请浏览器扩展权限。
6. **本地文档导入（`.md` / `.html` / `.txt`）**
   - 主进程 `local-doc-importer.ts` 读取 UTF-8，大小上限 5 MB；`.html` 经 `linkedom` 静态解析并剥离 `script/style/iframe/object/embed/form/meta` 与 `on*` / `javascript:` 属性后经既有 `htmlFragmentToBlocks` 转为受控 `ArticleBlock[]`；`.md` / `.txt` 纯 TS 解析为标题/段落/引用/列表/代码块。
   - 落盘 `local_imported_docs`（`doc_url = local-doc://<id>`），并入本地检索索引；前端渲染始终走受控 `ArticleBlock[]`，**0 处 `dangerouslySetInnerHTML`**。
7. **导出回跳链接**
   - Vault 导出、思源回环导出、单文件大报 HTML、Webhook 格式化在 `reading.includeDeepLinkInExports !== false` 时附带 `glassnews://topic/<id>` 或 `glassnews://dossier/<id>`；
   - **公众号安全 HTML（`creator-briefs.ts`）严守零 `<a>` 外链红线，绝对禁止插入任何 `<a>` 或 `glassnews://` 链接**，并以回归单测持续锁定。
8. **最近阅读历史隐私边界**
   - `reading_history` 仅存本机 SQLite（规范化 URL 去重、进度与访问次数、首末阅读时间，≤ 2,000 条滚动裁剪），受 `reading.recordHistory` 开关控制，支持单条删除/清空/暂停；**绝不导出至 Backup v4**。

## 后果

- 浏览器 → GlassNews 的剪藏是一步确认闭环，任何外链都无法绕过用户确认静默入库或触发后台抓取。
- 便携版不会污染宿主注册表；卸载/移动便携目录零残留协议关联。
- 本地文档获得与联网文章一致的离线精读、划词批注、免费直译、听读与检索能力，且所有 HTML 输入均被清洗为受控结构化块。
