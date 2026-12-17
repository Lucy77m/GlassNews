# ADR: Mobile Stage A1 — Capacitor 9 Android 安全边界与零 WebGL2 策略

- **状态**：Accepted（Mobile Stage A1）
- **背景**：移动端 WebView 存在 CORS 限制、第三方登录墙隔离、系统状态栏适配以及移动端 GPU 功耗约束。
- **决策**：
  1. **显式原生 HTTP 与逐跳 SSRF**：`capacitor.config.ts` 中强制 `CapacitorHttp.enabled: false`（不全局劫持 `window.fetch`）；在 `src/mobile/native/http-bridge.ts` 显式调用 `CapacitorHttp.request` 并设置 `disableRedirects: true`，纯 TS 层手动跟随最多 3 跳并每跳校验公网 SSRF 护栏（硬拒私网/回环/云元数据/IPv6 字面量/`file:`/`javascript:`/`data:`，超时 ≤12s，正文 ≤4MB，图片 ≤3MB）。
  2. **原文沙箱隔离**：「查看原文」在 Android 走 `@capacitor/browser`（Chrome Custom Tabs），天然隔离第三方 Cookie 且严禁读取用于后台采集。
  3. **仅 dev 期回环代理**：`vite.mobile.config.ts` 仅在 `configureServer` 挂载 `/__gn_dev_fetch` 回环中间件（含公网 SSRF 与去 Cookie），生产产物 `dist-mobile/` 严格零代理。
  4. **Android 加固**：`usesCleartextTraffic="false"`、`allowBackup="false"`、`networkSecurityConfig="@xml/network_security_config"`，仅保留 `INTERNET` 与 `ACCESS_NETWORK_STATE` 权限。
  5. **零 WebGL2 液态玻璃**：移动端严格 `[data-glass-host] === 0`，5 套出版级纸面通过 CSS 变量与 `@capacitor/status-bar` + `<meta name="theme-color">` 同步联动。
