# GlassNews Mobile Stage A1 — 详细实施方案（Implementation Plan）

> 工作树与分支：`D:\GlassNews-mobile`（分支 `mobile`，基于 Stage R22 `dd19aa2`）
> 版本态：`0.1.1` 开发态 · **Mobile Stage A1**（严格零发布：严禁 `git push` / `git tag` / `gh release create`）
> 目标定位：**Zero-AI First · 100% 手机端独立 Local-First · Capacitor 9 Android 编辑大报实时热点与精读闭环**

---

## 1. 目标与背景（Goal Description）

Desktop 端已完成至 Stage R22（SQLite v21、27 纯国内 / 56 全球默认源、11 套双轨专业源包、99 条精选报刊目录、5 套出版纸面、四语词典、46 MCP Tools）。此前 `src/mobile/` 一直停留在早期 M1.5 冻结的 Mock 壳（依赖 `@/data/mock`、伪刷新按钮、旧 4 Tab `脉冲/辩论/复盘/设置`），严重违背 GlassNews 的 **Zero-AI First** 与 **真数据诚实** 红线。

本计划在独立工作树 `D:\GlassNews-mobile`（`mobile` 分支）正式解冻移动端，交付 **Mobile Stage A1**：
1. **抽离零 Electron / 零 Node 纯 TS 共享核心（`src/core/`）**：不复制任何信源适配器，让桌面端与移动端共用同一套 27 国内 / 56 全球适配器、11 套双轨可选源包、99 条精选目录、RSS 解析、Readability 正文块抽取、聚题、`domain-guard`/`url-safety`/`time-provenance` 与免 Key 免费直译引擎；桌面端同步 SQLite v21 保持零破坏。
2. **搭建移动端异步持久层与原生桥接**：Android 侧使用 `@capacitor-community/sqlite` + 显式 `CapacitorHttp.request`（不劫持 `window.fetch`、手动逐跳 SSRF 护栏、禁明文 HTTP）+ `@capacitor/browser`（Chrome Custom Tabs 安全外开原文）+ `@capacitor/status-bar` + `@capacitor/app` + `@capacitor/share`；PC 浏览器联调与 Playwright E2E 使用 IndexedDB 降级 + 仅 dev 期回环代理（生产产物零代理）。
3. **重构 4 Tab 编辑大报移动端体验**：彻底替换旧 M1.5 Mock 壳，落地 `热点 / 频道 / 收藏 / 设置` 4 Tab + 全屏纯净精读器；完整承袭 5 套出版级纸面（含 `charcoal-ink` 暖炭黑墨并联动 Android 状态栏）与 0 WebGL2 液态玻璃；第一天即全量接入四语词典（`zh-CN / en-US / ja-JP / ko-KR`），并解除 `src/mobile/` 的 `verify:i18n` 与 React Doctor 豁免。
4. **对齐未来 R21 跨端同步与 A1 本地互通**：端侧 SQLite 对齐 R17 时间诚实（`time_basis`）与 R21 实体键/删除墓碑（`mobile_sync_tombstones`），内置 14 天自动留存清理（保护收藏/追踪/离线），支持纯本地 OPML 2.0 订阅导入导出与脱敏 Backup v4 子集导入导出；预留原生安全存储抽象，严禁明文凭据写 `localStorage`/SQLite。
5. **生成 Capacitor 9 Android 原生工程与诚实验收**：完成 `capacitor.config.ts`、`android/` 原生工程配置、安全加固、可复用一键构建脚本与 GitHub Actions Debug APK 模板，跑通全部 PC 端可自动化验收与桌面 R22 全量零回归；不在宿主机越权安装 Android SDK / JDK，将 Gradle APK 编译与真机实测如实标为 `NOT_RUN`。

---

## 2. 已锁定的 8 项核心设计决策

| 编号 | 决策维度 | 已确认方案 |
| :--- | :--- | :--- |
| **D1** | 技术路线与运行形态 | **Capacitor 9 Android 壳 + 复用 React 19 / Vite 8 / Tailwind v4 前端与抽离后的纯 TS 核心**，100% 手机端独立 Local-First 运行（零桌面依赖） |
| **D2** | 共享核心与存储架构 | 抽离零 Electron / 零 Node 纯 TS 共享核心；移动端新建轻量异步存储层（Android `@capacitor-community/sqlite`，浏览器预览 IndexedDB 降级）；桌面端同步 SQLite v21 零破坏保留 |
| **D3** | Stage A1 范围与导航 | 彻底替换旧 M1.5 Mock 壳，构建 **4 Tab 真实阅读闭环**（`热点 / 频道 / 收藏 / 设置` + 全屏纯净精读 + 免 Key 直译 + 自定义 RSS + 离线收藏）；评论 / R21 WebDAV 自动同步 / TTS 听读 / AI 研判 / 选题单 / 传闻观察室推迟至 Stage A2+ |
| **D4** | 原生网络、原文与联调 | 显式 `CapacitorHttp.request` 封装 `FetchLike`（`disableRedirects: true` + 逐跳 SSRF + `usesCleartextTraffic="false"`）+「查看原文」走 `@capacitor/browser`（Android Chrome Custom Tabs，天然沙箱隔离）+ 仅 dev 期 Vite 回环代理供 PC 联调（生产包零代理） |
| **D5** | 视觉、纸面、四语与门禁 | 承袭 5 套出版纸面（默认 `studio-white` + `ivory-carbon` + `newsprint-burgundy` + `stone-pine` + 唯一夜间纸面 `charcoal-ink` 暖炭黑墨，联动系统栏）+ **移动端严格 0 WebGL2 液态玻璃** + A1 首日全量四语词典（`zh-CN/en-US/ja-JP/ko-KR`）+ 解除 `src/mobile/` 的 `verify:i18n` 与 React Doctor 豁免 |
| **D6** | 持久层、桌面互通与凭据 | 端侧 SQLite 对齐 R17 时间诚实与 R21 墓碑键 + 默认 14 天自动留存清理（保护收藏/追踪/离线）+ 本地 OPML 2.0 与脱敏 Backup v4 子集导入导出 + 原生安全存储抽象（严禁明文凭据落盘 `localStorage`/SQLite）；WebDAV 自动同步留给 A2 |
| **D7** | Android 原生工程与验证边界 | Codex 生成并加固 `capacitor.config.ts` + `android/` 原生工程并执行 `pnpm build:mobile` + `npx cap sync android` + 全套 PC 自动化测试与桌面 R22 零回归；**不越权在宿主机安装 Android SDK/JDK**，Gradle APK 编译与真机实测在验收报告如实标 `NOT_RUN`，并附一键脚本与 CI 工作流模板 |
| **D8** | 频道源池宽度 | A1 频道 Tab 在默认 27 国内 / 56 全球源 + 自定义 RSS 基础上，直接复用 R22 现成的 **11 套默认关闭双轨专业源包** 与 **99 条精选报刊目录** 一键订阅（默认开箱源池不变） |

