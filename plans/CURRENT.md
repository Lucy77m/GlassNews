# GlassNews 当前开发状态（Stage R23 收口中 · 严格零发布）

- **当前阶段**：Stage R23（`v0.1.1` 开发态 · 体验收口 × 闭环打通 × 工程拆弹，**W0–W8 已实现并全面验证，W9 验收收口中，严格零发布**）
- **基线提交**：`dd19aa2`（Stage R22 收官，SQLite v21，46 MCP Tools / 8 Resources / 6 Prompts）；R23 波次提交：`b96f749`（W0 基线锁/规格/ADR/术语）→ `3b11138`（W1 SQLite v22 + Backup v4 `data.r23` + 核心拆弹）→ `a1d58e3`（W2 设置搜索/高级检索/场景快配）→ `546950f`（W3 深链/本地文档/剪藏/Zero-AI 采集）→ `789f1e8`（W4 阅读历史/听读队列/单篇导出/批注分类）→ `464cb01`（W5 实体档案/合拆纠偏/聚类攻坚/评论探针）→ `4dbe2d0`（W6 研判守卫/GitHub 联动/选题动作）→ `8e20361`（W7 首包拆包/自动备份/诊断包/四语 r23/MCP 51-9-7）→ `557b21a`（W8 24 项基准/verify:r23/E2E）→ `91cb466`（W7 路由与弹窗拆分收口）；W9 提交见 `git log --oneline -1`
- **当前数据库版本**：SQLite **v22**（新表 `reading_history` / `saved_searches` / `topic_curation_overrides` / `local_imported_docs`，`article_highlights.category`；幂等兼容 v13–v21 迁移，备份保持 v4 且可带可选 `data.r23`，绝不导出 `reading_history` / `external_comment_cache` / `text_embeddings_cache` / 离线正文 / Cookie / 密钥）
- **当前 MCP / CLI 工具面**：**51 Tools / 9 Resources / 7 Prompts**（新增只读 `get_entity_profile` / `list_reading_history` / `list_saved_searches` / `get_diagnostic_summary`、写门控 `curate_topic_cluster`、Resource `glassnews://entities`、Prompt `entity_30d_brief`）
- **波次进度**：
  - [x] Wave W0（基线 SHA-256 锁 674 文件、R23 规格/brief/实施计划、2 篇 ADR、术语表扩展）
  - [x] Wave W1（SQLite v22 迁移、Backup v4 `data.r23`、设置可选字段、核心文件先行拆弹、schema 断言 21→22）
  - [x] Wave W2（设置中心跨分节搜索 + 信源手风琴、`Ctrl+K` 高级检索语法与已保存搜索、无弹窗场景快配条、`?` 帮助速查表）
  - [x] Wave W3（`glassnews://` 深链与 SSRF/便携隔离、浏览器剪藏、`QuickCaptureModal` Zero-AI 重构、本地 `.md/.html/.txt` 安全导入、导出回跳链 + 公众号 HTML 零外链回归）
  - [x] Wave W4（阅读历史、播客/听读队列与睡眠定时、单篇纯净导出、4 类批注分类导出）
  - [x] Wave W5（实体 30 天全景档案、人工合并/拆分可撤销纠偏与 recluster 保真、零作弊聚类攻坚、12 路评论实网探针与前端排序筛选）
  - [x] Wave W6（AI 研判去重/传闻守卫/可选评论摘要、GitHub 专栏联动、R23 IPC 统一挂载 `electron/ipc/r23-experience-ipc.ts`）
  - [x] Wave W7（首包拆包 `index-*.js`≈1.26 MB、自动滚动备份、脱敏诊断包、四语 `r23.ts`、MCP 51/9/7、React Doctor 清债）
  - [x] Wave W8（24 项性能基准、`verify:r23`、R23 E2E 规格、性能测试）
  - [x] Wave W9（验收收口：门面文档已同步至 R23；`release/r23/` 隔离打包成功——NSIS + Portable + Skill + blockmap + latest.yml，资源审计 unknown=0、CJK 字体 101 完整；打包态 `verify-r9-desktop --packaged` SQLite 22 PASS；`pnpm test:e2e` 9/9 PASS；5×4×2 视觉矩阵 40/40 PASS；便携双轮因沙箱网络受限标 NOT_RUN；React Doctor 缺口如实记账）
