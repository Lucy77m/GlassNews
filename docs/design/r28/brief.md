# R28 · v0.1.1 发版简报

目标是让读者能从一个版本号找到适合自己设备的安装包、看懂权限和签名边界，并能从 v0.1.0 升级而不丢收藏、标注和设置。签名、打包、升级和下载都需要各自的证据；旧包、新构建、模拟验证和实机实测不能互相代替。

## 本阶段交付

| 对象 | 目标文件 | 生成或验证方 |
| --- | --- | --- |
| Windows x64 | `GlassNews-Setup-0.1.1-x64.exe`、`GlassNews-Portable-0.1.1-x64.exe`、`GlassNews-Setup-0.1.1-x64.exe.blockmap`、`latest.yml` | 本地全新打包；YAML 的 SHA-512 与实际 Setup 字节核对；Portable 双轮 |
| Linux x64 | `GlassNews-0.1.1-x86_64.AppImage`、`GlassNews-0.1.1-amd64.deb` | Linux runner 打包、资源、离线桌面、快速关闭；校验下载的 SHA-256 |
| macOS Apple Silicon / Intel | `GlassNews-0.1.1-arm64.dmg`、`GlassNews-0.1.1-x64.dmg` | 分开构建；从包内验证主程序架构与 OFL。Intel 必须仅有 x86_64 |
| Agent Skill | `glassnews-skill-0.1.1.zip` | 本地产生；核对 SKILL.md 与工具参考，不把开发工作区塞进 ZIP |
| Android | `GlassNews-0.1.1-android.apk` | 所有者亲自签名；Debug 不是发行包，AAB 与 mapping 仅留本地 |

桌面与 Skill 合计 9 份，Android 另外 1 份。各平台校验侧车及最终 `SHA256SUMS.txt` 不重复计入这 9 份。此表是目标清单，不是发布回执。

## 用户能看到的变化

- 中英文首页以阅读场景、实际截图、各平台下载、校验和升级为主，而非内部波次日志。
- 合成旧数据检验 SQLite v13 → v23：迁移前快照、完整性/外键，以及收藏、高亮、笔记、关注、订阅和非凭据设置的往返保真。
- 保持免费热点和应用内阅读不依赖 AI；不得把未签名包、Debug 包、模拟器或浏览器验证写成实机签名发行。

[冻结约束与验收口径](spec-handoff.md) · [分波实施计划](implementation-plan.md) · [实测验收账本](acceptance.md)
