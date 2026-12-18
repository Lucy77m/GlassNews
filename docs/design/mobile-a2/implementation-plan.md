# GlassNews Mobile Stage A2 — 详细实施方案（Implementation Plan）

> 工作树与分支：`D:\GlassNews-mobile`（分支 `mobile`，基于 Mobile Stage A1 收官提交 `3530eda` 与桌面 Stage R22 基线 `dd19aa2`）
> 版本态：`0.1.1` 开发态 · **Mobile Stage A2**（严格零发布：严禁 `git push` / `git tag` / `gh release create`）
> 目标定位：**Zero-AI First · 100% 手机端独立 Local-First · 合规热议 × WebDAV 端到端加密互通 × 原生听读 × 阅读深水区与 Android 原生融入**

## 1. 目标与四大支柱（D1）

Mobile Stage A1 已在 `D:\GlassNews-mobile` 跑通纯 TS 共享核心（`src/core/`）、Capacitor 9 Android 壳、SQLite/IndexedDB 异步持久层（schema v1）与 4 Tab 真实阅读闭环。Stage A2 继续坚守 **Zero-AI First**、**MIT 协议防火墙**、**0 WebGL2 液态玻璃**与**零明文凭据**红线，围绕四大支柱深化移动端完整体验：

1. **R22 合规外部真实网友评论（D6）**：将桌面 `electron/backend/comments/` 完整抽入纯 TS `src/core/comments/`，在移动端提供按需展开的 12 路公开只读热议、L2 同事件聚合、HN 反查、登录墙诚实降级与免 Key 评论直译，配合 SQLite v2 评论缓存（15 分钟 TTL、LRU ≤ 500，绝不导出备份或同步）。
2. **R21 WebDAV 端到端加密双向同步 + 硬件保险箱（D3/D4）**：使用 `@noble/hashes/scrypt.js`（`scryptAsync`）+ WebCrypto `AES-GCM` 与桌面 `sync-crypto.ts` 实现字节级双向互解；Android 侧自研 `GlassNewsVaultPlugin`（`AndroidKeyStore` AES-256-GCM）安全存密；桌面独有实体经 `sync_passthrough_entities` 无损透传；桌面端通过可选参数零破坏补齐 `bookmark`/`tracking` 双向同步。
3. **大报语音听读与播客续播（D5）**：自研 Android `GlassNewsTtsPlugin`（`TextToSpeech` + `AudioManager` 音频焦点），结合 RSS 播客附件校验与断点落库同步，由全局 `MobileAudioMiniBar.tsx` + `navigator.mediaSession` 提供跨 Tab 连续听读体验。
4. **轻量去噪三件套 + 阅读手感包 + Android 原生四件套（D2/D7/D8/D9）**：落地 R18 相似转载折叠与中性溯源标签、R20 五维信源覆盖盲点条、关键词屏蔽/Spotlight 轻标；4 Tab 滚动记忆与 6s 双向回顶胶囊、每页 40 增量加载、未读筛选与批量已读、精读器进度条/断点/3 色段落划线批注、图片灯箱、蜂窝省流、离线预缓存包；Android `ACTION_SEND` 分享接收、`FileProvider` 大文件无损导出、矿石纸面 Adaptive Icon + `SplashScreen`、`Haptics` 轻触反馈、JUnit 4 单测、CI 升级与 D 盘可控工具链脚本。

## 2. 已锁定的 9 项核心设计决策（D1–D9）

