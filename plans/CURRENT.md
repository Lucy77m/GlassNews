# GlassNews 当前开发状态 · Stage R28 · v0.1.1

## 当前目标和入口

在本地 `main` 完成 v0.1.1 发版前清理、双语公开门面、双端验收与跨平台产物。W5 通过最终隐私、冻结及本地验收后才推送 main，等远端 CI 并下载核验产物；**不打 tag、不建正式 Release**。W5 末提供 Android 用户自签交接，收到已放妥 APK 的明确确认后才接 W6。已公开的旧版 v0.1.0 不等同于 v0.1.1。

[简报](../docs/design/r28/brief.md) · [冻结契约](../docs/design/r28/spec-handoff.md) · [实施计划](../docs/design/r28/implementation-plan.md) · [R28 验收账本](../docs/design/r28/acceptance.md)

## 波次快照

| 波次 | 状态与下一步 |
| --- | --- |
| W0 只读审阅 | `2e94c2f`。270 个原未推送提交的脱敏审查未见确认泄漏；识别浅克隆、目录源、旧版升级和清理边界。 |
| W1 发版准备 | `582673c`。默认单测 1,590 通过 / 22 跳过；类型、核心与冻结契约通过；Windows 新旧包路径解耦、Linux/macOS 打包流程及 v13 夹具就绪。仅列举过 13 个桌面 E2E，未跑打包态。 |
| W2 清理和归档 | 分支祖先与移动父树干净已复核；移除可重建旧包/产物，D 盘物理清理窗口净增约 8.70 GB。移动工作树、其注册工作树和本地引用，以及私有与不可重建资料原地保留。14 件历史跟踪工件从现行树移除，原先未提交的 benchmark 快照已本地独立保全。 |
| W3 双语门面 | 待真实界面证据、图像隐私验收及两语文档同步。不用历史图、Web 画面或模拟效果冒充新包/真机。 |
| W4 本地终检 | 待重新打 Windows/Skill 与 Android Debug，双端自动化、串行实窗、v13→v23 无损升级和实包哈希。|
| W5 远端终检 | 本地全部硬线通过后推进；推 main 后验 CI/Android Debug、Linux 与 Mac 产物，随后停点等待 Android 自签。 |
| W6 公开发行 | 未授权提前进入；等已签 APK 就绪的确认，再执行冻结检查与对外发行。 |

## 一眼看到的边界

- 数据/接口：桌面 SQLite v23、Backup v4、MCP 51 Tools / 9 Resources / 7 Prompts、既有 266 个 IPC 名称，Android 0.1.1/102 及 7 项权限；保留零 AI 的基础阅读、现行安全策略和性能预算。
- 冻结 `src/components/liquid-glass/` 与聚类基准；未跟踪预览稿不读、不动、不发布；`plans/` 顶层仍仅两份文件。不读取或代管用户签名材料。
- 主线已包含移动 A1–A5：A5 W7 于 `4cb4549` 合入；保留此前的证据边界。R27 终版 `897fec4` 是 R28 起点；B-06、开发依赖审计 25 项、React Doctor 维护告警与 26 条 P3 仍如实保留，见 [R27 验收](../docs/design/r27/acceptance.md)。
- 远端 `origin/shalong` 不动，Git 历史完整。非当前步骤的发布操作、签名、真机、正式所有系统实测不能由本机静态验证代替。

历史细节转到 [R12–R27 / 移动 A1–A5](archive/HISTORY_R12_R27.md) 和 [R0–R11](archive/HISTORY_R0_R11.md)；独立开发工具见 [tooling 文档](../tooling/agents/README.md)。
