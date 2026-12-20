# GlassNews 阶段总归档 · R12–R27 / 移动 A1–A5

这里是历史索引，不是当前指令。现行进度见 [CURRENT](../CURRENT.md)，产品与验收底线见 [SPEC](../SPEC.md)，更早的里程碑见 [R0–R11](HISTORY_R0_R11.md)。R28 收拢前的逐波原账本仍可用 `git show 582673cbb37aaedafa3c29f3e9750ea3255201ad:plans/CURRENT.md` 找回。下面的通过数字只代表当时、对应构建和环境，不当作 v0.1.1 的发布凭证。

## 桌面里程碑

| 阶段 | 交付和主要边界 | 原始依据 |
| --- | --- | --- |
| R12 | v0.1.0 发布前精修：Windows AUMID 与 Portable 恢复、搜索及捕获不受第一屏分页限制、同步/关注/阅读与打包维护。这里是发布前收口，不是发布本身。 | [路线与验收](../../docs/roadmap.md)，收口 `b86f275` |
| R13 | 上线 v0.1.0 Windows 公测；GitHub 更新源、双语门面、下载资产与项目治理入口落地。保留原标签与完整历史。 | [v0.1.0 更新记录](../../CHANGELOG.md)，发布记账 `3566f9f` |
| R14 | 打包/签名准备、四语界面与网页原貌双语，Agent Skill 与 CLI/MCP 能力对齐。开发态未以签名准备代替真实签名或正式发布。 | [R14 红线](../../docs/redlines/r14.md) · [签名文档](../../docs/CODE_SIGNING.md) |
| R15 | 暖炭夜间纸面、热点双态、If-Then 与可选源包；生命周期、四语与 MCP 扩展沿用本地数据和凭据边界。 | [R15 红线](../../docs/redlines/r15.md) |
| R16 | 阅读回访、记录与继续阅读等闭环，保留真实数据及不把轨迹放进可分享备份的区别。 | [R16 验收](../../docs/design/r16/acceptance.md) |
| R17 | 每日头版、重要变化和历史快照；冻结同题质量语料，不用看过的留出数据调参。 | [R17 验收](../../docs/design/r17/acceptance.md) |
| R18 | 信息溯源、证据片段与风声观察室；区分事实、传闻状态及本地人工覆写。 | [R18 验收](../../docs/design/r18/acceptance.md) |
| R19 | 创作者工作台、选题单、引用/图卡与导出；可选 AI 输出必须回指真实来源。 | [R19 验收](../../docs/design/r19/acceptance.md) |
| R20 | 精读及多标签阅读、听读、副驾驶、网页监测/Search Watch；不把读新闻的核心链路绑到 Key。 | [R20 验收](../../docs/design/r20/acceptance.md) |
| R21 | Local-First 互联与同步、大报出版、播客与统计、聚类双轨；离线/协议信息各自记录。 | [R21 验收](../../docs/design/r21/acceptance.md) |
| R22 | 置顶/回位、键盘速览、双轨源包与 99 条报刊目录；12 路公开外部评论，不碰登录墙，空/失效据实显示。 | [R22 验收](../../docs/design/r22/acceptance.md) |
| R23 | 深链、快捕和工作台的真实闭环，主体精修与工程预算；定向基准可重建，并非输入数据源。 | [R23 验收](../../docs/design/r23/acceptance.md) |
| R24 | 启动自愈与迁移前快照、SQLite v23/Backup v4、跨语同题、焦点/动效与辅助检查。历史基线凭据仍在 Git，不用旧安装包证明新版本。 | [R24 验收](../../docs/design/r24/acceptance.md) · [基线出处](../../docs/design/r24/spec-handoff.md) |
| R25 | Windows HWND、签名未就绪时的发布边界、受控打包与硬件演练。实验聚类与稳定产品分开；稳定源码 `ebd2cb9`，拆分 `91f514f`，本地结果 `c17fed5`。 | [R25 验收](../../docs/design/r25/acceptance.md) |
| R26 | 瘦身和核心入口收拢、信源质量、可选向量重排与跨语改良；落地 R26 专用基准，不能拿该基准代替冻结 600 对或盲测。 | [R26 验收](../../docs/design/r26/acceptance.md) |
| R27 | 五轨补审与修复；设置落盘顺序、首次同步本地已入库热点的迟显、窗口收口。W4 `772b963`，W5 `c6bfd85`，终版 `897fec4`。 | [R27 验收](../../docs/design/r27/acceptance.md) |
| R28 | `v0.1.1` 公开发布线收口：W0–W6 本地/远端 CI 与签名 APK 验签发行，标签固定指向 `533579b`；`rust` 分支据此分叉启动 Rust v2 重写。 | [R28 验收](../../docs/design/r28/acceptance.md) · [v0.1.1 SPEC](SPEC_V011_LEGACY.md) |

## 移动伴侣版本

| 阶段 | 里程碑 | 原始依据 |
| --- | --- | --- |
| A1 | 纯 TS 核心与 Android Capacitor 的 4 Tab 阅读闭环；本地存储与桌面环境隔离。 | [A1 验收](../../docs/design/mobile-a1/acceptance.md) |
| A2 | 外部公开热议、WebDAV、原生 TTS/播客、Vault 与移动质感。 | [A2 验收](../../docs/design/mobile-a2/acceptance.md) |
| A3 | 晨报统计、BYOK 选题单/情报、生态订阅、平板/折叠屏适配、SQLite v3、原生媒体/快捷方式。 | [A3 验收](../../docs/design/mobile-a3/acceptance.md) |
| A4 | SQLite v4、智能频道与 If-Then、后台摘要、局域网配对与 `.gnxfer`、离线缓存和小组件；当时未覆盖的真机项目不能靠模拟器补名。 | [A4 验收](../../docs/design/mobile-a4/acceptance.md) |
| A5 | 双端合并与兼容；只对明确前台 LAN 操作按需请求第 7 项权限，离线 Android 的未签名候选与签名/实机分开。移动 `51a7213` 已普通合入桌面 `main` 的 `4cb4549`；留痕以原验收为准。 | [A5 验收](../../docs/design/mobile-a5/acceptance.md) · [发布交接](../../docs/design/mobile-a5/release-handoff.md) |

## 带入 R28 的未关闭事项

- R27 B-06：FTS 以文档 ID 删除仍有扫描，不改 schema 假装消除；P-01：开发/打包链审计 25 项（生产依赖审计为 0）；React Doctor 本地 38 条维护提示、26 条 P3。详见 [原实测](../../docs/design/r27/acceptance.md)。
- 历史打包态、模拟器、浏览器实测、Debug APK、真实设备与签名 Release 是不同证据。R25 试验模型未成为稳定版默认，R27 的本地绿灯也不等于远端 CI 或发行。
- 与产品独立的 [开发工具轨](../../tooling/agents/README.md) 前测基线 `200bfd4`，历史实验不计入产品波次，不修改其回归阈值。
