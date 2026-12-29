# GlassNews 当前开发状态 · Stage R37 · 收得进（仅桌面）

**阶段：R37 W0–W4 已完成，W5 待实施（严格零发布）。** 本地起点 `main@ff70999`（R36 已本地收口）。已发布版本仍为桌面 `v0.1.2`、Android `v0.1.1`。

**两条总纪律（持续有效）：**
1. **移动端绝对冻结**：`src/mobile/`、`android/`、`src/core/` 全程 **0 diff**，严禁 Android Studio / Gradle / APK / 模拟器；仅以 `pnpm build:mobile` 守共享核心与首屏 JS ≤ 819,200 B。
2. **严格零发布**：严禁 `git push`、`git tag`、GitHub Release、上游 PR 或激活 `.github/workflows/signpath-release.yml`（保持 `.example`）；各波仅做**本地 commit**。

[简报](../docs/design/r37/brief.md) · [交接](../docs/design/r37/spec-handoff.md) · [计划](../docs/design/r37/implementation-plan.md) · [验收](../docs/design/r37/acceptance.md) · [ADR](../docs/adr/r37-browser-clipper-and-batch-capture.md) · [R36 验收](../docs/design/r36/acceptance.md)

| 波次 | 交付 | 状态 |
| --- | --- | --- |
| W0 | 核对基线、冻结清单（372 项）与文档账本 | 已完成 |
| W1 | `glassnews://clip` 升级、本机回环桥、Token 脱敏/剥离、本地文档分页查询与 2 条 `r37:*` IPC | 已完成（16/16 定向单测，移动 521,884 B） |
| W2 | Chromium/Firefox MV3 零常驻权限伴侣扩展、纯 Node 构建与审计、四语等价 | 已完成（17/17 定向单测，移动 521,884 B） |
| W3 | 确认面板富剪藏升级（摘录/意图/RSS/快照入本地文档）与设置页引导 | 已完成（7/7 定向单测，100% 缩放隔离实窗 e2e 1/1，移动 521,884 B） |
| W4 | 受控批量导入队列（≤20、顺序可取消）与本地文档左侧栏（搜索/筛选/分页/入选题单） | 已完成（6/6 定向单测，100% 缩放隔离实窗 e2e 1/1，移动 521,884 B） |
| W5 | 真实 Chromium 扩展端到端实测、全量串行终检与账本收口 | 待实施 |

**契约** 本地桌面限定，SQLite v25、Backup v4、MCP 51/9/7、既有 IPC 名、依赖与版本不变；仅新增 `r37:clipper-bridge` 与 `r37:local-docs-query`；`main.ts` 0 行新增；移动端与共享核心、玻璃与主题、源表与冻结语料 0 diff。

**带入项** R36 100% 缩放下 R36 5/5、R9 8/8、R10 14/14、R21 40/40 全过；`verify-r7` 实网流式重排与原生 150% DPI 1px 舍入如实记 `WARN_NOT_MET`；安装包 PDF 独立进程与 CMap、Firefox 真浏览器、macOS/Linux 实窗、Doctor 官方分等保持 `NOT_RUN`。
