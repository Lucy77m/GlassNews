# GlassNews Mobile Stage A4 — 详细实施方案（Implementation Plan）

> 工作树与分支：`D:\GlassNews-mobile`（分支 `mobile`，严格独立于 `D:\GlassNews` 的 `main`）
> 基线：Mobile Stage A3 收官 `216b45a`（移动端 schema v3，Android 4 权限，桌面 R22 SQLite v21）
> 版本态：`0.1.1` 开发态 · **Mobile Stage A4**（严格零发布）

## 1. 目标与波次总览

Stage A4 先清零 A3 实代码中已核实的缺陷与未接线引擎，再扩张智能频道/本地规则/离线图片 LRU/播客连播与睡眠定时/局域网直传与 `.gnxfer` 迁移包/零权限头版小组件，最后以冷启瘦身、严格 CSP、React Doctor ≥ 90 与 6 权限精确预算收口 Release 流水线，并完成 18 项自动化门禁实测。

| 波次 | 主题 | 关键产出 | 状态 |
| --- | --- | --- | --- |
| **W0** | 设计账本 / 3 ADR / 脚本入口 | 3 篇设计文档 + 3 篇 ADR + `verify:mobile:a4` + `build:mobile:release` + AGENTS/CURRENT | 本轮完成 |
| W1 | A3 清债 + 12 项引擎全接线 | 图卡/选题单/确认弹层/原生媒体/阅读器微工具/传闻/搜索/生态/Watch/Copilot/WebDAV/BYOK/存储体检 | 待办 |
| W2 | 纯核心 + SQLite v4 | `smart-channel-and-rules-pure`、`lan-transfer-protocol-pure`、三驱动 v4 迁移、设置字段、留存 | 待办 |
| W3 | 移动业务引擎 + 桌面局域网直传 | 6 个新 service + sync/webdav/interop 升级 + `lan-transfer-server`/IPC/设置卡片 | 待办 |
| W4 | Android 原生层（6 权限） | BgSync JobScheduler / LAN Pinning / Widget / MainActivity 8 插件 / 预测返回 / Edge-to-Edge / JUnit | 待办 |
| W5 | 四语词典 + 全量新 UI | `mobile-a4.ts`、智能频道/规则/局域网迁移/连播队列/引导/滑动手势/灯箱、双栏独立滚动 | 待办 |
| W6 | 瘦身 / 字体 / CSP / Doctor / Release | 词典懒加载、latin woff2、`manualChunks`、CSP、拆瘦、react-doctor ≥ 90、`build-android-release.ps1` | 完成 |
| W7 | 单测 / E2E / androidTest / 设备脚本 | 8 份单测、`e2e/mobile-a4.spec.ts`、Espresso 冒烟、`verify-android-device.ps1`、自审 | 完成 |
| W8 | 18 项门禁全量实测 + 验收 | 串行留证 `artifacts/mobile-a4/` + `docs/design/mobile-a4/acceptance.md` | 待办 |

## 2. W0 交付明细（本轮）

```text
docs/design/mobile-a4/brief.md
docs/design/mobile-a4/spec-handoff.md
docs/design/mobile-a4/implementation-plan.md
docs/adr/mobile-a4-smart-channels-rules-and-bg-sync.md
docs/adr/mobile-a4-lan-transfer-and-migration-crypto.md
docs/adr/mobile-a4-performance-native-ux-and-verification.md
package.json          # 新增 verify:mobile:a4 / build:mobile:release（dependencies 0 改动）
AGENTS.md             # 第 2 节目录索引追加 A4 文档与 3 篇 ADR
plans/CURRENT.md      # 标记 Stage A4 W0 完成
```

- `verify:mobile:a4` 指向 W7 落地的 8 份单测：`mobile-a4-a3-bugfixes-and-wiring` · `mobile-a4-smart-channels-and-rules` · `mobile-a4-lan-transfer-and-migration` · `mobile-a4-storage-v4-and-offline-images` · `mobile-a4-audio-queue-and-sleep-timer` · `mobile-a4-native-6perm-and-widget` · `mobile-a4-bundle-csp-and-i18n` · `mobile-a4-desktop-lan-server`。
- `build:mobile:release` 指向 W6 落地的 `scripts/build-android-release.ps1`（构建 R8 Release APK + `.aab`，输出 SHA-256 并断言精确 6 权限与体积预算）。

## 3. W1 施工要点（A3 清债）