| 编号 | 维度 | 锁定方案 |
| :--- | :--- | :--- |
| **D1** | 主轴定位 | Zero-AI First 四大支柱（热议 / WebDAV 同步+保险箱 / TTS+播客 / 阅读深水区+原生融入）；BYOK AI、选题单、风声观察室、网页监测源、FreshRSS/Miniflux 留给 A3 |
| **D2** | 轻量去噪三件套 | R18 相似转载折叠 + 中性溯源标签（确定性 SimHash）；R20 五维覆盖盲点条（复用 `src/lib/coverage-lens.ts`）；关键词屏蔽 + Spotlight 轻标（纯 React 文本切分，0 `dangerouslySetInnerHTML`）；不做 `report_revisions` |
| **D3** | WebDAV 端到端加密与桌面互通 | `@noble/hashes/scrypt.js` `scryptAsync(N=16384,r=8,p=1,dkLen=32,maxmem=64MiB)` + WebCrypto `AES-GCM`（12B IV + 末 16B `authTag` 精准拆合 + AAD=`glassnews-sync-v1`）；`sync_passthrough_entities` 无损透传桌面独有实体；桌面端可选参数接入 `savedArticles`/`trackings` 零破坏；自托管局域网仅 `https://` RFC1918 + `createSelfHostedMobileFetch`（`disableRedirects: true` 遇 3xx 直接报错） |
| **D4** | 硬件加密保险箱 | 自研零第三方依赖 `GlassNewsVaultPlugin.java` + `VaultCryptoCodec.java`（`AndroidKeyStore` 不可导出 AES-256-GCM + 12B IV 存 `MODE_PRIVATE` `SharedPreferences`，仅放行 `webdav-sync-secret:*` 与 `sync-passphrase:*` 白名单）；Web 预览降级纯进程内存 Map + 诚实提示，0 `localStorage` |
| **D5** | 原生 TTS + 播客 + 迷你条 | 自研 `GlassNewsTtsPlugin.java`（`TextToSpeech` + `UtteranceProgressListener` + `AudioManager` 音频焦点），Web 降级 `speechSynthesis`；播客复用 `validatePodcastAudio` 支持 `-15s/+30s`、`0.8x–2.0x` 与断点同步；全局 `MobileAudioMiniBar.tsx` + `navigator.mediaSession` |
| **D6** | R22 外部真实评论 | `src/core/comments/` 共享 12 路公开只读 + L2 聚题 + HN 反查 + 登录墙降级 + XSS 净化（`sha256Hex`/`sha1Hex` 替换 `node:crypto`）；SQLite v2 补 `sources.external_item_id`/`comment_rss_url` 与 `external_comment_cache`（15m TTL、LRU ≤ 500）；仅按需点击展开、支持免 Key 直译 |
| **D7** | 完整阅读手感包 | 4 Tab + 路由栈独立 `scrollY` 恢复 + 6s 双向回顶胶囊；每页 40 增量加载 + 仅看未读 + 批量标已读（24h 前/全部）；精读器进度条 + `reading_progress` 断点 + 段落 3 色划线/笔记/从此处听读/复制金句；图片灯箱 + 蜂窝省流 + 一键离线预缓存包（并发 ≤ 3、`pinned_offline = 1`） |
| **D8** | Android 原生四件套 | `ACTION_SEND` `text/plain` 分享接收（冷/热启动，URL 强过 `assertSafePublicUrl`）；`@capacitor/filesystem` Cache + `FileProvider` 经 `Share` 文件 URI 无损导出并清理临时文件；基于 `build/icon.svg` 定制矿石纸面 Adaptive Icon + `SplashScreen`（`#F3F4F6`）；`@capacitor/haptics` + 冷启动 Wi-Fi 优先 15 分钟防抖刷新 |
| **D9** | JUnit + CI + D 盘工具链 | `ShareUrlExtractorTest.java` + `VaultCryptoCodecTest.java`；升级 `.github/workflows/android-debug.yml`；创建 `scripts/setup-android-toolchain-d.ps1`（默认 `-CheckOnly`，仅 `-Apply` 下载至 D 盘且默认不改注册表）与升级 `scripts/build-android-debug.ps1`（PS 5.1/7 兼容、自动识别 D 盘路径与进程级缓存变量、支持 `-RunTests`） |

## 3. 分波次施工与提交计划（Wave W0–W6）

