# 历史脚本归档

R41 W6 归档的单阶段脚本。归档时确认 `.github/workflows/`、`tests/`、`e2e/`、`sweep-workbench.ps1` 与 `AGENTS.md` 命令表均无引用，对应的 `package.json` 命令已一并移除。

归档内容不再随版本维护。需要重跑时从仓库根目录执行，例如 `node scripts/archive/benchmark-r24.mjs`；根目录与依赖路径已按新位置调整，除此之外内容未改。

| 脚本 | 原用途 |
| --- | --- |
| `benchmark-r18.mjs` 至 `benchmark-r24.mjs` | R18–R24 各阶段性能基准，`r23` 先跑 `r22`，`r24` 先跑 `r23` |
| `collect-r18-change-corpus.mjs` | R18 变化语料采集 |
| `collect-r24-xlingual.mjs`、`build-r24-xlingual-fixtures.mjs` | R24 跨语言语料采集与生成，语料已冻结，不要重跑覆盖 |
| `verify-v010-upgrade.mjs` | v0.1.0 升级验证 |
| `verify-r11-portable.ps1` | 便携版隔离验收，需先打包 |
| `verify-r24-manual.mjs`、`verify-r24-manual.ps1`、`verify-r24-recovery.mjs` | R24 手工验收与恢复演练 |
| `verify-r25-window-shell.*`、`verify-r25-hardware-drill.*` | R25 窗口外壳与硬件演练 |
| `verify-linux-debate.mjs`、`-github`、`-reading`、`-updates`、`-visual`、`-xfce-recovery` | Linux 桌面专项验收 |

仍在 `scripts/` 的同期脚本有明确引用方：`benchmark-r16.mjs` 与 `benchmark-r17.mjs` 由 CI 调用，`verify-r6-desktop.mjs` 由 `verify-desktop-acceptance.mjs` 导入，`verify-linux-resources.mjs` 由 `report-r11-resources.mjs` 导入，`report-r11-resources.mjs` 与 `soak-r25.mjs` 由单测导入，`r25-drill-runtime.mjs` 由 `soak-r25.mjs` 导入，R17 采集与 R25 语料脚本由冻结清单或质量门禁点名。

R44 归档了 measure-chrome-budget.mjs、measure-r39-density.mjs、qa/r39-metrics.mjs 和 qa/r40-shots.mjs。旧文档的命令须改从 scripts/archive/ 运行。R38 度量与 R39 对比度仍供实窗使用，R42 截图工具供本轮复用。
