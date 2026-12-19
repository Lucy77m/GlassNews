# ADR · Mobile A3 — BYOK 可选 AI、选题单与 Zero-AI 情报（D2 / D3 / D4）

- **状态**：Accepted（Stage A3，`v0.1.1` 开发态，零发布）
- **日期**：2026-12-18
- **影响范围**：`src/core/byok-provider-pure.ts`、`src/core/report-diff-pure.ts`、`src/core/rumor-pure.ts`、`src/core/briefing-stats-pure.ts`、`src/mobile/engine/{ai-assistant-service,dossier-service,front-page-diff-service,rumor-desk-service,briefing-and-stats-service}.ts`、`src/i18n/locales/*/mobile-a3.ts`、SQLite v3 相关表。

## 背景

Stage A1/A2 已打通零配置阅读闭环并完成热议/WebDAV/TTS/原生质感。桌面 R17（真实头版与可核对差异）、R18（信息溯源与风声观察室）、R19（创作者选题单与图卡）、R21（晨报/周报与统计）为高价值情报与创作能力；R20 已有本地证据副驾驶与可选 BYOK 协议层。A3 需将上述能力按手机/平板场景安全落位，同时严守 **Zero-AI First**，绝不把基础阅读/聚合/翻译/搜索绑定到付费或 BYOK 模型。

## 决策

1. **Zero-AI 默认、BYOK 严格可选（D2）**
   - 副驾驶默认 `askMobileLocalLibrary` 本地确定性证据合成（FTS5 + 报道版本 + 溯源/传闻 + 划线摘录，`[S1]..[Sn]` 可回溯引用 + 时间诚实提示），无需任何 Key。
   - 四个 BYOK 增强仅在用户手动触发且**已配置 BYOK/Ollama** 时可用：① 证据绑定追问（`copilotTokenBudget` 默认 6000）；② 精读按需摘要 / AI 精译（与免 Key 直译并存切换）；③ R22 评论观点提炼（`[C1]..[Cn]` + 硬预算 4000 + 强制「基于真实公开评论提炼 · 非模拟推演」四语声明）；④ 话题多视角研判卡（`consensus`/`coreDivergences`/`branches72h` + 真实 `citedSourceIds` 白名单）。
   - 统一 `byok-provider-pure.ts` 承载协议层：`openai-compatible`（`Bearer`）、`anthropic`（`x-api-key` + `anthropic-version: 2023-06-01`）、`ollama`（`/api/chat` over HTTPS）；注入式 fetch（移动端走 `http-bridge`，桌面注入 net-client 路由）；`redactSecretText` 硬脱敏，错误绝不回显密钥。未配 Key 返回明确引导错误码，绝不自动调用、绝不回退内置付费模型；测试全程 Mock。
   - 不搬运桌面重型多轮 Swarm 群聊推演。
2. **跨端选题单（D3）**
   - `dossier` / `dossier_item` 升级为移动端 SQLite v3 一等表，与桌面 R21 `local-sync-merge.ts` payload **逐字段对齐**，参与 WebDAV 双向同步与 Backup v4 `data.dossiers`；`dossier_draft` 继续 `sync_passthrough_entities` 无损透传。
   - 复用 `src/lib/`：`dossier-self-check`（Zero-AI 自检）、`citation-export`（CSL-JSON/BibTeX/RIS/GB-T 7714/APA 7，严守 R17 时间诚实，未知时间不伪造年份）、`export-xhs-cards`（3:4 1080×1440、5 纸面大报图卡/划线金句 PNG，经 `FileProvider` 分享，`unverified`/`debunked` 强制风险/辟谣横幅）。不做公众号复杂排版器与思源回环直推。
3. **Zero-AI 深度情报（D4）**
   - R17 头版排序权重固定：去重覆盖 35% / 当前榜位 30% / 新鲜度 20% / 近期排名上升 15%，同分按最近有效观测与事件 ID 稳定排序；默认排除纯 `unverified` 传闻；≤3 要闻 + ≤2 可核对变化，同事件不重复占位。纯函数固化于 `report-diff-pure.ts`。
   - R15 生命周期微标 `new/surging/evergreen` 由 `report-diff-pure.ts` 统一计算；R17 `report_revisions` 仅在标题/公开导语/可信时间变化时追加，不补造历史。
   - R18 风声观察室：`rumor-pure.ts` 提供确定性 `classifySourceRumorSignal`/`classifyRumorDomain`/`resolveRumorTransition`，常驻中性免责 `RUMOR_NEUTRAL_DISCLAIMER`，本地手动覆写重算保留；热点流挂「传闻待证」角标并一键隐藏。
   - R21 晨报/周报/阅读统计由 `briefing-stats-pure.ts` 纯计算（连续阅读天数、分类/平台分布、高噪零点击源），不调用任何 AI、不新增网络外发。

## 后果

- **正面**：Zero-AI 基线零阻断；BYOK 增强边界清晰、可审计、密钥永不回显/落盘；选题单与桌面双向无损；情报能力全本地确定性，可跨端复现。
- **约束**：移动端 AI 仅单轮轻量结构化输出，不追求桌面级多轮推演；`mobile-a3.ts` 四语必须与「非模拟推演」「传闻待证」等风险文案严格等价；`byok-provider-pure.ts` 与所有 `src/core/*-pure` 必须保持零 Node/Electron 污染并过 `core-portability` 门禁。
- **迁移**：SQLite v2→v3 幂等；旧 `settings.json` 与 Backup v4 继续可读；`external_comment_cache` 绝不导出/同步。