---

## 3. 架构总览与依赖关系

```mermaid
flowchart TB
  subgraph SharedCore["共享纯 TS 核心（零 Electron / 零 Node / 零 linkedom 打包污染）"]
    HTTP["src/core/http-fetch.ts\nFetchLike / 重试 / 超时 / 字节上限 / 逐跳 SSRF"]
    HASH["src/core/crypto-hash.ts\n纯 TS SHA-1 / MD5 / SHA-256"]
    DOM["src/core/dom-parser.ts\nWebView 原生 DOMParser ↔ Node 注入 linkedom"]
    SAFE["src/core/url-safety.ts + domain-guard.ts + time-provenance.ts"]
    ADAPT["56 默认源适配器 + 11 源包 + feed-parser + clustering + article-blocks + free-translation-core"]
  end

  subgraph Desktop["桌面端 Electron（零破坏保留）"]
    ENET["electron/backend/net-client.ts\n代理双分区 session 包装"]
    EDB["electron/backend/database.ts\nnode:sqlite 同步 SQLite v21"]
    ER22["R1–R22 完整桌面主进程与渲染进程"]
  end

  subgraph MobileRuntime["移动端 Capacitor 9 Android（src/mobile/）"]
    MNET["src/mobile/native/http-bridge.ts\n显式 CapacitorHttp.request → FetchLike"]
    MDEV["src/mobile/native/device-bridge.ts\nBrowser Custom Tabs / StatusBar / BackButton / Share / SecureStorage"]
    MDB["src/mobile/storage/\nMobileDatabase 异步接口 → CapacitorSqliteDriver / IndexedDbDriver"]
    MENG["src/mobile/engine/\nSyncEngine(并发≤4) / ReaderService / LibraryService / InteropService"]
    MUI["src/mobile/views/\n4 Tab（热点 / 频道 / 收藏 / 设置）+ 全屏纯净精读器（5 纸面 · 4 语 · 0 WebGL2）"]
  end

  HTTP --> ADAPT
  HASH --> ADAPT
  DOM --> ADAPT
  SAFE --> ADAPT

  ADAPT --> ENET --> EDB --> ER22
  ADAPT --> MNET --> MENG --> MDB
  MDEV --> MUI
  MENG --> MUI
```

---

## 4. User Review Required & 硬红线清单

> [!IMPORTANT]
> **零发布与工作树隔离红线**
> - 所有修改严格限定在 `D:\GlassNews-mobile`（`mobile` 分支），**严禁**触碰 `D:\GlassNews`（`main`）目录，**严禁** `git push`、`git tag`、`gh release create`。
> - 本机无 `ANDROID_HOME` 且 `JAVA_HOME` 为 JDK 25（Capacitor 9 / AGP 9 要求 JDK 17/21 + Android SDK API 37）；**严禁** Codex 在宿主机下载或安装 JDK / Android SDK，Gradle APK 编译与真机实测须按诚实原则标为 `NOT_RUN`。
> - 工作区 `docs/assets/social-preview.miora` 若存在须保持原样；`plans/` 顶层严格仅保留 `SPEC.md` 与 `CURRENT.md` 两份文件。

> [!WARNING]
> **两个已提前查明的隐蔽技术雷区（执行时务必按本方案规避）**
> 1. **`linkedom` 不可打入移动 WebView 产物**：实测 `linkedom@0.18.15` 内部 `esm/html/canvas-element.js` 引用了 `../../commonjs/canvas.cjs`（Node 原生 addon）。只有 5 个核心文件依赖了 `linkedom`（`article-blocks.ts`、`aibase.ts`、`hupu.ts`、`anthropic.ts`、`github.ts`）。本方案通过 `src/core/dom-parser.ts` 在 WebView 中走零依赖原生 `DOMParser`，在 Node/Electron 中由入口注册 `linkedom`，**彻底消除 `canvas.cjs` 打包报错并缩减移动包体**。
> 2. **Capacitor 依赖位置与桌面 `electron-builder` 隔离**：Capacitor 官方插件必须列在 `package.json` `dependencies`（确保 CI / `cap sync` 100% 扫描到原生插件），`@capacitor/cli` 与 `@capacitor/android` 列在 `devDependencies`；同时必须在 `electron-builder.yml` 的 `files:` 中追加 `'!**/node_modules/@capacitor*/**'` 与 `'!**/node_modules/@capacitor-community/**'`，防止桌面端 `app.asar` 被 Android 原生包污染，并同步将 7 个 MIT 包登记到 `THIRD_PARTY_NOTICES.md`。

> [!CAUTION]
> **安全与质量不可退让底线**
> - 严禁全局开启 `CapacitorHttp: { enabled: true }` 劫持 `window.fetch`；严禁开启 `usesCleartextTraffic="true"` 或 `allowMixedContent: true`；严禁读取第三方浏览器/Custom Tabs Cookie 用于后台采集。
> - 严禁在 `src/mobile/` 出现任何 `dangerouslySetInnerHTML`、`@/data/mock` 导入、伪刷新按钮、空壳开关或 WebGL2 `[data-glass-host]`（移动端必须为 0）。
> - `electron/main.ts` 保持 **0 行增长**（≤350 行）；桌面端 `pnpm typecheck`、`pnpm test`、`pnpm verify:r22`、`pnpm verify:skill-sync`、`pnpm verify:i18n`、`pnpm build`、`react-doctor@0.9.23`（含已解冻的 `src/mobile/`，0 errors / 0 security / 0 accessibility / Score ≥ 85）全部必须通过。

---

## 5. 分波次实施细节（Wave W0 → W7）

### Wave W0：工作树初始化、MIT 依赖锁与 Docs-First 账本先行

**前置操作**：
- 核实 `D:\GlassNews-mobile` 当前为干净工作树且处于 `mobile` 分支；因新建 worktree 尚无 `node_modules`，先执行 `pnpm install`。

#### [MODIFY] [package.json](file:///d:/GlassNews-mobile/package.json)
- 新增 MIT 运行时依赖（`dependencies`）：
  - `@capacitor/core`: `^9.2.0`
  - `@capacitor/app`: `^9.0.2`
  - `@capacitor/browser`: `^9.0.2`
  - `@capacitor/status-bar`: `^9.0.2`
  - `@capacitor/share`: `^9.0.2`
  - `@capacitor-community/sqlite`: `^9.0.0`
