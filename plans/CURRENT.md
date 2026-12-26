# GlassNews 当前开发状态 · Stage R33 · 正文抽取 × 性能 × 冷静阅读 × 分发收口（仅桌面）

**阶段：R33 W0 已完成（立账 + 基线快照 + 文档/卫生门禁全绿，本地提交收口）；W1 已通过波次门禁，W2 已授权；W3–W4 未启动。** R32 已完成 [`v0.1.2` 桌面版发布](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.2)（标签锁于 `feedf7b`，Android 沿用 `v0.1.1` 签名 APK）；R33 从本地 `main@8273106` 接续，仅做桌面端改进。

**两条总纪律：**
1. **移动端暂停冻结直至用户指令解冻**：`src/mobile/`、`android/` 全程 **0 diff**，严禁 Android Studio / Gradle / APK / 模拟器；仅用纯 Vite 的 `pnpm build:mobile` 守共享核心无 Node/Electron 导入与移动首屏 JS ≤ 819,200 B。
2. **严格零发布**：严禁 `git push`、`git tag`、GitHub Release、`release/r33/` 安装器、向 Scoop/Winget/Homebrew 上游提 PR 或激活 SignPath workflow；`v0.1.3` 发版由用户后续另行指令。各波只做**本地 commit**。

[R33 简报](../docs/design/r33/brief.md) · [交接](../docs/design/r33/spec-handoff.md) · [计划](../docs/design/r33/implementation-plan.md) · [验收](../docs/design/r33/acceptance.md) · [ADR](../docs/adr/r33-reading-extraction-and-desktop-performance.md) · [R32 验收](../docs/design/r32/acceptance.md)

| 波次 | 范围 | 当前状态 |
| --- | --- | --- |
| **W0** | 立账本（5 份文档 + INDEX/AGENTS/SPEC/CURRENT）+ `artifacts/r33/w0/` 基线快照（冻结 SHA-256、chunk 明细、`8273106` 冷启动 8 次弃首次基线）+ 文档/卫生门禁 + 本地提交 | 已完成（本地提交；冷启动中位数：导航 3,379.25 ms、首条新闻 4,137.3 ms，明细见 [R33 验收](../docs/design/r33/acceptance.md)） |
| **W1** | 正文抽取提质（预处理/配方/打分/静态 JSON）+ `customSiteSelectors` + 失败卡片与选择器弹窗 + 离线夹具单测 | 已完成，61 项定向测试与双构建通过 |
| **W2** | 5 项默认性能优化 + 轻负载模式（`desktop.lowLoadMode`）+ 冷静阅读模式（`reading.calmMode`）+ 设置/命令面板入口与单测 | `NOT_RUN`（未开始，待指令；注意 `main.ts` 现 313 行，≤315 断言余量仅 2 行） |
| **W3** | `sync-packaging-manifests.mjs` 与 `v0.1.2` 三份清单刷新 + 签名/总览文档对齐 + 5 块日语精校 | `NOT_RUN`（未开始，待指令） |
| **W4** | 新增实窗 spec + 全量串行终检 + 同机前后交替冷启动/包体对照 + 账本回填收口 | `NOT_RUN`（未开始，待指令） |

**W1–W4 执行前必读提醒（来自 W0 实测）：**
- **Bash cwd 盘符**：Bash 工具默认 `process.cwd()` 为小写 `d:\GlassNews`，会触发 `trusted-sender` 盘符大小写严格比较失败（同步 IPC 返回 null 白屏）；实窗/E2E 脚本须在启动前规范为大写盘符 cwd（PowerShell `Set-Location D:\GlassNews` 后运行，或脚本内 `process.chdir` 大写盘符，详见 [R33 验收 §3.5](../docs/design/r33/acceptance.md)）。
- **路径校正**：`themes.css` 实际在 `src/styles/global/themes.css`（旧路径 `src/styles/themes.css` 不存在）；`ReadingDefaultsSection.tsx` 在 `src/components/settings/sections/reading-export/`。本机当前不存在 `docs/assets/social-preview.miora` 与 `artifacts/r28/`（均未跟踪，不新建不跟踪前者）。

**保持不变：** SQLite **v24**，Backup **v4**，MCP **51/9/7**，266 个既有 IPC 名，桌面版本 `0.1.2`，默认 27/56 源、11 套默认全关源包、99 条报刊目录、12 路评论源；`src/mobile/`、`android/`、`src/components/liquid-glass/`、`src/styles/global/themes.css`、`src/styles/palette.ts`、`tests/fixtures/sources-probe.json` 与 R17/R24/R25/R26 冻结聚类语料零改动。
