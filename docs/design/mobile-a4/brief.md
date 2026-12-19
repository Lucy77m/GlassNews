# GlassNews Mobile Stage A4 — Brief

- **分支与工作树**：`D:\GlassNews-mobile`（分支 `mobile`，严格独立于 `D:\GlassNews` 的 `main`）
- **基线**：Mobile Stage A3 收官 `216b45a`（移动端 schema v3，Android 4 权限 / 5 插件，桌面 R22 SQLite v21）
- **版本与发布**：`v0.1.1` 开发态，**严格零发布**（不 `git push` / 不 `git tag` / 不建 GitHub Release，不动 `docs/assets/social-preview.miora`）
- **定位**：**A3 清债闭环 × 业务深水扩张 × 性能瘦身与生产候选版**——先逐项清零 A3 实代码中已核实的缺陷与未接线引擎，再扩张智能频道/本地规则/离线图片缓存/播客连播/局域网直传与加密迁移包/头版桌面小组件，最后以冷启瘦身、严格 CSP、React Doctor ≥ 90 与 6 权限精确预算收口 Release 流水线。

## 1. 锁定决策（D1–D8）

1. **D1 零依赖与零发布**：0 新增 npm 运行时依赖、0 新增 Gradle 运行时依赖（Android 后台调度仅用内置 API 26+ `JobScheduler`/`JobService`，不引入 `androidx.work` 以免带入 `WAKE_LOCK`）；`electron/main.ts` 严格 0 diff（桌面局域网直传 IPC 挂入 `electron/ipc/index.ts`）；`src/components/liquid-glass/` 严格 0 diff；桌面 SQLite 保持 v21、`verify:r17/r18/r20/r21/r22` 零退化。
2. **D2 Zero-AI First 不变**：保持严格 4 底部 Tab（热点 / 频道 / 收藏 / 设置），不新增第 5 个 Tab；免费阅读、智能频道、本地 If-Then 规则、离线缓存、双向同步、听读连播、局域网迁移、桌面小组件零 Key 开箱可用；BYOK 严格按需触发且密钥仅存 Android Keystore。
3. **D3 业务深水扩张**：
   - 智能频道与本地 If-Then 规则（`smart_channels` / `local_automation_rules` / `rule_match_logs`，去重键 `(rule_id, entity_key)`）；
   - 离线图片缓存（`offline_image_cache`，LRU 索引 `(pinned, last_accessed_at)`，默认配额 80 MB，固定文章图片受保护）；
   - TTS/播客混排连播队列（`audio_play_queue`）与 15/30/45/60 分钟睡眠定时器；
   - 局域网直传（临时 ECDSA P-256 自签 HTTPS + Android 证书 SHA-256 指纹精确 Pinning + 应用层 AES-256-GCM）与 `.gnxfer` 口令加密迁移包；
   - 零权限头版桌面小组件（R17 头版 Top 3 要闻 + 更新时间，点击经白名单 Intent 深链）。
4. **D4 A3 实锤 Bug 清零与全接线**：3:4 PNG 图卡二进制写入、选题单全 CRUD/排序/批注/复制引用/Markdown 导出、`MobileConfirmSheet` 替换全站 `window.confirm`、`MobileAddToDossierSheet` 接入；Android 媒体通知毫秒语义/耳机拔出暂停/`onSeekTo`、TTS 播完立即停前台服务、音频焦点 `AUDIOFOCUS_GAIN`、快捷方式原子分发；阅读器字族与行距真实生效 + 查找/目录/上下篇/沉浸/精译/入单/金句图卡；传闻过滤与微标；搜索四语与精确范围；Outbox 双向同步回推、账号管理与文件夹树、Watch 管理；副驾驶会话持久化与中止；WebDAV 自动同步与 412 恢复；BYOK 连通性测试与清除；存储体检四语与可视化。
5. **D5 纯 TS 共享核心与存储 v4**：新增 `src/core/smart-channel-and-rules-pure.ts`、`src/core/lan-transfer-protocol-pure.ts`（零 Node/Electron）；移动端 schema 幂等升级 v3 → v4，新增 6 张表并兼容 v1/v2/v3 旧库；老库升级自动置 `onboardingCompleted = true` 防打扰。
6. **D6 性能瘦身与严格 CSP**：移动端首屏只打入 `zh-CN` 词典，其余三语动态 `import()` 懒加载；全量 `@fontsource` 切为仅 latin `.woff2` 子集；路由与二级视图 `React.lazy` + `Suspense`、`manualChunks` 拆分；首屏主 chunk ≤ 800 KB；`mobile/index.html` 加严格 CSP（禁 `unsafe-eval`、`object-src 'none'`）。
7. **D7 Android 6 权限精确红线**：合并清单与最终 APK 严格精确 6 项：`INTERNET`、`ACCESS_NETWORK_STATE`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`、`RECEIVE_BOOT_COMPLETED`；严禁 `CAMERA` / `WAKE_LOCK` / `VIBRATE` / `USE_BIOMETRIC` / `USE_FINGERPRINT` / `READ_EXTERNAL_STORAGE` / `REQUEST_INSTALL_PACKAGES` / `${applicationId}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`（必要时 `tools:node="remove"`，合并清单 + `aapt2` 双重断言）。`allowBackup="false"`、`usesCleartextTraffic="false"`、`network_security_config`、`CapacitorHttp.enabled: false`、`loggingBehavior: 'none'` 绝不放宽。
8. **D8 界面体验与验收**：新增四语 `mobile-a4.ts`；平板 `≥768px` 左右两栏各自独立滚动，手机 `<768px` 推入子路由保活 Tab 根组件；手势滑动已读/收藏（3 秒撤销）、首启 2 步引导、双指缩放灯箱；React Doctor ≥ 90/100（0 errors / 0 security / 0 accessibility）；Release 流水线产出 APK + `.aab` + SHA-256 + 体积/权限预算断言；`androidTest` 真实 Espresso 冒烟与 D 盘 AVD 尝试，不可行项如实标 `NOT_RUN`。

## 2. 边界与不做

- 仅修改 `D:\GlassNews-mobile`（`mobile` 分支）；桌面端仅被动复用与最小侵入，`electron/main.ts` 0 diff。
- 不做：任何新第三方运行时依赖；绕过登录墙/风控的爬虫；GPL/AGPL 源码；黑底霓虹与纯黑；第 5 个底部 Tab；真实付费模型调用（测试全程 Mock）。
- 波次：W0（本账本/3 ADR/脚本入口/索引）→ W1（A3 清债 + 全接线）→ W2（纯核心 + schema v4）→ W3（移动引擎 + 桌面局域网直传）→ W4（Android 原生 6 权限 / BgSync / LAN Pinning / Widget / 预测返回 / Edge-to-Edge）→ W5（四语 `mobile-a4.ts` + 新 UI + 独立滚动/手势/引导）→ W6（冷启瘦身 / 字体 / React Doctor ≥90 / CSP / Release 流水线）→ W7（8 单测 + 双形态 E2E + `androidTest` + 设备验证脚本 + 自审）→ W8（18 项门禁全量实测 + 验收记录）。
