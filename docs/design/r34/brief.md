# R34 简报 · 多视角报道对照 × PDF/.eml 多格式精读 × 知识回流闭环（仅桌面）

> **状态：W0 立账进行中（2026-12-27），W1–W4 待实施。** 当前进度见 [CURRENT](../../../plans/CURRENT.md)，门槛见 [SPEC](../../../plans/SPEC.md)，边界见[交接](spec-handoff.md)，步骤见[计划](implementation-plan.md)，判定见[验收](acceptance.md)，决策理由见 [ADR](../../adr/r34-framing-multiformat-and-knowledge-loop.md)。
> 基线：`main@f8a755e`（R33 纯桌面终检收口后）。桌面版本保持 `0.1.2`（R34 不改版本号发版），Android 伴侣端沿用 `v0.1.1` 签名 APK 且继续绝对冻结。

## 目标

围绕 Zero-AI First 深化 GlassNews 桌面端「看清多方分歧 → 精读多种格式 → 知识真正回流」完整闭环，无须登录、无须付费 Key 即可使用全部核心能力，AI 分歧简报与模型问答严格按需可选：

1. **支柱二（W1）· SQLite v25 与 PDF / `.eml` 多格式全功能精读**：升级 SQLite 规范至 **v25**（`v13–v24 → v25` 幂等迁移 + 升级前自动 `pre-v25` 快照，Backup 保持 v4 无损往返）；主进程桌面专属引入 `unpdf`（MIT）与 `postal-mime`（MIT-0）解析本地 PDF（≤ 20 MB，扫描无文字层诚实报错不上传云端 OCR）与 `.eml` 邮件简报（≤ 5 MB，去脚本/跟踪像素/退订页脚）；`local-doc://` 零网络直入完整 `ArticleReaderPane`（四色高亮、免 Key 直译、听读、`Ctrl+F`、目录、加入选题单）。
2. **支柱一（W2）· 多视角报道对照（Framing Lens）+ 按需 AI 分歧简报**：复用 R20 中性五维分类（`primary` / `cn_mainstream` / `cn_social` / `tech_dev` / `global_media`，严禁政治光谱标签）与 `source_provenance` 转载折叠，确定性产出阵营并排标题（外文内置免 Key `BilingualText`）、独有数字/指标/日期、独有实体/侧重词、最早可信发布时间与跨阵营时间差（`unknown` 不伪造）、未覆盖盲点；按需「AI 分歧简报」绑定 `reportModel` 并强制真实 `[S#]` 引用校验；落地于头版 `OpticalPerspectiveLens` 与顶栏 `ContrastDrawer`。
3. **支柱三（W3）· 历史记忆回流 × 每日高亮回顾 × 副驾驶 4 档范围**：Zero-AI 历史记忆回流（`ContextRecallStrip`，0 命中严格 `null` 不占位，命中展示相关高亮/选题单/本地文档）；每日高亮确定性间隔回顾（`[1, 3, 7, 14, 30]` 天阶梯，支持记住了/明天再看/不再提醒，挂于 `HighlightsTab` 顶部并在 `DailyBriefingModal` 提供可关闭轻入口）；副驾驶支持 4 档范围切换（当前上下文 / 我的知识库 / 指定选题单 / 全库热榜）及 `local_doc`/`highlight`/`dossier`/`topic` 站内引用直跳。

## 硬边界（全程不可违背）

- **移动端绝对冻结**：`src/mobile/`、`android/` 全程 **0 diff**，禁 Android Studio/Gradle/APK/模拟器；仅以纯 Vite `pnpm build:mobile` 守共享核心 0 Node/Electron/新依赖导入与首屏 JS ≤ 819,200 B。
- **严格零发布**：禁 `git push`、`git tag`、GitHub Release、`release/r34/` 安装器、上游 PR 或激活 `.github/workflows/signpath-release.yml`（保持 `.example`）；各波仅本地 commit。
- **契约与许可边界**：SQLite **v25**，Backup **v4**，MCP **51/9/7** 不增删（`SUPPORTED_SCHEMA_VERSION=25`），既有 **266 个 IPC 名**零删改，仅新增 5 个严格校验的 `r34:*` 桌面通道；仅桌面主进程引入 `unpdf`（MIT）与 `postal-mime`（MIT-0），过 `check-licenses.mjs` 与 `pnpm audit:prod`（0 漏洞）并登记 `THIRD_PARTY_NOTICES.md`。
- **冻结资产与诚实记账**：`liquid-glass/`、`themes.css`、`palette.ts`、`sources-probe.json`、R17/R24/R25/R26 冻结语料、`artifacts/r28/`、默认 27/56 源 / 11 套全关源包 / 99 目录 / 12 评论源零改动；先红后绿留首红日志于 `artifacts/r34/`（不入库）；严禁修改既有旧验收脚本，150% DPI 1px 舍入失败如实记 `WARN_NOT_MET`。
