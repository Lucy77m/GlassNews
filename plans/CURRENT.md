# GlassNews 当前开发状态 · Stage R35 · 少看噪声，并且知道为什么（仅桌面）

**阶段：R35 已本地收口（严格零发布）。** 起点为本地 `main@ff74d63`（R34 收口后；R32 `v0.1.2` 桌面已发布，Android 沿用 `v0.1.1`）。

**两条总纪律（持续有效）：**
1. **移动端绝对冻结**：`src/mobile/`、`android/` 全程 **0 diff**，严禁 Android Studio / Gradle / APK / 模拟器；仅以 `pnpm build:mobile` 守共享核心与首屏 JS ≤ 819,200 B。
2. **严格零发布**：严禁 `git push`、`git tag`、GitHub Release、上游 PR 或激活 `.github/workflows/signpath-release.yml`（保持 `.example`）；各波仅做**本地 commit**。

[R35 简报](../docs/design/r35/brief.md) · [交接](../docs/design/r35/spec-handoff.md) · [计划](../docs/design/r35/implementation-plan.md) · [验收](../docs/design/r35/acceptance.md) · [ADR](../docs/adr/r35-explainable-signal.md) · [R34 验收](../docs/design/r34/acceptance.md)

| 波次 | 范围 | 当前状态 |
| --- | --- | --- |
| **W0** | 立账、冻结基线、旧断言更新、100% 缩放运行方式 | **已完成**（旧实窗 100% 缩放 52/52） |
| **W1** | 降权真实生效、中文 PDF、PDF 独立进程、日期口径、回到顶部 | **已完成** |
| **W2** | 为什么看到 / 为什么没看到 | **已完成** |
| **W3** | 规则试跑（只读） | **已完成** |
| **W4** | 想多看 / 少看与偏好管理 | **已完成** |
| **W5** | 全量终检与账本回填 | **已完成**（单测 2134 过 0 败；实窗 100% 58/58，150% `WARN_NOT_MET` 51/58） |

**契约**：SQLite v25、Backup v4、MCP 51/9/7、版本 `0.1.2` 不变；仅增 1 个只读通道 `r35:rule-backtest`；默认 27/56 源、11 源包、99 目录、12 评论源与全部冻结资产 0 改动。

**未实测**：安装包内的 PDF 独立进程与 CMap，发布 `v0.1.3` 前必须实测。下一阶段未定，待用户指令。