- 新增 MIT 构建工具依赖（`devDependencies`）：
  - `@capacitor/cli`: `^9.2.0`
  - `@capacitor/android`: `^9.2.0`
- 如 `pnpm-workspace.yaml` 触发 `minimumReleaseAge` 策略，按既有写法做最小放行（不得放宽安全构建配置）。
- 新增脚本：
  - `"mobile:sync": "pnpm build:mobile && npx cap sync android"`
  - `"verify:mobile:a1": "vitest run tests/mobile-a1-core-portability.test.ts tests/mobile-a1-storage-and-retention.test.ts tests/mobile-a1-http-ssrf.test.ts tests/mobile-a1-sync-and-reader.test.ts tests/mobile-a1-interop.test.ts"`
  - `"test:e2e:mobile": "playwright test --config playwright.mobile.config.ts"`

#### [MODIFY] [electron-builder.yml](file:///d:/GlassNews-mobile/electron-builder.yml) & [THIRD_PARTY_NOTICES.md](file:///d:/GlassNews-mobile/THIRD_PARTY_NOTICES.md)
- `electron-builder.yml` `files:` 增加排除项，避免移动端包进入桌面端 `app.asar`：
  ```yaml
  - '!**/node_modules/@capacitor/**'
  - '!**/node_modules/@capacitor-community/**'
  ```
- `THIRD_PARTY_NOTICES.md` 登记新增 Capacitor 9 系列 MIT 依赖清单。

#### [NEW] Stage A1 设计与 ADR 文档 + [MODIFY] 现行账本（仅 `mobile` 分支）
- [NEW] `docs/design/mobile-a1/brief.md`、`docs/design/mobile-a1/spec-handoff.md`、`docs/design/mobile-a1/implementation-plan.md`
- [NEW] `docs/adr/mobile-a1-shared-core-and-storage.md`（记录零 Node/Electron 纯 TS 核心抽离、DOMParser↔linkedom 策略、Android SQLite + IndexedDB 异步双驱动、R17/R21 对齐决策）
- [NEW] `docs/adr/mobile-a1-capacitor-android-and-security.md`（记录显式 `CapacitorHttp.request` 逐跳 SSRF、禁明文 HTTP、Chrome Custom Tabs 隔离、dev-only 回环代理边界、0 WebGL2 策略）
- [MODIFY] `AGENTS.md`、`plans/SPEC.md`、`plans/CURRENT.md`（`plans/` 顶层严格保持仅 2 份文件；明确 `mobile` 分支已解冻 `src/mobile/` 进入 Mobile Stage A1，并保留全部 R1–R22 桌面硬红线）。
- Commit：`docs(mobile-a1-w0): add mobile stage a1 docs, ADRs, Capacitor 9 MIT deps and branch ledger`

---

### Wave W1：零 Electron / 零 Node 纯 TS 共享核心抽离（Zero Desktop Regression）

> **核心原则**：所有桌面现有 import 路径保持 100% 兼容（通过薄包装或 re-export），桌面全部 R1–R22 单测零修改通过；移动端通过 `src/core/` 导入，Vite 打包 `dist-mobile/` 时**零 `electron`、零 `node:*`、零 `linkedom`**。

#### [NEW] `src/core/crypto-hash.ts`
- 纯 TypeScript（零 `node:crypto`、零外部依赖）实现确定性 `sha1Hex(input: string): string`、`md5Hex(input: string): string`、`sha256Hex(input: string): string`（供 `cls.ts` 签名、文章 URL 哈希与内容去重 `contentHash` 使用）。
- 同步写单测与 Node `node:crypto` 输出做 100% 字节级一致校验。

#### [NEW] `src/core/dom-parser.ts`
- 提供运行时无关的 `parseHtmlDocument(html: string, baseUrl?: string): DocumentLike`：
  ```ts
  export type HtmlDocumentParser = (html: string, baseUrl?: string) => Document
  let registeredParser: HtmlDocumentParser | null = null

  export function registerHtmlDocumentParser(parser: HtmlDocumentParser): void {
    registeredParser = parser
  }

  export function parseHtmlDocument(html: string, baseUrl?: string): Document {
    if (registeredParser) return registeredParser(html, baseUrl)
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(html, 'text/html')
      if (baseUrl && !doc.querySelector('base')) {
        const base = doc.createElement('base')
        base.setAttribute('href', baseUrl)
        doc.head?.prepend(base)
      }
      return doc
    }
    throw new Error('HTML parser not registered for non-DOM runtime')
  }
  ```
- 在 Node / Electron 入口（`electron/backend/dom-parser-node.ts`，并在 `electron/backend/article-blocks.ts` 与 `electron/backend/sources/registry.ts` 仅当 `typeof DOMParser === 'undefined'` 或 Node 启动处惰性注册）注册 `linkedom` 的 `parseHTML`。**移动端入口绝不引入 `dom-parser-node.ts` 与 `linkedom`！**

#### [NEW] `src/core/http-fetch.ts` & [MODIFY] [electron/backend/net-client.ts](file:///d:/GlassNews-mobile/electron/backend/net-client.ts)
- 将 `net-client.ts` 中纯标准 Web/TS 部分抽至 `src/core/http-fetch.ts`：
  - `FetchLike`、`NetRequestOptions`、`NetTextResponse`、`NetHttpError`、`DEFAULT_BROWSER_UA`、`RSS_READER_UA`、`SOURCE_HEALTH_HINT`、`classifyNetError`、`sanitizeChromiumRequestHeaders`、`decodeBuffer`、`fetchResponseText`、`fetchText`、`fetchJson`。
  - 增加 **`assertSafePublicUrl(rawUrl: string): URL`**（纯 TS，复用 `url-safety.ts` 的私网/回环/云元数据/IPv6 字面量/端口校验），并支持可选 `manualRedirectGuard?: boolean`（移动端开启后以 `redirect: 'manual'` 最多追 3 跳，**每一跳**校验 `Location` 目标必须为公网 `https:`/`http:`，防 SSRF 跳转绕过）。
- `electron/backend/net-client.ts` 保留全部 Electron `session.fromPartition` 代理双分区与 `createRouteAwareFetch` / `fetchWithRouteFailover`，并 `export *` 重导出 `src/core/http-fetch.ts`，确保所有桌面调用方零改动。