- **验证实录（本轮）**：`pnpm typecheck` 通过；`pnpm test` 925 通过 / 21 跳过（127 文件）；`verify:r17` 33 / `r18` 19 / `r19` 15 / `r20` 31 / `r21` 32 / `r22` 70 / `verify:r23` 70 通过（各含 1 跳过）；`verify:r18:quality` 通过（冻结集哈希一致、聚合如实 `WARN_NOT_MET` P88.6/R77.6、变化对 `PASS`）；`benchmark:r23` 24 项全达标；`pnpm build` 首包 `index-*.js`≈1.26 MB（≤1.8 MB）；`verify:i18n` 0 漏译；`verify:skill-sync` 51/9/7；`probe:sources` 244 源 238 通（6 个外部 429/timeout 瞬时性、仅 google-news-us 启用源被限流）；`probe:comments` 12 路留证；基线 674 文件哈希零变动。
- **React Doctor（如实记账）**：实测 **82/100（0 errors / 0 security / 0 a11y，101 warnings / 72 文件）**，低于 R23 目标 ≥92，如实记为 `WARN_NOT_MET` 待跟进专项（83 条非玻璃告警以 `no-high-complexity-react-function` 60 + `no-giant-component` 24 为主，另 18 条在严禁改动的 `liquid-glass/`）。
- **验收报告**：[docs/design/r23/acceptance.md](../docs/design/r23/acceptance.md)（门禁实测、24 项基准、聚类如实账本、12 路评论探针、首包体积、核心行数、`release/r23/` SHA-256、自审摘要与 `NOT_RUN` 清单）
- **发布状态**：仅本地 `main` 分支按波次提交，严格零 `git push` / 零 `git tag` / 零 GitHub Release；未跟踪文件 `docs/assets/social-preview.miora` 保持原样。

## R24 开发态补充（以此节为准，SQLite v23，Backup v4）

1. **自愈不静默改数据**：任何从快照/备份恢复必须经用户确认并先留当前库副本；安全模式只关停功能、不删任何数据。
2. **稳定性数据隔离**：`stability_events` / `health_snapshots` 不进 Backup v4、不进 MCP 输出；诊断包经硬脱敏，不含路径、Token、Cookie。
3. **跨语零作弊**：冻结 600 对集只读；holdout 不参与调参；词典静态离线、运行时零外发标题；未达标如实 `WARN_NOT_MET`；`zh-zh`/`en-en` 路径不得退化。
4. **a11y 与光学护栏**：检查器零新增依赖；`liquid-glass/` 零改动；`[data-glass-host] ≤ 8`、静止/移鼠 WebGL2 绘制 = 0；新样式全入 `@layer gn-components`；不引入纯黑/霓虹/发光边框。
5. **429 不换通路**：沿用 R14；退避只影响频率，不改路由、不改用户已保存代理模式。
6. **门面行数与零发布**：`main.ts ≤350`；零 push/tag/Release；`plans/` 顶层 2 份；`src/mobile/` 零改动；MCP 保持 **51 Tools / 9 Resources / 7 Prompts**（本阶段不新增 MCP 工具，避免 skill-sync 抖动）。

