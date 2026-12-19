# 代码签名与分发准备（Stage R14 · `v0.1.1` 开发态，暂不发布）

> 本文件说明 GlassNews 在 Windows / macOS / Linux 三端的签名策略、当前基线与待发版模板。**Stage R14 不执行任何发布动作**：不创建标签、不推送远端、不发布 Release、不向任何签名服务提交真实构建。

## 1. 当前签名基线（`v0.1.0` 已发布 Windows 资产）

- 公开的 `v0.1.0` Windows 资产（NSIS Setup / Portable）均为**未签名**构建；`electron-builder.yml` 保留 `win.verifyUpdateCodeSignature: false`，以便未签名构建的自动更新不因证书校验失败。
- macOS 目标（`mac:` dmg arm64 / x64）与 Linux AppImage / deb 属 R14 新增开发目标，同样**未签名**且 `publish: null`。
- 本仓库 MIT 开源、零遥测、零云端账号；发布产物不包含任何用户数据或凭据。

## 2. Windows：SignPath Foundation 免费开源签名

[SignPath Foundation](https://signpath.io/foundation) 为符合条件的开源项目提供免费的代码签名（OV/EV 证书托管 + SignPath.io 签名服务），适合 GlassNews 这类 MIT 许可、公开源码、无捆绑付费组件的桌面应用。

### 2.1 申请前准备清单

1. 公开发布仓库与许可证文件（`LICENSE` 为 MIT，`SECURITY.md` 说明漏洞披露路径）。
2. 可复现的 CI 构建：使用 `pnpm install --frozen-lockfile` + `pnpm build` + `pnpm package:win`，签名对象仅限 CI 产物（`.exe`、`.msi`、`.dll` 等 PE 文件）。
3. 签名策略（SignPath Policy）建议：
   - 仅允许 `main` 分支（或受保护的发布标签 `v*`）的 CI 触发签名；
   - 仅允许对 GitHub Actions 产出的 artifact 签名，不允许本地开发者上传任意文件；
   - 必须经过手动审批（Manual Approval）后才真正签名；
   - 签名后产物与哈希（`SHA256SUMS.txt`、`latest.yml`）一并归档。
4. 申请材料需列出维护者、构建流水线 URL、发布流程说明与安全联系方式；不使用或收集终端用户个人数据。

### 2.2 仓库内草稿工作流

- 参考草稿：[`.github/workflows/signpath-release.yml.example`](../.github/workflows/signpath-release.yml.example)。它**不会自动运行**（`.example` 后缀不被 GitHub Actions 识别），仅在获得 SignPath 项目/签名策略 slug 并完成审批配置后，才可复制为正式 workflow 并在人工确认后启用。
- 签名接入后保留未签名本地构建路径（`--publish never`），避免开发与 CI 非发布态验证被签名密钥阻塞。

## 3. macOS：未签名构建的首次启动

当前 macOS dmg 为未签名 / 未公证（notarized）构建。用户从下载目录首次打开若被 Gatekeeper 拦截，可执行：

```bash
xattr -dr com.apple.quarantine /Applications/GlassNews.app
```

后续获得 Apple Developer ID 后，可在 `electron-builder.yml` 的 `mac:` 区块启用 `hardenedRuntime: true`、配置 `entitlements` 与 `notarize`；在签名/公证完成前保持 `publish: null`，不对外分发。

## 4. Linux：发行包边界

- 提供 x64 AppImage 与 deb；包内可执行文件**未签名**，下载后请对照发布页 SHA-256 与 `SHA256SUMS.txt`。
- `build/linux/AppRun` 保留 Chromium 沙箱行为（不因宿主限制 user namespaces 而静默关闭沙箱）。
- Linux 版更新检查只在用户主动点击时查询官方 Release 记录并匹配本机包格式（`.deb` / `.AppImage`），不自动下载、不安装 Windows 资产。

## 5. 分发清单模板（待 `v0.1.1` 发版后补填 SHA-256）

`packaging/manifests/` 提供三个非阻塞模板，占位值 `TO_BE_FILLED_AT_v0.1.1_RELEASE` 必须在正式发版、下载资产并核对哈希后再替换：

| 模板 | 目标管理器 | 说明 |
| --- | --- | --- |
| [`packaging/manifests/scoop/glassnews.json`](../packaging/manifests/scoop/glassnews.json) | Scoop (Windows) | Portable/Setup 的 URL 与 hash 待填 |
| [`packaging/manifests/homebrew/glassnews.rb`](../packaging/manifests/homebrew/glassnews.rb) | Homebrew Cask (macOS) | arm64 / x64 dmg 的 sha256 待填 |
| [`packaging/manifests/winget/Lucy77m.GlassNews.yaml`](../packaging/manifests/winget/Lucy77m.GlassNews.yaml) | winget-pkgs (Windows) | InstallerSha256 与版本号待 v0.1.1 发版后提交 PR |

## 6. 红线

- 不将任何证书私钥、SignPath API Token 或 Apple 公证凭据写入仓库或日志；仅通过 CI Secret 注入。
- 不在未获用户明确批准前启用 `.github/workflows/signpath-release.yml`、不推送 tag、不创建 GitHub Release。
- 不伪造签名状态：未签名产物不得在文档或界面声称“已签名 / 已公证”。

## 7. R27 发版前置清单（代码签名 · `WARN_NOT_MET`，风险接受）

R27 决策 **不引入代码签名**，仅加固更新器选项；因此以下两项是明确的发版前置未解决项，状态记 **`WARN_NOT_MET`（风险接受）**，不得在 R27 中宣称签名/验签已完成：

- [ ] 为 Windows 安装包启用代码签名，并在 `electron-builder.yml` 启用 `win.verifyUpdateCodeSignature: true`（可配 `publisherName`）；当前保持 `verifyUpdateCodeSignature: false` 且无 `publisherName`，本阶段**不修改**该签名开关。
- [ ] 为 macOS dmg 启用 Developer ID 签名与公证、为 Linux 资产提供可核验的 SHA-256 清单与签名（如签名仓库/发布者身份可用）。

R27 已完成的更新链加固（以 `tests/r27/updater-hardening.test.ts` 与 `tests/r7-updater.test.ts` 锁定）：

- `autoDownload = false`、`autoInstallOnAppQuit = false`、`allowDowngrade = false`（三端一致）；
- feed 仅允许 `GLASSNEWS_UPDATE_FEED_URL`（打包态仅 loopback）或 `Lucy77m/GlassNews` GitHub 通道；
- 不关闭 `latest.yml` 的 sha512 校验，不启用 `verifyUpdateCodeSignature` 绕过；
- 仍可通过 `GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 完全关闭更新通道。

W2.2 补充 21-A1 的实窗验证。在 Windows 下先运行 `pnpm build`，再单独运行 `node scripts/verify-r27-updater-checksum.mjs`。脚本使用临时用户目录、隔离缓存与回环服务，在同一份 latest.yml 下分别下载摘要不匹配和匹配的等长文本，核对错误码、应用状态、下载事件与三项更新开关。只验证全量下载完整性，不执行安装，不证明签名或发布者身份。

> 正式发版前必须完成上述签名/验签与发布者校验清单；在此之前不得对外宣称更新链具备发布者身份验证。参见 [R27 ADR](adr/r27-dns-guard-and-session-policy.md) 与 [R27 验收账本](design/r27/acceptance.md)。
