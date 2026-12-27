# R35 交接 · 契约与边界

> 基线 `main@ff74d63`。步骤见[计划](implementation-plan.md)，判定见[验收](acceptance.md)。

## 契约

- SQLite **v25**、Backup **v4**、MCP **51/9/7**、桌面版本 `0.1.2` 均不变。
- 保留全部既有 IPC 名，仅新增 1 个受控只读通道 `r35:rule-backtest`，经 `registerTrustedIpc` 注册并在独立模块挂载；`electron/main.ts ≤ 315`。
- `SettingsV1` 仅加带默认值的可选字段：`reading.interests`（≤200 条，默认空）、`reading.interestsPaused`（默认 `false`）。
- `reading.restoredTopicIds`（≤200 条，默认空，W2 追加）：用户在屏蔽清单里单独恢复的话题。只越过来源、关键词、自动化静音与「隐藏未证实」，不越过用户明确隐藏和分类移除。
- 旧 `sources.downweightedSources` 只读保留，供用户逐个确认；新操作一律写 `sources.demotedSources`。

## 依赖与许可

- 不新增 npm 包。预定义 CMap 数据取自 `pdfjs-dist`（Adobe BSD 式条款），随附许可并登记 `THIRD_PARTY_NOTICES.md`，仅桌面主进程侧使用。

## 冻结与纪律

- `src/mobile/`、`android/`、`liquid-glass/`、`themes.css`、`palette.ts`、`sources-probe.json`、R17/R24/R25/R26 语料全程 0 diff；`src/core/` 既有导出不改语义。
- 严格零发布：禁 push / tag / Release / 上游 PR，签名工作流保持 `.example`。
- 新样式入 `src/styles/desktop/`；0 新增玻璃宿主；新逻辑与面板用独立文件，守行数上限。
- 旧实窗脚本只允许已授权的两类断言更新。150% 与 100% 缩放结果分列，150% 的 1px 项仍记 `WARN_NOT_MET`。
