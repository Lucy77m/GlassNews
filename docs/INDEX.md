# GlassNews 文档索引（深度设计 · 历史归档 · ADR）

**R44 桌面 0.2.0 · W0–W8 已完成，[v0.2.0](https://github.com/Lucy77m/GlassNews/releases/tag/v0.2.0) 已公开发布。** 起点 main@c03ea3f，标签指向 `35d9e91`（SQLite v25、Backup v4、MCP 51/9/7）。主 CI 6/6、三端构建 3/3、12 个附件回读一致，v0.1.0 与 v0.1.2 的资料库都能升级。Android 沿用 v0.1.1。标签不移动，后续推送与发布仍需用户放行。下文旧阶段冲突处以本轮为准。[简报](design/r44/brief.md) · [交接](design/r44/spec-handoff.md) · [计划](design/r44/implementation-plan.md) · [验收](design/r44/acceptance.md) · [ADR](adr/r44-v020-rebrand-cleanup-and-release.md)

**R43 缺陷修复与代码精修 · W0–W8 已完成并本地收口。** 起点 `main@e697c74`，仅桌面，零发布。38 项审查结论修好 36 项，收藏同步到 FreshRSS / Miniflux（20）经用户决定不做，移动出站队列（36）因冻结只登记。放开桌面主进程、现有 IPC 与 MCP 处理逻辑、v25 内数据操作、备份恢复、扩展源文件与四语文案；冻结移动、核心、玻璃库、主题与依赖。下文旧阶段冲突处以 R43 为准。[brief](design/r43/brief.md) · [spec-handoff](design/r43/spec-handoff.md) · [implementation-plan](design/r43/implementation-plan.md) · [acceptance](design/r43/acceptance.md) · [ADR](adr/r43-data-safety-and-honest-results.md)

> 由 `AGENTS.md` 瘦身迁出的完整文档导航（2026-12-21，R29 W0）。新窗口冷启动仍只先读 [AGENTS.md](../AGENTS.md)、[plans/SPEC.md](../plans/SPEC.md)、[plans/CURRENT.md](../plans/CURRENT.md)；本页按任务定向翻查。

## 总设计与产品基线

- 项目总设计（定位、方案 B 架构、路线与协议台账）→ [DESIGN.md](DESIGN.md)
- 产品需求与 `4+1` 视图交互、本地正文阅读、功能边界 → [product-spec.md](product-spec.md)
- 亮色编辑大报视觉规范、本地正文排版、`liquid-glass` 使用矩阵与 CORS/掉帧护栏 → [ui-design-system.md](ui-design-system.md)
- Electron TS 单栈架构、SQLite 契约、双网络模式与可选 BYOK 路由 → [system-architecture.md](system-architecture.md)
- 上游开源清单与 MIT 协议防火墙 → [upstream-ecosystem.md](upstream-ecosystem.md)
- 路线与门禁 → [roadmap.md](roadmap.md) · R1–R5 历史蓝图 → [realtime-news-reset-plan.md](archive/realtime-news-reset-plan.md)
- 术语表 → [GLOSSARY.md](../GLOSSARY.md) · 隐私边界 → [SECURITY.md](../SECURITY.md) · 第三方说明 → [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) · 更新记录 → [CHANGELOG.md](../CHANGELOG.md)
- 代码签名与分发准备（SignPath / macOS 未签名说明 / Scoop·Homebrew·Winget 模板）→ [CODE_SIGNING.md](CODE_SIGNING.md)
- SQLite 约定 → [node-sqlite-conventions.md](node-sqlite-conventions.md)
- Linux x64 适配与验收（已合入主线）→ [linux-release.md](linux-release.md) · [linux-parity-r2.md](archive/linux-parity-r2.md) · [linux-windows-parity.md](archive/linux-windows-parity.md) · [linux-distribution-parity.md](archive/linux-distribution-parity.md) · [linux-reading.md](archive/linux-reading.md) · [windows-parity-harness.md](archive/windows-parity-harness.md)

## 阶段设计文档与验收账本

- R16 回访 → [交接](design/r16/spec-handoff.md) · [简报](design/r16/brief.md) · [验收](design/r16/acceptance.md)
- R17 每日头版与重要变化 → [交接](design/r17/spec-handoff.md) · [简报](design/r17/brief.md) · [实施计划](design/r17/implementation-plan.md) · [验收](design/r17/acceptance.md)
- R18 信息溯源与风声观察室 → [交接](design/r18/spec-handoff.md) · [简报](design/r18/brief.md) · [实施计划](design/r18/implementation-plan.md) · [验收](design/r18/acceptance.md)
- R19 创作者与研究者工作台 → [交接](design/r19/spec-handoff.md) · [简报](design/r19/brief.md) · [实施计划](design/r19/implementation-plan.md) · [验收](design/r19/acceptance.md)
- R20 精读舱 / 听读 / 副驾驶 / 网页监测与搜索源 → [交接](design/r20/spec-handoff.md) · [简报](design/r20/brief.md) · [实施计划](design/r20/implementation-plan.md) · [验收](design/r20/acceptance.md)
- R21 生态互联 / Local-First 同步 / 大报出版自动化 / 播客整理统计 / 聚类双轨 → [交接](design/r21/spec-handoff.md) · [简报](design/r21/brief.md) · [实施计划](design/r21/implementation-plan.md) · [验收](design/r21/acceptance.md)
- R22 回顶与键盘速览流 / 源包扩容与报刊目录 / 合规外部热议 → [交接](design/r22/spec-handoff.md) · [简报](design/r22/brief.md) · [实施计划](design/r22/implementation-plan.md) · [验收](design/r22/acceptance.md)
- R23 体验收口 × 闭环打通 × 工程拆弹 → [交接](design/r23/spec-handoff.md) · [简报](design/r23/brief.md) · [实施计划](design/r23/implementation-plan.md) · [验收](design/r23/acceptance.md)
- R24 稳态自愈 × 跨语同题 × 无障碍 × 欠账清零 → [交接](design/r24/spec-handoff.md) · [简报](design/r24/brief.md) · [实施计划](design/r24/implementation-plan.md) · [验收](design/r24/acceptance.md) · [实窗回填清单](design/r24/manual-checklist.md)
- R25 Windows 桌面精修 → [交接](design/r25/spec-handoff.md) · [简报](design/r25/brief.md) · [实施计划](design/r25/implementation-plan.md) · [验收](design/r25/acceptance.md)
- R26 架构瘦身 × 信源体检 × 聚类精度调优 → [交接](design/r26/spec-handoff.md) · [简报](design/r26/brief.md) · [实施计划](design/r26/implementation-plan.md) · [验收](design/r26/acceptance.md)
- R27 彻底审阅修复 → [交接](design/r27/spec-handoff.md) · [简报](design/r27/brief.md) · [实施计划](design/r27/implementation-plan.md) · [验收](design/r27/acceptance.md)
- R28 v0.1.1 发版 → [交接](design/r28/spec-handoff.md) · [简报](design/r28/brief.md) · [实施计划](design/r28/implementation-plan.md) · [验收](design/r28/acceptance.md)
- R29 文档大瘦身 × Windows 桌面体验 × SQLite v24 → [交接](design/r29/spec-handoff.md) · [简报](design/r29/brief.md) · [实施计划](design/r29/implementation-plan.md) · [验收](design/r29/acceptance.md)
- R30 Windows 原生入口 × 个人规则 × 底座维护 → [交接](design/r30/spec-handoff.md) · [简报](design/r30/brief.md) · [实施计划](design/r30/implementation-plan.md) · [验收](design/r30/acceptance.md)
- R31 桌面前端整理 → [交接](design/r31/spec-handoff.md) · [简报](design/r31/brief.md) · [实施计划](design/r31/implementation-plan.md) · [验收](design/r31/acceptance.md)
- R32 `v0.1.2` 桌面发版收口 → [验收](design/r32/acceptance.md)
- R33 正文抽取提质 × 旧机性能瘦身 × 冷静阅读 × 分发收口（仅桌面） → [交接](design/r33/spec-handoff.md) · [简报](design/r33/brief.md) · [实施计划](design/r33/implementation-plan.md) · [验收](design/r33/acceptance.md)
- R34 多视角报道对照 × PDF/.eml 多格式精读 × 知识回流闭环（仅桌面） → [交接](design/r34/spec-handoff.md) · [简报](design/r34/brief.md) · [实施计划](design/r34/implementation-plan.md) · [验收](design/r34/acceptance.md)
- R35 少看噪声，并且知道为什么（仅桌面） → [交接](design/r35/spec-handoff.md) · [简报](design/r35/brief.md) · [实施计划](design/r35/implementation-plan.md) · [验收](design/r35/acceptance.md)
- R36 找回资料，读到原句（仅桌面） → [交接](design/r36/spec-handoff.md) · [简报](design/r36/brief.md) · [实施计划](design/r36/implementation-plan.md) · [验收](design/r36/acceptance.md)
- R37 收得进：外部网页到本机资料库采集闭环（仅桌面） → [交接](design/r37/spec-handoff.md) · [简报](design/r37/brief.md) · [实施计划](design/r37/implementation-plan.md) · [验收](design/r37/acceptance.md)
- R38 看得清：桌面阅读工具与导航精简（仅桌面） → [交接](design/r38/spec-handoff.md) · [简报](design/r38/brief.md) · [实施计划](design/r38/implementation-plan.md) · [验收](design/r38/acceptance.md)
- R39 新闻优先：留特色、去重复、排主次（仅桌面，已本地收口） → [交接](design/r39/spec-handoff.md) · [简报](design/r39/brief.md) · [实施计划](design/r39/implementation-plan.md) · [验收](design/r39/acceptance.md)
- R40 有颜色，有手感：新配色、来源字标、四个主要页面与手感（仅桌面，W0–W6 已本地收口，零发布） → [交接](design/r40/spec-handoff.md) · [简报](design/r40/brief.md) · [实施计划](design/r40/implementation-plan.md) · [验收](design/r40/acceptance.md)
- R41 瘦身、入口收拢与信源质量（仅桌面，零发布） → [交接](design/r41/spec-handoff.md) · [简报](design/r41/brief.md) · [实施计划](design/r41/implementation-plan.md) · [验收](design/r41/acceptance.md)
- R42 桌面整屋精装：精读页、GitHub、研判台、设置表单与全站细节（仅桌面，零发布） → [交接](design/r42/spec-handoff.md) · [简报](design/r42/brief.md) · [实施计划](design/r42/implementation-plan.md) · [验收](design/r42/acceptance.md)
- R43 缺陷修复与代码精修（仅桌面，零发布） → [交接](design/r43/spec-handoff.md) · [简报](design/r43/brief.md) · [实施计划](design/r43/implementation-plan.md) · [验收](design/r43/acceptance.md)

## Mobile Stage A1–A5

- A1（共享核心与存储、Capacitor Android 与安全、验收）→ [简报](design/mobile-a1/brief.md) · [交接](design/mobile-a1/spec-handoff.md) · [实施计划](design/mobile-a1/implementation-plan.md) · [ADR 共享核心与存储](adr/mobile-a1-shared-core-and-storage.md) · [ADR Capacitor Android 与安全](adr/mobile-a1-capacitor-android-and-security.md) · [验收](design/mobile-a1/acceptance.md)
- A2（WebDAV 同步与保险箱、评论听读与原生融入）→ [简报](design/mobile-a2/brief.md) · [交接](design/mobile-a2/spec-handoff.md) · [实施计划](design/mobile-a2/implementation-plan.md) · [ADR 同步与保险箱](adr/mobile-a2-sync-and-vault.md) · [ADR 评论听读与原生](adr/mobile-a2-comments-audio-and-native.md) · [验收](design/mobile-a2/acceptance.md)
- A3（BYOK/选题单与情报、生态/平板/Android 生产）→ [简报](design/mobile-a3/brief.md) · [交接](design/mobile-a3/spec-handoff.md) · [实施计划](design/mobile-a3/implementation-plan.md) · [ADR 情报与选题单](adr/mobile-a3-byok-dossiers-and-intelligence.md) · [ADR 生态与生产](adr/mobile-a3-ecosystem-tablet-and-android-production.md) · [验收](design/mobile-a3/acceptance.md)
- A4（智能频道与规则、局域网直传与迁移加密、性能与原生体验）→ [简报](design/mobile-a4/brief.md) · [交接](design/mobile-a4/spec-handoff.md) · [实施计划](design/mobile-a4/implementation-plan.md) · [ADR 智能频道与后台同步](adr/mobile-a4-smart-channels-rules-and-bg-sync.md) · [ADR 局域网直传与迁移](adr/mobile-a4-lan-transfer-and-migration-crypto.md) · [ADR 性能与验收](adr/mobile-a4-performance-native-ux-and-verification.md) · [验收](design/mobile-a4/acceptance.md)
- A5（并入准备与双端红线）→ [简报](design/mobile-a5/brief.md) · [交接](design/mobile-a5/spec-handoff.md) · [实施计划](design/mobile-a5/implementation-plan.md) · [ADR 合并与双端红线](adr/mobile-a5-merge-and-dual-platform-guardrails.md) · [验收](design/mobile-a5/acceptance.md)

## ADR 决策记录

- R11 → [备份 v4](adr/r11-backup.md) · [主题身份](adr/r11-identity.md)
- R16–R24 → [回访历史](adr/r16-observation-history.md) · [回访身份](adr/r16-progress-identity.md) · [R17 头版](adr/r17-front-page.md) · [R17 报告历史](adr/r17-report-history.md) · [R18 溯源与传闻](adr/r18-provenance-and-rumors.md) · [R18 质量门禁](adr/r18-quality-gate.md) · [R19 选题单与导出](adr/r19-dossiers-and-exports.md) · [R19 MCP Prompts 与证据绑定 AI](adr/r19-mcp-prompts-and-grounded-ai.md) · [R20 精读/听读/副驾驶](adr/r20-reader-tts-copilot.md) · [R20 网页监测与搜索源](adr/r20-web-watch-and-search-feeds.md) · [R21 生态与同步](adr/r21-ecosystem-and-local-sync.md) · [R21 出版/聚类/清债](adr/r21-briefing-clustering-and-hardening.md) · [R22 外部评论](adr/r22-external-discussions.md) · [R22 导航与源包](adr/r22-navigation-and-sources.md) · [R23 深链与采集](adr/r23-deeplink-capture-and-reading.md) · [R23 实体纠偏与拆弹](adr/r23-entity-curation-and-hardening.md) · [R24 稳定性与恢复](adr/r24-stability-and-recovery.md) · [R24 跨语聚合](adr/r24-xlingual-clustering.md) · [R24 无障碍与动效](adr/r24-a11y-and-motion.md)
- R25–R27 → [R25 窗口壳与通知](adr/r25-windows-shell-and-notifications.md) · [R25 稳定版范围](adr/r25-windows-stability-scope.md) · [R25 跨语精度](adr/r25-xlingual-precision.md) · [R26 核心合拢与瘦身](adr/r26-core-unification-and-slimming.md) · [R26 信源体检与聚类调优](adr/r26-source-health-and-clustering-tuning.md) · [R27 解析后 SSRF 与会话策略](adr/r27-dns-guard-and-session-policy.md)
- R29–R31 → [R29 SQLite v24 与信噪比判定精度](adr/r29-sqlite-v24-and-signal-precision.md) · [R30 Windows 原生入口与个人规则](adr/r30-windows-native-curation-and-hardening.md) · [R31 桌面视觉基础与移动端隔离](adr/r31-desktop-visual-foundation.md)
- R33 → [正文抽取提质与桌面性能及分发收口](adr/r33-reading-extraction-and-desktop-performance.md)
- R34 → [多视角报道对照、PDF/.eml 多格式精读与知识回流闭环](adr/r34-framing-multiformat-and-knowledge-loop.md)
- R35 → [可解释的个人信噪比](adr/r35-explainable-signal.md)
- R36 → [离线检索个人资料](adr/r36-local-library-search.md)
- R37 → [浏览器伴侣扩展与受控批量采集](adr/r37-browser-clipper-and-batch-capture.md)
- R38 → [桌面编辑界面](adr/r38-desktop-editorial-purification.md)
- R39 → [新闻优先的桌面界面](adr/r39-news-first-desktop.md)
- R40 → [桌面新配色与质感](adr/r40-desktop-papers-and-texture.md)
- R42 → [桌面整屋精装](adr/r42-desktop-whole-house-polish.md)
- R43 → [数据保护与如实反馈](adr/r43-data-safety-and-honest-results.md)

## 归档、红线与工具

- R14–R23 红线原句（逐字归档）→ [覆盖对照](redlines/COVERAGE.md) · [R14](redlines/r14.md) · [R15](redlines/r15.md) · [R16](redlines/r16.md) · [R17](redlines/r17.md) · [R18](redlines/r18.md) · [R19](redlines/r19.md) · [R20](redlines/r20.md) · [R21](redlines/r21.md) · [R22](redlines/r22.md) · [R23](redlines/r23.md)
- R14–R24 新增验收样板历史归档 → [stage-acceptance-r14-r24.md](archive/stage-acceptance-r14-r24.md)
- 阶段总归档 → [R0–R11](../plans/archive/HISTORY_R0_R11.md) · [R12–R27 / 移动 A1–A5](../plans/archive/HISTORY_R12_R27.md)
- 官方 Agent Skill 与工具参考 → [SKILL.md](../skills/glassnews-assistant/SKILL.md) · [tools-and-cli.md](../skills/glassnews-assistant/references/tools-and-cli.md)
- 独立开发工具轨 → [tooling/agents/README.md](../tooling/agents/README.md)
