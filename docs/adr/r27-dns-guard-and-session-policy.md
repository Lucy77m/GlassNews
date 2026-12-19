# ADR R27 · 解析后 SSRF 复核与会话/下载默认拒绝

- 状态：已采纳（R27 W1 安全 P1）
- 日期：2026-12-20
- 关联发现：S-01（P1）、S-02（P1）、A-01（P1）、A-02/A-03/A-04/A-05（P2）
- 关联文档：[R27 实施计划](../design/r27/implementation-plan.md) · [R27 验收账本](../design/r27/acceptance.md) · [代码签名与发版前置](../CODE_SIGNING.md)

## 1. 背景

审阅在 R26 收口基线 `1fc25bf` 发现两类"防线之间的缝"：

1. Electron `session` 未安装权限请求/检查、设备权限与 `will-download` 处理器，`persist:reader-web` 加载任意远程页面时可申请相机、麦克风、定位、通知、剪贴板和设备权限，也可触发下载（S-01）。
2. 出站 SSRF 校验只检查 URL 主机名字面量，没有解析后 IP 复核；恶意域名（nip.io 类）解析到 `127.0.0.1` / `169.254.169.254` 可绕过（S-02）。同时桌面抓取默认跟随重定向、Webhook 未禁重定向且无响应体上限、SMTP 缺主机与连接超时护栏、BYOK/LLM 端点校验不足（A-02…A-05）。

## 2. 决策

### 2.1 会话权限与下载（S-01）

- 新增 `electron/session-permissions.ts`：`installSessionPermissionPolicy(ses, options)` 注册：
  - `setPermissionRequestHandler` / `setPermissionCheckHandler`：仅放行 `fullscreen` 与 `clipboard-sanitized-write`，其余（`media`、定位、通知、MIDI/HID/USB/串口、剪贴板读、外部协议等）一律 `false`；
  - `setDevicePermissionHandler`：恒 `false`；
  - `will-download`：`event.preventDefault()` 取消下载，记录不含查询串的 `origin` 与文件名，并通过 `onDownloadBlocked` 回调发出本地化提示。
- 应用位置：`session.defaultSession`（经 `electron/session-policy-runtime.ts`）、`persist:reader-web` 分区（`reader-webview.ts` 创建视图处）、捕获窗口所在会话（`capture-window.ts` 创建窗口处）；同一 Session 以 `WeakSet` 去重，避免重复监听。
- 提示文案：主进程四语键 `notify.downloadBlockedTitle` / `notify.downloadBlockedBody`，经 `session:download-blocked` 发送到渲染层，由 preload `onDownloadBlocked` 暴露并在主界面以 toast 展示。
- **不读取、不改写 `persist:reader-web` 的 Cookie**；分区隔离与 `sandbox: true` / `contextIsolation: true` / `nodeIntegration: false` 不变。

### 2.2 解析后 SSRF 复核（S-02 / A-02）

- 新增 `electron/backend/dns-guard.ts`：`assertResolvedPublicHost(hostname, { route, allowLoopback })`。
  - 字面 IP / `localhost` 复用 `src/core/url-safety.ts` 的 `isLoopbackHost` 与本模块窄口径地址判定；
  - 域名通过 `node:dns` 的 `promises.lookup(host, { all: true, verbatim: true })` 解析；3 s 超时；仅成功且通过校验的解析结果缓存 60 s；DNS 失败/超时不缓存且**不拦截**，交由实际 fetch 返回真实网络错误。
