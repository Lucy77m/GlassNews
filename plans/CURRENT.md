# GlassNews 当前开发状态（Stage R24 收口中 · 严格零发布）

- **当前阶段**：Stage R24（`v0.1.1` 开发态 · 稳态自愈 × 跨语同题 × 无障碍 × 欠账清零，**W0–W8 已实现并验证，严格零发布**）
- **基线提交**：`c514065`（Stage R23 收官，SQLite v22，Backup v4，51 MCP Tools / 9 Resources / 7 Prompts）；R24 波次：`219980f`（W0 基线锁/规格/ADR/术语）→ `113b289`（W1 SQLite v23/崩溃恢复/健康与留存/429 退避）→ `00c966d`（W2 备份恢复演练与自动备份调度）→ `6994e42`（W3 离线跨语聚类与质量检查）→ `2eece91`+`46943fe`（W4 React Doctor 欠账）→ `7c55992`（W5 a11y 检查器/动效/缩放/快捷键）→ `51229c8`（W6 依赖安全与 CI 对齐）→ `e0fd523`（W7 文档瘦身与 R24 README）→ W8 收口提交见 `git log --oneline -1`
- **当前数据库版本**：SQLite **v23**（新表 `stability_events` ≤500、`health_snapshots` ≤400；幂等兼容 v13–v22 迁移，迁移前安全快照滚动 2 份、可确认回退；损坏库 `quick_check` 失败经确认从最近自动备份恢复并先保留当前库副本，恢复后继续进入应用）；工作台备份保持 **v4**（兼容 v1–v4，可选 `data.r23`，绝不导出 `reading_history` / `external_comment_cache` / `text_embeddings_cache` / `stability_events` / `health_snapshots` / 离线正文 / Cookie / 密钥）
- **当前 MCP / CLI 工具面**：**51 Tools / 9 Resources / 7 Prompts**（本阶段不新增，经 `pnpm verify:skill-sync`）
- **波次进度**：
  - [x] R24 W0（c514065 基线锁 766 文件、计划/规格/ADR、术语表、基线实测）
  - [x] R24 W1（SQLite v23、迁移前快照、崩溃自愈与安全模式、哨兵、quick_check 恢复对话、视图 ErrorBoundary、睡眠/唤醒与网络、I/O 降级、429 退避、健康面板与留存预览、四语 r24、soak/基准）
  - [x] R24 W2（Backup v1–v4 与 data.r16…r23 逐表行哈希往返、v13–v22→v23 行保真、ENOSPC 迁移失败回退、R21 同步与 R23 自动备份 v23 回归）
  - [x] R24 W3（独立跨语调优集 377 报道/280 对，与冻结 600 对零重叠；3328 条离线双语词典；`clustering-xlingual.ts` 接入；质量门禁）
  - [x] R24 W4（React Doctor 欠账：真实修复 3 条 P2，82 → 86/100；≥88 因禁改 `liquid-glass/` 2 条 P2 结构性封顶，如实 `WARN_NOT_MET`）
  - [x] R24 W5（零依赖 a11y 检查器 + 11 条自测；`e2e/r24-accessibility.spec.ts` 13 组合 critical/serious=0；焦点环/动效/forced-colors/uiScale 90–130 与快捷键）
  - [x] R24 W6（生产审计 0 漏洞、补丁级升级、Electron 补丁记账、许可证 unknown=0、CI 对齐）
  - [x] R24 W7（AGENTS 红线索引化 + `docs/redlines/` 逐字归档与守恒校验；README 中英 R24 快速上手；CHANGELOG；`e0fd523`）
  - [x] R24 W8（损坏库恢复启动修复、快照安全复制提速、稳定性 E2E、全量门禁、a11y/视觉矩阵、实窗适配、隔离打包 `release/r24/`、打包态与双轮便携 SQLite 23、验收回填）
