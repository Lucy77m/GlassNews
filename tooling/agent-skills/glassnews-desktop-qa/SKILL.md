---
name: glassnews-desktop-qa
description: GlassNews 真实桌面窗口、重启、恢复或性能验证时使用。无关任务跳过。
---
先读 AGENTS.md、plans/SPEC.md 和 plans/CURRENT.md，按当前阶段约束执行。

用独立 userData，确认无并行实窗，按 PID 与 HWND 锁定实例。区分 dev、解包、便携。拒绝使用真实库或关闭其他窗口。

pnpm build 后串行 pnpm test:e2e。检查焦点、退出清理和重开。注明版本和未跑形态，外网超时保留原失败。

只报告可复核的命令、结果、脱敏证据及未验证项。失败保留现场，不降标。
