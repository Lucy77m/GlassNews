# GlassNews 当前开发状态 · Stage R32 · v0.1.2 桌面发版收口

**阶段：R32 已完成（[`v0.1.2` 桌面版正式发布](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.2)）。** 经用户确认，本版仅发桌面端（Windows x64 Setup/Portable、Linux x64 AppImage/deb、macOS arm64/x64 DMG 与 `glassnews-skill-0.1.2.zip`），Android 伴侣端在 R29–R31 零改动，继续使用 `v0.1.1` 维护者签名 APK。标签 `v0.1.2` 锁定于 `feedf7b`，发布时间 `2026-12-25T10:05:09Z`。

[R32 验收账本](../docs/design/r32/acceptance.md) · [R31 验收账本](../docs/design/r31/acceptance.md) · [R30 验收](../docs/design/r30/acceptance.md) · [R28 发版记录](../docs/design/r28/acceptance.md)

| 步骤 | 范围 | 当前状态 |
| --- | --- | --- |
| 1. 发版前修复与契约对齐 | `htmlparser2>domutils` 对齐 `4.1.2`（`pnpm audit:prod` 归零）；修复英文模型同步文案、`BriefingExportMenu` 异步 `toggle`/Esc 竞态、`MoreActions` + `FeedDiscoveryButton`；桌面版本号与打包/升级/Linux 检具切至 `0.1.2` / SQLite `v24` | 已完成（定向单测、审计、许可、Skill 同步通过） |
| 2. 文档与门面更新 | 更新 `CHANGELOG.md`、中英文 `README`、`SECURITY.md`、`docs/CODE_SIGNING.md`、`AGENTS.md`、`plans/SPEC.md`、`plans/CURRENT.md` 与 `docs/design/r32/acceptance.md` | 已完成（红线/链接/巡检全绿） |
| 3. 本地门禁与 Windows 打包 | 全量类型、单测、四语、设计变量、红线、链接、行数、巡检、移动构建、`package:win`、`report-r11-resources.mjs`、`package:skill` | 已完成（单测 2,050 过、0 失败；审计 0 漏洞；字体许可 406/101/101 全过） |
| 4. Windows 打包态串行验证 | `verify-v010-upgrade.mjs`（v13→v24）、`verify-r9-desktop.mjs --packaged`、`verify-r11-portable.ps1`、`verify-r25-window-shell.mjs`、`verify-r27-updater-checksum.mjs`、`e2e/r31-one-layer-at-a-time.spec.ts` | 已完成（全项通过，5 份候选包已封存） |
| 5. 远端 CI 与跨平台产物构建 | 推送 `main` 跑通 6 项主 CI，触发 `release-artifacts.yml` 获取已核验的 Linux x64 与 macOS arm64/x64 产物 | 已完成（主 CI `#51766052769` 6/6 绿；产物构建 `#51766052645` 3/3 绿） |
| 6. 校验清单与 `v0.1.2` 发布 | 下载并核对全部跨平台产物 SHA-256、生成 `SHA256SUMS.txt`、打 `v0.1.2` 标签并创建正式 Release、公开回读核验 | 已完成（10/10 资产大小与 SHA-256 回读匹配，3/3 公开下载核验通过） |

**保持不变：** SQLite **v24**，Backup **v4**，MCP **51/9/7**，266 个既有 IPC 名，默认 27/56 源；`src/mobile/`、`android/`、`src/components/liquid-glass/`、受保护历史产物与未跟踪 `docs/assets/social-preview.miora` 零改动。
