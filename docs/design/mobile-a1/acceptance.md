# GlassNews Mobile Stage A1 验收报告

- **分支与基线**：`mobile` 分支（基于 Stage R22 `dd19aa2`，`v0.1.1` 开发态）
- **隔离与发布约束**：仅修改 `D:\GlassNews-mobile` 本地 `mobile` 分支；严格零 `git push` / 零 `git tag` / 零 GitHub Release；未触碰 `D:\GlassNews`；未在宿主机安装或下载任何 JDK / Android SDK。
- **架构摘要**：Capacitor 9 Android 壳 + React 19 / Vite 8 / Tailwind v4 + 零 Electron / 零 Node / 零 linkedom 纯 TS 共享核心（`src/core/`）；4-Tab 真实阅读闭环（`热点 / 频道 / 收藏 / 设置` + 全屏纯净 `ArticleBlock[]` 精读器），5 套编辑大报纸面主题（含 `charcoal-ink` 与默认关闭的 `followSystemDark`），4 语言（`zh-CN / en-US / ja-JP / ko-KR`），`[data-glass-host] === 0`，零 Mock 数据。

## 1. 波次提交账本（Wave W0–W7）

| 波次 | 提交哈希 | 交付内容 |
| --- | --- | --- |
| W0 | `c6aa316` | A1 设计文档与 2 篇 ADR、Capacitor 9 MIT 依赖、`electron-builder.yml` 排除、分支账本 |
| W1 | `e35a04b` | 纯 TS 共享核心 `src/core/`（`dom-parser.ts`、`crypto-hash.ts`、`http-fetch.ts`）与移植门禁 |
| W2 | `1b229dd` | `CapacitorHttp` 逐跳 SSRF 桥接、设备桥接、仅 dev 回环代理、异步 SQLite/IndexedDB 持久层 |
| W3 | `d414678` | 移动端同步引擎（并发 ≤4）、精读器、免费直译缓存、收藏/墓碑、OPML 2.0 & Backup v4 互通 |
| W4 | `ccb23a8` | 四语移动端词典、解除 `verify:i18n` 与 `react-doctor` 对 `src/mobile/` 的豁免、5 纸面联动与大报壳层、删除旧 M1.5 Mock |
| W5 | `ea9b0f4` | 4-Tab 业务视图、99 条信源目录、信源健康诊断、全屏纯净精读器与模块化路由（`MobileApp.tsx` 215 行） |
| W6 | `95ad8e4` | `capacitor.config.ts`、Capacitor 9 Android 工程、`AndroidManifest.xml` 与 `network_security_config.xml` 安全加固、只读探测脚本与 `workflow_dispatch` CI |
| W7 | `d180603` | 移动端 Playwright E2E 套件、W7 回归修复、全量门禁复核、初始验收报告与 `plans/CURRENT.md` 更新 |
| Fix-1 | `0d5c05b` | 审查修复 Phase 1：Backup v4 桌面互通与深度脱敏、SQLite 单事务原子写入与分块删除、原生分享/剪贴板导出、收藏/墓碑规范键对齐 |
| Fix-2 | `8cb7096` | 审查修复 Phase 2：生产包编译期彻底剥离 dev/test 代理、自定义 RSS HTTPS 强校验、精读器安全图片与回退、频道归属精确过滤、下拉刷新手势、返回键稳定与系统深色跟随、单条坏 URL 隔离与登录墙元信息补齐 |
| Fix-3 | 本次提交 | 审查修复 Phase 3：`capacitor.config.ts` 日志关闭（`loggingBehavior: 'none'`）、`vite.mobile.config.ts` 原生配置警告清理、E2E 非 HTTPS 拒绝验证、全量门禁复核与验收报告/账本收官 |

## 2. 自动化门禁验收结果

