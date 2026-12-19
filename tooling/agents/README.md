# GlassNews 开发环境

适用于已合入 A5 的本地 main。在仓库根目录使用 PowerShell 7，先读 AGENTS.md、plans/SPEC.md 和 plans/CURRENT.md。此处只维护开发工具，产品助手另见 [官方技能](../../skills/glassnews-assistant/SKILL.md)。验证范围见 [验收记录](ACCEPTANCE.md)。

## 新工作树恢复

1. 按现行项目要求准备 Node 24、pnpm 11、Git 和锁定依赖。新检出先运行 `node tooling/agents/check.mjs`，在临时目录测试恢复、重复、冲突、越界及损坏输入。
2. `node tooling/agents/restore.mjs --plan` 预览九个 GlassNews 技能和项目专用 React Doctor。检查 ADD、OK、EXTERNAL 后运行 `node tooling/agents/restore.mjs --apply`。目标为 .agents/skills。清单见 [manifest.json](manifest.json)。
3. 要恢复外部技能，先审阅来源、许可证和附属脚本。运行 `node tooling/agents/fetch.mjs` 从十个锁定提交按路径检出，记下 Cache 行。此操作只生成本地缓存。将该路径传给 `node tooling/agents/restore.mjs --external "<Cache>" --plan`，检查后将 --plan 换成 --apply。摘要校验包含所有文件，已知文本格式统一 LF。Vercel 按既有安装范围排除根 metadata.json。未确认来源的 design-taste-frontend 和 impeccable 只保留本机原件，不保证重建。
4. 从目标仓库新开 Codex 会话，检查技能选择器。分别用夜间纸面、跨语评估、MCP 权限和模拟器任务验证匹配。纯数据工作不应触发视觉技能。外部技能的安装示例、网络上传、真机命令不自动获准。避免跨项目全局复制。
5. 新技能先在临时工作树试装。更新版本时用隔离目录复核来源和文件树差异，经确认才更新摘要。冲突时停止，不直接覆盖。还原前比对变更记录和现有摘要。原文件已变化时保留现状，批量清理或替换需另行确认。

## 独立工具

先运行 `pwsh.exe -NoProfile -File tooling/agents/setup.ps1` 预览，追加 -Apply 安装到 artifacts/agent-tooling。仅供 Windows x64。不会写项目依赖或系统 PATH。已有目录直接跳过，需对照本地 package.json 和 lock 核实完整性。顶层版本固定，跨机传递依赖可能变化。系统 Node 24.14.1 低于 Inspector 要求，独立 Node 24.24.0 用于协议测试。
- `pnpm build:cli` 后运行 `pwsh.exe -NoProfile -File tooling/agents/inspect.ps1`。空目录枚举对比，禁止连接正式库。手动注册参考 [禁用模板](mcp.example.toml)，仅在本机副本替换占位符。测试后关闭对应会话。
- `pnpm build` 后串行运行 `node tooling/agents/winapp.mjs`。仅针对新启动的测试进程，限定 PID 和 HWND，强制渲染无障碍。运行前确认没有其他实窗验证。证据目录 uia-*。
- `pnpm build:mobile` 后运行 `node tooling/agents/preview.mjs`。60 秒内在隔离 Chrome 中打开打印的回环端口，采集重载轨迹。该预览限制外部请求，只用于首屏观察。
- 在仓库根执行 `./artifacts/agent-tooling/tools/node_modules/.bin/react-doctor.ps1 . --yes --no-telemetry --no-supply-chain --no-score`，不要上传诊断。
- `node tooling/agents/boundaries.mjs` 核对 Playwright 分工、源清单和打包配置。有本地历史包时追加 --history。桌面执行 pnpm test:e2e，移动网页执行 pnpm test:e2e:mobile。两者必须都运行，使用 --output 指定新的证据目录。原生 Android 另记，禁止在 main 直接启动受旧 W5 工作树约束的脚本。

## 故障与撤回

来源不可达时保留旧缓存，切勿禁用摘要检查。同名版本冲突先比较整个目录。缺失依赖、错误端口、设备身份不符均暂停对应入口。安装中断时核对目标目录，不在残留目录中重复安装。所有试验手动触发。
停止本次启动的实例，只撤销本次新增且未改动的文件。原件备份位于本机 artifacts/agent-tooling/originals。系统安装、全局插件、真实设备及账户均不属于默认撤回范围。不要删除整个 .agents 或 artifacts。