- 图卡：去掉 `Filesystem.writeFile` 的 `Encoding.UTF8`，多页 PNG 预览/分享，选题单复制引用/Markdown/删除/排序/批注；`MobileConfirmSheet` 替换全站 `window.confirm`；`MobileAddToDossierSheet` 接入话题/阅读器/划线工具；修复删单后 `onDeleted` 误推 `briefing`。
- 原生：`GlassNewsMediaService` 毫秒语义、`ACTION_AUDIO_BECOMING_NOISY`、`onSeekTo`、通知按钮安全分发；`audio-controller` 播完末段 `stop()`、播客 `prev/next` `-15s/+30s`、`seekTo`；`GlassNewsTtsPlugin` 改 `AUDIOFOCUS_GAIN`；`GlassNewsAppShortcutsPlugin` 对齐原子 `PENDING_ACTION` + `hasListeners` + 空安全。
- 阅读器：`readerFontFamily` / `readerLineHeight` 经 CSS 变量作用于 `MobileReaderBlocks`；页内安全 `<mark>` 查找、目录抽屉、上下篇、沉浸隐藏、BYOK 精译、入单、划线金句图卡；清理死导入。
- 其它：`MobileHotTab` 接通 `topic_rumor_state` 过滤与微标；`MobileSearchView` 四语与精确范围；`useMobileWorkspace` Outbox 回推；`MobileEcosystemCard` 账号管理与 RSS 订阅；`MobileFeedFoldersCard` / `MobileWatchesSheet`；`MobileCopilotView` 会话持久化/中止/引用跳转；WebDAV 自动同步与 412 恢复；`MobileByokCard` 测试/清除/预算；`MobileStorageHealthCard` 四语与占比条；清除裸 `<a target="_blank">`；修复 `front-page-diff-service.ts` 的 `async-await-in-loop`。

## 4. W2–W4 施工要点

- **W2**：`smart-channel-and-rules-pure.ts`（规则匹配、If-Then 求值、跨午夜静默时段、冷却、每日上限、去重键）；`lan-transfer-protocol-pure.ts`（`gnpair://` 校验、`.gnxfer` PBKDF2 + AES-256-GCM、纯 TS QR SVG）；schema v4 六表与三驱动迁移。
- **W3**：`smart-channel-service` / `automation-rules-service` / `offline-image-cache-service`（HTTPS、魔数/MIME 校验、单图 ≤3 MB、80 MB LRU、pinned 保护）/ `audio-queue-service` / `lan-transfer-client-service` / `widget-snapshot-service`；桌面 `lan-transfer-server.ts` + `lan-transfer-ipc.ts`（不动 `main.ts`）。
- **W4**：`BackgroundSyncConfigCodec` / `GlassNewsBgSyncJobService`（`JobScheduler` `setPersisted(true)`、`NETWORK_TYPE_UNMETERED`、`setRequiresBatteryNotLow(true)`、HTTPS 无重定向 + SSRF、`XmlPullParser`、合批单条通知、收件箱落盘）；`LanPinningVerifier` / `GlassNewsLanTransferPlugin`；`WidgetSnapshotCodec` / WidgetProvider / WidgetPlugin / 布局；`MainActivity` 8 插件 + 预测性返回 + Insets；Manifest 精确 6 权限；`versionCode 102`；R8 保活；四语 strings；JUnit 4。

## 5. W5–W8 施工要点

- **W5**：四语 `mobile-a4.ts`；`MobileSmartChannelsView`、`MobileRulesView`、`MobileLanTransferSheet`、`MobileAudioQueueSheet`、`MobileOnboardingModal`、`SwipeableMobileRow`（32px 边缘避让 + 3 秒撤销）、`MobilePinchLightbox`；`MobileAdaptiveShell` / `mobile.css` 双栏独立滚动 + 手机 Tab 根保活；`theme-color` 与系统栏同步；设置页新卡片。
- **W6**：`mobile-i18n-loader.ts`（首屏仅 zh-CN，其余动态 chunk）、`React.lazy` + `Suspense`、`manualChunks`；latin-only `.woff2`；严格 CSP；拆瘦 `MobileApp`（≤260）/ `MobileReaderView`（≤340）/ `MobileHotTab` / `MobileTopicDetailView`；`react-doctor ≥ 90`；`build-android-release.ps1` + `build-android-debug.ps1` 6 权限核验 + CI 更新。
- **W7**：8 份 `tests/mobile-a4-*.test.ts`（全部挂 `verify:mobile:a4`）；`e2e/mobile-a4.spec.ts`（手机/平板 × 5 纸面 × 4 语言）；`GlassNewsMobileSmokeTest.java`；`scripts/verify-android-device.ps1`（D 盘 AVD，无法运行如实退出）。
- **W8**：串行 18 项门禁，日志入 `artifacts/mobile-a4/`，撰写 `docs/design/mobile-a4/acceptance.md`，更新 `plans/CURRENT.md`，提交 W8。

## 6. 验证计划

见 `spec-handoff.md` 第 5–6 节。所有门禁如实交账；未执行项标 `NOT_RUN`，不得虚报。
