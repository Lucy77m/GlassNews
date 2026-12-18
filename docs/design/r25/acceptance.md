# Stage R25 验收账本

**W0 已完成基线与建账；不能据此宣布 R25 完成。** 原计划 SHA-256 `2d0f414a1417b58f4f1a5ec0422cb8dc5278756fab81029ae611fa3d4dd2aad9`。以下是本次在 `ae3d08a` 的代码上实测的基线，不复用 R24 旧报告代替重跑。

| W0 项目 | 本轮命令 / 证据 | 实际结果 |
| --- | --- | --- |
| 类型 | `pnpm typecheck` | PASS，退出 0 |
| 单测 | `pnpm test` | 131 文件通过、4 文件跳过；1006 用例通过、22 跳过 |
| R24 单测 | `pnpm verify:r24` | 80 通过、1 跳过 |
| R24 质量 | `pnpm verify:r24:quality` | 4 通过；dev 163 对 P 0.8627 / R 0.5238，holdout 70 对 P 0.9000 / R 0.3000；后者在 R24 的精度目标下仍是 WARN_NOT_MET |
| 行数 / 红线 | `node scripts/check-core-line-limits.mjs`、`node scripts/check-redline-coverage.mjs` | 六项行数通过，main.ts 312/350；10 阶段 / 58 条 / 60 句通过 |
| 历史包基线 | `artifacts/r25/release-r16-r24-before.sha256` | 57 个顶层文件，清单 SHA-256 `e693a7b5380f23e884661845a1f3dafb8ecae704015fd7b320ba0f2b4e43e2ff`；W7 再比对，同名文件不得改变 |

基线日志与退出码：`artifacts/r25/w0-*.log`、`artifacts/r25/w0-gates.json`。R24 冻结集报告及旧风险见 [R24 验收](../r24/acceptance.md)，R25 holdout 尚不存在、未审计。

| 后续验证 | 需要的实测结果 | 当前 |
| --- | --- | --- |
| W1 三形态壳层与 W2 通知 | HWND 属性及图标句柄、主窗/快捕、免打扰/静音、3 秒退场、点击及零裸调用 | NOT_RUN |
| W3 / W4 稳定性 | 四类回归、隔离故障与数据库恢复、3 分钟长跑；物理动作另列 | PASS（W4 Windows dev 自动项）；物理检查 NOT_RUN |
| W5 跨语 | 独立 ≥150+150 对、三向零重叠、先盲抽，冻结后一次审计；登记 R25 dev/holdout、R24 与冻结 600 | NOT_RUN |
| W6 运行时 | Electron 实际前后版本、生产审计、许可证、CI 语法与文档卫生 | NOT_RUN |
| W7 全量与打包 | 计划 §6 全部门禁逐项回填；40 格视觉、实窗串行、便携双轮及 release/r25 产物 SHA-256 | NOT_RUN |

用户真实设备动作及 30 对抽检按[回填清单](hardware-drill-checklist.md)分开，不把自动化冒烟当作实物结论。门禁失败留原输出和复现条件，不放宽阈值，不删除断言。

### W0 提交前阻塞：全套并发负载下的既有耗时门槛

- 首次基线全量测试通过（1006 / 22 跳过）。账本写好后，以同一条 pnpm test 复核，R9 300 次查询耗时 258.0194 ms（要求 <250），R20 selector infer P95 44.83 ms（要求 ≤30）：1004 通过、2 失败、22 跳过。
- 单项诊断没有改变断言：R9 108.6275 ms（3/3 通过），R20 单项 1 通过、1 跳过。随后同一命令再跑全套：1005 通过、1 失败、22 跳过；R9 253.0896 ms，再次超过 tests/r9-clustering-benchmark.test.ts:70 的原门槛，R20 本次通过。
- 证据：artifacts/r25/w0-docs-test.log、w0-r9-diagnostic.log、w0-r20-diagnostic.log、w0-docs-test-retry.log。门槛未改、未更改并发度，未修改聚类实现。第二次全套复核失败后停止；W0 账本仍是工作区草稿，W1 未启动。类型检查、红线 10/58/60 与 Markdown 107 份 / 401 链接 / 0 死链通过。不要用单项通过覆盖全套失败。

