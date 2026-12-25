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
| GitHub Actions 主 `CI`（6 个 push job） | 提交 `feedf7b042c0eed1e93520e3a54e55c7ba271bee` 上 [主 CI #51766052769](https://github.com/Lucy77m/GlassNews/actions/runs/51766052769) **6/6 通过**（Windows、Linux x64、macOS arm64、`desktop-e2e` 49/49、`Accessibility E2E`、`mobile`；可选 `benchmarks` 按设计跳过）。注：此前 `a711225` 仅因 `macos-latest`（`macos-26`）托管池 15 分钟队列耗尽失败，将工作流固定至原生 arm64 `macos-15` 后（零产品代码变动）全部绿灯 | `PASS` |
| GitHub Actions `Build release artifacts`（Linux x64 AppImage/deb + macOS arm64/x64 DMG） | 同提交 [Build release artifacts #51766052645](https://github.com/Lucy77m/GlassNews/actions/runs/51766052645) **3/3 通过**：Linux x64（AppImage + deb，离线实窗 + 快关 + SHA-256 核对，3m33s）、macOS arm64 DMG（`lipo=arm64` + Noto Sans/Serif SC 许可比对，1m52s）、macOS x64 DMG（`lipo=x86_64` + Noto Sans/Serif SC 许可比对，3m30s）；本地下载后 4 份远端二进制与各自 `SHA256SUMS-*.txt` 逐项匹配 | `PASS` |

## 4. `v0.1.2` 正式发布回读与校验清单

- **发布时间**：`2026-12-25T10:08:16Z`；公开、非草稿、非预发布、设为 Latest：[v0.1.2 Release](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.2)。
- **标签锁定**：附注标签 `v0.1.2` 指向 `feedf7b042c0eed1e93520e3a54e55c7ba271bee`（仅工作流与 `a711225` 差 2 行 `runs-on: macos-15`，与本地打包 Windows/Skill 生产输入等价；本收口文档提交不移动标签）。
- **Android 范围**：本版仅更新桌面端与 Agent Skill；`src/mobile/` 与 `android/` 零改动，Android 伴侣端沿用 [v0.1.1 维护者签名 APK](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.1)。
- **公开回读**：GitHub API 回读 10/10 附件的字节数与 `sha256` 摘要全部与本地封存件一致；匿名下载回读 `SHA256SUMS.txt`、`latest.yml` 与 `glassnews-skill-0.1.2.zip`（3/3）字节与 SHA-256 完全一致（其余 7 份大文件未二次下载）。

| 上传文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| `GlassNews-Setup-0.1.2-x64.exe` | 160,691,389 | `0c18e2eb84dbf3e4db64ae44173e8041a1ec2d9243feeac1fed433c7e8c23409` |
| `GlassNews-Portable-0.1.2-x64.exe` | 141,555,113 | `bc4826476b08a320a09d7c1e92a79a3b08484adae7f43775da6c3258d43e0d87` |
| `GlassNews-0.1.2-x86_64.AppImage` | 163,882,942 | `e707bb83371c2263b94cc581c78038ed760814f849494f75bba477ec98a2f87a` |
| `GlassNews-0.1.2-amd64.deb` | 136,941,372 | `8f4d6842ab046fc2fc7746716bdf7aa8baa771d56f4569a379b7e42eb0086227` |
| `GlassNews-0.1.2-arm64.dmg` | 167,940,306 | `e2d50675ad6c15824b51252fbbbaa5510dea5eb230882549f6cdbe3d3bad2559` |
| `GlassNews-0.1.2-x64.dmg` | 172,177,088 | `65ac3ec32384e26ab5a82c97d9b36833e41d96e44a99195e0c7cfde51ec165e0` |
| `glassnews-skill-0.1.2.zip` | 15,699 | `6d86324ef0fd203a06b37c4f43b2b4b30ab9dc46b5aa2c4e9c37a871b1301f38` |
| `GlassNews-Setup-0.1.2-x64.exe.blockmap` | 167,975 | `58dcbfe84ff5154e6a09fbbd4fd0a84a5f79f315be00c326293a17ec9881487e` |
| `latest.yml` | 355 | `2de58c2c39acd115927f2637d3ebc977b485b95687057704a7c4f6f057355233` |
| `SHA256SUMS.txt` | 841 | `45c94d3b77a7f73e42593bcb0e45cd71f65a701b8e27d469c3152749a0908fcf` |

**未声称与未覆盖项（`NOT_RUN` / `WARN_NOT_MET`）**：Windows 未接入代码签名且未执行 NSIS 真机安装/卸载；macOS 未做 Developer ID 签名与公证（未在实体 Mac 上测 Gatekeeper 首次启动）；Android 本版未重编或重签，沿用 `v0.1.1`；R30 公网信源探针波动与 R31 的系统级 DPI、实体输入法、真实付费模型、日语母语校对及 Doctor 官方分均保持原记账状态。