- **门禁实录（W8）**：`pnpm typecheck` 通过；`pnpm test` **1006 通过 / 22 跳过**（131 + 4 skipped 文件）；`verify:r17` 33 / `r18` 19 / `r18:quality` 1 / `r19` 15 / `r20` 31(+1) / `r21` 32(+1) / `r22` 70(+1) / `r23` 70(+1) / `verify:r24` 80(+1) / `verify:r24:quality` 4；`verify:i18n` 0 漏译（327 文件）；`verify:skill-sync` 51/9/7；`benchmark:r18`…`r24` 全达标（既有 24 项预算零回归 = R23 5 项 + R18–R22 19 项；R24 冷启动 P95 3506ms、百万行快照迁移 33.93ms、健康摘要 51.62ms、留存预览 2.16ms）；`probe:sources --json` **244/244**；`pnpm build` 首包 `index-*.js` 1,233,974 bytes（≈1.18 MiB）；`pnpm test:e2e` **13/13**；视觉矩阵 40/40；无障碍 13 组合 critical/serious 0；行数门禁全部达标（main.ts 312/350 等）；冻结哈希一致、跨语零重叠、许可证 unknown=0 / GPL·AGPL=0。
- **跨语质量如实账本**：dev 163 对 P 0.8627 / R 0.5238；holdout 70 对 P **0.9000** / R 0.3000（目标 P≥0.95，`WARN_NOT_MET`）；冻结 600 对 overall P 0.8883 / R 0.7952（基线 0.8859/0.7762，PASS；原 97%/90% 仍 `WARN_NOT_MET`）；en-zh R **1.0000**（基线 0.20，目标 0.35，PASS）；zh-zh 1.00/1.00 与 en-en 0.8844/0.7887 不退化。
- **React Doctor（如实记账）**：终测 **86/100（0 errors / 0 security / 0 a11y，99 warnings / 72 文件）**，低于 R24 目标 ≥88，如实 `WARN_NOT_MET`；2 条 P2 位于禁改 `liquid-glass/` 形成结构性封顶（85–86），非玻璃 giant/复杂度对分数零影响、按计划不凑分拆碎。
- **实窗与打包**：`verify:r7` 8/8 PASS、`verify:r9` 8/8 PASS（适配 R23 信源手风琴）、`verify:r10` 14/14 PASS（适配 R23 QuickCapture 主按钮）、`verify:r11:portable` 双轮 SQLite 23（来源 71→239 保留）PASS、打包态 `verify-r9-desktop --packaged` SQLite 23 PASS；`release/r24/` 隔离打包 NSIS + Portable + Skill + blockmap + latest.yml + `SHA256SUMS.txt`，资源审计 unknown=0 / CJK 字体 101，`release/r16…r23` 50 文件哈希零变动。
- **NOT_RUN / WARN_NOT_MET / NOT_DONE**：
  - `verify:desktop`（R6 综合）在沙箱内因外部 GitHub 实时接口波动 4 次失败（README 6500ms 超时 / 追踪刷新降级 / 搜索未返回 / 列表 pending 超时），非 R24 回归；需用户在本机稳定网络按 `pnpm verify:desktop` 或 `pnpm verify:r24:manual` 复跑回填。
  - 真实设备睡眠/唤醒、物理断网、磁盘写满、两小时真实长跑、损坏库恢复真实硬件演练未执行（临时库/假时钟/故障注入已测），记 `NOT_RUN`；R17 真人 30 秒/竞品、外部 Embedding 真 API、Linux/macOS 实机与签名、12 路评论逐条人工抽检继续 `NOT_RUN`。
  - React Doctor <88、跨语 holdout P<0.95、原 97%/90% 门槛、dev-only 审计余项为 `WARN_NOT_MET`；非玻璃 giant/复杂度拆分与 a11y 100 格完整矩阵未做，记 `NOT_DONE`。
- **验收报告**：[docs/design/r24/acceptance.md](../docs/design/r24/acceptance.md)（门禁实测、跨语账本、a11y 摘要、稳定性演练、实窗结果、`NOT_RUN` 清单、`release/r24/` SHA-256）；[实窗回填清单](../docs/design/r24/manual-checklist.md)。
- **发布状态**：仅本地 `main` 分支按波次提交，严格零 `git push` / 零 `git tag` / 零 GitHub Release；未跟踪文件 `docs/assets/social-preview.miora` 保持原样；`src/mobile/` 与 `src/components/liquid-glass/` 零改动。

## R24 开发态补充（以此节为准，SQLite v23，Backup v4）

1. **自愈不静默改数据**：任何从快照/备份恢复必须经用户确认并先留当前库副本；安全模式只关停功能、不删任何数据。
2. **稳定性数据隔离**：`stability_events` / `health_snapshots` 不进 Backup v4、不进 MCP 输出；诊断包经硬脱敏，不含路径、Token、Cookie。
3. **跨语零作弊**：冻结 600 对集只读；holdout 不参与调参；词典静态离线、运行时零外发标题；未达标如实 `WARN_NOT_MET`；`zh-zh`/`en-en` 路径不得退化。
4. **a11y 与光学护栏**：检查器零新增依赖；`liquid-glass/` 零改动；`[data-glass-host] ≤ 8`、静止/移鼠 WebGL2 绘制 = 0；新样式全入 `@layer gn-components`；不引入纯黑/霓虹/发光边框。
5. **429 不换通路**：沿用 R14；退避只影响频率，不改路由、不改用户已保存代理模式。
6. **门面行数与零发布**：`main.ts ≤350`；零 push/tag/Release；`plans/` 顶层 2 份；`src/mobile/` 零改动；MCP 保持 **51 Tools / 9 Resources / 7 Prompts**（本阶段不新增 MCP 工具，避免 skill-sync 抖动）。
