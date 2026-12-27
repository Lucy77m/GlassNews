# GlassNews 当前开发状态 · Stage R34 · 多视角报道对照 × PDF/.eml 精读 × 知识回流（仅桌面）

**阶段：R34 W0–W4 已本地收口（严格零发布），R35 待用户确认规划。** 起点为本地 `main@f8a755e`（R33 桌面收口后；R32 `v0.1.2` 桌面已发布，Android 沿用 `v0.1.1` 签名 APK）。

**两条总纪律（持续有效）：**
1. **移动端绝对冻结**：`src/mobile/`、`android/` 全程 **0 diff**，严禁 Android Studio / Gradle / APK / 模拟器；仅以纯 Vite `pnpm build:mobile` 守共享核心 0 Node/Electron/新依赖导入与移动首屏 JS ≤ 819,200 B。
2. **严格零发布**：严禁 `git push`、`git tag`、GitHub Release、`release/r34/` 安装器、上游 PR 或激活 `.github/workflows/signpath-release.yml`（保持 `.example`）；各波仅做**本地 commit**。

[R34 简报](../docs/design/r34/brief.md) · [交接](../docs/design/r34/spec-handoff.md) · [计划](../docs/design/r34/implementation-plan.md) · [验收](../docs/design/r34/acceptance.md) · [ADR](../docs/adr/r34-framing-multiformat-and-knowledge-loop.md) · [R33 验收](../docs/design/r33/acceptance.md)

| 波次 | 范围 | 本地提交 | 当前状态 |
| --- | --- | --- | --- |
| **W0** | 立账本（5 份文档 + INDEX/AGENTS/SPEC/CURRENT）+ `artifacts/r34/w0/` 冻结基线 SHA-256 快照 + 文档/卫生门禁 | 本地提交（见 `git log`） | `PASS` |
| **W1** | SQLite v25 幂等迁移与 `pre-v25` 快照 + Backup v4 往返 + MCP `SUPPORTED_SCHEMA_VERSION=25` + `unpdf`/`postal-mime` PDF/`.eml` 解析与 `local-doc://` 全功能精读舱 | `62e71dd` | `PASS` |
| **W2** | 五维确定性多视角对照引擎 + 按需 AI 分歧简报 + 5 个受控 `r34:*` IPC + 头版与 `ContrastDrawer` 视图 + 四语 | `ec0921f` | `PASS` |
| **W3** | Zero-AI 历史记忆回流（0 命中 `null`）+ 每日高亮间隔回顾与晨报可关闭入口 + 副驾驶 4 档范围切换与站内引用直跳 + 四语 | `39d00b3` | `PASS` |
| **W4** | `e2e/r34-framing-docs-recall.spec.ts` + 全量静态/单测（`--maxWorkers=1` + `test:perf`）/双构建/Doctor/严格串行实窗/冻结边界核对 + 账本回填 | 本地提交（见 `git log`） | `PASS`（旧实窗脚本 `WARN_NOT_MET`） |

**契约目标与不变基线：**
- **升级项**：SQLite **v25**（`v13–v24→v25` + `pre-v25` 快照）；保留既有 266 个 IPC 名零删改 + 新增 5 个受控 `r34:*` 桌面通道；MCP 51/9/7 不增删（`SUPPORTED_SCHEMA_VERSION=25`）；桌面主进程专属新增 `unpdf`（MIT）+ `postal-mime`（MIT-0）；`SettingsV1.reading.showDailyReviewInBriefing?: boolean`（默认 `true`）。
- **保持不变**：Backup **v4**，桌面版本 `0.1.2`，默认 27/56 源 / 11 套默认全关源包 / 99 条报刊目录 / 12 路评论源；`src/mobile/`、`android/`、`src/components/liquid-glass/`、`src/styles/global/themes.css`、`src/styles/palette.ts`、`tests/fixtures/sources-probe.json`、R17/R24/R25/R26 冻结聚类语料与 `artifacts/r28/` 全程 0 diff。

**收口遗留（明细见[验收第 6 节](../docs/design/r34/acceptance.md)）：**
- 旧实窗脚本有 32 项停在写死的 schema 24；R30 拖放断言仍要求已取消的只读弹窗。两者均待用户授权更新。
- 转 R35 候选：回到顶部偶停 3–7px、中文 PDF 预定义编码、PDF 主进程解析停顿、PDF 元信息日期口径。
- 不发布 `v0.1.3`；移动端继续冻结。
