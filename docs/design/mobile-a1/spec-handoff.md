# GlassNews Mobile Stage A1 — Spec Handoff

## 1. 范围边界
- **Stage A1 交付**：
  - `src/core/` 纯 TS 共享核心（零 `electron` / 零 `node:*` / 零 `linkedom`）。
  - `src/mobile/native/` 原生桥接（显式 `CapacitorHttp.request` + 逐跳 SSRF、`@capacitor/browser`、`@capacitor/status-bar`、`@capacitor/app`、`@capacitor/share`、安全存储抽象）。
  - `src/mobile/storage/` 异步持久层（13 张 schema v1 表，Android SQLite + 浏览器 IndexedDB 双驱动，14 天留存清理并严格保护收藏/追踪/离线固定条目）。
  - `src/mobile/engine/` 业务引擎（并发 ≤4 同步、同题聚合、Zero-AI 今日头版 ≤3 要闻、全屏纯净精读器与登录墙诚实降级、免 Key 多路直译缓存、收藏/墓碑、OPML 2.0 与脱敏 Backup v4 互通）。
  - 四语移动端词典 `src/i18n/locales/{zh-CN,en-US,ja-JP,ko-KR}/mobile.ts` 与解除 `verify:i18n` / `react-doctor` 豁免。
  - 4 Tab 真实视图（热点 / 频道 / 收藏 / 设置）与全屏纯净精读器（5 纸面、0 WebGL2、触控热区 ≥44px）。
  - Capacitor 9 Android 工程与安全配置（`usesCleartextTraffic="false"`、`allowBackup="false"`、`networkSecurityConfig`）。
- **推迟至 Stage A2+**：外部真实评论面板、R21 WebDAV 自动同步与端到端口令加密、TTS 听读条、选题单 Dossiers、AI 研判/副驾驶、传闻观察室、网页监测源。

## 2. 验收门禁
- `pnpm verify:mobile:a1`、`pnpm build:mobile`、`npx cap sync android`、`pnpm test:e2e:mobile`
- `pnpm typecheck`、`pnpm verify:i18n`、`pnpm verify:skill-sync`、`npx --yes react-doctor@0.9.23 . --yes`
- 桌面零回归：`pnpm test`、`pnpm verify:r22`、`pnpm build`、`electron/main.ts ≤ 350`
- 宿主机无 Android SDK / JDK 17/21 时，Gradle APK 编译与真机实测如实标为 `NOT_RUN`。