- **拦截集合（仅此窄集合）**：`127.0.0.0/8`、`::1`、`169.254.0.0/16`、`fe80::/10`、云元数据地址（`169.254.169.254`、`fd00:ec2::254`、`metadata.google.internal` 等）、`0.0.0.0`/`0.0.0.0/8` 与 `::`，以及上述地址的 IPv4-mapped（`::ffff:a.b.c.d`）与 IPv4-compatible 形式。
- **明确不拦截**：RFC1918（`10/8`、`172.16/12`、`192.168/16`）、`100.64/10`、`198.18/15`，以兼容 Clash fake-ip / TUN 与局域网自托管目标。
- **接入点只在咽喉**：`electron/backend/net-client.ts` 的 `getBackendFetch` 返回带守卫的 fetch；`createRouteAwareFetch` 的每条路由 fetcher 同样经此包装。`route === 'proxy'` 且已配置自定义代理时跳过本地解析（代理侧解析）；无自定义代理的 `glassnews-net` 会话仍执行复核。显式 `allowLoopback`（及既有 loopback target 早退）豁免本机 Ollama / 本机 TTS / loopback WebDAV。
- **逐跳重定向**：`src/core/http-fetch.ts` 默认改为 `redirect: 'manual'` 逐跳循环（最多 3 跳），每跳执行 `assertSafePublicUrl` 与可选 `resolveHostGuard`（由 `net-client.ts` 注入 DNS 复核）；`manualRedirectGuard: false` 保留旧跟随路径以兼容显式测试/调用，`redirect: 'error'` 仍为单次拒绝重定向。`src/core` 保持零 Node/Electron 依赖，`src/core/url-safety.ts` 既有用例零改动。
- **相关出站加固**：
  - A-01：`r23:article-export-pdf` 与 `r21:briefing-export-pdf` 忽略渲染进程传入的 `filePath`，一律走 `dialog.showSaveDialog`；`kind` 做白名单归一；新增回归测试。
  - A-03：`webhook-dispatcher.ts` 出站 `redirect: 'error'`，错误响应体按 2 KiB 流式截断后只保留 180 字符。
  - A-04：`smtp-client.ts` 连接前校验主机（公网或显式回环，拒绝元数据/私网/格式注入），连接超时 10 s，真实连接前执行 `assertResolvedPublicHost`（回环显式豁免）。
  - A-05：`src/core/byok-provider-pure.ts` 与 `electron/translation-llm.ts` 出站复用 `checkSafeSelfHostedUrl` 并加 `redirect: 'error'`；`probeProviderModels` 增加同源校验与 `redirect: 'error'`；本机 Ollama 回环 HTTP 保持豁免。

### 2.3 移动端边界（D-13 核验结论）

W0 轨 D 已核实 Android `BoundHttpClient` 通过 OkHttp `.dns(...)` 钩子与拦截器在解析后复核 IP，`BoundHttpDestination.publicAnswers` 拒绝非公网地址。移动侧不新增改动，Android 仍保持精确 7 项权限；`src/core/http-fetch.ts` 的纯注入式 `resolveHostGuard` 不引入任何 Node 依赖。

## 3. 残余风险（必须保留说明）

1. **TOCTOU 窗口**：`assertResolvedPublicHost` 在发起请求前解析并校验，但 Chromium/Electron 的 `net.fetch` / `session.fetch` 在真正建立连接时会再次解析 DNS（或由代理/系统解析器解析），中间存在 DNS rebinding 时间窗；仓库内无法在 `net.fetch` 上钉住 IP。本次改动显著提高攻击门槛，但不是密闭防护。后续若需进一步收敛，应引入出站代理白名单或网络层隔离，而不是在单次 lookup 上宣称"彻底防住"。
2. **代理路径跳过**：显式配置自定义代理时不做本地解析，由代理侧决定目标连接；若用户使用本机代理（如 Clash）且代理自身可访问本机服务，仍依赖代理的规则与网络边界。
3. **allowLoopback 豁免**：只对本机 Ollama / TTS / 显式回环调用开启；即使开启也不放行元数据与链路本地地址（`169.254/16`、`fe80::/10`）。
4. **测试环境**：单元测试未注入假 resolver 时不发真实 DNS 请求（沿用 `net-client` 既有 `VITEST` 分支的测试隔离策略）；测试注入假 resolver 或生产运行始终执行解析复核。
5. **无害的外部波动**：探针实测中个别站点超时/返回 HTML（与本次 SSRF 守卫无关，已用相同参数对照原跟随路径复现），不会通过放宽拦截集合来绕过。

## 4. 验证

- `tests/r27/dns-guard.test.ts`：假 resolver 覆盖环回、元数据、IPv4-mapped、混合 A 记录、`198.18.0.5` / `10.0.0.8` 放行、DNS 失败/超时、代理路径跳过、`allowLoopback`、缓存与负缓存、重定向第二跳解析到环回被拒、重定向到环回字面量被拒。
- `tests/r27/session-permissions.test.ts`：逐类权限允许/拒绝、设备权限全拒、`will-download` 取消与提示、异常回调不恢复下载、同会话幂等、四语提示键。
- `tests/r27/outbound-hardening.test.ts` 与 `tests/r27/export-path-guard.test.ts`：A-01…A-05 回归。
- 实网：`probe:comments` **12/12**；`probe:sources --json` 实跑结果与未达 244/244 的原因如实记入 [R27 验收账本](../design/r27/acceptance.md)，未修改任何探针阈值或拦截规则。
