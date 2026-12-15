# Security Policy & Privacy Boundaries

## 支持的版本

| 版本 | 状态 |
| --- | --- |
| `0.1.0`（当前版本） | 接收安全问题反馈 |
| 更早开发构建 | 不提供安全维护 |

## 100% Local-First 隐私边界

GlassNews 默认且仅在本机工作，不包含官方云端账号、云端同步、行为遥测或第三方统计 SDK：

- **无遥测 / 无自动上报**：应用不收集、不上传使用数据、浏览记录或崩溃日志；本地日志位于 `userData/logs/main.log`，单文件上限 2 MiB 并自动轮转与脱敏。
- **凭据本地加密**：可选的 AI 服务 API Key / GitHub PAT 仅通过操作系统 `safeStorage` 加密保存于本机 `credentials.enc`；绝不写入备份、导出文件、日志或渲染进程存储。
- **网络访问最小化**：仅在用户浏览、刷新或主动触发 AI 能力时访问对应公开信源/自选模型端点；渲染窗强制 CSP，外部链接经系统浏览器打开。
- **工作台备份脱敏**：备份 **v4** 仅包含工作台、新闻证据、来源引用、推演与访谈记录；明确排除 `credentials.enc`、Cookie、`persist:reader-web` 会话、离线正文与图片。恢复前会执行预检并保留 `.bak` 回滚副本。
- **原貌网页沙箱隔离**：应用内 `WebContentsView` 绑定独立分区 `persist:reader-web`，启用 `sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`、`webSecurity: true`；该分区仅用于用户交互浏览，后台采集器绝不读取或复用其 Cookie。
- **进程隔离**：Electron 渲染进程启用 `contextIsolation` 与沙箱，仅通过 `contextBridge` 白名单 IPC 与主进程通信；系统代理与可选自定义代理均由本地主进程遵循。
- **注意**：用户主动导出的 Markdown / 工作台备份包含个人笔记与高亮内容，请自行妥善保管。

## 合规采集与协议边界

- 只抓取公开匿名热榜、公开导语与官方 RSS/Atom；不破解登录墙或绕过反爬风控（微博仅公开热榜，X 仅支持用户自填外部 RSSHub 或手动导入）。
- 依赖仅限 MIT / Apache-2.0 / ISC / BSD 等宽松协议底座，不包含 GPL/AGPL 源码；详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [docs/upstream-ecosystem.md](docs/upstream-ecosystem.md)。

## 报告安全问题

请优先通过 GitHub 仓库的 [私密安全公告（Security Advisories）](https://github.com/Lucy77m/GlassNews/security/advisories/new) 反馈，不要在公开 Issue 中披露未修复漏洞细节或任何真实密钥。

- 开源仓库：<https://github.com/Lucy77m/GlassNews>
- 私密漏洞回报：<https://github.com/Lucy77m/GlassNews/security/advisories/new>
- 反馈时请附：受影响版本（`0.1.0`）、复现步骤、影响范围与最小化脱敏证据；请勿附带真实 API Key、Cookie、个人工作台备份或 `credentials.enc`。

我们会在确认问题后尽快评估、修复并在下一次发布说明中致谢（如报告者希望匿名可注明）。