| 波次 | 核心交付 | 验证门禁 |
| :--- | :--- | :--- |
| **W0** | 5 个 MIT `dependencies`、`THIRD_PARTY_NOTICES.md`、`package.json`（`verify:mobile:a2`）、`docs/design/mobile-a2/{brief,spec-handoff,implementation-plan}.md`、2 篇 ADR、`scripts/setup-android-toolchain-d.ps1`、`scripts/build-android-debug.ps1`、`AGENTS.md` 与 `plans/CURRENT.md` | `pnpm typecheck`、`scripts/setup-android-toolchain-d.ps1 -CheckOnly`、`scripts/build-android-debug.ps1 -CheckOnly -RunTests` |
| **W1** | 抽离纯 TS 核心至 `src/core/`（`watch-net-pure`、`comments/*`、`sync-crypto-pure`、`webdav-client-pure`、`local-sync-merge-pure`、`provenance-pure`、`podcast-audio-pure`、`keyword-filter`）+ 桌面 R21 可选参数互通补齐 | `pnpm verify:r21`、`pnpm verify:r22`、`pnpm build:mobile`（0 违规）、`pnpm typecheck` |
| **W2** | 移动端存储幂等升级 **schema v1 → v2**（三驱动一致 + 留存保护 + 旧 `'read_item'` 墓碑兼容）；`createSelfHostedMobileFetch`、`vault-bridge`、`tts-bridge`、`share-target-bridge`、升级 `device-bridge` | `pnpm verify:mobile:a1`、`pnpm typecheck` |
| **W3** | `comments-service`、`webdav-sync-service`、`audio-controller`、`highlights-service`、`offline-pack-service`；升级 `sync-service` 与 `interop-service`（Backup v4 不导出密钥/口令/评论缓存） | `pnpm verify:mobile:a1`、`pnpm typecheck` |
| **W4** | 3 个零第三方依赖 Java 插件与 `MainActivity.java` 注册、`AndroidManifest.xml` 加固、矿石纸面 Adaptive Icon 与 `SplashScreen`、JUnit 4 单测、`.github/workflows/android-debug.yml` 升级、`pnpm mobile:sync` | `pnpm mobile:sync`、产物泄漏扫描、`pnpm typecheck` |
| **W5** | 四语 `mobile-a2.ts` 词典；全量移动端 UI 升级（滚动恢复/回顶胶囊、全局 `MobileAudioMiniBar`、分享接收、去噪三件套、增量加载/未读/批量已读、精读器进度/划线/灯箱/省流/热议、收藏划线分段与离线包、设置模块化卡片） | `pnpm verify:i18n`、`pnpm typecheck`、`pnpm build:mobile` |
| **W6** | 6 个 A2 单测文件（`tests/mobile-a2-*.test.ts`）+ `e2e/mobile-a2.spec.ts` + 独立安全/互通自审修复 + 全量 12 项门禁验证 + `docs/design/mobile-a2/acceptance.md` 与 `plans/CURRENT.md` 收官 | 全部 12 项门禁全绿（宿主机无 D 盘工具链时 Gradle/真机如实标 `NOT_RUN`） |

## 4. A2 专项测试矩阵（W6 落地）

`pnpm verify:mobile:a2` 固定覆盖以下 6 份单元测试：
1. `tests/mobile-a2-sync-crypto-and-merge.test.ts`：桌面 ↔ 手机 `scrypt` + AES-256-GCM 字节级双向互解、错误口令/篡改硬拒、LWW 与墓碑不可复活、`sync_passthrough_entities` 无损透传、桌面可选参数互通回归。
2. `tests/mobile-a2-comments-and-provenance.test.ts`：12 路纯 TS 评论核心、L2 聚题、XSS 纯文本净化、R18 确定性 SimHash 相似转载折叠与中性溯源标签、R20 五维覆盖盲点条与关键词屏蔽/Spotlight 切分。
3. `tests/mobile-a2-storage-v2-and-vault.test.ts`：schema v1 → v2 幂等迁移（含留存保护与 `'read_item'` 旧墓碑兼容）、评论缓存 15m TTL 与 LRU ≤ 500、Vault 键白名单与 Web 降级零 `localStorage` 写入。
4. `tests/mobile-a2-audio-and-highlights.test.ts`：播客 URL/MIME 白名单校验、听读控制器状态机与断点同步、段落 3 色划线批注与离线预缓存包并发 ≤ 3 约束。
5. `tests/mobile-a2-native-and-share.test.ts`：`createSelfHostedMobileFetch`（RFC1918 开关与遇 3xx 直接报错）、`ACTION_SEND` URL 提取与公网 SSRF 强校验、`FileProvider` 临时文件导出与清理。
6. `tests/mobile-a2-interop-and-security.test.ts`：Backup v4 扩展兼容与凭据/口令/评论缓存零导出、生产包零 dev/test 代理与零 Node/Electron/linkedom 泄漏、静态红线扫描。
