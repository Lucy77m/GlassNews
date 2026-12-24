# GlassNews 当前开发状态 · Stage R31 · v0.1.1（严格零发布）

**阶段：R31 W0 已完成，下一步 W1。** 本地 `main` 从 `942a5d2` 接续。只整理桌面前端，不加功能；只验收 Windows，不推送、不打标签、不建 Release、不编 `release/r31/` 安装器，不启动 R32。R30 完成记录见[历史索引](archive/HISTORY_R12_R27.md)和 [R30 验收](../docs/design/r30/acceptance.md)。

[简报](../docs/design/r31/brief.md) · [交接](../docs/design/r31/spec-handoff.md) · [实施](../docs/design/r31/implementation-plan.md) · [验收账本](../docs/design/r31/acceptance.md) · [ADR](../docs/adr/r31-desktop-visual-foundation.md)

| 波次 | 范围 | 当前验证 |
| --- | --- | --- |
| W0 | 入口切换、R30 归档、ADR、实窗与样式基线 | 仅文档与证据，产品代码零改动。文档、类型、四语、双构建通过；单测 1,885 过、2 条因夹具日期过期失败，W1 先修。基线见[验收账本](../docs/design/r31/acceptance.md) |
| W1 | 过期用例固定时钟；止血：快捷键保留、头版误跳、提示条、抽屉与 Esc、焦点、失败提示 | 未开始 |
| W2 | 视觉基础：桌面样式目录、未定义变量清零、基础控件、衬线标题、检查脚本 | 未开始 |
| W3 | 实时热点：两行控件、筛选面板、全宽标题、头条分级、返回保位 | 未开始 |
| W4 | 频道与 GitHub、收藏与选题单、AI 台与设置，三小波 | 未开始 |
| W5 | 弹层栈、状态与大文件拆分、方向键、日语校对 | 未开始 |
| W6 | 完整串行验收与收口 | 未开始 |

**已确认的决定（2026-12-24）：** 桌面中文大标题内置衬线字体，超出体积或启动门槛就退回；研判页演示追问只留在演示数据；“飙升”不可用的原因移入筛选面板；Linux 共用界面、不验收。

**保持不变：** SQLite **v24**，Backup **v4**，MCP **51/9/7**，266 个既有 IPC 名，默认 27/56 源。`src/mobile/`、`android/`、`src/components/liquid-glass/`、受保护的历史产物、未跟踪预览与冻结语料原样；共享样式变量的既有值不改。移动首屏 ≤819,200 B、7 权限。

**R30 带入的未关闭项：** 公网信源两轮 238/244、242/244 与原仓历史检具的 Doctor 告警为 `WARN_NOT_MET`；系统级 DPI、实体外设、实网 LAN、真实付费模型为 `NOT_RUN`。本轮不处理，也不当作已解决。