| 门禁 | 命令 | 状态 | 实测结果 |
| --- | --- | --- | --- |
| 移动单测套件 | `pnpm verify:mobile:a1` | **PASS** | 5 files / 23 tests passed（`core-portability` 3、`storage-and-retention` 5、`http-ssrf` 6、`sync-and-reader` 5、`interop` 4） |
| 移动构建与 Android 同步 | `pnpm mobile:sync` | **PASS** | `vite build` 2421 modules，`npx cap sync android` 同步 5 个插件（`sqlite` / `app` / `browser` / `share` / `status-bar`）；`dist-mobile/assets/*.js` 含 0 处 `linkedom`/`ipcRenderer`/`electron/main`/`__GN_MOBILE_TEST_FETCH_BASE__`/`__gn_test_fetch`/`__gn_dev_fetch` 泄漏 |
| 移动端 E2E（回环夹具） | `pnpm test:e2e:mobile` | **PASS** | 3/3 passed：双视口 `390×844` & `412×915` × 5 纸面主题 × 4 语言零横向溢出、0 `[data-glass-host]`、0 console/page errors；空态 → 99 源目录 → 拒绝非 HTTPS 自定义 RSS → HTTPS 自定义 RSS 回环同步 → 热点 → 精读（0 XSS）→ 双语免费直译 → 收藏 & 固定离线重载持久化 → 诊断 |
| TypeScript 类型检查 | `pnpm typecheck` | **PASS** | `tsconfig.web.json` + `tsconfig.node.json` 0 errors |
| 四语覆盖门禁 | `pnpm verify:i18n` | **PASS** | 331 个活跃文件（含 `src/mobile/`）0 处硬编码中文 UI 文案 |
| Skill 文档同步 | `pnpm verify:skill-sync` | **PASS** | `46 tools / 8 resources / 6 prompts` 同步一致 |
| React Doctor 健康度 | `npx --yes react-doctor@0.9.23 . --yes` | **PASS** | **Score 86 / 100 Great**（扫描 679 文件，0 errors / 0 security / 0 accessibility，103 warnings） |
| 桌面 R22 专项回归 | `pnpm verify:r22` | **PASS** | 7/7 files passed（70 passed, 1 skipped, 0 failed） |
| 全仓库单测零退化 | `pnpm exec vitest run --maxWorkers=4` | **PASS** | 121 passed, 3 skipped (124 files)；877 passed, 20 skipped (897 tests), 0 failed |
| 桌面端构建零退化 | `pnpm build` | **PASS** | `out/main/index.js`、`out/preload/index.cjs`、`out/renderer/`、`out/cli/glassnews.mjs` 全部构建成功 |

## 3. 安全、架构与桌面零退化自审

1. **零退化护栏**：
   - `electron/main.ts` 行数：**347 行**（≤ 350 行，`git diff dd19aa2 -- electron/main.ts` 为空，0 行增长）。
   - `src/components/liquid-glass/`：`git diff dd19aa2 -- src/components/liquid-glass` 为空，0 改动。
   - `src/mobile/MobileApp.tsx`：**223 行**（≤ 350 行）。
   - `plans/` 顶层仅保留 `SPEC.md`、`CURRENT.md` 与 `archive/` 目录。
2. **移动端安全与视觉基线**：
   - `src/mobile/` 静态扫描：0 处 `@/data/mock`、0 处 `dangerouslySetInnerHTML`、0 处 `liquid-glass`、0 处裸 hex 颜色字面量、0 处 `< 12px` 字体。
   - `android/app/src/main/AndroidManifest.xml` 已加固：`android:allowBackup="false"`、`android:usesCleartextTraffic="false"`、`android:networkSecurityConfig="@xml/network_security_config"`；权限严格仅含 `INTERNET` 与 `ACCESS_NETWORK_STATE`。
   - `capacitor.config.ts` 已锁定：`allowMixedContent: false`、`webContentsDebuggingEnabled: false`、`loggingBehavior: 'none'`、`CapacitorHttp.enabled: false`（仅通过 `src/mobile/native/http-bridge.ts` 显式逐跳 SSRF 校验调用）。
3. **W7 实测发现并修复的真实缺陷**：
   - `src/mobile/native/http-bridge.ts`：修复浏览器/WebView 中直接调用未绑定 `globalThis.fetch` 导致 `Illegal invocation` 的问题；为 dev/test 回环代理响应回填 `res.url` 为上游公网 URL，避免 `fetchResponseText` 的 `guardUrl(finalUrl)` 误拦 `127.0.0.1` 代理地址。
   - `src/mobile/mobile.css` 与 `src/mobile/native/device-bridge.ts`：消除 2 处裸 hex 字面量并统一使用主题语义 token；将 6 处 `text-[10px]`/`text-[11px]` 升级为 `text-xs`（≥ 12px 下限）。
   - `src/i18n/locales/ja-JP/mobile.ts`：区分 `mobile.settings.healthyCount` 日语文案（`{ok}/{total} 正常稼働`），通过四语差异门禁。

## 4. 明确标注 `NOT_RUN` 的环境受限项

- **Android Gradle Debug APK 本地编译（`./gradlew assembleDebug`）**：**`NOT_RUN`**
  - 只读环境探测（`pwsh.exe -NoProfile -File scripts/build-android-debug.ps1 -CheckOnly`）实测结果：`ANDROID_HOME` 未设置、`java` 未在 PATH 中且当前 `JAVA_HOME=D:\tools\jdk-25.0.5.1+2`（缺少 JDK 17/21 与 Android SDK）。依据零宿主机环境篡改原则，未自动安装任何 JDK/SDK。
  - 可复现构建入口已就绪：本地 `scripts/build-android-debug.ps1` 及手动触发 CI `.github/workflows/android-debug.yml`（`workflow_dispatch`）。
- **Android 真机 / 模拟器安装与手工交互验证**：**`NOT_RUN`**（依赖上述 APK 构建环境）。

## 5. 延后至 Stage A2+ 的明确边界

- 外部评论面板、R21 WebDAV 自动双向同步、TTS 朗读条、研究档案（Dossiers）、AI 辩论/副驾驶、辟谣室、网页监测源（Web Watch）均按 Stage A1 锁定范围延后，移动端主路径严格保持 Zero-AI First 纯净阅读体验。