- [x] R24 W0 已锁定 c514065 基线，见 [验收记录](../docs/design/r24/acceptance.md)。实窗遗留四项失败，R7 通过。
- [x] R24 W1 稳定性与数据健康完成。W0 提交 219980f。SQLite v23，Backup v4，MCP 51/9/7，零发布。pnpm test 950 通过，W1 专项 25 通过，4 项新预算与 24 项旧预算通过，三次崩溃恢复实窗通过。探针 243/244，经济观察网解析为空。
- [x] R24 W2 备份恢复演练完成。Backup v1–v4 与全部既有可选扩展逐表哈希往返通过，v13–v22→v23 行保真、ENOSPC 迁移失败确认回退、R21 同步与 R23 自动备份 v23 回归通过；补齐自动备份生产调度并修复同步丢失批注分类。全量 969 通过、22 跳过，766 项基线哈希不变。
- [x] R24 W3 跨语同题实现完成，质量 WARN_NOT_MET。有效 163/70 对，3328 条离线实体，冻结语料零重叠，类型检查和 46 项聚类回归通过。既有 W3 留出 P 0.9000 低于 0.95，报告早于修正，当前版本待 W8 审计。见 [W3 验收](../docs/design/r24/acceptance.md)。
- [x] R24 W4 React Doctor 欠账处理完成（如实记账 `WARN_NOT_MET`）。基线 82 → 最终 **86/100**（0 errors / 0 security / 0 a11y，99 warnings / 72 文件，`artifacts/r24/react-doctor-final.json`）；提交 `2eece91` 修复 3 条真实高优先级告警（`HealthPanel` 数组 index key、`EntityArchiveWorkspace` effect 链 + prop 变更调 state），`pnpm typecheck` 通过、`pnpm test` 989 通过/22 跳过。**≥88 被 `src/components/liquid-glass/` 内 2 条 P2 告警（`controls/shared.ts:12` no-derived-state、`glass-button-group.tsx:196` jsx-no-constructed-context-values）结构性封顶于 85–86，该目录禁改，故不可达**；非玻璃 no-giant(22)/高复杂度(59) 对分数零影响，不做凑分拆碎（`NOT_DONE`）。证据见 `artifacts/r24/react-doctor-w4-report.md`、[W4 验收](../docs/design/r24/acceptance.md)。
- [x] R24 W5 无障碍与键盘完成。自研零依赖 a11y 检查器（`e2e/helpers/a11y-checker.ts`，不引入 axe-core）+ 11 条正反例自测；`e2e/r24-accessibility.spec.ts` 5 纸面×2 尺寸×关键浮层共 13 组合实测 **critical/serious = 0 / indeterminate = 0**（`artifacts/r24/a11y-report.json`）；新增 `appearance.motion` 三态与 `appearance.uiScale` 90–130（主进程 `webContents.setZoomFactor` 按窗口宽度动态钳制，仅放大受钳制，缩小恒安全）+ `Ctrl+= / Ctrl+- / Ctrl+0` 快捷键；高对比 `forced-colors` 焦点/边框/选中系统色、回顶进度环与滚动受动效降级、reduced-motion 媒体查询支持 `data-motion='full'` 覆盖；四语 `r24.ts` 扩展，`verify:i18n` 0 漏译；`pnpm typecheck` 通过、双 worker 全量 1005 通过/22 跳过、`verify:r24` 79 通过/1 跳过。
- [x] R24 W6 依赖/安全体检与 CI 对齐完成。`pnpm audit --prod` 生产 **0 漏洞**；全量 25 项（21 high/4 moderate）全为 dev 打包工具链（tar/glob/minimatch，需 major 跳跃，按「大版本跳跃不做」记 `WARN_NOT_MET` dev-only）；补丁级处置 `semver`→7.8.6、`ejs`→3.1.10（`pnpm-workspace.yaml` overrides，重装后生产审计归零）。Electron 45.7.0 对照官方 45.8.2 安全回补，记 `RECORDED_NOT_APPLIED`，建议 W8 打包前升级。许可证再扫描 unknown=0 / GPL·AGPL=0（`scripts/check-licenses.mjs`，408 包）。新增 `check-core-line-limits.mjs` / `check-frozen-clustering-hash.mjs` 与既有 `check-r24-xlingual-overlap.mjs` 三门禁；`.github/workflows/ci.yml` 追加 verify:r23/r24/i18n/行数/冻结哈希/重叠及独立 `verify-a11y` job（仅配置、YAML 静态解析通过、未推送）。`pnpm typecheck` 通过，`pnpm test` 1004 通过/22 跳过（r9 并发抖动隔离复跑 115.98 ms 通过）。
- [ ] W7–W8 未启动。
- 默认并发全测末轮 r9 聚类与 r20 性能基准 P95 波动超标（135 worker 争抢），双 worker 完整复测 1005 通过、22 跳过，原阈值不变。
