# GlassNews 代码签名与分发说明 · `v0.2.0`（桌面） / `v0.1.1`（Android）

> 本页区分候选构建、完整性核验、开发者签名、公证与正式发布。公开资产以 [GitHub Releases](https://github.com/Lucy77m/GlassNews/releases) 实际上传结果为准；本地输出或工作流 artifact 并非已发布。最近公开版是 `v0.1.2`（见 [R32 验收账本](design/r32/acceptance.md)），`v0.2.0` 在 [Stage R44](design/r44/acceptance.md) 准备，发布前不打标签、不建 Release；不向包管理器上游提 PR，`signpath-release.yml` 保持 `.example`。历史阶段（R14–R27/R28）的发版口径保留在各自验收账本中。

## 1. `v0.2.0` 各平台目标与边界

| 平台 | 目标资产 | 可核验内容与限制 |
| --- | --- | --- |
| Windows x64 | NSIS Setup、Portable、Setup 的 `.exe.blockmap`、`latest.yml` | 未接入 Authenticode 发布者签名。对照官方 SHA-256；`latest.yml` 的 SHA-512 用来校验 Setup 内容，不能替代签名。 |
| Linux x64 | AppImage、deb | 不宣称有发行方代码签名；核对 SHA-256、实际包和许可证。保留 Chromium 沙箱；更新只做手动发现。 |
| macOS arm64 / x64 | 两个独立 DMG | 不使用 Apple Developer ID、不公证；在成品 DMG 内对主程序用 `lipo` 校验精确架构并核对 Noto Sans/Serif SC 许可。即使存在系统要求的临时签名，也不是发布者签名或公证。 |
| Android（沿用 `v0.1.1`） | `GlassNews-0.1.1-android.apk` | `v0.2.0` 只更新桌面端，Android 端无改动，继续使用 [v0.1.1 维护者签名 APK](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.1)（版本 `0.1.1` / `102`、精确 7 项权限、不可调试）。Debug、未签名 APK/AAB 不作正式附件。 |
| Agent Skill | `glassnews-skill-0.2.0.zip` | 校验 ZIP 与 MCP/Skill 契约，不是原生安装包。 |
| 浏览器剪藏扩展 | `glassnews-clipper-chromium-0.2.0.zip`、`glassnews-clipper-firefox-0.2.0.zip` | 打包前审计四项权限与四语文案。未上架商店，Firefox 包未经 Mozilla 签名，只能临时载入。核对 SHA-256。 |

旧 `v0.1.0` 只发布未签名 Windows x64 安装包与便携版；`v0.1.1`（R28）首次发布三端桌面与维护者签名 Android APK；`v0.1.2`（R32）发布三端桌面与 Skill ZIP；`v0.2.0` 起附带两种浏览器剪藏扩展。各端安装包构建时不得打入真实用户数据或凭据。

## 2. Windows：SignPath Foundation 免费开源签名

[SignPath Foundation](https://signpath.io/foundation) 提供开源签名申请渠道。本仓库保留未启用的草稿，`v0.2.0` 仍未接入且不宣称已获准或已经签名。Windows SmartScreen 可能提示未知发布者：只从正式仓库下载并核对公布的 SHA-256；不匹配就停止。不建议全局关闭 SmartScreen、杀毒或系统安全策略。

### 2.1 申请前准备清单

1. 公开发布仓库与许可证文件（`LICENSE` 为 MIT，`SECURITY.md` 说明漏洞披露路径）。
2. 可复现的 CI 构建：使用 `pnpm install --frozen-lockfile` + `pnpm build` + `pnpm package:win`，签名对象仅限 CI 产物（`.exe`、`.msi`、`.dll` 等 PE 文件）。
3. 签名策略（SignPath Policy）建议：
   - 仅允许 `main` 分支（或受保护的发布标签 `v*`）的 CI 触发签名；
   - 仅允许对 GitHub Actions 产出的 artifact 签名，不允许本地开发者上传任意文件；
   - 必须经过手动审批（Manual Approval）后才真正签名；
   - 签名后产物与哈希（`SHA256SUMS.txt`、`latest.yml`）一并归档。
4. 申请材料需列出维护者、构建流水线 URL、发布流程说明与安全联系方式；不使用或收集终端用户个人数据。

### 2.2 申请前本地可复现构建自查表

在提交 SignPath Foundation 申请或正式启用签名工作流前，维护者须逐项确认：

| 自查项 | 核验方式 | 预期结果 |
| --- | --- | --- |
| 锁文件与依赖洁净 | `pnpm install --frozen-lockfile`、`pnpm audit:prod` | 0 漏洞、0 未知/GPL·AGPL 许可 |
| 静态、单测与双构建 | `pnpm typecheck`、`pnpm exec vitest run --maxWorkers=2`、`pnpm build`、`pnpm build:mobile` | 全项通过；不打包本地用户数据或凭据 |
| 非发布态 Windows 构建 | `pnpm package:win`（`--publish never`）+ `node scripts/report-r11-resources.mjs` | 产出 Setup/Portable/blockmap/`latest.yml`，字体与 OFL 许可全检 0 未知 |
| 哈希与包清单一致性 | `node scripts/sync-packaging-manifests.mjs --check --version <ver> --sums <SHA256SUMS.txt>` | Scoop/Winget/Homebrew 三清单与 `SHA256SUMS.txt` 完全匹配，无占位符 |
| 工作流隔离状态 | 确认 `.github/workflows/signpath-release.yml` 不存在、仅保留 `.example` | 未获批与未获授权前绝不自动运行 |
| 隐私与凭据隔离 | 检查仓库、日志、安装包与诊断输出 | 0 私钥/API Token/keystore/真实 `userData` |

### 2.3 仓库内草稿工作流

- 参考草稿：[`.github/workflows/signpath-release.yml.example`](../.github/workflows/signpath-release.yml.example)。它**不会自动运行**（`.example` 后缀不被 GitHub Actions 识别），仅在获得 SignPath 项目/签名策略 slug 并完成审批配置后，才可复制为正式 workflow 并在人工确认后启用。
- 签名接入后保留未签名本地构建路径（`--publish never`），避免开发与 CI 非发布态验证被签名密钥阻塞。

## 3. macOS：未签名构建的首次启动

先从正式 Release 选择匹配芯片的 DMG（Apple Silicon 选 arm64、Intel 选 x64）并核对 SHA-256。若 Gatekeeper 拒绝陌生开发者，先用系统对单个应用的「仍要打开」流程；不接受这个风险就不要运行。只有确认该安装包来源与校验值、并决定对这一个应用例外时，才可清除该应用的隔离属性：

```bash
xattr -dr com.apple.quarantine /Applications/GlassNews.app
```

该命令不是网络验证、签名或公证，也不要拿去改整套系统的安全策略。后续如接入 Apple Developer ID，再评估 `hardenedRuntime`、`entitlements` 与 `notarize`。保留 `publish: null` / `--publish never` 表示**打包器不自动发布**，不替代单独审核后的人工发版步骤。

## 4. Linux：发行包边界

- 提供 x64 AppImage 与 deb；包内可执行文件**未签名**，下载后请对照发布页 SHA-256 与 `SHA256SUMS.txt`。
- `build/linux/AppRun` 保留 Chromium 沙箱行为（不因宿主限制 user namespaces 而静默关闭沙箱）。
- Linux 版更新检查只在用户主动点击时查询官方 Release 记录并匹配本机包格式（`.deb` / `.AppImage`），不自动下载、不安装 Windows 资产。

## 5. 包管理器清单与同步脚本（对应已公开的 `v0.1.2`）

`packaging/manifests/` 内的三份清单已通过零依赖脚本 [`scripts/sync-packaging-manifests.mjs`](../scripts/sync-packaging-manifests.mjs) 同步至 [R32 验收账本](design/r32/acceptance.md) 已公开核验的 `v0.1.2` SHA-256。`v0.2.0` 发布并核验 SHA-256 后，再用同一脚本更新，但**向 Scoop / winget-pkgs / Homebrew 上游提 PR 须在维护者明确指令后单独执行**：

```bash
# 发版后依据已核验 SHA256SUMS.txt 刷新三清单
node scripts/sync-packaging-manifests.mjs --version 0.2.0 --sums path/to/SHA256SUMS.txt
# 仅校验清单完整性、版本一致与确定性格式
node scripts/sync-packaging-manifests.mjs --check --json
```

| 清单 | 目标管理器 | 对应 `v0.1.2` 资产 |
| --- | --- | --- |
| [`packaging/manifests/scoop/glassnews.json`](../packaging/manifests/scoop/glassnews.json) | Scoop (Windows) | `GlassNews-Portable-0.1.2-x64.exe` |
| [`packaging/manifests/homebrew/glassnews.rb`](../packaging/manifests/homebrew/glassnews.rb) | Homebrew Cask (macOS) | `GlassNews-0.1.2-arm64.dmg` / `GlassNews-0.1.2-x64.dmg` |
| [`packaging/manifests/winget/Lucy77m.GlassNews.yaml`](../packaging/manifests/winget/Lucy77m.GlassNews.yaml) | winget-pkgs (Windows) | `GlassNews-Setup-0.1.2-x64.exe`（提 PR 时按规范拆分三件套） |

## 6. 红线

- 不将任何证书私钥、SignPath API Token、Apple 公证凭据、Android keystore、别名或口令写入仓库、日志、报告、发行附件或聊天。Android 签名密钥保存在仓库外，由维护者在自己的终端和设备上保管；不得交给协作者或公共 CI。
- 不在未获明确批准前启用 `.github/workflows/signpath-release.yml`、推送 tag、创建 GitHub Release 或向上游包管理器提 PR。
- 不伪造签名状态：未签名产物不得在文档或界面声称“已签名 / 已公证”。

## 7. 更新完整性与未关闭的桌面签名缺口

R27 加固了更新链但未引入代码签名；此缺口在 `v0.1.1`（R28）、`v0.1.2`（R32）与 `v0.2.0` 均记作 **`WARN_NOT_MET` / `NOT_RUN`**，不以校验和代替发行方身份。后续改善项：

- [ ] 在引入 Windows 开发者签名时，启用签名验证并配置可信发布者。现行桌面版仍保持 `win.verifyUpdateCodeSignature: false`，未配置 `publisherName`。
- [ ] 为 macOS dmg 启用 Developer ID 签名与公证、为 Linux 资产提供可核验的 SHA-256 清单与签名（如签名仓库/发布者身份可用）。

R27 已完成的更新链加固（以 `tests/r27/updater-hardening.test.ts` 与 `tests/r7-updater.test.ts` 锁定）：

- `autoDownload = false`、`autoInstallOnAppQuit = false`、`allowDowngrade = false`（三端一致）；
- feed 仅允许 `GLASSNEWS_UPDATE_FEED_URL`（打包态仅 loopback）或 `Lucy77m/GlassNews` GitHub 通道；
- 不关闭 `latest.yml` 的 SHA-512 校验；保持现行未签名边界，不声称具备发布者身份验证；
- 仍可通过 `GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 完全关闭更新通道。

实窗校验方式：在 Windows 下先运行 `pnpm build`，再单独运行 `node scripts/verify-r27-updater-checksum.mjs`。脚本使用临时用户目录、隔离缓存与回环服务，在同一份 `latest.yml` 下分别下载摘要不匹配和匹配的等长文本，核对错误码、应用状态、下载事件与三项更新开关。只验证全量下载完整性，不执行安装，不证明签名或发布者身份。

`v0.1.1` 与 `v0.1.2` 的公开下载项均须匹配各自 `SHA256SUMS.txt`；具体结果见 [R28 验收账本](design/r28/acceptance.md) 与 [R32 验收账本](design/r32/acceptance.md)。更新链改动的历史依据见 [R27 ADR](adr/r27-dns-guard-and-session-policy.md) 与 [R27 验收账本](design/r27/acceptance.md)。

## 8. Android：维护者签名与交接

Android 端保持冻结，继续沿用 `v0.1.1` 维护者签名 APK。后续如需发版，仅由维护者在本机终端用仓库外的 keystore 和临时输入运行 `scripts/build-android-release.ps1` 的发行路径，保持同一应用签名，严禁把密钥、别名或口令发给协作者；AAB、映射文件与签名材料留在维护者本机，反馈只传成品校验结果。