#### [NEW] `src/core/article-extractor-pure.ts` & `src/core/free-translation-core.ts` & `src/core/sources-bridge.ts`
- **适配器适配**：
  - [MODIFY] [electron/backend/sources/cn/cls.ts](file:///d:/GlassNews-mobile/electron/backend/sources/cn/cls.ts)：将 `createHash('sha1'|'md5')` 改为调用 `src/core/crypto-hash.ts`（`buildClsSign` 输出字节完全不变）。
  - [MODIFY] [electron/backend/sources/cn/helpers.ts](file:///d:/GlassNews-mobile/electron/backend/sources/cn/helpers.ts)、`hf-papers.ts`、`polymarket.ts`、`reddit.ts`、`anthropic.ts`：从 `src/core/http-fetch.ts` 导入 `fetchJson` / `fetchText` / `NetHttpError` / `NetRequestOptions`（不再穿透导入 `electron`）。
  - [MODIFY] `aibase.ts`、`hupu.ts`、`anthropic.ts`、`github.ts`、`article-blocks.ts`：将 `parseHTML(html)` 切换为 `parseHtmlDocument(html, baseUrl)`（Node 环境下由 `dom-parser-node.ts` 注入 `linkedom`，桌面行为 100% 一致）。
- **正文抽取纯 TS 核**：将 [electron/backend/article-blocks.ts](file:///d:/GlassNews-mobile/electron/backend/article-blocks.ts) 的 Readability + 结构化块收集 + `article-extractor.ts` 中无 DB 依赖的 JSON-LD / `__NEXT_DATA__` / 元数据解析与 `LOGIN_WALL_HOSTS` 常量抽至 `src/core/article-extractor-pure.ts`，并由桌面原文件复用。
- **免费直译纯 TS 核**：将 [electron/free-translation.ts](file:///d:/GlassNews-mobile/electron/free-translation.ts) 中纯 `FetchLike` 驱动的 `edgeTranslateProvider` / `googleTranslateProvider` / `runFreeTranslationBatch` 抽至 `src/core/free-translation-core.ts`（默认不强绑 `getBackendFetch`，由调用方传入 `fetchImpl`），桌面 `electron/free-translation.ts` 包装默认注入 `getBackendFetch`。
- **安全工具纯导出**：确保 `url-safety.ts`、`domain-guard.ts`、`time-provenance.ts`、`feed-parser.ts`、`podcast-audio.ts`（纯校验函数）、`clustering.ts`/`clustering-features.ts`/`clustering-ontology.ts` 均可由 `src/core/index.ts` 统一零 Node 依赖导出。
- 同步更新 `tsconfig.web.json` / `tsconfig.node.json` 覆盖 `src/core/**/*.ts`。
- **关键门禁单测**：[NEW] `tests/mobile-a1-core-portability.test.ts`（断言 `src/core/**` 与 `src/mobile/**` 静态扫描 0 处 `from 'electron'`、`from 'node:`、`from 'linkedom'`；校验 `buildClsSign` 与 `node:crypto` 一致；校验 `parseHtmlDocument` + `Readability` + `feed-parser` + `clustering` 在纯浏览器 DOM 语义下行为一致）。
- Commit：`feat(mobile-a1-w1): extract zero-electron zero-node pure TS shared core for adapters, readability, clustering and translation`

---

### Wave W2：移动端原生桥接、逐跳 SSRF HTTP、Dev 回环代理与异步 SQLite/IndexedDB 持久层

#### [NEW] `src/mobile/native/http-bridge.ts`
- 检测 `Capacitor.isNativePlatform()`：
  - **Android 原生运行时**：显式调用 `CapacitorHttp.request({ url, method, headers, data, connectTimeout, readTimeout, disableRedirects: true, responseType })` 包装成标准 `FetchLike`！
    - 强制逐跳验证：`assertSafePublicUrl(url)` + `https:` 优先（内置源严禁明文 `http:`，自定义源遵循 SSRF 护栏且受 Android `usesCleartextTraffic="false"` 兜底）+ 手动跟随 301/302/303/307/308 最多 3 跳且每跳重检 SSRF。
    - 响应字节硬上限（默认 4 MB，图片代理 3 MB），超时硬上限（12s）。
    - 绝不开启全局 `CapacitorHttp` fetch patch，确保 WebView 本地资源与 Vite 正常运行。
  - **PC 浏览器 `pnpm dev:mobile` 运行时**：识别 dev-only 标识 `__GN_MOBILE_DEV_PROXY__` 时转发至同源 dev 中间件 `/__gn_dev_fetch`；静态打包在非 Capacitor 普通浏览器打开时，不假装联网，返回明确可控错误（提示在 Android App 中运行）。
  - **Playwright E2E 测试运行时**：支持测试通过受控 `window.__GN_MOBILE_TEST_FETCH_BASE__`（仅允许 `127.0.0.1` loopback）指向本地测试固件 HTTP 服务，实现 100% 确定性端到端回归。
- 提供 `fetchSafeMobileImage(rawUrl: string): Promise<string | null>`：优先由 `<img referrerPolicy="no-referrer">` 渲染，对防盗链失败图片按需经原生 `CapacitorHttp` 拉取 `blob`/base64（严格校验 `image/avif|webp|png|jpeg|gif`、≤3 MB、逐跳 SSRF）。

#### [MODIFY] [vite.mobile.config.ts](file:///d:/GlassNews-mobile/vite.mobile.config.ts)
- 在 Vite `configureServer`（**仅限 dev 服务器，绝不进入 `build` 产物**）挂载 `/__gn_dev_fetch` 中间件：
  - 严格校验请求来源为本机 loopback；
  - 严格校验目标 URL 过公网 SSRF 护栏（禁私网/回环/元数据/IPv6 字面量，仅 `https:`/`http:` 80/443，手动重定向 ≤3 跳，≤4 MB，≤12s）；
  - 剥离敏感 Cookie/Authorization 头；
  - 让开发者可在 PC Chrome 移动视口实时联调真实国内/全球热点。
- 配置 Vite `optimizeDeps` 与 `build.rollupOptions` 验证产物中绝不包含 `linkedom` / `electron` / `node:*`。

#### [NEW] `src/mobile/native/device-bridge.ts`
- `openOriginalUrl(url: string)`：校验 `http:`/`https:` 后在原生端调用 `Browser.open({ url, toolbarColor, presentationStyle: 'popover' })`（Android Chrome Custom Tabs，彻底隔离第三方 Cookie），Web 端回退 `window.open(url, '_blank', 'noopener,noreferrer')`。
- `syncMobileStatusBar(themeId: PaperThemeId)`：读取 `getPaperTheme(themeId)`，调用 `StatusBar.setStyle({ style: spec.isDark ? Style.Dark : Style.Light })` 与 `StatusBar.setBackgroundColor({ color: spec.palette.canvas })`，同时更新 `<meta name="theme-color">`。
- `registerMobileBackButton(handler: () => boolean)`：监听 `App.addListener('backButton', ...)`，按「关闭抽屉/弹窗 → 退出精读页 → 退出单源/议题详情 → 回到热点首页 → 2 秒内双击返回提示退出（`App.exitApp()`）」的栈顺序处理硬件返回键。
- `shareMobileArticle({ title, text, url })`：原生走 `Share.share(...)`，Web 端优先 `navigator.share` 否则降级复制链接并 toast。
- `MobileSecureStorage` 接口抽象：声明 `getSecret / setSecret / deleteSecret / hasSecret`，A1 阶段严禁任何密钥写入 `localStorage` 或明文 SQLite（Web 端仅内存 session-only，原生端预留 Keystore 适配点供 A2 WebDAV/BYOK 接入）。

#### [NEW] `src/mobile/storage/`（异步双驱动持久层）
- `src/mobile/storage/schema.ts`：定义移动端 SQLite **schema v1**（11 张表，字段命名与语义对齐桌面 R17 时间诚实 & R21 同步墓碑）：
  1. `mobile_schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`
  2. `sources`（含 `id, url, normalized_url, platform, region, detected_lang, title, excerpt, author_handle, published_at, source_updated_at, captured_at, time_basis, category, source_rank, heat_raw, network_tier, engagement_score, is_ai_related, ai_tags_json, culture_tags_json, source_label, content_hash, raw_payload`）
  3. `topics`（`id, headline, neutral_summary, category, tags_json, heat_index, temperature_gap_score, temperature_gap_label, is_ai_related, ai_tags_json, culture_tags_json, updated_at`）
  4. `topic_sources (topic_id TEXT, source_id TEXT, PRIMARY KEY(topic_id, source_id))`
  5. `source_adapters_state`（单源健康态：`adapter_id, enabled, network_tier, last_synced_at, last_success_at, last_error, consecutive_failures, item_count, error_kind`）
  6. `feeds`（自定义 RSS + 精选目录订阅：`id, url, title, category, enabled, last_synced_at, last_error, created_at`）
  7. `article_cache`（`url_hash, url, normalized_url, title, byline, site_name, published_at, blocks_json, plain_text, excerpt, content_source, status, error_message, fetched_at, pinned_offline`）
  8. `read_items (item_key TEXT PRIMARY KEY, read_at TEXT NOT NULL)`
  9. `bookmarks (item_key TEXT PRIMARY KEY, url TEXT NOT NULL, normalized_url TEXT NOT NULL, title TEXT NOT NULL, platform TEXT NOT NULL, topic_id TEXT, excerpt TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`
  10. `topic_trackings (topic_id TEXT PRIMARY KEY, headline TEXT NOT NULL, status TEXT NOT NULL, pinned INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL)`
  11. `mobile_sync_tombstones (entity_kind TEXT NOT NULL, entity_id TEXT NOT NULL, deleted_at TEXT NOT NULL, device_id TEXT NOT NULL, PRIMARY KEY(entity_kind, entity_id))`
  12. `translation_cache (cache_key TEXT PRIMARY KEY, target_lang TEXT NOT NULL, engine TEXT NOT NULL, translated_text TEXT NOT NULL, updated_at TEXT NOT NULL)`
  13. `mobile_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)`（存移动端设置 JSON、设备 UUID 等非敏感配置）
- `src/mobile/storage/driver.ts`：定义轻量异步 `MobileSqlDriver` / `MobileRepository` 接口。
- `src/mobile/storage/capacitor-sqlite-driver.ts`：基于 `@capacitor-community/sqlite`（`SQLiteConnection` + `createConnection('glassnews_mobile', false, 'no-encryption', 1, false)` + WAL / `PRAGMA foreign_keys = ON` + 幂等迁移）。
- `src/mobile/storage/indexeddb-driver.ts`：浏览器与 Playwright E2E 使用纯 IndexedDB 完整实现同等 `MobileRepository` 契约（含索引查询、留存清理与持久化重载，单测同时覆盖内存/Node 驱动与迁移逻辑）。
- `src/mobile/storage/retention.ts`：默认 **14 天留存策略**（可在设置 7/14/30 天调整），清理过期 `sources`、`topics`、`article_cache` 与超上限 `translation_cache`（上限 1,000 条），**严格保护**已被 `bookmarks`、`topic_trackings` 或 `pinned_offline = 1` 引用的正文与条目！
- Commit：`feat(mobile-a1-w2): add CapacitorHttp SSRF bridge, device bridges, dev loopback proxy and async SQLite/IndexedDB store`

---

### Wave W3：移动端核心业务引擎（同步、聚题、头版、精读、免费直译、互通）

#### [NEW] `src/mobile/engine/sync-service.ts`
- `syncMobileAll(options)`:
  - 根据用户 `networkMode`（默认 `'cn-direct'` = 27 默认源；显式切 `'global'` = 56 默认源）+ 已启用的可选专业源包（`enabledSourcePacks`：仅 `cn-direct` 源包在双模式生效，`global` 源包仅全局模式生效；严禁静默修改 `networkMode`）+ 已启用自定义 RSS `feeds` 组装任务列表。
  - **移动端低功耗并发上限**：默认 `concurrency = 4`（避免手机蜂窝网络拥塞与 WebView 线程卡顿），单源独立 `try/catch` 隔离容错，逐源更新 `source_adapters_state`（含 `classifyNetError` 错误类型与中文/四语提示）。
  - 所有公开热榜结果必须过 `guardRawItems()` 域名白名单校验（丢弃并计数异常外链）；时间字段必须过 `resolveReportTime()`，观察型榜单源一律记 `time_basis = 'unknown'`，绝不把采集时刻伪装成发布时间。
  - 复用 `src/core/`（来自 `clustering.ts`）做本地确定性同题聚合，刷新 `topics` 与 `topic_sources`，并触发后台异步留存清理。
  - 同步后构建确定性「今日头版概览」（Zero-AI：最多 3 条要闻，综合去重来源数 + 榜位 + 新鲜度，绝不调用任何 AI）。
- `syncSingleChannel(channelKey)`: 支持在「频道」单源页单独下拉刷新某一媒体或 RSS。

#### [NEW] `src/mobile/engine/reader-service.ts`
- `readMobileArticle(input)`:
  1. 先查 `article_cache`（24h 内或 `pinned_offline = 1` 直接命中，实现秒开与真离线精读）。
  2. 命中登录墙域名（`LOGIN_WALL_HOSTS`：微博/X/抖音等）时**绝不绕墙或伪造正文**，诚实返回结构化导语卡片 + 同事件其他有全文的关联报道列表 + Chrome Custom Tabs 原文入口。
  3. 其余公网文章经 `http-bridge` 抓取 HTML，在纯 TS `article-extractor-pure`（WebView 原生 `DOMParser` + `@mozilla/readability`）抽取 `ArticleBlock[]` 与纯文本，写入 `article_cache` 并返回。
  4. 离线或抓取失败时诚实返回已有导语与明确错误状态 + 重试按钮，绝不回退写死假正文。
- `translateArticleBlocks(blocks, targetLang, networkMode)`:
  - 复用 `src/core/free-translation-core.ts`（免 Key 多路免费直译，支持 `zh-CN / zh-TW / en / ja / ko`），按 `(engine, targetLang, sha256(text))` 读写 `translation_cache`，支持批量分片与 `AbortSignal` 取消。

#### [NEW] `src/mobile/engine/library-service.ts`
- 统一管理 `bookmarks`、`topic_trackings`、`read_items`、`pinned_offline` 与本地关键词检索（匹配 `sources.title/excerpt`、`topics.headline` 与 `article_cache.plain_text`）。
- 取消书签 / 取消追踪 / 取消已读时同步写入 `mobile_sync_tombstones(entity_kind, entity_id, deleted_at, device_id)`，确保 Stage A2 接入 R21 WebDAV 同步时删除不会复活。

#### [NEW] `src/mobile/engine/interop-service.ts`
- **OPML 2.0 导入导出**：直接复用 [src/lib/opml-tree.ts](file:///d:/GlassNews-mobile/src/lib/opml-tree.ts)（解析任意深度文件夹与扁平订阅、导出标准 OPML 2.0 XML，导入 URL 全部过 SSRF 公网校验与去重）。
- **脱敏 Backup v4 子集导入导出**：
  - 导出格式严格兼容桌面 `Backup v4` 顶层契约（`version: 4`, `source: 'glassnews-mobile'`, `exportedAt`, `data: { settings, bookmarks, trackings, feeds, readItems }`），**强制剥离任何凭据/密钥/离线正文/Cookie/翻译缓存**。
  - 导入同时兼容桌面导出的完整 Backup v4 文件（安全提取其 `feeds`、书签/追踪、脱敏外观与源包设置子集，忽略桌面专有字段与一切密钥字段）。
- Commit：`feat(mobile-a1-w3): implement mobile sync engine, clean readability reader, free translation, library and OPML/Backup-v4 interop`

---

### Wave W4：四语词典、门禁解禁、5 纸面联动与移动编辑大报壳层

#### [NEW] 四语移动端词典模块 + [MODIFY] 门禁配置
- 新增 4 个完全等价词典文件：
  - `src/i18n/locales/zh-CN/mobile.ts`
  - `src/i18n/locales/en-US/mobile.ts`
  - `src/i18n/locales/ja-JP/mobile.ts`
  - `src/i18n/locales/ko-KR/mobile.ts`
- 接入各语言 `index.ts`，确保四语键集 100% 等价、无空串、`{placeholder}` 一致、非中文无残留简体字。
- [MODIFY] [scripts/check-i18n-coverage.mjs](file:///d:/GlassNews-mobile/scripts/check-i18n-coverage.mjs)：移除 `'src/mobile/'` 豁免项，使 `pnpm verify:i18n` 强制覆盖移动端全部 UI！
- [MODIFY] [doctor.config.ts](file:///d:/GlassNews-mobile/doctor.config.ts)：移除 `'src/mobile/**'` 忽略项，使 `react-doctor@0.9.23` 强制校验移动端 React 健康度！

#### [DELETE] 旧 M1.5 Mock 残余 & [MODIFY] 移动壳层与样式
- 清理或彻底重构旧 M1.5 Mock 文件：`MobileDebateTab.tsx`、`MobileReviewTab.tsx`、`MobileQuickCaptureSheet.tsx`、`src/mobile/lib/mobile-actions.ts`（确保 `src/mobile/` 中 `0` 处 `@/data/mock`、`0` 处伪刷新）。
- [MODIFY] [src/mobile/bootstrap-platform.ts](file:///d:/GlassNews-mobile/src/mobile/bootstrap-platform.ts) & [src/mobile/main.tsx](file:///d:/GlassNews-mobile/src/mobile/main.tsx)：
  - 自动识别 `Capacitor.isNativePlatform() ? 'capacitor-android' : 'mobile-web'`，初始化 `MobileRepository` 与 `MobileSettingsStore`，同步 `html[data-paper]`、`html lang`、`--font-scale`、`dark` class（仅当 `charcoal-ink` 生效时），并调用 `syncMobileStatusBar()`。
- [MODIFY] [src/mobile/mobile.css](file:///d:/GlassNews-mobile/src/mobile/mobile.css)：
  - 全部样式严守 `@layer gn-components`；
  - 编辑大报移动端排版变量：安全区适配（`env(safe-area-inset-top/bottom)`）、触控热区 `≥ 44px`、双排/单排细线卡片、暖炭纸面对比度 `≥ 4.5:1`、0 WebGL2 宿主、无横向溢出（`overflow-x: clip`）。
- [MODIFY] [src/mobile/MobileApp.tsx](file:///d:/GlassNews-mobile/src/mobile/MobileApp.tsx)（严格 `≤ 350` 行）：
  - 承接 4 Tab 导航（`hot` / `channels` / `library` / `settings`）、栈式详情路由（`topic` / `channel` / `reader` / `directory`）、Android 硬件返回键栈、`ScrollToTop` 轻浮钮（纯 CSS 零玻璃）、离线/同步状态胶囊与 Toast。
- Commit：`feat(mobile-a1-w4): wire 4-locale mobile i18n, un-exempt i18n/react-doctor gates, 5-theme runtime and broadsheet shell`

---

### Wave W5：4 Tab 业务视图 + 全屏纯净阅读器（高质感、模块化拆分）

> 所有视图组件严守文件精简（单文件建议 `≤ 350` 行），全部文案走 `useI18n()` / `t()`，全部文本节点安全渲染（零 `dangerouslySetInnerHTML`），触控目标 `≥ 44px`，无横向溢出。

1. **Tab 1 · 热点（`src/mobile/views/MobileHotTab.tsx` + `src/mobile/views/MobileTopicDetailView.tsx`）**
   - 顶栏报头：当前网络模式徽标（纯国内 / 全球）、一键真刷新按钮（带并发进度与禁用态防重）、搜索切换按钮。
   - 非中文界面处于「纯国内直连」时，展示**可关闭的非阻塞引导条**提示一键切换「全球全源」（严禁静默修改用户网络模式）。
   - **今日头版概览卡（Zero-AI，最多 3 条）**：报头编号 `01/02/03` + 去重媒体覆盖数 + 热度/分类标签，点按直入议题详情。
   - **8 档分类横滑条**（`全部 / AI 圈 / 科技 / 财经 / 社会 / 国际 / 文化 / 体育`）+ 排序切换（`热度 / 最新 / 温差`）+ 实时热点卡片流（带已读变淡、收藏星标、R17 诚实时间——未知时不显示“报道于”）。
   - **诚实空态与容错条**：首次冷启动显示柔和骨架屏并自动拉取真实源；离线无缓存显示诚实空态 + 重试按钮；部分源失败顶部显示可展开的健康摘要（直达设置诊断）。
   - **议题详情页（`MobileTopicDetailView.tsx`）**：展示同题聚合下的全部真实来源卡片（平台徽标、标题、导语、诚实时间）、追踪议题/置顶按钮、点击任意来源进全屏精读器。

2. **Tab 2 · 频道（`src/mobile/views/MobileChannelsTab.tsx` + `MobileChannelFeedView.tsx` + `MobileDirectorySheet.tsx`）**
   - 分区报摊：
     - **当前激活内置平台**（纯国内 27 源 / 全球 56 源，按分类分组，显示最近同步条数与异常红点）；
     - **11 套可选双轨专业源包**（全部默认关闭，清晰标注 `纯国内可用` / `需全球全源`，点击即时开关并提示同步）；
     - **自定义 RSS 订阅**（输入 `https://` 地址，SSRF 校验 + 实时抓取验证后入库，支持删除）；
     - **精选报刊目录入口（99 条）** → 打开 `MobileDirectorySheet.tsx`（搜索、分类/地区筛选、能力微标、一键加入订阅）。
   - 点击任意平台/RSS → `MobileChannelFeedView.tsx`：单源时间线、单源一键刷新、全部标已读、点击条目进纯净精读。

3. **Tab 3 · 收藏（`src/mobile/views/MobileLibraryTab.tsx`）**
   - 顶部 4 段切换：`书签` / `关注议题` / `离线精读` / `已读记录`。
   - 站内快速搜索过滤、取消收藏/取消追踪/移除离线（同步写 `mobile_sync_tombstones`）、点击即读（离线缓存断网可完整打开）。

4. **Tab 4 · 设置（`src/mobile/views/MobileSettingsTab.tsx` + `MobileDiagnosticsSheet.tsx`）**
   - **网络与源包**：`纯国内直连`（默认）/ `全球全源` 切换、11 套源包快捷入口、进入「信源健康诊断」查看每源真实状态/失败次数/错误提示并支持单源重试。
   - **编辑大报外观**：5 套矿石纸面直观色块选择器（`studio-white` / `ivory-carbon` / `newsprint-burgundy` / `stone-pine` / `charcoal-ink`）+「跟随系统深浅色」开关（默认关闭）+ 4 档字号（`92% / 100% / 108% / 118%`）+ 4 语切换（`跟随系统 / 简体中文 / English / 日本語 / 한국어`）。
   - **存储与互通**：留存天数设置（7/14/30 天）、存储占用统计与手动清理（明确保护收藏与离线）、OPML 2.0 导入/导出、Backup v4 脱敏子集导入/导出（文件选择 + 文本/分享导出）。
   - **关于与隐私**：版本号、100% Local-First / 零遥测声明、开源协议说明。

5. **全屏纯净精读器（`src/mobile/views/MobileReaderView.tsx`）**
   - 结构化渲染 `ArticleBlock[]`（标题/段落/引用/列表/代码/图片，零 `dangerouslySetInnerHTML`，图片默认 `referrerPolicy="no-referrer"` + 失败兜底原生安全代理）。
   - 顶/底简洁编辑工具栏：返回、免 Key 免费直译切换（`原文 / 双语对照 / 仅译文`，选目标语言）、收藏、离线固定（`pinned_offline`）、分享（`@capacitor/share`）、「查看原文」（Chrome Custom Tabs）。
   - 登录墙来源（微博/X/抖音）诚实展示公开导语卡 + 同事件关联全文报道列表 + 原文按钮。
- Commit：`feat(mobile-a1-w5): implement 4-tab mobile views, 99-source directory, diagnostics and full-screen clean reader`

---

### Wave W6：Capacitor 9 Android 原生工程初始化、安全加固与构建模板

#### [NEW] `capacitor.config.ts`
```ts
/// <reference types="@capacitor/app" />
/// <reference types="@capacitor/status-bar" />

import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.glassnews.app.mobile',
  appName: 'GlassNews',
  webDir: 'dist-mobile',
  backgroundColor: '#F3F4F6',
  loggingBehavior: 'debug',
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
    backgroundColor: '#F3F4F6',
  },
  plugins: {
    App: {
      disableBackButtonHandler: true,
    },
    StatusBar: {
      overlaysWebView: false,
      style: 'LIGHT',
      backgroundColor: '#F3F4F6',
    },
    CapacitorHttp: {
      enabled: false,
    },
  },
}

export default config
```

#### [NEW] `android/` 原生工程与安全加固
- 执行 `pnpm build:mobile` → `npx cap add android` → `npx cap sync android`。
- 加固 `android/app/src/main/AndroidManifest.xml`：
  - `android:usesCleartextTraffic="false"`
  - `android:allowBackup="false"`
  - `android:networkSecurityConfig="@xml/network_security_config"`
  - 仅保留必要权限：`android.permission.INTERNET`、`android.permission.ACCESS_NETWORK_STATE`。
- 新增 `android/app/src/main/res/xml/network_security_config.xml`：
  ```xml
  <?xml version="1.0" encoding="utf-8"?>
  <network-security-config>
    <base-config cleartextTrafficPermitted="false">
      <trust-anchors>
        <certificates src="system" />
      </trust-anchors>
    </base-config>
  </network-security-config>
  ```
- 核对 `.gitignore` 规则，不提交 `android/.gradle/`、`android/app/build/`、`android/local.properties`、`dist-mobile/` 等构建临时目录。

#### [NEW] 可复现本地构建脚本与非发布 CI 模板
- [NEW] `scripts/build-android-debug.ps1`：只读探测 `ANDROID_HOME`/`ANDROID_SDK_ROOT` 与 JDK 17/21，缺失时给出清晰中文诊断退出（绝不自动下载安装），就绪时执行 `pnpm mobile:sync` + `./gradlew assembleDebug` 并输出 APK 路径与 SHA-256。
- [NEW] `.github/workflows/android-debug.yml`：仅 `workflow_dispatch` 手动触发（严禁自动发 Release），配置 Java 21 + Android SDK + `pnpm install` + `pnpm mobile:sync` + `./gradlew assembleDebug` 上传 artifact。
- Commit：`feat(mobile-a1-w6): scaffold Capacitor 9 Android project with cleartext-off security config and reproducible build scripts`

---

### Wave W7：全量测试、移动 E2E 视觉/交互回归、桌面零退化验收与留证

#### [NEW] 5 套移动端单元测试
1. `tests/mobile-a1-core-portability.test.ts`：静态 import 污染检查（0 `electron` / 0 `node:*` / 0 `linkedom` 在 `src/core/` & `src/mobile/`）；`cls` 签名字节一致；`DOMParser` 下 Readability + 适配器 + 聚题回归。
2. `tests/mobile-a1-http-ssrf.test.ts`：逐跳 SSRF 拦截（`127.0.0.1`、`10.x`、`169.254.169.254`、`[::1]`、`file:`、`javascript:`、302 跳转私网、超过 3 跳、超大字节限制、超时中止）。
3. `tests/mobile-a1-storage-and-retention.test.ts`：11 表建表与幂等迁移、R17 `time_basis` 保真、14 天留存清理精准保护 `bookmarks` / `topic_trackings` / `pinned_offline`、删除写 `mobile_sync_tombstones`、凭据绝不落明文。
4. `tests/mobile-a1-sync-and-reader.test.ts`：单源隔离容错（部分源失败不影响其余源落盘）、并发 ≤4 限流、11 源包双轨过滤、登录墙诚实降级、免费直译缓存命中与取消。
5. `tests/mobile-a1-interop.test.ts`：OPML 2.0 嵌套树往返、Backup v4 脱敏导出（不含密钥/正文）与导入桌面端 Backup v4 文件兼容性。

#### [NEW] 独立移动端 Playwright E2E（零干扰桌面 E2E）
- [NEW] `playwright.mobile.config.ts` & `e2e/mobile-a1.spec.ts`：
  - 启动 `vite.mobile.config.ts` 本地预览 + 确定性本地 loopback HTTP 固件服务器（零外部网络抖动）；
  - 覆盖双手机视口（`390×844` & `412×915`）× 5 套纸面（含 `charcoal-ink`）× 4 种界面语言：
    1. 诚实离线/失败空态与重试按钮（零假数据）；
    2. 真实同步链路 → 热点头版 & 8 档分类（含 AI 圈）→ 议题详情（验证未知时间不出现“报道于”）；
    3. 全屏纯净精读器 → 免 Key 直译双语切换 → 收藏与离线固定 → 刷新页面验证持久恢复；
    4. 频道报摊 → 99 条精选目录筛选一键订阅 + 自定义 RSS + 11 套源包切换；
    5. 设置页 → 5 纸面切换（`data-paper` & 对比度）+ 四语切换 + 信源健康诊断 + OPML/Backup v4 导出；
    6. 硬断言：全流程 `0` 控制台/页面报错、`0` 横向溢出、`document.querySelectorAll('[data-glass-host]').length === 0`、无 `dangerouslySetInnerHTML`。

#### [NEW] `docs/design/mobile-a1/acceptance.md` & [MODIFY] `plans/CURRENT.md`
- 如实记录所有实测命令、测试计数、React Doctor 分数、构建产物信息、自审修复记录；
- 将 **Android Gradle APK 编译** 与 **Android 真机/模拟器实测** 显式标记为 **`NOT_RUN`**（说明原因为宿主机未配置 `ANDROID_HOME` 与 JDK 17/21），并列出你在装好 SDK/JDK 后一键出包的精确命令。
- Commit：`chore(mobile-a1-w7): add mobile unit/e2e suites, verify desktop R22 zero-regression and write stage a1 acceptance report`

---

## 6. 验收计划（Verification Plan）

### Automated Verification（Codex 必须逐项执行并全绿）
1. **移动端专项单测**：`pnpm verify:mobile:a1`
2. **移动端构建与原生同步**：`pnpm build:mobile` → `npx cap sync android`（确认 `dist-mobile/` 与 `android/app/src/main/assets/public/` 同步成功，且产物无 `linkedom`/`electron`/`node:` 残留）
3. **移动端 Playwright E2E（双视口 + 5 纸面 + 4 语）**：`pnpm test:e2e:mobile`
4. **类型与四语静态门禁（已覆盖 `src/mobile/`）**：`pnpm typecheck` && `pnpm verify:i18n`
5. **React Doctor 健康门禁（已覆盖 `src/mobile/`）**：`npx --yes react-doctor@0.9.23 . --yes`（0 errors / 0 security / 0 accessibility / Score ≥ 85/100）
6. **桌面端全量零回归**：`pnpm test`、`pnpm verify:r22`、`pnpm verify:skill-sync`、`pnpm build`
7. **结构与仓库卫生核查**：
   - `electron/main.ts` 行数 `≤ 350`（0 增长）；
   - `plans/` 顶层严格仅 `SPEC.md` 与 `CURRENT.md`；
   - `src/mobile/` 中 `0` 处 `@/data/mock`、`0` 处 `dangerouslySetInnerHTML`、`0` 处 `liquid-glass`；
   - `git status` 干净、仅本地 `mobile` 分支按波次提交，严格零 `git push` / 零 `git tag` / 零 Release。

### Manual Verification / `NOT_RUN`（需 Android SDK + JDK 17/21 环境后由用户执行）
1. 配置 JDK 17 或 21 与 Android SDK（API 37）后运行 `pwsh.exe -NoProfile -File scripts/build-android-debug.ps1` 生成 `app-debug.apk`；
2. 真机或模拟器安装 APK，实测国内直连 27 源首次冷启动拉取、蜂窝/Wi-Fi 切换、Readability 纯净精读、Chrome Custom Tabs 查看原文返回、硬件返回键栈、`charcoal-ink` 暖炭纸面与 Android 状态栏联动、飞行模式离线精读与重启持久化。
