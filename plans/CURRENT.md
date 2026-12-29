# GlassNews 当前开发状态 · Stage R36 · 找回资料，读到原句（仅桌面）

**阶段：R36 已本地收口（W0–W5 全部完成，严格零发布）。** 本地起点 `main@0d36011`。R35 与 R36 均已本地收口，已发布的版本仍为桌面 `v0.1.2`、Android `v0.1.1`。

**两条总纪律（持续有效）：**
1. **移动端绝对冻结**：`src/mobile/`、`android/` 全程 **0 diff**，严禁 Android Studio / Gradle / APK / 模拟器；仅以 `pnpm build:mobile` 守共享核心与首屏 JS ≤ 819,200 B。
2. **严格零发布**：严禁 `git push`、`git tag`、GitHub Release、上游 PR 或激活 `.github/workflows/signpath-release.yml`（保持 `.example`）；各波仅做**本地 commit**。

[简报](../docs/design/r36/brief.md) · [交接](../docs/design/r36/spec-handoff.md) · [计划](../docs/design/r36/implementation-plan.md) · [验收](../docs/design/r36/acceptance.md) · [ADR](../docs/adr/r36-local-library-search.md) · [R35 验收](../docs/design/r35/acceptance.md)

| 波次 | 交付 | 状态 |
| --- | --- | --- |
| W0 | 核对基线、范围与竞品，建立验收账本 | 已完成 |
| W1 | 中英名字匹配、个人资料检索和原句提取 | 已完成（3,000 条中位 37.9ms） |
| W2 | Ctrl+K 我的知识库、别名开关与保存检索 | 已完成（115 项定向测试，实窗连续 5 轮通过） |
| W3 | 副驾驶与历史回流 | 已完成（204 项定向测试，副驾驶与历史回流实窗 6/6 通过） |
| W4 | 命中段落定位与旧资料直达 | 已完成（定向单测全过，三入口直达与超 200 篇实窗 6/6 + 2/2 通过） |
| W5 | 全量终检与账本回填 | 已完成（Doctor 桌面 8/总 15，369 冻结 0 diff，移动 521,516 B，R36 实窗 5/5、R9/R10/R21 40/40 全过） |

**契约** 本地桌面限定，SQLite v25、Backup v4、MCP 51/9/7、IPC 通道名、依赖与版本不变。R36 同时冻结 `src/core/` 与聚类词典。

**带入项** 100% 缩放下 R36 实窗 5/5、R9 8/8、R10 14/14、R21 视觉矩阵 40/40 全过；`verify-r7` 在实网冷启流式合入时因行序重排记 `WARN_NOT_MET`（未改旧脚本）；原生 150% DPI 下 `resizeR29(1180, 760)` 仍有 760→761 的 1px 舍入（R36 4/5 通过，1 项停在尺寸等待，记 `WARN_NOT_MET`）。安装包内的 PDF 独立进程与 CMap 尚未验证，发布前须实测。
