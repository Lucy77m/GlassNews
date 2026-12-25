# R32 · `v0.1.2` 桌面发版验收账本

> 发布范围：仅桌面端（Windows x64 Setup/Portable、Linux x64 AppImage/deb、macOS arm64/x64 DMG）与 `glassnews-skill-0.1.2.zip`。Android 伴侣端在 R29–R31 保持冻结无功能改动，继续使用 [v0.1.1 维护者签名 APK](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.1)。

## 1. 发版前修复与契约对齐

| 项目 | 变更说明 | 状态 |
| --- | --- | --- |
| 生产依赖审计（`pnpm audit:prod`） | `pnpm-workspace.yaml` 将 `htmlparser2>domutils` 对齐至 `4.1.2`（BSD-2-Clause，与 `css-select` 共用），清除 2 high / 4 moderate | `PASS`（0 漏洞，482 包许可 0 未知 / 0 禁用） |
| 英文模型同步提示 | `src/i18n/locales/en-US/settings.ts` 修正 `{length} models synced from {name}` | `PASS`（`tests/r32-release-fixes.test.ts`） |
| 早报导出菜单 Esc 竞态 | `BriefingExportMenu.tsx` 改为受控 `onClick` 切换 `<details>`，消除 Chromium 异步 `toggle` 导致 Esc 误关早报弹窗 | `PASS`（`tests/r32-release-fixes.test.ts`） |
| 阅读器「发现本站订阅」菜单保持 | `MoreActions.tsx` 与 `FeedDiscoveryButton.tsx` 支持 `data-keep-menu-open`，避免点击后结果面板被卸载 | `PASS`（`tests/r32-release-fixes.test.ts`） |
| 版本号与检具对齐 | 桌面包/CLI/MCP/Webhook/UA、Linux 与 Windows 打包检具、Skill 文档、工作流与门面切换至 `0.1.2` / SQLite `v24`；macOS 校验补充 `NotoSerifSC-OFL.txt`；`src/mobile/` 与 `android/` 零改动 | `PASS` |

## 2. 本地静态、单测与 Windows 打包态验证

| 检查项 | 结果 | 状态 |
| --- | --- | --- |
| 类型检查、四语、MCP 51/9/7、设计变量、红线、链接、核心行数、许可证、巡检、`pnpm audit:prod` | 全项 exit 0：i18n 645 文件 0 硬编码；MCP 51/9/7；`audit:prod` 0 漏洞；设计变量全 0；红线 10/58/60；链接 195 份 / 729 条 0 死链；482 包许可 0 未知/0 禁用；巡检 0 告警；`AGENTS.md` 8,618 B、`SPEC.md` 13,865 B | `PASS` |
| 全量单测（`pnpm test --maxWorkers=2`）与移动构建（`pnpm build:mobile`） | 320 文件通过 / 4 跳过，2,050 通过 / 22 跳过（含性能）；移动首屏 521.51 kB ≤ 819,200 B；`src/mobile/`、`android/`、`src/components/liquid-glass/` 零改动 | `PASS` |
| Windows 打包（`pnpm package:win`）+ 资源/字体许可核对（`report-r11-resources.mjs`）+ Skill 打包（`pnpm package:skill`） | 产出 Setup（160,691,389 B）、Portable（141,555,113 B）、blockmap（167,975 B）、`latest.yml`（355 B，SHA-512 核对一致）、Skill ZIP（15,699 B）；`unresolvedUnknown=0`，406 份字体含 101 份 Noto Sans SC 与 101 份 Noto Serif SC 及 OFL 许可全检通过 | `PASS` |
| Windows 打包态串行验证：`verify-v010-upgrade.mjs`（v13→v24）、`verify-r9-desktop.mjs --packaged`、`verify-r11-portable.ps1`、`verify-r25-window-shell.mjs`、`verify-r27-updater-checksum.mjs`、`e2e/r31-one-layer-at-a-time.spec.ts` | `verify-v010-upgrade` v13→v24 + `pre-v24` 快照与 5 类资产/设置全保留；R9 打包态 SQLite v24 退出 0；Portable 双轮 SQLite 24 退出 0；R25 三形态外壳复跑 3/3 通过（首轮 portable 冷解压瞬态日志保留于 `artifacts/r32/logs/r25-shell.log`）；R27 SHA-512 拒绝/接收通过；`r31-one-layer-at-a-time` 2/2 通过 | `PASS` |

## 3. 远端 CI 与跨平台产物构建

| 检查项 | 结果 | 状态 |
| --- | --- | --- |
| GitHub Actions 主 `CI`（6 个 push job） | 待执行 | `NOT_RUN` |
| GitHub Actions `Build release artifacts`（Linux x64 AppImage/deb + macOS arm64/x64 DMG） | 待执行 | `NOT_RUN` |

## 4. `v0.1.2` 正式发布回读与校验清单

待正式发布后逐项补填实际字节数、SHA-256 与公开回读结果。未覆盖项（Windows 未做代码签名与真机 NSIS 安装卸载、macOS 未做 Developer ID 签名与公证、Android 本版未重打沿用 `v0.1.1`）如实保留。
