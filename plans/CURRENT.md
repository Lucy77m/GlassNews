# GlassNews 当前开发状态 · Stage R30 · v0.1.1（严格零发布）

**阶段：R30 W0–W5 已完成本地开发验证，W6 待启动。** Windows 本地 `main` 从 `1e2a0a7` 接续；不修改 Linux/macOS/Android 适配，不推送、不打标签、不建 Release、不编 `release/r30/` 安装器，不启动 R31。R29 完成记录见[历史索引](archive/HISTORY_R12_R27.md)和 [R29 验收](../docs/design/r29/acceptance.md)。

[简报](../docs/design/r30/brief.md) · [交接](../docs/design/r30/spec-handoff.md) · [实施](../docs/design/r30/implementation-plan.md) · [验收账本](../docs/design/r30/acceptance.md) · [ADR](../docs/adr/r30-windows-native-curation-and-hardening.md)

| 波次 | 范围 | 当前验证 |
| --- | --- | --- |
| W0 | 精简入口、现行规范、旧阶段记录与 W0–W6 账本 | 9 个文档；巡检/红线/链接/双类型通过，移动入口 504,689 / 819,200 B，Android 7 权限不变。 |
| W1 | 纸面右键、窗口安全拖放、托盘与固定 JumpList | 13 套 154 过/1 条件跳过；实际 Windows 窄窗右键和拖放两案均过；双 TS、四语、双构建；移动 504,823 B；实际用户任务栏注册 `NOT_RUN`。 |
| W2 | 移出分类、降权/静音、标题词、5 秒撤销与规则恢复 | 20 套 195/195、Windows 隔离实窗 1/1，移动520,621 B；头版/实时流按同一来源身份和过滤规则，不混淆缓存时间范围；频道可直达静音内容。 |
| W3 | GitHub/选题单/副驾/精读边界、键盘心流、跨日续读 | 31 套213/213，Windows 窄窗2/2，移动521,033B，选题单305/380。四个深区错误与恢复有定向证据，日文几何与完整原生硬门槛留 W6。 |
| W4 | 单源软时限、后台退避、真实故障面板、源/评论各双轮只读 | 13 套128/128、双构建/冻结验证通过；公网信源238/244→242/244，评论两次12/12；剩余传输故障 `WARN_NOT_MET`，未换源。 |
| W5 | R27 高价值 P3、桌面 React Doctor 压降 | 1,886 通过/23跳过，精确排非本波实网LAN一案；双构建、冻结与契约通过；干净源码桌面30（R29）→1，7移动冻结；原仓旧 R28 工件的告警单列。 |
| W6 | Windows 正常/日语/125%/150%实窗，完整串行门禁 | `NOT_RUN` |

**保持不变：** SQLite **v24**（B-07 只补幂等索引），Backup **v4**，MCP **51/9/7**，266 个既有 IPC 名，Ollama 无探测。个人规则用可选 SettingsV1。移动 `src/mobile/`、Android 源码、液态玻璃、受保护的历史产物、未跟踪预览与冻结聚类语料原样。移动构建每波通过，7 权限、首屏≤819,200 B；新增 CSS 归 gn-components。未执行或未达标不仅写在聊天，也记在验收表。
