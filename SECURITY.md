# Security Policy & Privacy Boundaries

## 支持的版本

| 版本 | 状态 |
| --- | --- |
| `0.2.0`（桌面端） | 当前桌面维护线，接收安全问题反馈；公开资产以核验后的 Release 为准 |
| `0.1.1`（Android 伴侣端） | 当前 Android 维护线（`v0.2.0` 仅更新桌面端，Android 沿用 `0.1.1` 签名 APK） |
| `0.1.2`（桌面端） | 旧版，建议升级至 `0.2.0` |
| `0.1.0`（Windows x64） | 旧版，报告请注明具体安装包与版本；建议升级至当前版本 |
| 更早开发构建 | 不提供安全维护 |

## 隐私边界

GlassNews 没有官方云端账号、托管的同步服务、行为遥测或第三方统计 SDK。阅读资料与个人资产默认保存在本机。应用仍会联网：刷新公开新闻、检查更新、免费直译，以及启用后的 WebDAV／自选 AI 等功能会请求相应服务。

- **无遥测 / 无自动上报**：应用不收集、不上传使用数据、浏览记录或崩溃日志；本地日志位于 `userData/logs/main.log`，单文件上限 2 MiB 并自动轮转与脱敏。
- **凭据留在设备**：桌面用操作系统 `safeStorage` 保护本机凭据，Android 使用系统 KeyStore 支撑的本地保险库。AI 服务密钥、GitHub PAT、同步与推送凭据不会进备份、诊断、普通设置或任务输出；启用相应服务才向其端点发起业务请求。反馈摘要按需复制，不自动上传。
- **网络访问最小化**：已启用的来源、同步与检查更新按设置访问。公开评论显式点击才取；免费直译会把待译文本发送给外部服务。列表可见标题与打开文章时可自动直译，默认开启，可在设置关闭；不上传整个资料库。AI 精译、BYOK、WebDAV、SMTP 和 Webhook 为自选功能，勿向不可信服务发送私人材料。渲染窗有 CSP，外链经系统浏览器开放。
- **工作台备份脱敏**：备份 **v4** 兼容旧版读取，包含用户选题、收藏、笔记和证据引用等个人资产。明确排除凭据、Cookie、阅读会话、离线正文与图片、阅读轨迹、外部评论和向量缓存、稳定性与健康采样。恢复前会预检并保留回滚副本。桌面迁移前还会保留本地快照；不要上传原始数据库当作诊断。
- **原貌网页沙箱隔离**：应用内 `WebContentsView` 绑定独立分区 `persist:reader-web`，启用 `sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`、`webSecurity: true`；该分区仅用于用户交互浏览，后台采集器绝不读取或复用其 Cookie。
- **进程隔离**：Electron 渲染进程启用 `contextIsolation` 与沙箱，仅通过 `contextBridge` 白名单 IPC 与主进程通信；系统代理与可选自定义代理均由本地主进程遵循。
- **注意**：用户主动导出的 Markdown / 工作台备份包含个人笔记与高亮内容，请自行妥善保管。

## 桌面与 Android 的安全边界

- **桌面请求与窗口**：对采集与正文读取做目标地址校验，公开路径拒绝私有、回环、链路本地等地址并逐跳校验重定向；专用局域网/本机入口有独立许可，不能替代公网上述护栏。原貌、捕获和默认桌面会话权限默认拒绝，保留受控的全屏及清理后的剪贴板写入；不复用网页会话 Cookie、不自动下载站点文件。详见 [R27 会话与地址策略](docs/adr/r27-dns-guard-and-session-policy.md)。
- **本机 Agent**：CLI/Stdio 提供本机只读能力；回环 HTTP 默认关闭，只绑定本机且需授权。写入、Webhook 或 AI 执行有独立开关和确认门槛，不把访问凭据暴露给网页或配置导出。
- **浏览器剪藏扩展**：Chromium 与 Firefox 扩展只申请 `activeTab`、`contextMenus`、`scripting`、`storage` 四项权限，只在用户点击、右键或按快捷键时读取当前页，不读 Cookie，不在后台浏览。剪藏先进入 GlassNews 确认面板，由用户确认后才写入。可选的本机接收端默认关闭，只绑定 `127.0.0.1` 并要求配对口令。
- **Android**：发行目标 `0.1.1` / `102`，限定 **7 项**权限：`INTERNET`、`ACCESS_NETWORK_STATE`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`、`RECEIVE_BOOT_COMPLETED`、`ACCESS_LOCAL_NETWORK`。最后一项只在用户主动发起局域网配对或连接私有 WebDAV 时按需申请，不在启动或后台弹出。保持 `allowBackup=false`、`usesCleartextTraffic=false`，发行包不得可调试。显式系统代理无法核实目的地址时拒绝该请求，不静默换直连。Android 更新由用户手动检查，不自动安装。
- **发布包与更新**：下载后核对官方清单中的 SHA-256。Windows 的 `latest.yml` SHA-512 用于下载完整性，不验证发布者身份；桌面不自动下载更新、退出时不自动安装、不降级。桌面签名缺口、Android 发行签名和不同实测范围见 [签名与分发说明](docs/CODE_SIGNING.md)。

## 合规采集与协议边界

- 只采集公开匿名热榜、公开导语、官方 RSS/Atom 与按需公开讨论；不读第三方登录态，不破解登录墙、不绕过站点访问控制。外部讨论内容不代表项目立场。
- GlassNews 为 MIT。没有纳入 GPL/AGPL 源码；字体独立遵循 OFL，Android 仅原样分发 OkHttp 中特定的 MPL-2.0 Public Suffix List 数据文件，不扩大到应用代码。详见 [第三方材料](THIRD_PARTY_NOTICES.md) 与 [上游生态边界](docs/upstream-ecosystem.md)。

## 报告安全问题

请优先通过 GitHub 仓库的 [私密安全公告（Security Advisories）](https://github.com/Lucy77m/GlassNews/security/advisories/new) 反馈，不要在公开 Issue 中披露未修复漏洞细节或任何真实密钥。

- 开源仓库：<https://github.com/Lucy77m/GlassNews>
- 私密漏洞回报：<https://github.com/Lucy77m/GlassNews/security/advisories/new>
- 反馈时请附：受影响版本与平台、影响范围、最小化脱敏证据和必要的触发条件。请勿附带真实 API Key、Cookie、账号、个人工作台备份、设备/用户路径或签名材料。

我们会在确认问题后尽快评估、修复并在下一次发布说明中致谢（如报告者希望匿名可注明）。
