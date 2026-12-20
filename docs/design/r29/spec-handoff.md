# R29 · 交接契约

## 冻结边界（不可放宽）

| 项 | 约束 |
| --- | --- |
| 平台范围 | 只打磨 Windows 桌面；Linux / macOS / Android 冻结新适配；每波与终检必须 `pnpm build:mobile` 通过并守住 Android 精确 7 权限契约 |
| 发布 | 严格零发布：不 `git push`、不打 tag、不建 Release、不打包 `release/r29/` 安装器 |
| 持久层 | SQLite 目标 **v24**（W1 实施，兼容 v13–v23 幂等迁移，触发迁移前快照；W0 未实施前代码仍为 v23）；Backup 保持 v4（兼容 v1–v4），绝不导出凭据/隐私/缓存表 |
| 工具与 IPC | MCP 保持 **51 Tools / 9 Resources / 7 Prompts**（W1 将 `electron/mcp/core-service.ts` 的 `SUPPORTED_SCHEMA_VERSION` 同步为 `24`）；既有 266 个 IPC 通道名保持兼容 |
| 设置 | `SettingsV1` 仅带默认值的可选字段扩展（R29 新增 `reading.aiCircleIncludeBroadMentions?: boolean` 默认 `false`），旧 `settings.json` 与备份 v4 可读 |
| 前端与光学 | `src/components/liquid-glass/` 0 diff；同视口 `[data-glass-host] ≤ 8`、1440×900 与 1180×760 静止与非玻璃区移鼠 WebGL2 绘制 = 0；新增 CSS 全部落入 `@layer gn-components`；严禁纯黑/霓虹/发光边框 |
| 行数上限 | `electron/main.ts ≤ 350`、`electron/backend-service.ts ≤ 250`、`src/app/App.tsx ≤ 450`、`ArticleReaderPane.tsx ≤ 500`、`SourcesSection.tsx ≤ 420`、`SwarmView.tsx ≤ 380`、`MobileApp.tsx ≤ 350`、`MobileReaderView.tsx ≤ 450` |
| 移动与核心 | `src/core/`、`src/mobile/` 0 处 Node/Electron 导入；移动首屏 JS ≤ 819,200 B |
| 冻结资产 | R17 600 对 / R24 70 对 / R25 留出集哈希零变动、不偷看不打印不调参；未跟踪 `docs/assets/social-preview.miora` 原样不动；`plans/` 顶层仅 `SPEC.md` 与 `CURRENT.md` |
| React Doctor | 一律 `--no-telemetry --no-supply-chain --no-score --no-cache`；保持 `0 error / 0 security / 0 a11y` 且不新增警告（既有 40 条维护警告与 R27 26 条 P3 留后续 Stage） |

## 产品拍板

- 保门禁 80% 文档瘦身：W0 优先，`AGENTS.md ≤ 10 KB`、`plans/SPEC.md ≤ 18 KB`（目标 6–8 KB / 10–14 KB）。
- AI 圈三层：无关噪声剔除 / 硬核核心 AI（默认）/ 泛 AI 讨论（子开关可选、默认关闭）。
- 「今天要闻」跟随当前筛选条件动态重算；无真实数据时筛选置灰并提示解锁条件。
- Ollama 不做本机端口探测，保持写死免密可用；只统一模型配置页 5 环节槽位计数，并对未填密钥的云端槽位做研判前预检禁用。
- 首屏最多 1 条横幅；用户阅读 ≥2 篇新闻或切过分类/网络后自动隐身并收进顶栏入口；无历史数据展示「蓄水态引导卡」。
- 先改账本再动代码，按 W0 → W5 分波本地提交，每波先 `pnpm typecheck` 与该波定向测试通过。

## 验收口径与停止条件

- 未实测项记 `NOT_RUN`，未达标如实 `WARN_NOT_MET`，不得虚报通过。
- 遇实窗/冻结语料/移动构建/7 权限/零发布任一红线无法守住时立即停止并汇报，不放宽断言、不降标绕过。

[实施计划](implementation-plan.md) · [验收账本](acceptance.md)
