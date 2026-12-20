# R28 · 交接契约

## 冻结边界

| 项 | 本阶段不可放宽的条件 |
| --- | --- |
| 版本与数据 | 桌面 0.1.1；Android 0.1.1/102；桌面 SQLite v23、Backup v4，不修改协议或用户数据来“修绿” |
| 工具与通信 | MCP 51 Tools / 9 Resources / 7 Prompts；原 266 个 IPC 通道名保持兼容 |
| 安卓 | 精确 7 项 uses-permission；Release 无 debuggable；N09 许可清单和实际包内组件一起核验；Debug 与 Release 结论分开 |
| 资源 | `src/components/liquid-glass/` 零改动；未跟踪 `docs/assets/social-preview.miora` 不读、不删、不暂存、不上传；`plans/` 顶层仅 SPEC.md、CURRENT.md |
| 性能与语料 | 不改上限、指标、断言；移动首屏 ≤819,200 B、0 个 .woff；冻结聚类语料只做既定哈希/质量测试，不打开标签、不偷看盲测 |
| React Doctor | 0 error/security/a11y，维护类告警 ≤40；始终禁遥测/供应链扫描/评分/缓存；官方分 NOT_RUN |
| Git | 保留 `51229c8` 和完整历史；不 squash、强推、改写作者；不碰远端 shalong |
| 私密材料 | 不生成、复制、读取或输出 keystore、别名、口令、.env、Token 或凭据；只记录脱敏扫描计数。官方远端操作只走已有授权 |

## 执行与发布边界

实窗脚本严格串行，使用临时的合成用户资料。涉及已保存数据库的清理须先确认是任务列出的可重建残余，不动真实个人配置。外部可达性、解析结构、HTTP 状态、是否解析出条目分别观测，不把 HTTP 200 或旧绿灯当作今天的成功。

允许 W5 在本地验收通过后按顺序推 main、看远端 CI、拉齐产物；此授权不是提前打标签或正式发布。W5 完成后等待所有者亲签 Android、放妥并确认。密钥始终留在所有者手里，沟通中只传流程与公开产物。

**立即停止并报告：** 真实泄漏；不降门槛就无法通过的冻结/核心门禁；Android 额外权限、发行构建可调试或 N09 不通过；Intel DMG 不是纯 x86_64；任何待清理 mobile/backup 分支没有并入 main。遇未核实的清理对象、未备份的非生成文件、独有修改或个人数据，不强删、不吞掉差异。

[实施计划](implementation-plan.md) · [验收账本](acceptance.md)