### W0 后续诊断与一次原命令复核（当时仍阻塞）

- 对照 ae3d08a，产品、测试、脚本与锁文件没有 diff。首次通过的全量测试，R9 查询 206.2389 ms / 建索引 325.5282 ms；两次超限时建索引也变慢至 507.1522 / 410.9558 ms，开发单项诊断索引 168.2438 ms。该变化与整个负载敏感一致，不能认定是查询代码回归。
- 主机诊断采样六次，16 逻辑核、CPU 使用率 4%–29%、就绪队列均为 0；未看到当前持续争用。先前失败无同期 CPU 样本，不能指认特定外部进程；未关停任何用户进程。
- 自然低负载时用原 pnpm typecheck / pnpm test 各复核一次；类型通过、R9 131.9274 ms（<250），但全量结果 1005 通过 / 1 失败 / 22 跳过：tests/r20-performance.test.ts:156 的 inferWebWatchSelectors P95 为 86.3 ms（要求 ≤30）。原命令保持默认并发与断言，未再重复抽样。
- 复核证据：artifacts/r25/w0-after-perf-diagnosis-{typecheck,test}.log 与 w0-after-perf-diagnosis-time.txt。W0 资料保留在工作区，未暂存或提交，未启动 W1。下一步需针对 R20 选择器推断测量和全量并发负载诊断；不得据单项通过签收。

### W0 最终收口：同套原断言的受控并发复核

- 历史 [R24 验收](../r24/acceptance.md) 记录过同一个 R20 选择器门禁在默认并发超限、2 worker 复核通过。本次用 pnpm test --maxWorkers=2 复核，首行确认转发为 vitest run "--maxWorkers=2"。这是受控并发，不是默认并发重跑，也不覆盖上面的默认结果。
- 实际退出码 0（42.75 s）；131 文件通过、4 跳过；1006 用例通过、22 跳过。R9 300 次查询 111.7184 ms，原 <250 ms 断言通过；R20 原 P95 ≤30 ms 断言通过，该命令未输出实际 P95，故不填数。原 pnpm typecheck 再次通过。
- 隔离诊断原 R20 60 条输入的同结果哈希下，单文件 P95 7.726 ms，12 文件并发诊断 P95 8.755 ms；存在可研究的重复 DOM 查询，但没有证据显示它造成上述默认运行中的 86.3 ms 峰值。本波不做业务优化，Git 中未改产品、测试、阈值、runner 配置或冻结样本。
- 原失败日志保留；新证据为 artifacts/r25/w0-controlled-full-suite.log、w0-perf-probe-before.log、w0-perf-concurrent-before.log。W0 据此收口；W7 如遇同类波动，区分默认结果和受控结果，不得把后者写成默认通过。

### W4 开发态演练

- `pnpm build`、`pnpm typecheck`、R24 恢复/模拟长跑与 R25 稳定性/演练共 4 文件 33 用例、红线与核心行数通过。R24 旧假窗补齐 W3 的 `BrowserWindow.isDestroyed()` 与 `webContents.isDestroyed()` 契约，原断言不变。R6 失败诊断只增加阶段、耗时、已观察到的 GitHub HTTP 状态或网络错误，不放宽门禁。
- `pnpm verify:r25:drill` 自动三项实窗通过：受控 `SQLITE_FULL` 触发横幅、用户资产写显式失败、媒体缓存暂停与恢复；原生取消不改损坏库字节，确认恢复 Backup v4 后保留原件并通过 SQLite v23 完整性与资产 ID 核对；真实 3 分钟长跑退出码 0、无哨兵残留、事件与快照均在原上限内。
- 合盖/睡眠、物理断网和两小时长跑均未执行（NOT_RUN）。更换补丁后仍须跑 W7 的全量、实窗与打包门禁；详见 [演练清单](hardware-drill-checklist.md) 与本地 `artifacts/r25/` 中两份报告。
