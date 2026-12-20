# R29 · 文档大瘦身 × Windows 桌面体验翻身仗 × SQLite v24

本阶段只打磨 Windows 桌面版；Linux / macOS / Android 冻结新适配，但保持 `src/core/` 0 Node/Electron 导入与 `pnpm build:mobile` 通过。**严格零发布**：不 `git push`、不打 tag、不建 Release、不打包 `release/r29/` 安装器。

## 本阶段目标

1. **先省 Token（W0）**：在改业务代码前，把 `AGENTS.md`、`plans/SPEC.md` 与 `plans/CURRENT.md` 瘦身到门禁上限内，历史细节下沉归档；本阶段 25 条痛点逐条立账。
2. **数据与信号精度（W1）**：SQLite 升级 v24（`ai_circle_tier` 独立分级列 + 根治 R27 B-06 FTS 映射删除）；AI 圈三层划分、热度非线性压缩、传闻口径归一、真实体提取与「刚刚」。
3. **状态诚实与可解释（W2）**：飙升/跨平台拆解与无数据置灰、「今天要闻」动态重算、同步分阶段进度与海外失败归因、原貌错误码人话、无声线预检、AI 密钥预检与模型计数口径对齐（Ollama 不做端口探测）。
4. **减法与顺手度（W3）**：单层互斥迎新条与自然隐身、蓄水态引导卡、去黑话/去重/统一量纲、关注时间线去重与按钮文案、今日速览上下文/唯一议题计数/导出收敛、高频交互收口。
5. **设置、日语与原貌快捷键（W4）**：设置 8 分节搜索滚动定位与语言上提、右栏上下文卡与快捷键文档、`ja-JP` 布局防溢出、原貌网页快捷键转发、帮助页实时搜索与目录。
6. **全面验收（W5）**：新增 R29 E2E 并严格串行全量门禁复测，证据落盘验收账本。

## 交付入口

- [交接契约](spec-handoff.md)（冻结边界、停止条件与验收口径）
- [实施计划](implementation-plan.md)（W0 → W5 波次）
- [验收账本](acceptance.md)（W0 实测与 25 条痛点逐条签收表）
- [ADR · SQLite v24、AI 圈分级与信噪比精度](../../adr/r29-sqlite-v24-and-signal-precision.md)
- [文档索引](../../INDEX.md) · [历史归档 · R14–R24 验收样板](../../archive/stage-acceptance-r14-r24.md)
