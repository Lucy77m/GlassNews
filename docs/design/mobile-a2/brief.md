# GlassNews Mobile Stage A2 — Brief

- **分支与工作树**：`D:\GlassNews-mobile`（分支 `mobile`，基于 Mobile Stage A1 收官提交 `3530eda` 与桌面 Stage R22 基线 `dd19aa2`）
- **定位**：Zero-AI First · 100% 手机端独立 Local-First · 编辑大报阅读深水区、跨设备加密互通、合规热议、原生听读与 Android 质感打磨。
- **四大核心支柱（D1）**：
  1. **R22 合规外部真实网友评论**：抽离纯 TS 共享核心 `src/core/comments/`（12 路公开只读 + L2 聚题 + 按需 HN 反查 + L3 登录墙降级 + XSS 净化），移动端 SQLite v2 缓存（15 分钟 TTL、LRU ≤ 500），仅在精读器底部与话题详情按需点击展开，支持免 Key 评论直译，绝不后台静默拉取、绝不导出至备份或同步。
  2. **R21 WebDAV 端到端加密跨设备同步 + Android Keystore 硬件保险箱**：引入 MIT `@noble/hashes`（`scryptAsync`）+ WebCrypto `AES-GCM` 与桌面 `electron/backend/sync-crypto.ts` 实现字节级双向互解；自研零第三方依赖 `GlassNewsVaultPlugin`（`AndroidKeyStore` AES-256-GCM）保护 WebDAV 密码与同步口令；桌面独有实体经 `sync_passthrough_entities` 无损透传；桌面端通过可选参数零破坏补齐 `bookmark` / `tracking` 双向互通。
  3. **大报语音听读（原生 TTS + RSS 播客续播）**：自研 `GlassNewsTtsPlugin`（Android `TextToSpeech` + `AudioManager` 音频焦点），解析 RSS 播客附件支持 `-15s/+30s`、`0.8x–2.0x` 与断点跨端同步；全局挂载跨 Tab 不中断底部迷你听读条 `MobileAudioMiniBar.tsx` + `navigator.mediaSession`。
  4. **移动端阅读深水区 + 轻量去噪三件套 + Android 原生四件套**：R18 相似转载折叠与中性溯源标签、R20 五维信源覆盖盲点条、关键词屏蔽与 Spotlight 轻标（0 `dangerouslySetInnerHTML`）；4 Tab 独立 `scrollY` 恢复与 6 秒双向回顶胶囊、增量加载更多（每页 40）、仅看未读与批量标已读、精读器进度条/断点续读/3 色段落划线批注、图片灯箱、蜂窝省流、一键离线预缓存包；Android `ACTION_SEND` 分享接收、`FileProvider` 大文件无损导出、编辑大报矿石纸面 Adaptive Icon + `SplashScreen`、`Haptics` 轻触反馈与冷启动 Wi-Fi 优先 15 分钟防抖刷新。
- **明确边界（留给 Stage A3）**：BYOK AI 研判/副驾驶、多素材选题单（Dossiers）、独立风声观察室、网页监测源（Web Watch）、FreshRSS/Miniflux 协议同步。
