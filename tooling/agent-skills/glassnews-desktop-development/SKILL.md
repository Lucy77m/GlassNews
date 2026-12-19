---
name: glassnews-desktop-development
description: GlassNews Electron、IPC、预加载桥及桌面功能设计时使用。无关任务跳过。
---
先读 AGENTS.md、plans/SPEC.md 和 plans/CURRENT.md，按当前阶段约束执行。

从设置视图追踪一条调用到 electron/preload.ts、electron/ipc 和主进程。核对入参校验、返回类型、错误及平台条件。拒绝放宽沙箱或向 src/core、src/mobile 引入 Node。

pnpm typecheck 与对应 IPC 单测。逐条报告通道是否兼容。

只报告可复核的命令、结果、脱敏证据及未验证项。失败保留现场，不降标。
