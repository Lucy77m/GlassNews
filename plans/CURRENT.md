# GlassNews 当前开发状态 · Stage R29 · v0.1.1（严格零发布）

## 当前目标和入口

**当前目标和入口：Stage R29（文档瘦身、Windows 体验与 SQLite v24）本地验收收口。** 只打磨 Windows 桌面，Linux / macOS / Android 冻结新适配（仅保证 `src/core/` 0 Node/Electron 导入与 `pnpm build:mobile` 通过、Android 7 权限不破）。严格零发布：不 `git push`、不打 tag、不建 Release、不打包 `release/r29/` 安装器。R28 的 v0.1.1 发布属历史记录，不构成 R29 的发布授权。

R29 从本地已发 v0.1.1 文档基线 `9aa11a8` 起步。W0–W5 六波只在本地提交，W5 用 Windows 开发构建完成全链验收，不发版。两份冷启动文档按 Git 内容同口径合计 **111,066 → 21,684 字节（减 80.48%）**；历史细则转入[接收样板](../docs/archive/stage-acceptance-r14-r24.md)、[阶段沿革](archive/HISTORY_R12_R27.md)与[文档目录](../docs/INDEX.md)。v24 首次打开历史数据库的快照、幂等重开，以及 B-06 十万条 FTS 更新/删除已在临时资料上实测；没有接触用户数据库。

[简报](../docs/design/r29/brief.md) · [冻结契约](../docs/design/r29/spec-handoff.md) · [实施计划](../docs/design/r29/implementation-plan.md) · [R29 验收账本](../docs/design/r29/acceptance.md) · [ADR](../docs/adr/r29-sqlite-v24-and-signal-precision.md)

## 波次快照

| 波次 | 状态与下一步 |
| --- | --- |
| W0 文档瘦身与立账 | 已完成（基线 `9aa11a8`，2026-12-21 本地提交）：`AGENTS.md` ≤ 10 KB、`plans/SPEC.md` ≤ 18 KB；红线 10 阶段/58 条/60 句守恒；全仓 Markdown 链接与工作台巡检全绿；25 条痛点逐条立账。 |
| W1 SQLite v24 与判定引擎 | 已完成（2026-12-21，本地提交）：SQLite v24 幂等迁移与 `v13–v23` 回填（`ai_circle_tier`、`fts_rowid` 部分唯一索引、`pre-v24` 迁移前快照）；`search-documents`/`search-rebuild`/`storage-maintenance`/`db-diagnostics` 全改 O(log N) 主键删除；`core-service.ts` `SUPPORTED_SCHEMA_VERSION=24`；AI 圈三层与单源传染消除、泛 AI 开关；热度饱和；传闻口径归一；`entity-extract-pure.ts` 与实体档案候选/近 7 天热词；四语「刚刚」。定向 20/20、全套 1622 passed/22 skipped、typecheck/build/build:mobile/静态门禁全绿；E2E/React Doctor 留 W5（`NOT_RUN`）。 |
| W2 状态诚实度与可解释性 | 已完成（2026-12-21，本地提交）：`isSurging` 仅认真实跃升/多轮确认平台跃变，无数据置灰飙升与按温差、隐藏 `温差 0/100`；`FrontPageQuery` 六类筛选字段与头版实时重算、生效筛选胶囊/清除筛选/空态失败原因；同步分阶段进度广播（`backend:sync-progress`）至侧栏与同步态，海外 0 条失败归因与三出口；原貌 `ERR_*`/`proxy-failed` 四语人话并保留次要错误码；系统无声线预检直接进入诚实错误态并可跳转听读引擎，列表/footer 应用 `--gn-audio-dock-offset`；AI 云端槽位密钥预检禁用研判并高亮设置按钮，模型配置统一 `X/5 环节就绪` 与 Ollama 本机免密提示（不做端口探测）。定向 `tests/r29/state-honesty.test.ts` 10/10、R29 4 文件 30/30、全套 1632 passed/22 skipped、双工程 typecheck、verify:i18n、mobile build 与静态门禁全绿；E2E/React Doctor 留 W5（`NOT_RUN`）。 |
| W3 减法与高频交互 | 已完成开发及组件/SQLite 验证（18 套 162/162；移动入口 504,689 B）。单层互斥迎新条/自然隐身、蓄水态引导卡、去黑话与去重、统一热度量纲、关注时间线去重与「标为已读」、今日速览上下文/唯一计数/导出收敛、高频交互收口。 |
| W4 设置、日语与原貌快捷键 | 已完成（接 W3 `6f6c1f9`）。19 套定向 178/178、双工程类型、i18n 和移动构建通过。设置搜索滚动定位与语言上提、右栏上下文卡与快捷键文档、`ja-JP` 布局防溢出、原貌网页快捷键转发、帮助搜索与目录。 |
| W5 全面验收 | 25/25 产品痛点签收。Windows 单测 1,716 过/22 既定跳过；四语 492 份无硬编码；移动入口 504,689 B。Windows E2E 26/26，视觉 40/40，R7 8/8、R9（开发窗）8/8、R10 14/14。物理 IME/冻结三端实机/安装器均未测。原仓 React Doctor `WARN_NOT_MET`：R28 旧检具 2 error + 1 warning；隔离受跟踪源码同参 37 项纯维护，比 R28 的 38 项少 1，无新增/无安全及可访问性项。详见 R29 验收账本与本地实测记录。 |

本地波次：W0 `66b5fbb` → W1 `00f2953` → W2 `f4835cd` → W3 `6f6c1f9` → W4 `1eb4230` → W5（本次提交）。原貌按键、日语双尺寸与禁声线分页保留实窗记录；没有推进 R30。

## 一眼看到的边界

- 数据/接口：桌面 SQLite **v24 已实施**（兼容 v13–v23 幂等迁移 + 迁移前 `pre-v24` 快照，`ai_circle_tier` 与 `fts_rowid` 落库）；Backup 保持 v4；MCP 51 Tools / 9 Resources / 7 Prompts（`SUPPORTED_SCHEMA_VERSION=24`）；保留 266 个既有 IPC 通道名；Android 7 项权限与移动首屏 ≤ 819,200 B 不变。
- 冻结：`src/components/liquid-glass/` 零 diff；同视口 `[data-glass-host] ≤ 8`、双尺寸静止/非玻璃区移鼠 WebGL2 绘制 = 0；冻结聚类语料（R17 600 / R24 70 / R25 留出）哈希零变动且不偷看不调参；未跟踪 `docs/assets/social-preview.miora` 原样不动；`plans/` 顶层仍仅 `SPEC.md` 与 `CURRENT.md`。
- 工程：核心行数上限与 React Doctor 门槛 `0 error/security/a11y`、不新增警告；原仓与隔离源码的结果分开列示（官方分 `NOT_RUN`）；新增 CSS 全入 `@layer gn-components`；`src/core/`、`src/mobile/` 0 Node/Electron 导入。
- 历史：R27 B-06、开发依赖审计 25 项、React Doctor 既有 40 条维护警告与 26 条 P3 如实保留；R29 把 B-06 根治纳入 W1，其余留后续记录。

历史细节见 [R0–R11](archive/HISTORY_R0_R11.md) 与 [R12–R27 / 移动 A1–A5](archive/HISTORY_R12_R27.md)；完整文档索引见 [docs/INDEX.md](../docs/INDEX.md)。
