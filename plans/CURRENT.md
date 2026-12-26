# GlassNews 当前开发状态 · Stage R33 · 正文抽取 × 性能 × 冷静阅读 × 分发收口（仅桌面）

**阶段：R33 W0–W4 全部本地开发与终检已收口（严格零发布）。** R32 已完成 [`v0.1.2` 桌面版发布](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.2)（标签锁于 `feedf7b`，Android 沿用 `v0.1.1` 签名 APK）；R33 从本地 `main@8273106` 接续，仅做桌面端改进，等待用户另行决定后续或 `v0.1.3` 发版。

**两条总纪律（持续有效）：**
1. **移动端暂停冻结直至用户指令解冻**：`src/mobile/`、`android/` 全程 **0 diff**，严禁 Android Studio / Gradle / APK / 模拟器；仅用纯 Vite 的 `pnpm build:mobile` 守共享核心无 Node/Electron 导入与移动首屏 JS ≤ 819,200 B（W4 实测 `521.51 kB`）。
2. **严格零发布**：严禁 `git push`、`git tag`、GitHub Release、`release/r33/` 安装器、向 Scoop/Winget/Homebrew 上游提 PR 或激活 SignPath workflow；`v0.1.3` 发版由用户后续另行指令。各波仅做**本地 commit**。

[R33 简报](../docs/design/r33/brief.md) · [交接](../docs/design/r33/spec-handoff.md) · [计划](../docs/design/r33/implementation-plan.md) · [验收](../docs/design/r33/acceptance.md) · [ADR](../docs/adr/r33-reading-extraction-and-desktop-performance.md) · [R32 验收](../docs/design/r32/acceptance.md)

| 波次 | 范围 | 本地提交 | 当前状态 |
| --- | --- | --- | --- |
| **W0** | 立账本（5 份文档 + INDEX/AGENTS/SPEC/CURRENT）+ `artifacts/r33/w0/` 基线快照（冻结 SHA-256、chunk 明细、`8273106` 冷启动 8 次弃首次基线）+ 文档/卫生门禁 | `2974ddf` | `PASS` |
| **W1** | 正文抽取提质（预处理/配方/打分/静态 JSON）+ `customSiteSelectors` + 失败卡片与选择器弹窗 + 离线夹具单测 | `f1a05c2` | `PASS` |
| **W2** | 5 项默认性能优化 + 轻负载模式（`desktop.lowLoadMode`）+ 冷静阅读模式（`reading.calmMode`）+ 设置/命令面板入口与单测 | `a95977f` | `PASS` |
| **W3** | `sync-packaging-manifests.mjs` 与 `v0.1.2` 三份清单刷新 + `CODE_SIGNING`/`DESIGN`/`roadmap` 对齐 + 5 块日语精校 | `a317a17` | `PASS`（母语校对 `NOT_RUN`） |
| **W4** | 新增 `e2e/r33-extraction-performance-calm.spec.ts` + 修复 Doctor 3 项 W1 告警 + 全量静态/单测（324/324，2,068 passed）/双构建/Doctor（0 error·sec·a11y，桌面 6/总 13）/同机交替冷启动与包体对照/串行实窗 + 账本回填 | 本地收口提交（见 `git log`） | 核心与 R33 实窗 `PASS`；既有 `1180×760` 实窗断言在本机 150% DPI 下返回 `1180×761` 记 `WARN_NOT_MET` |

**W4 终检摘要（原始日志存本机 `artifacts/r33/w4/`，不入库）：**
- **包体与冷启动**：桌面渲染入口 JS `1,074,496 B → 619,791 B`（`-42.3%`，gzip `-39.1%`），Watchlist 移出首屏预加载；移动入口 `521.51 kB ≤ 819,200 B`。同机 ABBA 交替冷启动（`8273106` vs W4，各 8 次有效）：导航中位数 `3,085.9 ms → 3,120.2 ms`（`+34.3 ms`），首条新闻 `3,854.8 ms → 3,843.05 ms`（`-11.75 ms`）。
- **门禁与实窗**：静态/四语/MCP 51-9-7/设计变量/行数（`main.ts` 314）/红线/链接/包清单 `--check`/巡检/`audit:prod`（0 漏洞）/全量单测（`--maxWorkers=1` 324 文件 2,068 通过）/`test:perf`（3/3）/Doctor（0 error·sec·a11y，桌面 6/总 13，官方分 `NOT_RUN`）/`e2e/r33-extraction-performance-calm.spec.ts`（1/1）全部 `PASS`；全量 E2E 46/50、视觉矩阵 1/40、R7 4/5、R9、R10 均因本机 150% DPI 屏幕下 `setContentSize(1180, 760)` 1px 舍入返回 `1180×761` 如实记 `WARN_NOT_MET`（详见 [R33 验收 §8.3](../docs/design/r33/acceptance.md)）。
- **只读探针**：`probe-sources.mjs --sample-readability`（禁 `--write-lock`）实测 `240/244` 源通过（默认 `56/56`），裸 Readability 抽样 `12/48 ok`，锁表 0 改动。

**保持不变（W4 哈希与 `git diff 8273106` 复核 0 差异）：** SQLite **v24**，Backup **v4**，MCP **51/9/7**，266 个既有 IPC 名，桌面版本 `0.1.2`，默认 27/56 源、11 套默认全关源包、99 条报刊目录、12 路评论源；`src/mobile/`、`android/`、`src/components/liquid-glass/`、`src/styles/global/themes.css`、`src/styles/palette.ts`、`tests/fixtures/sources-probe.json` 与 R17/R24/R25/R26 冻结聚类语料零改动。
