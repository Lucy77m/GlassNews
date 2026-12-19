# GlassNews · Mobile A5 交接规范

## 批准的输入

| 用途 | 提交 | 回退引用（仅本地分支） |
| --- | --- | --- |
| Mobile A4 收官 | `513b2ceba34c87c9ecbf30b0d5b8acf681215eb3` | `backup/mobile-a4-final` |
| 旧 R25 计划参考，不是本轮桌面验收基线 | `91f514f655bd2069c4f78bcb1352876192aec5ab` | `backup/main-r25-pre-a5` |
| 用户确认的 A5 桌面基线 | `c17fed5536ed99fa745278eae3926911b68bd45b` | `backup/main-r25-c17fed5-pre-a5` |

共同祖先 `dd19aa2b3f3b75de73084a864bb4675dcbe8790b`，批准时实测 `main` / `mobile` 各有 35 / 36 个独有提交，而不是最初描述的 32 / 36。桌面后来 3 个提交是横拖后延迟点击误选修复（`ebd2cb9`）、旧桌面导航验证同步（`42a6ab6`）、候选版实测记录（`c17fed5`）；都不能回退或遗漏。

桌面基线：SQLite v23、MCP 51 Tools / 9 Resources / 7 Prompts、支持 Backup v4 的可选 `data.r23` 字段。A4 输入基线：三种存储驱动 schema v4、8 个原生插件、6 项权限。A4 设备冒烟是 NOT_RUN；既有 Android 构建、浏览器 E2E、原生本地 JUnit 都不是设备实测。

## 取舍与验收契约

- `mobile` 先 merge `main`，不 rebase 或改写历史。桌面所有原有工作流不得退化；冻结桌面光学目录。移动现有 A1–A4 也不得退化；R23–R25 的新桌面体验不另移植。
- 保留桌面 Backup v4 的 `data.r23` 兼容，双向验证消费/忽略/透传的行为；WebDAV 幂等同步、加密迁移包、局域网证书核对和白名单的边界不变。仅验证隔离本机夹具和用户批准的公开只读探针，不触及真实账号、凭据、签名密钥或付费服务。
- 四项 A5 新入口都在设置页，按需 `React.lazy`：离线关于页（版本、构建和第三方许可）；四语离线隐私说明（七权限用途、联网边界）；复制硬脱敏诊断后打开 Issues（不上传）；手点后才读 GitHub Releases（复用现有仓库常量、HTTPS 严格、404/限流诚实、不轮询、不下载安装）。除已批准的 `ACCESS_LOCAL_NETWORK`（仅主动 LAN 配对或私有 WebDAV）外，不增加权限或依赖。
- 移动端四语键与占位符 100% 等价，首屏 JS ≤ 819,200 B。移动与共享核心无 Node/Electron 引用，无危险 HTML 注入、原生确认弹窗、裸开新窗口、玻璃宿主、硬编码颜色、正式运行路径假数据。保留本地优先、Zero-AI、严格 CSP、Vault 白名单、备份不含秘密与 MIT 依赖防火墙。
- Android 合并清单与安装包权限必须多重精确核对：`INTERNET`、`ACCESS_NETWORK_STATE`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`、`RECEIVE_BOOT_COMPLETED`、`ACCESS_LOCAL_NETWORK`（最后一项仅限用户主动发起的 LAN 配对或私有 WebDAV 连接，启动及后台不弹窗）。合并清单、aapt2 与 AAB 独立检查均须精确七项；保持 `allowBackup=false`、`usesCleartextTraffic=false`、Release `debuggable=false`。仅交付未签名 Release。
- 发现需要改变用户可见行为、数据格式 / schema（v4 无损修复除外）、增加依赖/权限、降低门禁、改既有桌面行为、无法裁决的语义冲突、新 `main` 提交、桌面已跟踪改动或不可逆动作，停止并请用户决策。不提交、还原、stash 桌面用户改动；不触碰既有未跟踪文件。
- P0/P1 与有证据的 P2 逐簇修复，先做账本，给失败→通过回归，然后单簇提交；P3 只作记录。未测即 NOT_RUN，跳过不计通过。

A4 已知边界见 [A4 验收](../mobile-a4/acceptance.md)。桌面最新已确认范围见 `main` 分支 `docs/design/r25/acceptance.md`（并入前不伪造移动树上的链接）。
