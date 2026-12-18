# ADR · Mobile A4 — 性能瘦身、原生体验与验收策略

- **状态**：Accepted（Stage A4，`v0.1.1` 开发态，零发布）
- **日期**：2026-12-18
- **影响范围**：`src/mobile/**`、`mobile/index.html`、`vite.mobile.config.ts`、`src/i18n/**`、`android/**`、`scripts/build-android-{debug,release}.ps1`、`scripts/verify-android-device.ps1`、`e2e/mobile-a4.spec.ts`、`tests/mobile-a4-*.test.ts`。

## 背景

A3 移动端首屏 JS 约 2.11 MB，含全量四语词典与全量 `@fontsource` 字形；WebView 首屏变慢。同时需要新增后台同步、局域网直传与桌面小组件等原生能力，并在严格 6 权限下完成 Release 产物与左证验收。

## 决策

1. **冷启 JS 瘦身（首屏主包 ≤ 800 KB）**：
   - 新增 `src/mobile/i18n/mobile-i18n-loader.ts`：首屏仅静态打入 `zh-CN` 词典，切到 `en-US` / `ja-JP` / `ko-KR` 时动态 `import()` 对应 chunk 并缓存；桌面端 `src/i18n/index.ts` 同步 API 零改动。
   - 路由与二级视图全面接入 `React.lazy` + `Suspense`；`vite.mobile.config.ts` 以 `manualChunks` 合理拆分供应商与词典/视图 chunk。
2. **字体裁剪与严格 CSP**：`src/mobile/main.tsx` 只引入 `@fontsource` 的 latin `.woff2` 子集，移除 40+ 冗余 `.woff` 与非拉丁子集；`mobile/index.html` 加入严格 CSP meta（禁 `unsafe-eval`、`object-src 'none'`、严格 `connect-src` / `img-src` / `media-src`）。
3. **拆瘦与长列表性能**：`MobileApp.tsx ≤ 350`（目标 ≤ 260）、`MobileReaderView.tsx ≤ 450`（目标 ≤ 340）、`MobileHotTab.tsx ≤ 320`、`MobileTopicDetailView.tsx ≤ 320`；轻量窗口化/渐进分页与 `React.memo`；以 `react-doctor@0.9.23` 0 errors / 0 security / 0 accessibility 且 Score ≥ 90/100 为门禁（不靠抑制规则）。
4. **零权限头版桌面小组件**：原生 `AppWidgetProvider`（4×2 可缩放，矿石纸面编辑大报风格）读取 TS 经 `GlassNewsWidgetPlugin` 推送的快照（R17 头版 Top 3 要闻 + 更新时间），点击经白名单 Intent 深链跳转；零额外权限、零 WebView。
5. **Android 15–17 Edge-to-Edge 与预测性返回**：`MainActivity` 通过 `ViewCompat.setOnApplyWindowInsetsListener` 注入安全区与键盘高度 CSS 变量；`OnBackPressedCallback` 与 WebView 路由栈协同处理 Android 14+ 预测性返回（`android:enableOnBackInvokedCallback="true"`）。
6. **验收策略**：
   - 8 份 `tests/mobile-a4-*.test.ts` 挂载 `verify:mobile:a4`；`e2e/mobile-a4.spec.ts` 覆盖 `390×844` 手机与 `820×1180` 平板 × 5 纸面 × 4 语言（独立双栏滚动、Tab 保活、引导、智能频道、规则、阅读器微工具、连播、搜索、局域网迁移；0 横向溢出 / 0 `data-glass-host` / 0 XSS / 0 console·page error）。
   - 原生 `androidTest` 使用已有 Espresso/JUnit 依赖做启动冒烟、运行时 6 权限精确断言与插件/快捷方式/小组件注册断言。
   - `scripts/build-android-release.ps1` 同时产出 R8 Release APK 与 `.aab`，强制断言精确 6 权限、首屏 JS ≤ 800 KB、0 冗余 `.woff` 与 APK 体积预算，输出 SHA-256 并归档 `mapping.txt`。
   - `scripts/verify-android-device.ps1` 优先探测在线 `adb` 设备；`-TryHeadlessAvd` 仅在 D 盘（`D:\Android\Sdk`、`D:\Android\.android`）检查/拉起无头 AVD，运行 `connectedDebugAndroidTest` 与 Logcat 扫描并截图留证；虚拟化或拉取不可行时清晰说明并如实标 `NOT_RUN`，绝不写 C 盘。

## 后果

- **正面**：首屏包体显著下降、CSP 收紧、组件可维护性提升，原生能力零额外权限并具备完整自动化验收与 Release 预算门禁。
- **约束/风险**：动态词典加载存在首次切换语言的异步开销，以缓存与 `Suspense` 兜底；无头 AVD 依赖本机 WHPX/虚拟化与 D 盘镜像，不可用时不阻塞交付但必须如实记录 `NOT_RUN`。
