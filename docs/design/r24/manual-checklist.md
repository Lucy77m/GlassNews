# R24 实窗回填

W8 有隔离包后运行 `pnpm build`，再运行 `pnpm verify:r24:manual`。期间请勿同时启动其他验收脚本。记录系统、提交、各项 PASS / FAIL / NOT_RUN 与首个失败位置。

## W8 沙箱内已实测（2026-12-18）

- [x] `verify:r7`：8/8 PASS（窗口状态、更新通道、键盘刷流、五视图双尺寸光学、日志、单实例锁）
- [x] `verify:r9`：8/8 PASS（已适配 R23 信源手风琴分组；信源体检、重算、Ctrl+K、划词高亮、晨报）
- [x] `verify:r10`：14/14 PASS（已适配 R23「立即干净精读」主按钮；流式推演/回测/分叉/中止/预算/访谈）
- [x] `verify:r11:portable`：双轮 PASS（round 1 SQLite 23 / 71 源；round 2 SQLite 23 / 239 源且首轮来源保留 / exit 0）
- [x] 打包态 `verify-r9-desktop --packaged`：PASS（SQLite 23，0 错误）
- [ ] `verify:desktop`（R6 综合）：**待用户本机复跑**。沙箱内 4 次失败均指外部 GitHub 实时接口波动（README 6500ms 超时 / 追踪刷新降级 / 搜索未命中所选仓库 / 列表 pending 超时），同轮 R7/R9/R10 与全部本地 E2E 均通过。

## 仍需用户本机手动验收 / 回填

以下只在临时空目录或故障注入验证，真实硬件与外部网络项记为 `NOT_RUN`：

- [ ] 稳定网络下运行 `pnpm verify:desktop` 并确认全部 PASS；如需一键顺序重跑可执行 `pnpm verify:r24:manual`（`scripts/verify-r24-manual.ps1`，自动顺序执行 desktop/R7/R9/R10/Portable 并把每项 PASS/FAIL/NOT_RUN 写入 `artifacts/reports/r24-manual-report.json`；可用 `pwsh.exe -NoProfile -File scripts/verify-r24-manual.ps1 -SkipPortable` 跳过便携）。
- [ ] 任务管理器结束渲染子进程 → ≤3 秒自动恢复并回到原视图；连续 3 次崩溃进入安全模式横幅；点「正常重启」恢复（本地 E2E 已注入 `forcefullyCrashRenderer` 验证，可做真人复核）。
- [ ] 强杀主进程后重启 → 提示上次异常退出，点「导出诊断」确认脱敏包不含路径/Token/Cookie。
- [ ] 损坏库场景：取消恢复后原库仍在；确认恢复前已留下当前库副本（`db-snapshots/before-restore-*`）；恢复后主界面正常进入 SQLite 23。
- [ ] 笔记本合盖/睡眠 15 分钟后唤醒 → 按陈旧度错峰补刷、不雪崩；物理断网→恢复期间听读暂停、离线态诚实。
- [ ] 磁盘写满/只读/DB 锁：缓存写入暂停并出现可关闭存储异常横幅，用户资产写入明确失败提示不静默丢失。
- [ ] 设置 → 进阶与诊断 →「本地数据占用与维护」：健康面板内联 SVG 趋势、事件列表、留存预览默认只建议不删除；`appearance.motion` 减少动效 / forced-colors 高对比 / `Ctrl+=` `Ctrl+-` `Ctrl+0` 缩放 1180×760 无横向溢出。
- [ ] 英中对应大新闻抽查：新入库后是否合并为同一话题（跨语聚合无历史重算）。
- [ ] 两小时真实长跑（可选）：`pnpm soak:r24 --hours 2`，记录内存与 DB 增长，不进 CI。
